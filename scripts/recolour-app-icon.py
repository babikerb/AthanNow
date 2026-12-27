"""
The App Store icon (the crescent and star) in the app's colours: the same drawing, its points eased a
little, in moonlight violet (design/tokens.json dark accent #C9C0F7) on ink indigo, flat, for iOS to
add its own glass. Reads the shape from the tinted icon (white on black), so run it once on the
original; writes the light, dark and tinted variants.

  python scripts/recolour-app-icon.py
"""
from PIL import Image, ImageFilter

MARK = (201, 192, 247)
BG_LIGHT, BG_DARK = (26, 21, 48), (11, 10, 16)
K = 4

shape = Image.open('assets/icon-tinted.png').convert('L')
S = shape.size[0]
big = shape.resize((S * K, S * K), Image.LANCZOS)
# Ease the points: blur, then cut back at the middle, which rounds corners and keeps the edges.
big = big.filter(ImageFilter.GaussianBlur(5 * K)).point(lambda v: 0 if v < 110 else 255 if v > 146 else int((v - 110) * 255 / 36))
mask = big.resize((S, S), Image.LANCZOS)

def paint(bg, mark):
    out = Image.new('RGB', (S, S), bg)
    out.paste(Image.new('RGB', (S, S), mark), (0, 0), mask)
    return out

paint(BG_LIGHT, MARK).save('assets/icon.png')
paint(BG_DARK, MARK).save('assets/icon-dark.png')
paint((0, 0, 0), (255, 255, 255)).save('assets/icon-tinted.png')
print('icon: ok')
