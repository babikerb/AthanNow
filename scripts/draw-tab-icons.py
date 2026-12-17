"""
Draws the Home and Settings tab glyphs in the style of the Kaaba and Quran ones (scripts/draw-kaaba.py,
scripts/draw-quran.py): one colour, parts told apart by opacity (lit on the right, shaded on the left),
hairline gaps between them, so the tab bar tints them like its symbols.

  python scripts/draw-tab-icons.py

Writes assets/home-tab.png and assets/settings-tab.png, each with @2x and @3x (28 pt).
"""
import math

from PIL import Image, ImageDraw

LIT, SHADE, DIM = 1.0, 0.72, 0.42


def canvas(size):
    k = 8
    img = Image.new('L', (size * k, size * k), 0)
    s = size * k / 100
    return img, ImageDraw.Draw(img), s


def finish(img, size, margin=0.02):
    box = img.getbbox()
    crop = img.crop(box)
    side = int(max(crop.size) / (1 - 2 * margin))
    square = Image.new('L', (side, side), 0)
    square.paste(crop, ((side - crop.size[0]) // 2, (side - crop.size[1]) // 2))
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    out.putalpha(square.resize((size, size), Image.LANCZOS))
    return out


def home(size, seam=2.6):
    """A mosque: a dome on its drum with a crescent above, a minaret either side."""
    img, d, s = canvas(size)
    P = lambda pts: [(x * s, y * s) for x, y in pts]
    a = lambda o: int(round(255 * o))
    w = max(1, int(round(seam * s)))
    # The hall and drum, halves shaded and lit.
    d.polygon(P([(22, 60), (50, 60), (50, 96), (22, 96)]), fill=a(SHADE))
    d.polygon(P([(50, 60), (78, 60), (78, 96), (50, 96)]), fill=a(LIT))
    # The dome: an onion rising to a point.
    def dome(side):
        pts = []
        for i in range(41):
            t = i / 40
            # From the drum's edge, swelling out, then in to the tip.
            y = 60 - t * 40
            r = 26 * math.sin(math.pi * min(1, t * 1.15)) ** 0.8 * (1 - t) ** 0.35 if t < 1 else 0
            pts.append((50 + side * max(r, 0), y))
        return pts
    left = [(50, 60)] + dome(-1) + [(50, 20)]
    right = [(50, 60)] + dome(1) + [(50, 20)]
    d.polygon(P(left), fill=a(SHADE))
    d.polygon(P(right), fill=a(LIT))
    d.line(P([(18, 60), (82, 60)]), fill=0, width=w)
    # The crescent on its finial.
    d.line(P([(50, 20), (50, 12)]), fill=a(LIT), width=w)
    cx, cy, r = 50, 7, 5
    d.ellipse(P([(cx - r, cy - r), (cx + r, cy + r)]), fill=a(LIT))
    d.ellipse(P([(cx - r + 2.6, cy - r - 1), (cx + r + 2.6, cy + r - 1)]), fill=0)
    # The door.
    d.polygon(P([(44, 96), (44, 80), (50, 74), (56, 80), (56, 96)]), fill=0)
    # The minarets.
    for x, o in ((8, SHADE), (92, LIT)):
        d.polygon(P([(x - 4, 96), (x - 4, 40), (x + 4, 40), (x + 4, 96)]), fill=a(o))
        d.polygon(P([(x - 5.5, 40), (x, 26), (x + 5.5, 40)]), fill=a(o))
        d.line(P([(x - 6, 54), (x + 6, 54)]), fill=0, width=w)
    d.line(P([(50, 60), (50, 96)]), fill=0, width=w)
    return finish(img, size)


def settings(size, seam=2.6, teeth=8):
    """A gear, plain: shaded left and lit right, an open centre."""
    img, d, s = canvas(size)
    P = lambda pts: [(x * s, y * s) for x, y in pts]
    a = lambda o: int(round(255 * o))
    w = max(1, int(round(seam * s)))
    c, R, r_in = 50, 48, 37
    # Each tooth a trapezoid, even all round: wide at its root, narrower at its tip.
    step = 2 * math.pi / teeth
    pts = []
    for k in range(teeth):
        th = k * step - math.pi / 2
        for rad, off in ((r_in, -0.3), (R, -0.17), (R, 0.17), (r_in, 0.3)):
            pts.append((c + rad * math.cos(th + off * step), c + rad * math.sin(th + off * step)))
    whole = Image.new('L', img.size, 0)
    ImageDraw.Draw(whole).polygon(P(pts), fill=255)
    # Left half shaded, right half lit.
    halves = Image.new('L', img.size, a(SHADE))
    ImageDraw.Draw(halves).rectangle([c * s, 0, img.size[0], img.size[1]], fill=a(LIT))
    img.paste(halves, (0, 0), whole)
    d.line(P([(c, 0), (c, 100)]), fill=0, width=w)
    # The open centre, plain.
    d.ellipse(P([(c - 16, c - 16), (c + 16, c + 16)]), fill=0)
    return finish(img, size)


if __name__ == '__main__':
    for name, fn in (('home', home), ('settings', settings)):
        for scale, suffix in ((1, ''), (2, '@2x'), (3, '@3x')):
            fn(28 * scale).save(f'assets/{name}-tab{suffix}.png')
    print('tabs: ok')
