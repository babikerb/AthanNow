"""
Draws Explore's tab glyph, filled as the SF Symbols beside it are: a solid rounded square with a band
across its top (parted from the rest by a cut) and a play shape cut out below. One colour (a template
image, tinted by the tab bar as the symbols are).

  python scripts/draw-tab-icons.py

Writes assets/explore-tab.png (@2x, @3x; the tab bar, 28 pt).
"""
from PIL import Image, ImageDraw


def explore(size, margin=0.1, cut=0.075):
    k = 8  # drawn large, then scaled down for smooth edges
    S = size * k
    img = Image.new('L', (S, S), 0)
    d = ImageDraw.Draw(img)
    m = S * margin
    side = S - 2 * m
    w = S * cut
    d.rounded_rectangle((m, m, S - m, S - m), radius=side * 0.27, fill=255)
    # The band across the top, parted by a cut the width of the symbols' own.
    band = m + side * 0.3
    d.rectangle((m, band - w / 2, S - m, band + w / 2), fill=0)
    # The play shape, cut out of the space below the band, its corners softened.
    top, bottom = band + w / 2, S - m
    mid = (top + bottom) / 2
    h = (bottom - top) * 0.46
    left = S / 2 - h * 0.4
    tri = [(left, mid - h / 2), (left, mid + h / 2), (left + h * 0.9, mid)]
    d.polygon(tri, fill=0)
    d.line(tri + [tri[0]], fill=0, width=int(w * 0.5), joint='curve')
    alpha = img.resize((size, size), Image.LANCZOS)
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    out.putalpha(alpha)
    return out


if __name__ == '__main__':
    for scale, name in ((1, 'explore-tab.png'), (2, 'explore-tab@2x.png'), (3, 'explore-tab@3x.png')):
        explore(28 * scale).save(f'assets/{name}')
    print('explore: ok')
