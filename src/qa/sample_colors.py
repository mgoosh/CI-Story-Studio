"""Sample pixel colors from reference renders (brand extraction helper)."""
import sys
from PIL import Image

POINTS = {
    "back": {
        "card_top_right": (700, 120), "card_mid": (420, 640), "card_bottom_left": (90, 1150), "card_top_left": (90, 120),
        "dark_band": (1000, 1600), "grad_line_x50": (50, 1131), "grad_line_x400": (400, 1131), "grad_line_x900": (900, 1131),
        "grad_line_x1200": (1200, 1131), "grad_line_x1540": (1540, 1131), "power_text": (120, 1310),
    },
    "front": {
        "hero_top_left": (30, 30), "hero_mid": (600, 300), "hero_bottom_left": (30, 520), "below_hero": (30, 600),
    },
}


def main(front, back):
    for label, path in (("front", front), ("back", back)):
        im = Image.open(path).convert("RGB")
        print(label, im.size)
        for name, (x, y) in POINTS[label].items():
            r, g, b = im.getpixel((x, y))
            print(f"  {name:18s} ({x},{y}) #{r:02X}{g:02X}{b:02X}")


main(sys.argv[1], sys.argv[2])
