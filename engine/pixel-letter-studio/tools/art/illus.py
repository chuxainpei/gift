"""Original album illustrations (pixel, 160x120) + soft-cartoon ending layers (smooth 2D, 960x600, supersampled).
All drawn procedurally from the story's character looks; nothing traced from the reference video.
"""
import math
from PIL import Image, ImageDraw, ImageFilter
from .lib import new, rect, px, ellipse, blob, shade, mix, rng_for, PAL, soft_shadow
from . import chars
from .props import PROPS

IW, IH = 160, 120


def grad(img, top, bottom, y0=0, y1=None):
    y1 = y1 or img.height
    for y in range(y0, y1):
        t = (y - y0) / max(1, (y1 - y0 - 1))
        # banded (pixel-art) gradient
        t = round(t * 6) / 6
        rect(img, 0, y, img.width, 1, mix(top, bottom, t))


def put(img, sprite, x, y):
    img.alpha_composite(sprite, (int(x), int(y)))


def frame_border(img):
    rect(img, 0, 0, img.width, 2, (255, 250, 240)); rect(img, 0, img.height - 2, img.width, 2, (255, 250, 240))
    return img


def ill_bridge(A, B, rng):
    im = new(IW, IH)
    grad(im, (250, 214, 196), (206, 230, 236), 0, 60)
    for (x, w, c) in ((6, 30, PAL['pink']), (40, 26, PAL['cream']), (118, 34, PAL['pink'])):
        rect(im, x, 34, w, 18, c); rect(im, x - 2, 28, w + 4, 7, PAL['roof']); rect(im, x + w // 2 - 3, 42, 6, 10, PAL['door'])
    rect(im, 0, 50, IW, 24, PAL['grass']); dither = [(x, y) for x in range(0, IW, 7) for y in range(52, 72, 6)]
    for (x, y) in dither:
        px(im, x + rng.randrange(3), y, PAL['grass_d'])
    rect(im, 0, 74, IW, 46, PAL['water'])
    for i in range(12):
        rect(im, rng.randrange(IW - 10), 78 + rng.randrange(40), rng.randrange(6, 14), 1, PAL['water_l'])
    # bridge
    rect(im, 30, 66, 100, 16, PAL['wood']); rect(im, 30, 66, 100, 2, PAL['wood_l'])
    for x in range(30, 130, 5):
        rect(im, x, 68, 1, 14, PAL['wood_d'])
    for x in range(30, 131, 20):
        rect(im, x, 56, 3, 26, PAL['wood_dd'])
    rect(im, 30, 58, 102, 3, PAL['wood_d'])
    put(im, chars.big(A, 'right', 2), 62, 26); put(im, chars.big(B, 'left', 2), 84, 26)
    rect(im, 30, 58, 102, 3, PAL['wood_d'])
    # wind + petals
    for i in range(6):
        x, y = rng.randrange(IW), rng.randrange(8, 50)
        rect(im, x, y, 2, 1, (244, 190, 200)); px(im, x + 1, y + 1, (250, 214, 220))
    for (x, y) in ((10, 14), (100, 8), (124, 20)):
        rect(im, x, y, 14, 1, (255, 255, 255)); rect(im, x + 4, y + 2, 10, 1, (255, 255, 255))
    return im


def ill_track(A, B, rng):
    """The last lap: two figures walking side by side on the outer lane, finish line ahead (2026-11-06)."""
    im = new(IW, IH)
    grad(im, (246, 206, 190), (250, 234, 210), 0, 46)
    ellipse(im, 116, 12, 18, 18, (255, 236, 196))
    for x in range(-6, IW, 26):
        t = PROPS['tree_b'][0]()
        put(im, t.resize((t.width * 2, t.height * 2), Image.NEAREST), x, 14)
    rect(im, 0, 44, IW, 12, PAL['grass'])
    for x in range(2, IW, 9):
        rect(im, x, 48 + (x % 3), 3, 1, PAL['grass_d'])
    rect(im, 0, 56, IW, 64, (198, 108, 92))
    for i in range(4):
        rect(im, 0, 62 + i * 12, IW, 1, (246, 238, 226))
    for _ in range(140):
        px(im, rng.randrange(IW), rng.randrange(57, 118), rng.choice([(186, 100, 86), (212, 124, 104)]))
    # checkered finish line on the right
    for i in range(0, 12, 4):
        for j in range(5):
            c = (250, 246, 238) if (i // 4 + j) % 2 == 0 else (68, 58, 62)
            rect(im, 126 + i, 56 + j * 12, 4, 12, c)
    put(im, chars.big(A, 'right', 2), 26, 62); put(im, chars.big(B, 'right', 2), 50, 62)
    return im


def ill_bench(A, B, rng):
    im = new(IW, IH)
    grad(im, (246, 196, 168), (250, 230, 200), 0, 64)
    ellipse(im, 110, 20, 22, 22, (255, 236, 196))
    rect(im, 0, 60, IW, 60, PAL['brick'])
    for y in range(64, IH, 8):
        rect(im, 0, y, IW, 1, PAL['brick_d'])
    rect(im, 0, 76, 50, 44, PAL['court']); rect(im, 46, 76, 2, 44, PAL['line']); rect(im, 0, 96, 46, 2, PAL['line'])
    t = PROPS['tree_a'][0]()
    put(im, t.resize((t.width * 2, t.height * 2), Image.NEAREST), 100, -6)
    put(im, chars.big(A, 'down', 2), 58, 48); put(im, chars.big(B, 'down', 2), 82, 48)
    b = PROPS['bench'][0]()
    put(im, b.resize((b.width * 2, b.height * 2), Image.NEAREST), 56, 72)
    # ball
    ellipse(im, 26, 104, 10, 10, (214, 120, 70)); rect(im, 30, 104, 1, 10, (150, 80, 50))
    for (x, y) in ((76, 40), (80, 36)):
        rect(im, x, y, 3, 3, (240, 140, 160))
    return im


def ill_cake(A, B, rng, crowd):
    im = new(IW, IH)
    rect(im, 0, 0, IW, 50, (214, 222, 206)); rect(im, 0, 44, IW, 6, (176, 150, 120))
    rect(im, 30, 6, 100, 32, (150, 116, 84)); rect(im, 33, 9, 94, 26, (78, 108, 92))
    for i in range(5):
        rect(im, 44 + i * 16, 18, 8, 2, (240, 236, 220))
    rect(im, 0, 50, IW, 70, (222, 196, 154))
    for y in range(57, IH, 8):
        rect(im, 0, y, IW, 1, (204, 176, 134))
    ct = PROPS['cake_table'][0]()
    put(im, ct.resize((ct.width * 2, ct.height * 2), Image.NEAREST), 16, 36)
    for i, look in enumerate(crowd[:4]):
        put(im, chars.big(look, 'down', 2), [2, 132, 12, 120][i], [62, 60, 86, 84][i])
    put(im, chars.big(A, 'up', 2), 56, 82); put(im, chars.big(B, 'up', 2), 80, 84)
    for _ in range(40):
        x, y = rng.randrange(IW), rng.randrange(IH - 20)
        rect(im, x, y, 2, 2, rng.choice([(244, 180, 190), (250, 220, 140), (180, 210, 236), (200, 230, 190)]))
    return im


def ill_library(A, B, rng):
    im = new(IW, IH)
    rect(im, 0, 0, IW, IH, (88, 100, 98))
    rect(im, 54, 6, 52, 50, (66, 78, 76)); grad_box(im, 58, 10, 44, 42, (40, 52, 88), (80, 96, 134))
    ellipse(im, 84, 16, 12, 12, (252, 244, 210)); ellipse(im, 87, 15, 10, 10, (64, 78, 116))
    for _ in range(8):
        px(im, 60 + rng.randrange(40), 12 + rng.randrange(36), (236, 236, 210))
    rect(im, 79, 10, 2, 42, (66, 78, 76)); rect(im, 58, 30, 44, 2, (66, 78, 76))
    sh = PROPS['shelf'][0]()
    put(im, sh, -12, 8); put(im, sh, 120, 8)
    glow = new(IW, IH)
    ImageDraw.Draw(glow).ellipse([30, 50, 130, 120], fill=(255, 220, 150, 50))
    im.alpha_composite(glow)
    put(im, chars.big(A, 'right', 2), 44, 50); put(im, chars.big(B, 'left', 2), 92, 50)
    rect(im, 20, 84, 120, 10, (128, 100, 74)); rect(im, 20, 80, 120, 6, (186, 152, 112))
    rect(im, 66, 74, 28, 9, PAL['paper']); rect(im, 79, 74, 2, 9, PAL['cream_d'])
    rect(im, 84, 77, 3, 3, PAL['red']); px(im, 85, 76, PAL['red'])
    rect(im, 110, 68, 4, 13, (80, 110, 90)); rect(im, 104, 64, 14, 5, (80, 110, 90)); rect(im, 105, 64, 12, 2, (252, 230, 160))
    rect(im, 20, 94, 120, 26, (98, 112, 106))
    return im


def grad_box(im, x, y, w, h, top, bottom):
    for yy in range(h):
        t = round(yy / max(1, h - 1) * 5) / 5
        rect(im, x, y + yy, w, 1, mix(top, bottom, t))


def ill_umbrella(A, B, rng):
    im = new(IW, IH)
    grad(im, (182, 196, 220), (238, 214, 206), 0, 70)
    for (x, w, h) in ((0, 30, 40), (34, 24, 30), (112, 48, 44)):
        rect(im, x, 70 - h, w, h, (150, 160, 184))
        for wy in range(70 - h + 6, 66, 9):
            for wx in range(x + 4, x + w - 4, 8):
                rect(im, wx, wy, 4, 4, (250, 226, 160) if rng.random() < 0.5 else (176, 186, 206))
    rect(im, 0, 70, IW, 50, (150, 156, 170))
    for i in range(7):
        x, y, w = rng.randrange(IW - 30), rng.randrange(78, 114), rng.randrange(16, 34)
        rect(im, x, y, w, 3, (186, 200, 220)); rect(im, x + 3, y + 1, w // 3, 1, (226, 236, 246))
    put(im, chars.big(A, 'down', 2, 1), 62, 52); put(im, chars.big(B, 'down', 2, 2), 82, 52)
    d = ImageDraw.Draw(im)
    d.pieslice([50, 28, 118, 74], 180, 360, fill=(236, 150, 166, 255))
    for i in range(4):
        d.line([84, 30, 52 + i * 22, 50], fill=(212, 120, 140, 255))
    rect(im, 83, 50, 2, 26, (110, 90, 90))
    for _ in range(30):
        x, y = rng.randrange(IW), rng.randrange(0, 70)
        rect(im, x, y, 1, 3, (220, 230, 246))
    return im


def ill_breakfast(A, B, rng):
    im = new(IW, IH)
    rect(im, 0, 0, IW, 70, (246, 228, 206))
    rect(im, 98, 8, 46, 40, (200, 160, 140)); grad_box(im, 101, 11, 40, 34, (250, 214, 170), (206, 230, 236))
    ellipse(im, 118, 22, 14, 14, (255, 240, 200)); rect(im, 120, 11, 2, 34, (200, 160, 140))
    k = PROPS['kitchen'][0]()
    put(im, k.resize((k.width * 2, k.height * 2), Image.NEAREST), -20, 38)
    rect(im, 0, 110, IW, 10, (226, 194, 152))
    put(im, chars.big({**A, 'apron': '#f4c8d0'}, 'right', 2), 92, 54); put(im, chars.big({**B, 'apron': '#cfe0c8'}, 'left', 2), 116, 56)
    rect(im, 88, 96, 60, 14, (196, 150, 104)); rect(im, 88, 94, 60, 4, (220, 180, 132))
    ellipse(im, 96, 88, 16, 7, PAL['white']); ellipse(im, 100, 89, 8, 4, (250, 214, 110))
    rect(im, 124, 86, 12, 8, (230, 180, 120)); rect(im, 124, 86, 12, 2, (210, 150, 96))
    for i in range(3):
        for j in range(4):
            px(im, 102 + i * 3 + (j % 2), 80 - j * 3, (255, 255, 255))
    return im


def album_images(A, B, crowd):
    rng = rng_for('album')
    fns = [lambda: ill_bridge(A, B, rng), lambda: ill_bench(A, B, rng), lambda: ill_cake(A, B, rng, crowd),
           lambda: ill_library(A, B, rng), lambda: ill_umbrella(A, B, rng), lambda: ill_breakfast(A, B, rng)]
    return [f() for f in fns]


THEME_FNS = {'bridge': ill_bridge, 'bench': ill_bench, 'cake': ill_cake, 'library': ill_library, 'umbrella': ill_umbrella, 'breakfast': ill_breakfast, 'track': ill_track}


def locked_card():
    im = new(IW, IH, (236, 226, 208, 255))
    for y in range(0, IH, 8):
        for x in range((y // 8 % 2) * 8, IW, 16):
            rect(im, x, y, 8, 8, (242, 234, 218))
    rect(im, 66, 46, 28, 22, (206, 186, 160)); rect(im, 70, 36, 20, 14, (206, 186, 160)); rect(im, 74, 40, 12, 10, (242, 234, 218))
    rect(im, 78, 52, 4, 8, (170, 146, 120))
    return im


# ----------------------------------------------------------------- soft cartoon ending (non-pixel)
S = 2  # supersample


def _c(h):
    return chars.hexc(h) if isinstance(h, str) else h


def toon_char(look, pose='stand', hold=None, w=460, h=420):
    """Soft, rounded cartoon figure (smooth shapes, anti-aliased) - deliberately not pixel art."""
    L = {**chars.DEFAULT_LOOK, **look}
    W, H = w * S, h * S
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    skin, hair, top, bottom = _c(L['skin']), _c(L['hair']), _c(L['top']), _c(L['bottom'])
    k = S
    cx = 160 * k
    # shadow
    d.ellipse([cx - 90 * k, H - 30 * k, cx + 90 * k, H - 4 * k], fill=(80, 60, 50, 50))
    # legs
    d.rounded_rectangle([cx - 46 * k, 300 * k, cx - 10 * k, H - 22 * k], 16 * k, fill=shade(bottom, 0.85) if not L['skirt'] else skin)
    d.rounded_rectangle([cx + 10 * k, 300 * k, cx + 46 * k, H - 22 * k], 16 * k, fill=shade(bottom, 0.85) if not L['skirt'] else skin)
    d.ellipse([cx - 56 * k, H - 44 * k, cx - 6 * k, H - 16 * k], fill=_c(L['shoes']))
    d.ellipse([cx + 6 * k, H - 44 * k, cx + 56 * k, H - 16 * k], fill=_c(L['shoes']))
    # long hair behind
    if L['hairStyle'] in ('long', 'bob'):
        d.rounded_rectangle([cx - 104 * k, 70 * k, cx + 104 * k, (250 if L['hairStyle'] == 'long' else 190) * k], 60 * k, fill=shade(hair, 0.9))
    # body
    d.rounded_rectangle([cx - 76 * k, 196 * k, cx + 76 * k, 330 * k], 50 * k, fill=top)
    if L['skirt']:
        d.polygon([(cx - 80 * k, 290 * k), (cx + 80 * k, 290 * k), (cx + 100 * k, 350 * k), (cx - 100 * k, 350 * k)], fill=bottom)
    if L.get('apron'):
        d.rounded_rectangle([cx - 50 * k, 220 * k, cx + 50 * k, 336 * k], 26 * k, fill=_c(L['apron']))
        d.rounded_rectangle([cx - 30 * k, 262 * k, cx + 30 * k, 290 * k], 8 * k, fill=shade(_c(L['apron']), 0.93))
    # arms
    if pose == 'hold':
        d.rounded_rectangle([cx - 96 * k, 214 * k, cx - 56 * k, 300 * k], 20 * k, fill=shade(top, 0.92))
        d.rounded_rectangle([cx + 56 * k, 214 * k, cx + 120 * k, 254 * k], 20 * k, fill=shade(top, 0.92))
        d.ellipse([cx + 104 * k, 220 * k, cx + 140 * k, 252 * k], fill=skin)
    elif pose == 'wave':
        d.rounded_rectangle([cx - 96 * k, 214 * k, cx - 56 * k, 300 * k], 20 * k, fill=shade(top, 0.92))
    else:
        d.rounded_rectangle([cx - 98 * k, 214 * k, cx - 58 * k, 304 * k], 20 * k, fill=shade(top, 0.92))
        d.rounded_rectangle([cx + 58 * k, 214 * k, cx + 98 * k, 304 * k], 20 * k, fill=shade(top, 0.92))
        d.ellipse([cx - 98 * k, 286 * k, cx - 60 * k, 320 * k], fill=skin); d.ellipse([cx + 60 * k, 286 * k, cx + 98 * k, 320 * k], fill=skin)
    # head
    d.ellipse([cx - 96 * k, 30 * k, cx + 96 * k, 214 * k], fill=skin)
    # hair cap
    d.chord([cx - 102 * k, 20 * k, cx + 102 * k, 190 * k], 180, 360, fill=hair)
    if L['hairStyle'] == 'short':
        for i in range(5):
            x = cx - 80 * k + i * 40 * k
            d.ellipse([x - 26 * k, 70 * k, x + 26 * k, 118 * k], fill=hair)
        d.ellipse([cx - 20 * k, 4 * k, cx + 30 * k, 50 * k], fill=hair)
    elif L['hairStyle'] == 'bun':
        d.ellipse([cx - 36 * k, 0, cx + 36 * k, 60 * k], fill=hair)
    else:
        d.pieslice([cx - 100 * k, 40 * k, cx + 10 * k, 150 * k], 180, 330, fill=hair)
        d.pieslice([cx - 20 * k, 40 * k, cx + 100 * k, 150 * k], 210, 360, fill=hair)
    # face
    ey = 132 * k
    for ex in (cx - 38 * k, cx + 38 * k):
        d.ellipse([ex - 9 * k, ey - 12 * k, ex + 9 * k, ey + 12 * k], fill=(70, 54, 58))
        d.ellipse([ex - 4 * k, ey - 8 * k, ex + 2 * k, ey - 2 * k], fill=(255, 255, 255))
    for ex in (cx - 60 * k, cx + 60 * k):
        d.ellipse([ex - 18 * k, 152 * k, ex + 18 * k, 170 * k], fill=mix(skin, (246, 160, 160), 0.6))
    d.arc([cx - 16 * k, 150 * k, cx + 16 * k, 176 * k], 20, 160, fill=(150, 90, 90), width=4 * k)
    if L.get('glasses'):
        for ex in (cx - 38 * k, cx + 38 * k):
            d.ellipse([ex - 22 * k, ey - 22 * k, ex + 22 * k, ey + 22 * k], outline=(90, 80, 80), width=4 * k)
    if L.get('bow'):
        acc = _c(L['accent'])
        d.polygon([(cx + 60 * k, 50 * k), (cx + 104 * k, 26 * k), (cx + 100 * k, 80 * k)], fill=acc)
        d.polygon([(cx + 60 * k, 50 * k), (cx + 30 * k, 18 * k), (cx + 34 * k, 76 * k)], fill=acc)
        d.ellipse([cx + 50 * k, 40 * k, cx + 72 * k, 62 * k], fill=shade(acc, 0.85))
    if pose == 'wave':
        d.rounded_rectangle([cx + 76 * k, 150 * k, cx + 116 * k, 250 * k], 20 * k, fill=shade(top, 0.92))
        d.ellipse([cx + 76 * k, 118 * k, cx + 118 * k, 160 * k], fill=skin)
    if hold == 'pan':
        d.rounded_rectangle([cx + 130 * k, 228 * k, cx + 220 * k, 242 * k], 6 * k, fill=(90, 80, 80))
        d.ellipse([cx + 190 * k, 200 * k, cx + 290 * k, 250 * k], fill=(70, 66, 70))
        d.ellipse([cx + 214 * k, 210 * k, cx + 266 * k, 238 * k], fill=(255, 255, 255))
        d.ellipse([cx + 232 * k, 216 * k, cx + 250 * k, 232 * k], fill=(250, 200, 80))
    if hold == 'plate':
        d.ellipse([cx + 90 * k, 214 * k, cx + 200 * k, 250 * k], fill=(255, 255, 255))
        d.rounded_rectangle([cx + 114 * k, 196 * k, cx + 176 * k, 236 * k], 12 * k, fill=(232, 180, 120))
        d.rounded_rectangle([cx + 120 * k, 202 * k, cx + 170 * k, 230 * k], 10 * k, fill=(248, 220, 170))
    out = im.resize((w, h), Image.LANCZOS)
    return out


def toon_bg(kind, w=960, h=600):
    W, H = w * S, h * S
    k = S
    im = Image.new('RGBA', (W, H), (255, 255, 255, 255))
    d = ImageDraw.Draw(im)
    if kind == 'kitchen':
        for y in range(H):
            t = y / H
            d.line([0, y, W, y], fill=mix((255, 236, 214), (250, 222, 196), t))
        d.rounded_rectangle([560 * k, 70 * k, 860 * k, 300 * k], 30 * k, fill=(255, 250, 240))
        for y in range(80 * k, 290 * k):
            t = (y - 80 * k) / (210 * k)
            d.line([574 * k, y, 846 * k, y], fill=mix((255, 214, 170), (196, 226, 240), t))
        d.ellipse([660 * k, 150 * k, 760 * k, 250 * k], fill=(255, 242, 206))
        d.rectangle([706 * k, 80 * k, 714 * k, 290 * k], fill=(255, 250, 240)); d.rectangle([574 * k, 180 * k, 846 * k, 188 * k], fill=(255, 250, 240))
        d.rounded_rectangle([0, 380 * k, W, H], 0, fill=(232, 196, 156))
        d.rounded_rectangle([40 * k, 330 * k, 520 * k, 470 * k], 24 * k, fill=(250, 244, 232))
        d.rounded_rectangle([40 * k, 330 * k, 520 * k, 356 * k], 12 * k, fill=(236, 220, 196))
        for i in range(4):
            d.rounded_rectangle([(64 + i * 114) * k, 372 * k, (162 + i * 114) * k, 452 * k], 14 * k, fill=(244, 232, 214))
        for (x, c) in ((120, (160, 196, 150)), (240, (244, 186, 196)), (380, (250, 214, 150))):
            d.rounded_rectangle([x * k, 230 * k, (x + 50) * k, 330 * k], 16 * k, fill=c)
        d.line([300 * k, 0, 300 * k, 90 * k], fill=(180, 150, 130), width=3 * k)
        d.pieslice([250 * k, 70 * k, 350 * k, 150 * k], 180, 360, fill=(250, 226, 170))
        for (x, y) in ((900, 120), (60, 120)):
            d.ellipse([(x - 40) * k, (y - 40) * k, (x + 40) * k, (y + 40) * k], fill=(186, 214, 170))
            d.rounded_rectangle([(x - 26) * k, (y + 20) * k, (x + 26) * k, (y + 70) * k], 10 * k, fill=(214, 150, 120))
        d.rounded_rectangle([560 * k, 470 * k, 940 * k, 520 * k], 18 * k, fill=(210, 166, 120))
    elif kind == 'rain':
        for y in range(H):
            t = y / H
            d.line([0, y, W, y], fill=mix((196, 206, 232), (248, 222, 214), t))
        for (x, w_, h_) in ((0, 200, 300), (210, 150, 230), (720, 240, 330)):
            d.rounded_rectangle([x * k, (420 - h_) * k, (x + w_) * k, 440 * k], 20 * k, fill=(176, 184, 210))
            for wy in range(420 - h_ + 30, 410, 60):
                for wx in range(x + 24, x + w_ - 40, 56):
                    d.rounded_rectangle([wx * k, wy * k, (wx + 30) * k, (wy + 34) * k], 8 * k, fill=(255, 230, 170) if (wx + wy) % 3 else (206, 214, 236))
        d.rectangle([0, 430 * k, W, H], fill=(170, 176, 196))
        for (x, y, w_) in ((60, 480, 180), (420, 530, 240), (700, 470, 160)):
            d.ellipse([x * k, y * k, (x + w_) * k, (y + 30) * k], fill=(206, 214, 236))
        d.rounded_rectangle([600 * k, 200 * k, 612 * k, 440 * k], 6 * k, fill=(120, 120, 140))
        d.ellipse([580 * k, 180 * k, 632 * k, 226 * k], fill=(255, 236, 190))
        d.ellipse([720 * k, 60 * k, 940 * k, 120 * k], fill=(255, 250, 250, 255))
    else:  # dusk balcony
        for y in range(H):
            t = y / H
            d.line([0, y, W, y], fill=mix((120, 120, 180), (250, 186, 170), min(1, t * 1.3)))
        d.ellipse([700 * k, 70 * k, 790 * k, 160 * k], fill=(255, 244, 214))
        r = rng_for('stars')
        for _ in range(40):
            x, y = r.randrange(W), r.randrange(0, 260 * k)
            d.ellipse([x, y, x + 5 * k, y + 5 * k], fill=(255, 250, 230))
        for (x, w_, h_) in ((0, 140, 140), (150, 110, 100), (300, 160, 170), (500, 120, 120), (640, 180, 150), (840, 120, 110)):
            d.rectangle([x * k, (430 - h_) * k, (x + w_) * k, 430 * k], fill=(150, 130, 170))
            for wy in range(430 - h_ + 20, 420, 34):
                for wx in range(x + 14, x + w_ - 20, 30):
                    if r.random() < 0.6:
                        d.rectangle([wx * k, wy * k, (wx + 12) * k, (wy + 14) * k], fill=(255, 220, 160))
        d.rectangle([0, 430 * k, W, H], fill=(214, 176, 150))
        d.rectangle([0, 420 * k, W, 436 * k], fill=(240, 220, 200))
        for x in range(0, 960, 48):
            d.rounded_rectangle([x * k, 330 * k, (x + 10) * k, 430 * k], 4 * k, fill=(240, 220, 200))
        d.rectangle([0, 326 * k, W, 340 * k], fill=(240, 220, 200))
        for i in range(24):
            x = i * 42 + 10
            y = 40 + int(18 * math.sin(i / 3))
            d.ellipse([x * k, y * k, (x + 14) * k, (y + 14) * k], fill=(255, 226, 150))
    return im.resize((w, h), Image.LANCZOS)


def toon_umbrella(w=520, h=360):
    W, H = w * S, h * S
    k = S
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.pieslice([30 * k, 10 * k, 490 * k, 330 * k], 180, 360, fill=(240, 160, 176))
    for i in range(1, 6):
        d.line([260 * k, 12 * k, (30 + i * 76) * k, 170 * k], fill=(220, 130, 150), width=4 * k)
    d.rectangle([256 * k, 160 * k, 264 * k, 350 * k], fill=(120, 96, 96))
    return im.resize((w, h), Image.LANCZOS)


def ending_layers(A, B):
    """Returns dict name -> RGBA image for the cartoon interlude."""
    return {
        'bg_kitchen': toon_bg('kitchen'), 'bg_rain': toon_bg('rain'), 'bg_dusk': toon_bg('dusk'),
        'a_plate': toon_char({**A, 'apron': '#f6cdd4'}, 'hold', 'plate'), 'b_pan': toon_char({**B, 'apron': '#d3e4cc'}, 'hold', 'pan'),
        'a_stand': toon_char(A, 'stand'), 'b_wave': toon_char(B, 'wave'), 'umbrella': toon_umbrella(),
    }


def item_icon(kind):
    im = new(16, 16)
    if kind == 'note':
        rect(im, 2, 3, 12, 10, PAL['paper']); rect(im, 2, 3, 12, 1, PAL['pink']); rect(im, 4, 6, 8, 1, PAL['ink_l']); rect(im, 4, 9, 6, 1, PAL['ink_l'])
        rect(im, 11, 10, 2, 2, PAL['red'])
    elif kind == 'card':
        rect(im, 2, 2, 12, 12, (230, 214, 180)); rect(im, 2, 2, 12, 3, (180, 140, 100)); rect(im, 4, 7, 8, 1, PAL['ink_l']); rect(im, 4, 10, 5, 1, PAL['ink_l'])
    elif kind == 'wish':
        rect(im, 5, 1, 6, 14, (240, 190, 200)); rect(im, 6, 3, 4, 1, PAL['white']); rect(im, 6, 6, 4, 1, PAL['white']); rect(im, 7, 0, 2, 2, PAL['gold'])
    elif kind == 'key':
        ellipse(im, 2, 2, 7, 7, PAL['gold']); rect(im, 4, 4, 3, 3, (0, 0, 0, 0)); rect(im, 8, 5, 6, 2, PAL['gold']); rect(im, 11, 7, 2, 3, PAL['gold'])
    else:  # photo
        rect(im, 2, 3, 12, 10, PAL['white']); rect(im, 3, 4, 10, 7, (170, 200, 220)); rect(im, 3, 9, 10, 2, PAL['grass'])
    from .chars import outline
    return outline(im, (120, 100, 100, 255))
