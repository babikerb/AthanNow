"""App Store slides with no words: each screenshot in a phone, turned slightly so it reads as an object,
on the night sky of the icon and the featuring art. 1320x2868 (6.9").

    python -I scripts/appstore-phones.py <screenshots folder> <out folder>

Every image in the folder becomes a slide of the same name, in name order. Odd slides lean one way and
even ones the other, so the set has a gentle rhythm when shown side by side."""
import glob
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

W, H = 1320, 2868
TOP = (13, 13, 32)
MID = (26, 26, 52)
LOW = (40, 36, 66)
BEZEL = (10, 10, 16)
RIM = (70, 68, 96)
SS = 2  # drawn at twice the size, then brought down, for smooth edges


def background():
    y = np.linspace(0, 1, H)[:, None]
    stops = [(0, TOP), (0.55, MID), (1, LOW)]
    img = np.zeros((H, W, 3))
    for (a, ca), (b, cb) in zip(stops, stops[1:]):
        t = np.clip((y - a) / (b - a), 0, 1)
        inside = (y >= a) & (y <= b)
        for k in range(3):
            img[..., k] = np.where(inside, ca[k] + (cb[k] - ca[k]) * t, img[..., k])
    bg = Image.fromarray(img.astype(np.uint8))
    d = ImageDraw.Draw(bg)
    for x, yy, r in [(0.08, 0.05, 3), (0.22, 0.12, 2), (0.86, 0.07, 3), (0.93, 0.18, 2), (0.12, 0.88, 2), (0.9, 0.92, 2), (0.05, 0.6, 2), (0.95, 0.5, 2)]:
        d.ellipse((x * W - r, yy * H - r, x * W + r, yy * H + r), fill=(244, 238, 226))
    return bg


def phone(shot):
    """The screenshot in a phone: a thin rim, a black bezel, rounded corners and the Dynamic Island."""
    sw = 1000 * SS
    s = shot.convert('RGB').resize((sw, int(shot.height * sw / shot.width)), Image.LANCZOS)
    bez = 34 * SS
    rim = 7 * SS
    pw, ph = sw + bez * 2, s.height + bez * 2
    R = int(pw * 0.15)
    out = Image.new('RGBA', (pw + rim * 2, ph + rim * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(out)
    d.rounded_rectangle((0, 0, out.width - 1, out.height - 1), radius=R + rim, fill=RIM)
    d.rounded_rectangle((rim, rim, rim + pw - 1, rim + ph - 1), radius=R, fill=BEZEL)
    mask = Image.new('L', s.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, s.width - 1, s.height - 1), radius=R - bez, fill=255)
    out.paste(s, (rim + bez, rim + bez), mask)
    # The Dynamic Island, over the status bar.
    iw, ih = int(sw * 0.3), int(sw * 0.088)
    ix, iy = rim + bez + (sw - iw) // 2, rim + bez + int(sw * 0.03)
    d.rounded_rectangle((ix, iy, ix + iw, iy + ih), radius=ih // 2, fill=(0, 0, 0))
    return out


def coeffs(src, dst):
    """Perspective coefficients that carry dst points back to src points (what PIL's transform wants)."""
    m = []
    for (x, y), (u, v) in zip(dst, src):
        m.append([x, y, 1, 0, 0, 0, -u * x, -u * y])
        m.append([0, 0, 0, x, y, 1, -v * x, -v * y])
    a = np.array(m, dtype=float)
    b = np.array(src, dtype=float).reshape(8)
    return np.linalg.solve(a, b).tolist()


def tilt(img, lean):
    """Turn the phone a little about its upright axis: the far edge shorter and drawn in."""
    w, h = img.size
    far, inset = 0.045 * h, 0.07 * w
    if lean > 0:  # right edge away
        dst = [(0, 0), (w - inset, far), (w - inset, h - far), (0, h)]
    else:  # left edge away
        dst = [(inset, far), (w, 0), (w, h), (inset, h - far)]
    src = [(0, 0), (w, 0), (w, h), (0, h)]
    return img.transform((w, h), Image.PERSPECTIVE, coeffs(src, dst), Image.BICUBIC)


def slide(path, out, lean):
    bg = background().resize((W * SS, H * SS), Image.BILINEAR)
    ph = phone(Image.open(path))
    if lean:
        ph = tilt(ph, lean)
    scale = min(W * SS * 0.84 / ph.width, H * SS * 0.86 / ph.height)
    ph = ph.resize((int(ph.width * scale), int(ph.height * scale)), Image.LANCZOS)
    x, y = (bg.width - ph.width) // 2, (bg.height - ph.height) // 2
    # A soft shadow under it, offset away from the light, so it sits above the sky.
    sh = Image.new('L', bg.size, 0)
    sh.paste(ph.split()[3].point(lambda a: int(a * 0.55)), (x + 40 * SS * lean, y + 60 * SS))
    sh = sh.filter(ImageFilter.GaussianBlur(60 * SS))
    bg.paste((5, 5, 14), (0, 0), sh)
    bg.paste(ph, (x, y), ph)
    bg.resize((W, H), Image.LANCZOS).save(out)


if __name__ == '__main__':
    FLAT = '--flat' in sys.argv  # face on, no turn
    src_dir, out_dir = [a for a in sys.argv[1:] if a != '--flat'][:2]
    os.makedirs(out_dir, exist_ok=True)
    files = sorted(f for f in glob.glob(os.path.join(src_dir, '*')) if f.lower().endswith(('.png', '.jpg', '.jpeg')))
    for i, f in enumerate(files):
        out = os.path.join(out_dir, os.path.splitext(os.path.basename(f))[0] + '.png')
        slide(f, out, 0 if FLAT else (1 if i % 2 == 0 else -1))
        print(out)
