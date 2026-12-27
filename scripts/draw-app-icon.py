"""
Draws the app icon: one moonlight crescent resting above a low horizon, on flat ink purple, the
accent's colours (design/tokens.json: dark accent #C9C0F7). No gradient, no glow: iOS adds its own
glass. Writes the light, dark and tinted variants (1024 px) the app's config names.

  python scripts/draw-app-icon.py
"""
from PIL import Image, ImageDraw

S = 1024
K = 4  # drawn at 4x, then reduced, for clean edges
INK, INK_DARK = (23, 18, 31), (11, 10, 16)
MOON, CORE = (201, 192, 247), (238, 234, 254)
HILL, HILL_DARK = (40, 32, 56), (26, 22, 38)


def draw(bg, hill, moon, core):
    n = S * K
    im = Image.new('RGB', (n, n), bg)
    d = ImageDraw.Draw(im)
    f = n / 100
    # The horizon: a broad low rise, a shade lighter than the sky.
    d.ellipse((-40 * f, 78 * f, 140 * f, 154 * f), fill=hill)
    # The crescent: a disc with a second, offset disc taken out of it.
    cx, cy, r = 50 * f, 45 * f, 24 * f
    m = Image.new('L', (n, n), 0)
    md = ImageDraw.Draw(m)
    md.ellipse((cx - r, cy - r, cx + r, cy + r), fill=255)
    ox, oy, orr = cx + 9.5 * f, cy - 6.5 * f, r * 0.9
    md.ellipse((ox - orr, oy - orr, ox + orr, oy + orr), fill=0)
    im.paste(Image.new('RGB', (n, n), moon), (0, 0), m)
    return im.resize((S, S), Image.LANCZOS)


if __name__ == '__main__':
    draw(INK, HILL, MOON, CORE).save('assets/icon.png')
    draw(INK_DARK, HILL_DARK, MOON, CORE).save('assets/icon-dark.png')
    # Tinted: shapes in greys on black, which iOS tints.
    draw((0, 0, 0), (52, 52, 52), (235, 235, 235), (255, 255, 255)).save('assets/icon-tinted.png')
    print('icon: ok')
