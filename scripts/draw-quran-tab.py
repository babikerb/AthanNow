"""
Draws the Quran tab's glyph to sit beside the Qibla's Kaaba: an open mushaf seen a little from above,
its two pages rising from the spine, solid like a filled symbol, its faces parted by cut seams. One
colour (a template image, tinted by the tab bar as the symbols are).

  python scripts/draw-quran-tab.py

Writes assets/quran-tab.png (@2x, @3x; the tab bar, 28 pt).
"""
import math

from PIL import Image, ImageDraw


def camera(yaw, pitch):
    cy, sy = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
    cp, sp = math.cos(math.radians(pitch)), math.sin(math.radians(pitch))
    return lambda p: (p[0] * cy - p[1] * sy, -p[2] * cp + (p[0] * sy + p[1] * cy) * sp)


def faces():
    """The covers' edges toward the viewer, then the two pages, back to front."""
    out = []
    span, lift, th = 0.62, 0.26, 0.12
    for side in (-1, 1):
        o = side * span
        out.append([(0, -0.1, 0), (0, 1.0, 0), (o, 1.0, lift), (o, -0.1, lift)])
        out.append([(0, 1.0, 0), (o, 1.0, lift), (o, 1.0, lift + th), (0, 1.0, th)])
    for side in (-1, 1):
        o = side * span
        out.append([(0, -0.1, th), (0, 1.0, th), (o, 1.0, lift + th), (o, -0.1, lift + th)])
    return out


def draw(size, seam=0.05, margin=0.05):
    k = 8
    S = size * k
    proj = camera(18, 34)
    pts = [proj(p) for f in faces() for p in f]
    minx, maxx = min(p[0] for p in pts), max(p[0] for p in pts)
    miny, maxy = min(p[1] for p in pts), max(p[1] for p in pts)
    sc = S * (1 - 2 * margin) / max(maxx - minx, maxy - miny)
    ox = (S - (maxx - minx) * sc) / 2 - minx * sc
    oy = (S - (maxy - miny) * sc) / 2 - miny * sc
    img = Image.new('L', (S, S), 0)
    d = ImageDraw.Draw(img)
    w = max(1, int(seam * S * 0.42))
    for f in faces():
        P = [(proj(p)[0] * sc + ox, proj(p)[1] * sc + oy) for p in f]
        d.polygon(P, fill=255)
        d.line(P + [P[0]], fill=0, width=w, joint='curve')
    alpha = img.resize((size, size), Image.LANCZOS)
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    out.putalpha(alpha)
    return out


if __name__ == '__main__':
    for scale, name in ((1, 'quran-tab.png'), (2, 'quran-tab@2x.png'), (3, 'quran-tab@3x.png')):
        draw(28 * scale).save(f'assets/{name}')
    print('quran: ok')
