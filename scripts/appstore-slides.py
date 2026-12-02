"""App Store slides from real screenshots: a serif headline (one word in gold italic), a plain line
under it, and the screen below in a rounded card that runs off the bottom. 1320x2868 (6.9").

    python -I scripts/appstore-slides.py <screenshots folder> <out folder>

Each screenshot is named for its slide below (01.png ... 09.png)."""
import os
import sys
from PIL import Image, ImageDraw, ImageFont

W, H = 1320, 2868
NAVY = (29, 29, 53)
EDGE = (52, 51, 82)
GOLD = (224, 177, 87)
INK = (244, 238, 226)
QUIET = (172, 168, 190)
F = 'C:/Windows/Fonts/'

# (file, headline parts, line under it, rows of the bottom to paint over with the page colour)
SLIDES = [
    ('01', [('Pray on ', 'b'), ('time.', 'i')], 'Every prayer, wherever you are', 0),
    ('02', [('Read the ', 'b'), ('mushaf.', 'i')], 'Pinch for larger text, tajweed in colour', 0),
    ('03', [('Listen as you ', 'b'), ('read.', 'i')], 'The recitation follows the page', 0),
    ('04', [('Understand every ', 'b'), ('ayah.', 'i')], 'The meaning under each line', 170),
    ('05', [('Find any ', 'b'), ('word.', 'i')], 'Search the Quran in Arabic or English', 0),
    ('06', [('An ayah every ', 'b'), ('day.', 'i')], 'Something to carry with you', 0),
    ('07', [('Build a daily ', 'b'), ('habit.', 'i')], 'Set a goal, tick it off, keep the streak', 0),
    ('08', [('Face the ', 'b'), ('Qibla.', 'i')], 'A compass that turns with you', 0),
    ('09', [('Plan the whole ', 'b'), ('month.', 'i')], 'Prayer times and Islamic dates', 0),
]

CARD_W = 1120
CARD_TOP = 700
RADIUS = 64
STATUS_BAR = 0.055  # of the screenshot's height: cut off, so the card starts under it


def font(style, size):
    return ImageFont.truetype(F + ('georgiab.ttf' if style == 'b' else 'georgiaz.ttf' if style == 'bi' else 'georgia.ttf'), size)


def slide(src, parts, sub, paint, out):
    img = Image.new('RGB', (W, H), NAVY)
    d = ImageDraw.Draw(img)

    # Headline: the words in ink, the last one in gold italic, centred as one line (shrunk to fit).
    size = 118
    while True:
        fonts = [font('b' if s == 'b' else 'bi', size) for _, s in parts]
        width = sum(d.textlength(t, font=f) for (t, _), f in zip(parts, fonts))
        if width <= W - 160 or size <= 70:
            break
        size -= 4
    x = (W - width) / 2
    for (t, s), f in zip(parts, fonts):
        d.text((x, 250), t, font=f, fill=INK if s == 'b' else GOLD)
        x += d.textlength(t, font=f)
    f = font('r', 54)
    d.text(((W - d.textlength(sub, font=f)) / 2, 440), sub, font=f, fill=QUIET)

    # The screen, under the status bar, scaled to the card's width and running off the bottom.
    shot = Image.open(src).convert('RGB')
    sw, sh = shot.size
    if paint:
        cut = int(sh * paint / 2000)
        bg = shot.getpixel((sw // 2, sh - cut - 4))
        ImageDraw.Draw(shot).rectangle((0, sh - cut, sw, sh), fill=bg)
    top = int(sh * STATUS_BAR)
    scale = CARD_W / sw
    need = int((H - CARD_TOP) / scale) + 1
    shot = shot.crop((0, top, sw, min(sh, top + need)))
    shot = shot.resize((CARD_W, int(shot.height * scale)), Image.LANCZOS)
    if shot.height < H - CARD_TOP:  # short screenshot: carry its last row down
        ext = Image.new('RGB', (CARD_W, H - CARD_TOP), shot.getpixel((CARD_W // 2, shot.height - 1)))
        ext.paste(shot, (0, 0))
        shot = ext

    cx = (W - CARD_W) // 2
    k = 4  # masks drawn large and brought down, for smooth corners
    ring = Image.new('L', ((CARD_W + 6) * k, (H - CARD_TOP + RADIUS) * k), 0)
    ImageDraw.Draw(ring).rounded_rectangle((0, 0, ring.width - 1, ring.height - 1), radius=(RADIUS + 3) * k, fill=255)
    ring = ring.resize((CARD_W + 6, H - CARD_TOP + RADIUS), Image.LANCZOS)
    img.paste(EDGE, (cx - 3, CARD_TOP - 3), ring)
    mask = Image.new('L', (CARD_W * k, (H - CARD_TOP + RADIUS) * k), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, mask.width - 1, mask.height - 1), radius=RADIUS * k, fill=255)
    mask = mask.resize((CARD_W, H - CARD_TOP + RADIUS), Image.LANCZOS).crop((0, 0, CARD_W, H - CARD_TOP))
    img.paste(shot.crop((0, 0, CARD_W, H - CARD_TOP)), (cx, CARD_TOP), mask)
    img.save(out)


if __name__ == '__main__':
    src_dir, out_dir = sys.argv[1], sys.argv[2]
    os.makedirs(out_dir, exist_ok=True)
    for name, parts, sub, paint in SLIDES:
        src = os.path.join(src_dir, f'{name}.png')
        if not os.path.exists(src):
            print('missing', src)
            continue
        out = os.path.join(out_dir, f'{name}.png')
        slide(src, parts, sub, paint, out)
        print(out)
