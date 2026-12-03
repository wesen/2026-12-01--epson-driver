"""Make a 4x6 chart of 18 large color patches for the densitometer. Nothing is printed.

.venv/bin/python -I SCRIPT OUTPUT.png
"""
import sys
from PIL import Image, ImageCms, ImageDraw, ImageFont
W, H, TOP, GAP, COLS, ROWS = 1356, 2076, 108, 12, 3, 6     # 360 dpi: 4x6 inch paper minus the 3 mm border
PATCHES = [
    ('red', 255, 0, 0), ('green', 0, 255, 0), ('blue', 0, 0, 255),
    ('cyan', 0, 255, 255), ('magenta', 255, 0, 255), ('yellow', 255, 255, 0),
    ('soft red', 200, 90, 90), ('soft green', 90, 160, 90), ('soft blue', 90, 110, 190),
    ('light skin', 235, 200, 175), ('dark skin', 130, 85, 65), ('sky', 130, 175, 220),
    ('leaf', 75, 110, 50), ('orange', 230, 130, 40), ('purple', 110, 60, 130),
    ('black', 0, 0, 0), ('middle gray', 128, 128, 128), ('light gray', 208, 208, 208),
]
font = lambda n: ImageFont.load_default(n)
im = Image.new('RGB', (W, H), 'white'); d = ImageDraw.Draw(im)
d.text((8, 10), 'ET-8550 color chart v1', fill=0, font=font(40))
d.text((8, 60), 'Sheet: ______________________   Reading: ________', fill=0, font=font(34))
pw, ph = (W - GAP * (COLS - 1)) // COLS, (H - TOP - GAP * (ROWS - 1)) // ROWS
for i, (name, r, g, b) in enumerate(PATCHES):
    row, col = divmod(i, COLS); x, y = col * (pw + GAP), TOP + row * (ph + GAP)
    d.rectangle([x, y, x + pw - 1, y + ph - 1], fill=(r, g, b))
    d.text((x + 10, y + 6), f'{"ABC"[col]}{row + 1}  {name}  {r} {g} {b}', fill='white' if 30 * r + 59 * g + 11 * b < 12800 else 'black', font=font(26))
im.save(sys.argv[1], dpi=(360, 360), icc_profile=ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes())
print('patch', round(pw / 360 * 25.4, 1), 'x', round(ph / 360 * 25.4, 1), 'mm')
