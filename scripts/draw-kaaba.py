"""
Draws the Kaaba glyph: a three-quarter view of the cube, a little from above, in one colour whose
faces differ only in opacity (so it tints, as a template image, to any colour). The kiswa's band runs
round both sides near the top in panels.

  python scripts/draw-kaaba.py

Writes the one design to assets/kaaba-tab.png (@2x, @3x; the tab bar, 28 pt) and
modules/qibla-compass/ios/Assets/kaaba.png (@2x, @3x; the native compass's marker).
"""
from PIL import Image, ImageDraw, ImageOps

# The cube in a 100 x 100 box: the near corner's vertical edge, the left and right faces, the top.
def _p(x, y):
    return (4 + x * 0.74, 10 + y * 0.74)


CT, CB = _p(47, 30), _p(47, 94)      # near corner, top and bottom
LT, LB = _p(6, 20), _p(6, 80)        # left face's far edge
RT, RB = _p(94, 18), _p(94, 78)      # right face's far edge
BT = _p(53, 8)                       # far corner of the top

FACE_LEFT, FACE_RIGHT, FACE_TOP, DETAIL = 1.0, 0.72, 0.42, 0.0


def lerp(a, b, u):
    return (a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u)


def on_face(top_a, top_b, bot_a, bot_b, u, v):
    """A point on a side face: u across it (0 at its far edge, 1 at the near corner), v down it."""
    return lerp(lerp(top_a, top_b, u), lerp(bot_a, bot_b, u), v)


def quad(top_a, top_b, bot_a, bot_b, u0, u1, v0, v1):
    return [on_face(top_a, top_b, bot_a, bot_b, u, v) for u, v in ((u0, v0), (u1, v0), (u1, v1), (u0, v1))]


def draw(size, band=(0.13, 0.23), seam=1.6, panels=4, margin=0.04, light=1.0, flat=False):
    k = 8  # drawn large, then scaled down for smooth edges
    s = size * k / 100
    img = Image.new('L', (size * k, size * k), 0)
    d = ImageDraw.Draw(img)
    P = lambda pts: [(x * s, y * s) for x, y in pts]
    a = lambda o: int(round(255 * o * light))

    left = (LT, CT, LB, CB)
    right = (RT, CT, RB, CB)
    # Flat (the tab bar): every face solid, told apart by the seams alone, as a filled symbol is.
    faces = (1.0, 1.0, 1.0) if flat else (FACE_LEFT, FACE_RIGHT, FACE_TOP)
    d.polygon(P([LT, CT, CB, LB]), fill=a(faces[0]))
    d.polygon(P([RT, CT, CB, RB]), fill=a(faces[1]))
    d.polygon(P([LT, BT, RT, CT]), fill=a(faces[2]))
    # The band of the kiswa round both sides, in panels as its calligraphy is.
    d.polygon(P(quad(*left, 0, 1, *band)), fill=a(DETAIL))
    d.polygon(P(quad(*right, 0, 1, *band)), fill=a(DETAIL))
    if panels:
        inset = (band[1] - band[0]) * 0.28
        for face, shade in ((left, FACE_LEFT), (right, FACE_RIGHT)):
            for i in range(panels):
                u0, u1 = (i + 0.14) / panels, (i + 0.86) / panels
                d.polygon(P(quad(*face, u0, u1, band[0] + inset, band[1] - inset)), fill=a(shade * 0.55))
    # Hairline seams where the faces meet, so the edges read at any tint.
    w = max(1, int(round(seam * s)))
    d.line(P([CT, CB]), fill=0, width=w)
    d.line(P([LT, CT, RT]), fill=0, width=w)
    # Centred in its square with a little room round it, whatever the drawing's own bounds.
    box = img.getbbox()
    crop = img.crop(box)
    side = int(max(crop.size) / (1 - 2 * margin))
    square = Image.new('L', (side, side), 0)
    square.paste(crop, ((side - crop.size[0]) // 2, (side - crop.size[1]) // 2))
    # Mirrored: the lit face on the right.
    alpha = ImageOps.mirror(square.resize((size, size), Image.LANCZOS))
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    out.putalpha(alpha)
    return out


# One design everywhere: the tab bar's (the band whole and heavy, heavier seams, so it reads small).
TAB = dict(band=(0.12, 0.27), seam=2.6, panels=0, margin=0.02)
# In the tab bar, beside the filled symbols: solid like them (no shaded faces, which read grey beside
# white), its faces parted by seams, and as big as the house and the book.
TAB_ICON = dict(TAB, margin=0.06, seam=2.2, flat=True)

if __name__ == '__main__':
    # The tab bar, 28 points (and the Qibla screen's marker in React Native).
    for scale, name in ((1, 'kaaba-tab.png'), (2, 'kaaba-tab@2x.png'), (3, 'kaaba-tab@3x.png')):
        draw(28 * scale, **TAB_ICON).save(f'assets/{name}')
    # The native compass's marker on the rim (its own copy, in the module's resource bundle).
    for scale, suffix in ((1, ''), (2, '@2x'), (3, '@3x')):
        draw(40 * scale, **TAB).save(f'modules/qibla-compass/ios/Assets/kaaba{suffix}.png')
    print('kaaba: ok')
