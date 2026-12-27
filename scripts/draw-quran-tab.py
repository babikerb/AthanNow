"""
Draws the Quran tab's glyph to sit beside the Qibla's Kaaba: an open mushaf seen from the front, a
little from above, as solid as the Kaaba and as tall. Its two pages rise from the spine to their outer
edges; the page block shows beneath them a shade lighter, as the Kaaba's sides do. One colour whose
parts differ only in opacity (a template image, tinted by the tab bar as the symbols are).

  python scripts/draw-quran-tab.py

Writes assets/quran-tab.png (@2x, @3x; the tab bar, 28 pt).
"""
from PIL import Image, ImageDraw

PAGE, BLOCK, LINES = 1.0, 0.6, 0.0
SPINE = 2.2          # half the gap at the spine
TOP_IN, TOP_OUT = 30, 17      # the pages' top edge at the spine and at the outer edge
BOT_IN, BOT_OUT = 84, 72      # their bottom edge
BLOCK_H = 8                   # the page block's depth beneath them
X_OUT = 3


def _curve(x0, y0, x1, y1, sag, n=24):
    """A gentle curve from (x0, y0) to (x1, y1), bowed by sag (a page's lift)."""
    out = []
    for i in range(n + 1):
        u = i / n
        out.append((x0 + (x1 - x0) * u, y0 + (y1 - y0) * u + sag * 4 * u * (1 - u)))
    return out


def shapes():
    """(points, opacity) in a 100 x 100 box, back to front."""
    out = []
    for side in (-1, 1):
        xi, xo = 50 + side * SPINE, 50 + side * (50 - X_OUT)
        top = _curve(xi, TOP_IN, xo, TOP_OUT, -3)
        bot = _curve(xi, BOT_IN, xo, BOT_OUT, -2)
        block = bot + [(xo, BOT_OUT + BLOCK_H * 0.7), (xi, BOT_IN + BLOCK_H)]
        out.append((block, BLOCK))
        out.append((top + bot[::-1], PAGE))
        # Three lines of text on each page, cut through it.
        for k in (0.3, 0.5, 0.7):
            a = _curve(xi + side * 6, TOP_IN + (BOT_IN - TOP_IN) * k, xo - side * 7, TOP_OUT + (BOT_OUT - TOP_OUT) * k, -2.6)
            out.append((a, None))
    return out


def draw(size):
    k = 8
    S = size * k
    img = Image.new('L', (S, S), 0)
    d = ImageDraw.Draw(img)
    f = S / 100
    for pts, op in shapes():
        P = [(x * f, y * f) for x, y in pts]
        if op is None:
            d.line(P, fill=0, width=max(1, int(S * 0.036)), joint='curve')
        else:
            d.polygon(P, fill=int(255 * op))
    alpha = img.resize((size, size), Image.LANCZOS)
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    out.putalpha(alpha)
    return out


if __name__ == '__main__':
    for scale, name in ((1, 'quran-tab.png'), (2, 'quran-tab@2x.png'), (3, 'quran-tab@3x.png')):
        draw(28 * scale).save(f'assets/{name}')
    print('quran: ok')
