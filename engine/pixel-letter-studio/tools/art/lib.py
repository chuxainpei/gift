"""Tiny pixel-art drawing kit on top of PIL (all art in this project is procedural and original).

Coordinates are pixels; rect() takes (x, y, w, h). Colours are RGB or RGBA tuples.
"""
from __future__ import annotations
import random
from PIL import Image, ImageDraw

T = 16  # tile size in px

# ---- palette (soft, low-contrast; sage grass, cream paper, pink-brown roofs) ----
PAL = {
    'grass': (146, 191, 112), 'grass_d': (128, 175, 98), 'grass_l': (166, 206, 128), 'grass_dd': (112, 158, 88),
    'path': (229, 210, 160), 'path_d': (212, 190, 138), 'path_l': (240, 226, 186), 'path_e': (196, 174, 124),
    'water': (118, 180, 205), 'water_d': (98, 160, 190), 'water_l': (170, 214, 230),
    'wood': (196, 150, 104), 'wood_d': (156, 110, 76), 'wood_l': (220, 180, 132), 'wood_dd': (122, 84, 60),
    'cream': (247, 236, 212), 'cream_d': (230, 214, 184), 'paper': (252, 246, 232),
    'pink': (240, 196, 200), 'pink_d': (222, 168, 176), 'pink_l': (250, 218, 220),
    'roof': (206, 118, 128), 'roof_d': (172, 92, 106), 'roof_l': (226, 150, 156),
    'door': (160, 88, 104), 'door_d': (128, 66, 82),
    'glass': (156, 204, 220), 'glass_l': (206, 232, 238), 'glass_d': (120, 170, 190),
    'leaf': (104, 162, 92), 'leaf_d': (80, 136, 76), 'leaf_l': (136, 186, 112), 'leaf_dd': (64, 112, 66),
    'trunk': (138, 96, 66), 'trunk_d': (108, 74, 52),
    'stone': (196, 190, 176), 'stone_d': (166, 160, 148), 'stone_l': (220, 214, 202),
    'brick': (214, 206, 188), 'brick_d': (196, 188, 170), 'brick_l': (228, 222, 206),
    'court': (182, 104, 84), 'court_d': (162, 88, 72), 'line': (240, 232, 220),
    'ink': (78, 62, 66), 'ink_l': (120, 100, 104),
    'red': (214, 96, 104), 'yellow': (244, 206, 112), 'blue': (128, 170, 214), 'lilac': (196, 172, 214),
    'white': (252, 250, 244), 'gold': (214, 176, 96), 'gold_d': (176, 136, 70),
    'shadow': (40, 60, 40, 46),
}


def rgba(c, a=255):
    return c if len(c) == 4 else (c[0], c[1], c[2], a)


def mix(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def shade(c, f):
    """f<1 darker, f>1 lighter (towards white)."""
    if f <= 1:
        return tuple(max(0, int(v * f)) for v in c[:3])
    return mix(c[:3], (255, 255, 255), f - 1)


def new(w, h, bg=(0, 0, 0, 0)):
    return Image.new('RGBA', (w, h), bg)


def rect(img, x, y, w, h, col):
    if w <= 0 or h <= 0:
        return
    d = ImageDraw.Draw(img)
    d.rectangle([x, y, x + w - 1, y + h - 1], fill=rgba(col))


def blend_rect(img, x, y, w, h, col):
    """Alpha-composited rectangle (for soft shadows / glows)."""
    over = new(img.width, img.height)
    rect(over, x, y, w, h, col)
    img.alpha_composite(over)


def px(img, x, y, col):
    if 0 <= x < img.width and 0 <= y < img.height:
        img.putpixel((x, y), rgba(col))


def hline(img, x, y, w, col):
    rect(img, x, y, w, 1, col)


def vline(img, x, y, h, col):
    rect(img, x, y, 1, h, col)


def outline_rect(img, x, y, w, h, fill, edge):
    rect(img, x, y, w, h, edge)
    rect(img, x + 1, y + 1, w - 2, h - 2, fill)


def ellipse(img, x, y, w, h, col):
    d = ImageDraw.Draw(img)
    d.ellipse([x, y, x + w - 1, y + h - 1], fill=rgba(col))


def soft_shadow(img, cx, cy, w, h, alpha=48):
    over = new(img.width, img.height)
    ImageDraw.Draw(over).ellipse([cx - w // 2, cy - h // 2, cx + w // 2 - 1, cy + h // 2 - 1], fill=(46, 64, 44, alpha))
    img.alpha_composite(over)


def blob(img, cx, cy, r, col, rng, rough=0.18):
    """Pixel-y round blob (tree canopies, bushes)."""
    for y in range(int(cy - r - 1), int(cy + r + 2)):
        for x in range(int(cx - r - 1), int(cx + r + 2)):
            dx, dy = x - cx + 0.5, (y - cy + 0.5) * 1.05
            rr = r * (1 + rng.uniform(-rough, rough) * 0.5)
            if dx * dx + dy * dy <= rr * rr:
                px(img, x, y, col)


def dither_noise(img, x, y, w, h, cols, density, rng):
    for _ in range(int(w * h * density)):
        px(img, x + rng.randrange(w), y + rng.randrange(h), rng.choice(cols))


def scale(img, k):
    return img.resize((img.width * k, img.height * k), Image.NEAREST)


def rng_for(*parts):
    return random.Random('|'.join(str(p) for p in parts))
