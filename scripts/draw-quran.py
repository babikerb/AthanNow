"""
Draws the Quran tab's glyph: an open mushaf resting on a rehal (the folding X-shaped stand), in one
colour whose parts differ only in opacity, as the Kaaba glyph (scripts/draw-kaaba.py) is, so the tab
bar tints it like its symbols.

  python scripts/draw-quran.py [preview.png]

Writes assets/quran-tab.png with @2x and @3x (28 pt).
"""
import math
import sys

from PIL import Image, ImageDraw

LIT, SHADE, DIM = 1.0, 0.72, 0.42


def curve(a, c, b, n=24):
    """A quadratic curve from a to b, pulled toward c."""
    return [((1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1]) for t in (i / n for i in range(n + 1))]


def draw(size, seam=2.2, lines=True, margin=0.03):
    k = 8
    s = size * k / 100
    img = Image.new('L', (size * k, size * k), 0)
    d = ImageDraw.Draw(img)
    P = lambda pts: [(x * s, y * s) for x, y in pts]
    a = lambda o: int(round(255 * o))
    w = max(1, int(round(seam * s)))

    # The rehal: two boards crossing under the book, the far one shaded, the near one lit, cut where
    # they cross, each ending in a curled foot on the ground.
    def board(x0, x1, top, bot, half):
        dx, dy = x1 - x0, bot - top
        L = math.hypot(dx, dy)
        nx, ny = -dy / L * half, dx / L * half
        return [(x0 + nx, top + ny), (x1 + nx, bot + ny), (x1 - nx, bot - ny), (x0 - nx, top - ny)]

    def foot(x, side, o):
        # A short curl: the board's end turning out along the ground.
        outer = curve((x - side * 3.5, 84), (x - side * 2, 99), (x + side * 15, 98), 20)
        inner = curve((x + side * 15, 92.5), (x + side * 4.5, 93), (x + side * 3.5, 84), 20)
        d.polygon(P(outer + inner), fill=a(o))

    far = board(26, 74, 44, 90, 4.6)
    near = board(74, 26, 44, 90, 4.6)
    d.polygon(P(far), fill=a(SHADE))
    foot(74, 1, SHADE)
    d.line(P([near[0], near[1]]), fill=0, width=w * 2)
    d.line(P([near[2], near[3]]), fill=0, width=w * 2)
    d.polygon(P(near), fill=a(LIT))
    foot(26, -1, LIT)

    # The open mushaf on it, tilted back: each page narrows toward its top (further away), its outer
    # edge curling up; under the pages, the thick block of paper, then the cover's edge.
    spine_top, spine_bot = (50, 16), (50, 58)
    left_top = curve((50, 16), (30, 6), (12, 12))
    right_top = curve((50, 16), (70, 6), (88, 12))
    left_bot = curve((2, 46), (26, 40), (50, 58))
    right_bot = curve((98, 46), (74, 40), (50, 58))
    left = left_top + left_bot
    right = right_top + right_bot
    # The page block and cover, under each page's bottom edge.
    block_l = left_bot + curve((50, 68), (26, 50), (2, 56))
    block_r = right_bot + curve((50, 68), (74, 50), (98, 56))
    d.polygon(P(block_l), fill=a(DIM))
    d.polygon(P(block_r), fill=a(DIM))
    # The cover's edge: a hairline under the paper.
    d.line(P(curve((2, 53), (26, 47), (50, 65))), fill=0, width=max(1, int(round(1.4 * s))))
    d.line(P(curve((98, 53), (74, 47), (50, 65))), fill=0, width=max(1, int(round(1.4 * s))))
    d.polygon(P(left), fill=a(SHADE))
    d.polygon(P(right), fill=a(LIT))
    # The spine: a clean gap between the pages.
    d.line(P([spine_top, (50, 68)]), fill=0, width=w)
    if lines:
        # Lines of text on each page, following the page's curl.
        for i in range(4):
            v = 0.22 + i * 0.17
            for outer, ctl, inner in (((10, 18), (28, 12), (46, 22)), ((90, 18), (72, 12), (54, 22))):
                # From the page's top curve down toward its bottom one, v of the way.
                o = (outer[0], outer[1] + v * 22)
                c = (ctl[0], ctl[1] + v * 26)
                n = (inner[0], inner[1] + v * 26)
                d.line(P(curve(o, c, n, 16)), fill=0, width=max(1, int(round(1.3 * s))))

    box = img.getbbox()
    crop = img.crop(box)
    side = int(max(crop.size) / (1 - 2 * margin))
    square = Image.new('L', (side, side), 0)
    square.paste(crop, ((side - crop.size[0]) // 2, (side - crop.size[1]) // 2))
    alpha = square.resize((size, size), Image.LANCZOS)
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    out.putalpha(alpha)
    return out


TAB = dict(seam=2.6, lines=False, margin=0.02)

if __name__ == '__main__':
    if len(sys.argv) > 1:
        draw(84, **TAB).save(sys.argv[1])
    else:
        for scale, suffix in ((1, ''), (2, '@2x'), (3, '@3x')):
            draw(28 * scale, **TAB).save(f'assets/quran-tab{suffix}.png')
        print('quran: ok')
