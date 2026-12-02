"""The App Store title slide: the icon, the name, what the app is, and the promise. 1320x2868 (6.9")."""
import sys
from PIL import Image, ImageDraw, ImageFont

W, H = 1320, 2868
NAVY = (29, 29, 53)
GOLD = (224, 177, 87)
INK = (244, 238, 226)
QUIET = (172, 168, 190)
F = 'C:/Windows/Fonts/'

out = sys.argv[1] if len(sys.argv) > 1 else 'builds/appstore/00-title.png'
img = Image.new('RGB', (W, H), NAVY)
d = ImageDraw.Draw(img)


def font(name, size):
    return ImageFont.truetype(F + name, size)


def centred(y, text, f, fill):
    w = d.textlength(text, font=f)
    d.text(((W - w) / 2, y), text, font=f, fill=fill)


# The icon, as the home screen shows it (rounded square), with a thin lighter edge so it reads on
# the same navy it's drawn on.
S = 400
icon = Image.open('assets/icon.png').convert('RGB').resize((S, S), Image.LANCZOS)
mask = Image.new('L', (S * 4, S * 4), 0)
ImageDraw.Draw(mask).rounded_rectangle((0, 0, S * 4 - 1, S * 4 - 1), radius=int(S * 4 * 0.225), fill=255)
mask = mask.resize((S, S), Image.LANCZOS)
x, y = (W - S) // 2, 600
ring = Image.new('L', (S * 4 + 24, S * 4 + 24), 0)
ImageDraw.Draw(ring).rounded_rectangle((0, 0, S * 4 + 23, S * 4 + 23), radius=int((S * 4 + 24) * 0.225), fill=255)
ring = ring.resize((S + 6, S + 6), Image.LANCZOS)
img.paste((52, 51, 82), (x - 3, y - 3), ring)
img.paste(icon, (x, y), mask)

centred(1090, 'MyDeen', font('georgiab.ttf', 150), INK)
centred(1280, 'Prayer times, the Quran', font('georgia.ttf', 64), QUIET)
centred(1360, 'and the Qibla, in one place.', font('georgia.ttf', 64), QUIET)

# What's inside: plain lines, evenly spaced.
lines = [
    'Prayer times for where you are',
    'The mushaf, with tajweed in colour',
    'Recitation that follows the page',
    'Translation under every ayah',
    'Search, goals and a Qibla compass',
]
f = font('georgia.ttf', 54)
for i, line in enumerate(lines):
    centred(1640 + i * 116, line, f, INK)

centred(2330, 'Free. No ads. No accounts.', font('georgiai.ttf', 66), GOLD)

img.save(out)
print(out)
