"""Prop library: every prop is drawn procedurally. PROPS[key] = (draw_fn, w_px, h_px, footprint)
footprint = (fx, fy, fw, fh) in tiles relative to the sprite's top-left tile; the prop is placed so that its
sprite's top-left sits on a tile corner. Depth (y-sort) = bottom edge of the sprite.
"""
from .lib import (T, PAL, new, rect, px, ellipse, blob, soft_shadow, shade, rng_for, outline_rect, blend_rect, mix)
from PIL import ImageDraw


# ------------------------------------------------------------------ outdoor
def house(variant='pink'):
    def f():
        W, H = 96, 84
        im = new(W, H)
        wall = PAL['pink'] if variant == 'pink' else PAL['cream']
        wall_d = shade(wall, 0.92)
        roof, roof_d, roof_l = PAL['roof'], PAL['roof_d'], PAL['roof_l']
        if variant == 'cream':
            roof, roof_d, roof_l = (198, 128, 132), (166, 100, 110), (218, 158, 158)
        # roof (front-facing slab with tile rows)
        rect(im, 2, 6, 92, 32, roof)
        for y in range(10, 36, 6):
            rect(im, 2, y, 92, 1, roof_d)
            for x in range(4 + (y // 6 % 2) * 6, 92, 12):
                rect(im, x, y - 5, 1, 5, shade(roof, 0.95))
        rect(im, 2, 6, 92, 2, roof_l)
        rect(im, 0, 36, 96, 4, roof_d)
        rect(im, 72, 0, 10, 10, (170, 120, 110)); rect(im, 72, 0, 10, 2, (196, 148, 132))
        # wall with siding
        rect(im, 4, 40, 88, 40, wall)
        for y in range(44, 80, 5):
            rect(im, 4, y, 88, 1, wall_d)
        rect(im, 4, 40, 88, 2, shade(wall, 0.85))
        rect(im, 2, 78, 92, 6, PAL['stone']); rect(im, 2, 82, 92, 2, PAL['stone_d'])
        # windows
        for wx in (10, 68):
            outline_rect(im, wx - 2, 46, 22, 20, PAL['cream'], PAL['door_d'])
            rect(im, wx, 48, 18, 16, PAL['glass']); rect(im, wx + 8, 48, 2, 16, PAL['cream']); rect(im, wx, 55, 18, 2, PAL['cream'])
            rect(im, wx + 1, 49, 5, 3, PAL['glass_l']); rect(im, wx + 11, 49, 5, 3, PAL['glass_l'])
            rect(im, wx - 3, 66, 24, 5, PAL['wood_d']); rect(im, wx - 3, 66, 24, 1, PAL['wood'])
            for i, c in enumerate([PAL['red'], PAL['yellow'], (240, 160, 180), PAL['red'], PAL['yellow']]):
                rect(im, wx - 1 + i * 4, 63, 3, 3, c); px(im, wx + i * 4, 65, PAL['leaf'])
        # door
        rect(im, 38, 50, 20, 30, PAL['door_d']); rect(im, 40, 52, 16, 28, PAL['door'])
        rect(im, 43, 55, 10, 8, PAL['glass']); rect(im, 44, 56, 3, 2, PAL['glass_l'])
        rect(im, 52, 66, 2, 2, PAL['gold'])
        rect(im, 36, 80, 24, 4, PAL['path_l'])
        return im
    return f


def school():
    W, H = 256, 120
    im = new(W, H)
    rect(im, 0, 0, W, 14, (120, 136, 150)); rect(im, 0, 12, W, 4, (98, 112, 128))
    rect(im, 0, 0, W, 2, (150, 164, 176))
    rect(im, 4, 16, W - 8, 98, (240, 232, 214))
    for y in range(22, 112, 8):
        rect(im, 4, y, W - 8, 1, (228, 218, 198))
    rect(im, 4, 62, W - 8, 4, (214, 196, 170))
    for row, wy in enumerate((24, 72)):
        for wx in range(14, W - 20, 30):
            if 104 <= wx <= 138 and row == 1:
                continue
            outline_rect(im, wx, wy, 22, 26, (180, 196, 204), (120, 136, 150))
            rect(im, wx + 2, wy + 2, 18, 22, PAL['glass']); rect(im, wx + 10, wy + 2, 2, 22, (220, 228, 230))
            rect(im, wx + 3, wy + 3, 5, 6, PAL['glass_l'])
    # door
    rect(im, 108, 68, 40, 46, (120, 136, 150)); rect(im, 111, 71, 16, 43, PAL['glass_d']); rect(im, 129, 71, 16, 43, PAL['glass_d'])
    rect(im, 113, 73, 5, 14, PAL['glass_l']); rect(im, 131, 73, 5, 14, PAL['glass_l'])
    rect(im, 124, 92, 2, 6, PAL['gold']); rect(im, 130, 92, 2, 6, PAL['gold'])
    # plaque + clock
    outline_rect(im, 104, 40, 48, 18, PAL['cream'], (150, 128, 108))
    for i in range(5):
        rect(im, 110 + i * 8, 47, 5, 4, (150, 128, 108))
    ellipse(im, 120, 18, 16, 16, PAL['white']); ellipse(im, 121, 19, 14, 14, (250, 246, 236))
    rect(im, 127, 21, 2, 6, PAL['ink']); rect(im, 127, 26, 5, 2, PAL['ink'])
    rect(im, 0, 114, W, 6, PAL['stone']); rect(im, 0, 118, W, 2, PAL['stone_d'])
    return im


def tree(seed=0, scale_r=1.0):
    def f():
        W, H = 48, 64
        im = new(W, H)
        rng = rng_for('tree', seed)
        soft_shadow(im, 24, 58, 34, 10, 60)
        rect(im, 20, 40, 8, 18, PAL['trunk']); rect(im, 20, 40, 3, 18, PAL['trunk_d']); rect(im, 18, 55, 12, 3, PAL['trunk_d'])
        r = 19 * scale_r
        blob(im, 24, 26, r, PAL['leaf_dd'], rng)
        blob(im, 24, 24, r - 1.5, PAL['leaf_d'], rng)
        blob(im, 22, 21, r - 5, PAL['leaf'], rng)
        blob(im, 18, 15, r - 12, PAL['leaf_l'], rng)
        for _ in range(14):
            x, y = rng.randrange(10, 38), rng.randrange(10, 36)
            if im.getpixel((x, y))[3]:
                rect(im, x, y, 2, 1, PAL['leaf_l'] if y < 24 else PAL['leaf_d'])
        if seed % 3 == 0:
            for _ in range(4):
                x, y = rng.randrange(12, 36), rng.randrange(14, 34)
                if im.getpixel((x, y))[3]:
                    rect(im, x, y, 2, 2, (240, 170, 180))
        return im
    return f


def bush(seed=0, flowers=False):
    def f():
        im = new(16, 16)
        rng = rng_for('bush', seed)
        soft_shadow(im, 8, 14, 16, 5, 60)
        blob(im, 8, 9, 7, PAL['leaf_d'], rng, 0.1)
        blob(im, 7, 8, 5.5, PAL['leaf'], rng, 0.1)
        blob(im, 6, 6, 2.5, PAL['leaf_l'], rng, 0.1)
        if flowers:
            for (x, y) in ((4, 9), (10, 6), (11, 11)):
                rect(im, x, y, 2, 2, (244, 180, 192))
        return im
    return f


def fence_h():
    im = new(16, 16)
    for x in (1, 12):
        rect(im, x, 3, 3, 12, PAL['wood_d']); rect(im, x + 1, 3, 1, 11, PAL['wood_l'])
    rect(im, 0, 5, 16, 3, PAL['wood']); rect(im, 0, 5, 16, 1, PAL['wood_l'])
    rect(im, 0, 10, 16, 3, PAL['wood']); rect(im, 0, 12, 16, 1, PAL['wood_d'])
    return im


def fence_v():
    im = new(16, 16)
    rect(im, 6, 0, 4, 16, PAL['wood']); rect(im, 6, 0, 1, 16, PAL['wood_l']); rect(im, 9, 0, 1, 16, PAL['wood_d'])
    rect(im, 5, 2, 6, 3, PAL['wood_d']); rect(im, 5, 10, 6, 3, PAL['wood_d'])
    return im


def lamp():
    im = new(16, 40)
    soft_shadow(im, 8, 38, 12, 4, 60)
    rect(im, 7, 10, 3, 28, (70, 92, 78)); rect(im, 5, 34, 7, 4, (60, 80, 68))
    rect(im, 3, 2, 11, 10, (70, 92, 78)); rect(im, 5, 4, 7, 6, (252, 232, 160)); rect(im, 6, 5, 2, 2, (255, 248, 210))
    rect(im, 2, 1, 13, 2, (60, 80, 68))
    return im


def mailbox():
    im = new(16, 32)
    soft_shadow(im, 8, 30, 12, 4, 60)
    rect(im, 7, 14, 3, 16, PAL['wood_d'])
    rect(im, 1, 4, 14, 12, PAL['door_d']); rect(im, 2, 5, 12, 10, (214, 108, 124)); rect(im, 2, 5, 12, 2, (232, 140, 152))
    rect(im, 4, 9, 8, 2, PAL['door_d'])
    rect(im, 13, 0, 2, 8, PAL['ink_l']); rect(im, 13, 0, 3, 3, PAL['red'])
    return im


def bench():
    im = new(32, 22)
    soft_shadow(im, 16, 19, 30, 6, 50)
    rect(im, 2, 1, 28, 9, PAL['wood_dd']); rect(im, 3, 2, 26, 3, PAL['wood']); rect(im, 3, 6, 26, 3, PAL['wood'])
    rect(im, 3, 2, 26, 1, PAL['wood_l'])
    rect(im, 1, 10, 30, 6, PAL['wood_d']); rect(im, 2, 10, 28, 4, PAL['wood_l'])
    rect(im, 3, 16, 3, 5, PAL['wood_dd']); rect(im, 26, 16, 3, 5, PAL['wood_dd'])
    return im


def sign(arrow='right'):
    def f():
        im = new(16, 30)
        soft_shadow(im, 8, 28, 10, 4, 60)
        rect(im, 7, 12, 3, 16, PAL['wood_d'])
        outline_rect(im, 0, 2, 16, 12, PAL['wood_l'], PAL['wood_dd'])
        if arrow == 'right':
            rect(im, 3, 7, 8, 2, PAL['wood_dd']); rect(im, 10, 5, 2, 6, PAL['wood_dd']); rect(im, 12, 7, 1, 2, PAL['wood_dd'])
        else:
            rect(im, 4, 7, 9, 2, PAL['wood_dd']); rect(im, 4, 5, 2, 6, PAL['wood_dd']); rect(im, 3, 7, 1, 2, PAL['wood_dd'])
        return im
    return f


def rock():
    im = new(16, 16)
    soft_shadow(im, 8, 13, 14, 4, 50)
    ellipse(im, 2, 5, 12, 9, PAL['stone_d']); ellipse(im, 3, 5, 10, 7, PAL['stone']); rect(im, 5, 6, 3, 2, PAL['stone_l'])
    return im


def hoop():
    im = new(32, 56)
    soft_shadow(im, 16, 54, 16, 4, 60)
    rect(im, 15, 16, 3, 38, (120, 128, 136)); rect(im, 15, 16, 1, 38, (160, 168, 176))
    outline_rect(im, 3, 2, 26, 18, PAL['white'], (120, 128, 136)); outline_rect(im, 11, 8, 10, 8, PAL['white'], PAL['red'])
    rect(im, 10, 18, 12, 2, PAL['red'])
    for x in range(11, 22, 2):
        rect(im, x, 20, 1, 6, PAL['white'])
    return im


def planter(seed=0):
    def f():
        im = new(32, 28)
        rng = rng_for('planter', seed)
        soft_shadow(im, 16, 26, 30, 4, 50)
        outline_rect(im, 1, 14, 30, 12, PAL['brick_l'], PAL['stone_d'])
        rect(im, 2, 15, 28, 2, PAL['stone'])
        blob(im, 10, 11, 8, PAL['leaf_d'], rng, 0.1); blob(im, 22, 11, 8, PAL['leaf_d'], rng, 0.1)
        blob(im, 10, 10, 6, PAL['leaf'], rng, 0.1); blob(im, 22, 10, 6, PAL['leaf'], rng, 0.1)
        for (x, y) in ((6, 7), (14, 10), (20, 6), (25, 11)):
            rect(im, x, y, 2, 2, (244, 190, 120) if seed % 2 else (240, 172, 190))
        return im
    return f


# ------------------------------------------------------------------ indoor
def desk():
    im = new(32, 34)
    soft_shadow(im, 16, 31, 30, 5, 40)
    # desk top
    rect(im, 1, 2, 30, 14, PAL['wood_dd']); rect(im, 2, 3, 28, 11, PAL['wood_l']); rect(im, 2, 12, 28, 2, PAL['wood'])
    rect(im, 3, 16, 2, 6, PAL['wood_dd']); rect(im, 27, 16, 2, 6, PAL['wood_dd'])
    rect(im, 6, 5, 8, 6, PAL['white']); rect(im, 7, 6, 6, 1, PAL['ink_l']); rect(im, 7, 8, 5, 1, PAL['ink_l'])
    rect(im, 19, 5, 7, 5, (150, 180, 210)); rect(im, 19, 9, 7, 1, (120, 150, 190))
    # chair
    rect(im, 9, 20, 14, 4, PAL['wood_d']); rect(im, 9, 24, 14, 6, PAL['wood']); rect(im, 9, 24, 14, 1, PAL['wood_l'])
    rect(im, 10, 30, 2, 3, PAL['wood_dd']); rect(im, 20, 30, 2, 3, PAL['wood_dd'])
    return im


def cake_table():
    im = new(64, 40)
    soft_shadow(im, 32, 37, 62, 6, 45)
    rect(im, 0, 16, 64, 16, PAL['wood_dd']); rect(im, 1, 17, 62, 12, (206, 168, 128)); rect(im, 1, 17, 62, 2, PAL['wood_l'])
    rect(im, 2, 30, 60, 6, PAL['wood_d'])
    for x in range(4, 62, 8):
        rect(im, x, 30, 4, 4, (240, 220, 226))
    # cake
    ellipse(im, 18, 18, 28, 8, PAL['white'])
    rect(im, 20, 6, 24, 15, (250, 236, 224)); rect(im, 20, 12, 24, 9, (240, 176, 188)); rect(im, 20, 12, 24, 2, (250, 214, 220))
    ellipse(im, 20, 3, 24, 7, (252, 244, 236))
    for i, x in enumerate((24, 29, 34, 39)):
        rect(im, x, 0, 2, 6, [PAL['red'], PAL['blue'], PAL['yellow'], PAL['lilac']][i]); px(im, x, 0, (255, 230, 140))
    for x in (22, 27, 32, 37, 41):
        rect(im, x, 14, 2, 2, PAL['white'])
    # plates
    ellipse(im, 4, 20, 10, 5, PAL['white']); ellipse(im, 50, 20, 10, 5, PAL['white'])
    return im


def classmate_note():
    im = new(16, 16)
    rect(im, 3, 4, 10, 9, PAL['paper']); rect(im, 3, 4, 10, 1, PAL['pink']); rect(im, 5, 7, 6, 1, PAL['ink_l']); rect(im, 5, 9, 4, 1, PAL['ink_l'])
    return im


# ------------------------------------------------------------- memory objects (2026-11-06)
def open_book():
    """A library book left open on the table, with a folded note tucked in the gutter."""
    im = new(24, 16)
    soft_shadow(im, 12, 13, 22, 5, 40)
    # two open pages, slightly tilted down at the spine
    rect(im, 1, 4, 10, 9, PAL['paper']); rect(im, 13, 4, 10, 9, PAL['paper'])
    rect(im, 1, 4, 10, 1, PAL['cream_d']); rect(im, 13, 4, 10, 1, PAL['cream_d'])
    rect(im, 11, 4, 2, 9, PAL['cream_d'])
    for i in range(4):
        rect(im, 3, 7 + i * 2, 6 - (i % 2), 1, (206, 196, 182))
        rect(im, 15, 7 + i * 2, 5 + (i % 2), 1, (206, 196, 182))
    # note sticking out of the spine
    rect(im, 10, 1, 5, 5, PAL['pink_l']); px(im, 10, 1, PAL['paper']); rect(im, 11, 3, 3, 1, PAL['pink_d'])
    return im


def last_cookie():
    """One cookie in a paper napkin — the last one left in the tin."""
    im = new(14, 12)
    soft_shadow(im, 7, 10, 12, 3, 45)
    rect(im, 1, 4, 11, 6, PAL['paper']); rect(im, 1, 4, 11, 1, PAL['cream_d'])
    ellipse(im, 2, 0, 10, 9, (196, 140, 84)); ellipse(im, 3, 1, 8, 7, (216, 162, 102))
    px(im, 5, 3, (140, 92, 54)); px(im, 8, 5, (140, 92, 54)); px(im, 7, 2, (140, 92, 54))
    px(im, 9, 1, (216, 162, 102))  # the bitten corner
    return im


def finish_tape():
    """A checkered finish flag on a short pole, planted at the end of the last lap."""
    im = new(18, 30)
    soft_shadow(im, 9, 28, 12, 4, 55)
    rect(im, 6, 6, 2, 22, PAL['wood_d']); rect(im, 6, 6, 1, 22, PAL['wood'])
    for row in range(3):
        for col in range(3):
            c = PAL['white'] if (row + col) % 2 == 0 else PAL['ink']
            rect(im, 8 + col * 4, 2 + row * 4, 4, 4, c)
    rect(im, 8, 2, 12, 1, PAL['white'])
    rect(im, 5, 26, 4, 3, PAL['stone_d'])
    return im


def drink_cup():
    """A warm takeaway cup with a lid, pink sleeve and rising steam; readable at game size."""
    im = new(20, 28)
    soft_shadow(im, 10, 26, 16, 4, 45)
    # steam
    rect(im, 12, 0, 2, 4, PAL['white']); px(im, 14, 1, PAL['white']); px(im, 13, 3, PAL['cream'])
    # lid
    outline_rect(im, 3, 4, 14, 5, PAL['pink_d'], PAL['door_d'])
    rect(im, 5, 3, 10, 2, PAL['pink']); px(im, 4, 5, PAL['pink_l'])
    # straw
    rect(im, 15, 0, 2, 7, PAL['white']); rect(im, 16, 0, 1, 2, PAL['pink'])
    # cup body
    outline_rect(im, 5, 9, 10, 16, PAL['paper'], PAL['door_d'])
    rect(im, 6, 10, 1, 14, PAL['white'])
    rect(im, 5, 13, 10, 6, PAL['pink_l'])
    rect(im, 6, 15, 8, 1, PAL['pink_d']); rect(im, 7, 17, 5, 1, PAL['pink_d'])
    rect(im, 7, 23, 6, 1, PAL['cream_d'])
    return im


def letter_envelope():
    """A cream envelope with a pink seal; its flap can be visually lifted by the runtime."""
    im = new(28, 20)
    soft_shadow(im, 14, 18, 24, 5, 45)
    outline_rect(im, 0, 3, 28, 16, PAL['paper'], PAL['door_d'])
    for i in range(13):
        px(im, 2 + i, 5 + i, PAL['cream_d']); px(im, 25 - i, 5 + i, PAL['cream_d'])
    rect(im, 11, 9, 6, 6, PAL['pink_d']); rect(im, 12, 10, 4, 4, PAL['pink']); px(im, 13, 11, PAL['pink_l'])
    return im


def shelf(seed=0, tone='lib'):
    def f():
        rng = rng_for('shelf', seed, tone)
        W, H = 64, 48
        im = new(W, H)
        frame = (112, 128, 118) if tone == 'lib' else PAL['wood_d']
        frame_l = (138, 154, 142) if tone == 'lib' else PAL['wood']
        back = (78, 92, 88) if tone == 'lib' else PAL['wood_dd']
        rect(im, 0, 0, W, H, frame); rect(im, 0, 0, W, 2, frame_l)
        cols = [(204, 120, 120), (120, 150, 180), (220, 190, 120), (150, 180, 140), (190, 160, 200), (230, 214, 190), (170, 120, 100)]
        for row in range(3):
            y0 = 3 + row * 14
            rect(im, 3, y0, W - 6, 11, back)
            x = 4
            while x < W - 6:
                w = rng.choice((3, 3, 4, 5))
                h = rng.randrange(7, 11)
                if rng.random() < 0.08:
                    x += 4
                    continue
                c = rng.choice(cols)
                rect(im, x, y0 + 11 - h, w, h, c); rect(im, x, y0 + 11 - h, 1, h, shade(c, 1.12))
                if h > 8: rect(im, x, y0 + 13 - h, w, 1, shade(c, 0.85))
                x += w
            rect(im, 2, y0 + 11, W - 4, 2, frame_l)
        rect(im, 0, H - 4, W, 4, shade(frame, 0.85))
        return im
    return f


def long_table(laptop=False, seed=0):
    def f():
        rng = rng_for('lt', seed)
        W, H = 96, 40
        im = new(W, H)
        soft_shadow(im, 48, 36, 94, 8, 40)
        for cx in range(12, W - 8, 24):
            rect(im, cx - 5, 0, 10, 5, (150, 126, 96)); rect(im, cx - 5, 32, 10, 6, (150, 126, 96))
        rect(im, 0, 6, W, 24, (128, 100, 74)); rect(im, 1, 7, W - 2, 20, (186, 152, 112)); rect(im, 1, 7, W - 2, 2, (206, 176, 136))
        rect(im, 1, 27, W - 2, 3, (150, 118, 86))
        # books & papers
        for _ in range(3):
            x = rng.randrange(6, W - 20)
            rect(im, x, 12, 10, 7, PAL['paper']); rect(im, x + 5, 12, 1, 7, PAL['cream_d'])
        # lamp
        rect(im, 70, 8, 10, 3, (80, 110, 90)); rect(im, 74, 11, 2, 8, (80, 110, 90)); rect(im, 71, 18, 8, 3, (70, 96, 80))
        rect(im, 71, 8, 8, 2, (252, 230, 160))
        if laptop:
            rect(im, 30, 9, 22, 12, (70, 76, 86)); rect(im, 32, 10, 18, 9, (150, 196, 214)); rect(im, 33, 11, 6, 3, (200, 230, 236))
            rect(im, 28, 21, 26, 4, (96, 104, 116))
            # torn photo pieces
            for i, (x, y) in enumerate(((10, 14), (16, 18), (58, 15))):
                rect(im, x, y, 6, 5, (240, 220, 200)); rect(im, x + 1, y + 1, 4, 3, [(200, 160, 170), (170, 190, 210), (220, 200, 150)][i])
        return im
    return f


def librarian_desk():
    im = new(48, 36)
    soft_shadow(im, 24, 33, 46, 6, 40)
    rect(im, 0, 8, 48, 24, (110, 86, 64)); rect(im, 1, 9, 46, 8, (176, 142, 104)); rect(im, 1, 17, 46, 13, (150, 118, 86))
    for x in range(4, 46, 11):
        rect(im, x, 19, 8, 9, (136, 106, 78))
    rect(im, 6, 2, 10, 8, (220, 210, 190)); rect(im, 8, 0, 6, 3, (200, 186, 160))
    rect(im, 28, 4, 12, 6, PAL['paper']); rect(im, 30, 6, 8, 1, PAL['ink_l'])
    rect(im, 40, 2, 4, 7, (90, 130, 100)); ellipse(im, 38, 0, 8, 5, (110, 160, 110))
    return im


def plant(seed=0):
    def f():
        rng = rng_for('plant', seed)
        im = new(16, 30)
        soft_shadow(im, 8, 28, 14, 4, 50)
        rect(im, 3, 18, 10, 10, (196, 128, 104)); rect(im, 2, 18, 12, 3, (214, 150, 120)); rect(im, 4, 26, 8, 2, (170, 108, 88))
        for _ in range(9):
            x, y = rng.randrange(3, 13), rng.randrange(3, 17)
            ellipse(im, x - 2, y - 2, 5, 6, rng.choice([PAL['leaf'], PAL['leaf_d'], PAL['leaf_l']]))
        return im
    return f


def bed():
    im = new(32, 50)
    soft_shadow(im, 16, 47, 32, 6, 40)
    rect(im, 0, 0, 32, 48, PAL['wood_d']); rect(im, 1, 1, 30, 6, PAL['wood'])
    rect(im, 2, 6, 28, 40, PAL['white'])
    rect(im, 4, 8, 11, 7, (250, 244, 236)); rect(im, 17, 8, 11, 7, (250, 244, 236))
    rect(im, 2, 18, 28, 28, (238, 180, 190)); rect(im, 2, 18, 28, 3, (248, 206, 212))
    for y in range(24, 44, 6):
        for x in range(5, 30, 6):
            px(im, x, y, (250, 226, 230))
    return im


def sofa():
    im = new(48, 32)
    soft_shadow(im, 24, 29, 46, 6, 40)
    rect(im, 0, 4, 48, 24, (150, 170, 150)); rect(im, 2, 0, 44, 12, (170, 190, 166)); rect(im, 2, 0, 44, 2, (190, 206, 184))
    rect(im, 4, 12, 19, 12, (184, 202, 178)); rect(im, 25, 12, 19, 12, (184, 202, 178))
    rect(im, 0, 8, 5, 18, (136, 156, 136)); rect(im, 43, 8, 5, 18, (136, 156, 136))
    rect(im, 8, 6, 10, 8, (240, 200, 206)); rect(im, 30, 6, 10, 8, PAL['cream'])
    return im


def round_table(item='box'):
    def f():
        im = new(32, 32)
        soft_shadow(im, 16, 29, 30, 6, 45)
        rect(im, 14, 16, 4, 12, PAL['wood_dd']); rect(im, 9, 26, 14, 3, PAL['wood_dd'])
        ellipse(im, 1, 6, 30, 14, PAL['wood_d']); ellipse(im, 2, 6, 28, 12, PAL['wood_l'])
        if item == 'box':
            rect(im, 8, 0, 16, 13, (196, 120, 128)); rect(im, 8, 0, 16, 4, (220, 150, 156)); rect(im, 15, 0, 2, 13, PAL['gold'])
            rect(im, 12, 0, 8, 2, PAL['gold'])
        elif item == 'letter':
            rect(im, 8, 6, 16, 10, PAL['paper']); rect(im, 8, 6, 16, 1, PAL['cream_d'])
            for i in range(8):
                px(im, 8 + i, 7 + i // 2, PAL['cream_d']); px(im, 23 - i, 7 + i // 2, PAL['cream_d'])
            rect(im, 14, 10, 4, 3, PAL['red'])
            rect(im, 3, 4, 4, 7, PAL['white']); px(im, 4, 3, (255, 220, 120))
        elif item == 'album':
            rect(im, 6, 3, 20, 12, (150, 110, 96)); rect(im, 7, 4, 8, 10, PAL['paper']); rect(im, 17, 4, 8, 10, PAL['paper'])
            rect(im, 8, 6, 6, 4, (170, 200, 220)); rect(im, 18, 6, 6, 4, (230, 180, 190))
        return im
    return f


def bookcase_home():
    return shelf(7, 'home')()


def kitchen():
    im = new(64, 40)
    rect(im, 0, 4, 64, 34, (226, 214, 196)); rect(im, 0, 4, 64, 8, (244, 236, 222)); rect(im, 0, 4, 64, 1, PAL['white'])
    for x in range(2, 62, 16):
        outline_rect(im, x, 15, 14, 20, (236, 226, 210), (196, 180, 160)); rect(im, x + 6, 22, 2, 4, (180, 160, 140))
    rect(im, 6, 6, 16, 5, (90, 90, 96)); ellipse(im, 7, 6, 6, 4, (60, 60, 66)); ellipse(im, 15, 6, 6, 4, (60, 60, 66))
    rect(im, 40, 0, 14, 10, (200, 216, 224)); rect(im, 46, 0, 2, 4, (160, 170, 180))
    rect(im, 28, 5, 8, 6, (250, 244, 236)); rect(im, 30, 3, 3, 3, (240, 196, 120))
    return im


def floor_lamp():
    im = new(16, 40)
    soft_shadow(im, 8, 38, 12, 4, 50)
    rect(im, 7, 10, 2, 28, (140, 120, 100)); rect(im, 4, 36, 8, 2, (140, 120, 100))
    rect(im, 2, 2, 12, 10, (250, 226, 180)); rect(im, 3, 2, 10, 2, (255, 244, 214)); rect(im, 2, 11, 12, 1, (220, 190, 140))
    return im


def cake_big():
    im = new(64, 72)
    soft_shadow(im, 32, 68, 62, 8, 45)
    rect(im, 2, 46, 60, 22, (236, 226, 206)); rect(im, 2, 46, 60, 4, PAL['white']); rect(im, 4, 64, 56, 4, (214, 198, 170))
    for x in range(4, 60, 7):
        rect(im, x, 50, 4, 6, (244, 214, 222))
    ellipse(im, 6, 38, 52, 14, (240, 232, 224))
    rect(im, 10, 22, 44, 22, (250, 240, 232)); rect(im, 10, 30, 44, 14, (242, 190, 200)); rect(im, 10, 30, 44, 2, (252, 222, 228))
    rect(im, 18, 6, 28, 18, (252, 244, 238)); rect(im, 18, 14, 28, 10, (240, 196, 206))
    ellipse(im, 18, 2, 28, 8, (255, 250, 244))
    for x in (22, 30, 38):
        rect(im, x, 0, 2, 5, PAL['gold']); px(im, x, 0, (255, 230, 150))
    for x in range(12, 52, 6):
        rect(im, x, 32, 3, 3, PAL['white'])
    for (x, y, c) in ((14, 24, PAL['red']), (48, 26, PAL['red']), (24, 12, (200, 140, 200)), (40, 12, PAL['red'])):
        rect(im, x, y, 3, 3, c)
    return im


def wheel_stand():
    im = new(48, 72)
    soft_shadow(im, 24, 69, 40, 6, 45)
    rect(im, 22, 40, 4, 28, PAL['gold_d']); rect(im, 14, 64, 20, 4, PAL['gold_d'])
    d = ImageDraw.Draw(im)
    cols = [(240, 214, 222), (236, 222, 180), (210, 222, 200), (220, 206, 232), (244, 200, 210), (236, 228, 210)]
    d.ellipse([2, 2, 45, 45], fill=PAL['gold_d'] + (255,))
    d.ellipse([4, 4, 43, 43], fill=PAL['gold'] + (255,))
    for i, c in enumerate(cols):
        d.pieslice([7, 7, 40, 40], i * 60, i * 60 + 60, fill=c + (255,))
    d.ellipse([19, 19, 28, 28], fill=PAL['white'] + (255,))
    rect(im, 22, 22, 4, 3, PAL['red'])
    for a in range(12):
        import math
        x = 24 + math.cos(a * math.pi / 6) * 19.5; y = 24 + math.sin(a * math.pi / 6) * 19.5
        px(im, int(x), int(y), PAL['white'])
    rect(im, 21, 0, 6, 6, PAL['red']); rect(im, 22, 6, 4, 2, PAL['red'])
    return im


def pillar():
    im = new(16, 64)
    soft_shadow(im, 8, 62, 16, 4, 40)
    rect(im, 1, 0, 14, 6, PAL['gold']); rect(im, 3, 6, 10, 52, PAL['white']); rect(im, 4, 6, 2, 52, (236, 230, 220)); rect(im, 10, 6, 2, 52, (240, 236, 226))
    rect(im, 1, 56, 14, 6, PAL['gold']); rect(im, 1, 56, 14, 1, (236, 206, 140))
    for y in (16, 30, 44):
        rect(im, 3, y, 10, 2, (246, 220, 226))
        rect(im, 6, y - 2, 4, 2, PAL['leaf_l'])
    return im


def vase(seed=0):
    def f():
        rng = rng_for('vase', seed)
        im = new(16, 32)
        soft_shadow(im, 8, 30, 14, 4, 45)
        rect(im, 4, 18, 8, 11, PAL['white']); rect(im, 3, 20, 10, 7, (244, 240, 232)); rect(im, 5, 18, 6, 1, PAL['gold'])
        for _ in range(7):
            x, y = rng.randrange(2, 13), rng.randrange(3, 16)
            rect(im, x, y + 2, 1, 4, PAL['leaf_d'])
            ellipse(im, x - 1, y - 1, 4, 4, rng.choice([(244, 186, 198), PAL['white'], (250, 214, 160), (230, 160, 180)]))
        return im
    return f


def gift_box(c=0):
    def f():
        im = new(16, 18)
        soft_shadow(im, 8, 16, 14, 4, 45)
        col = [(240, 180, 190), (190, 210, 230), (236, 214, 160)][c % 3]
        rect(im, 2, 6, 12, 10, col); rect(im, 1, 4, 14, 4, shade(col, 1.1)); rect(im, 7, 4, 2, 12, PAL['white'])
        rect(im, 4, 1, 3, 3, PAL['white']); rect(im, 9, 1, 3, 3, PAL['white'])
        return im
    return f


def balloon(c=0):
    def f():
        im = new(16, 40)
        col = [(240, 170, 186), (196, 214, 236), (246, 222, 160)][c % 3]
        ellipse(im, 2, 0, 12, 14, col); rect(im, 4, 3, 2, 3, PAL['white'])
        for y in range(14, 38):
            px(im, 8 + (1 if (y // 4) % 2 else 0), y, (200, 190, 180))
        return im
    return f


def window_light():
    im = new(48, 48, (255, 236, 180, 0))
    return im


def podium():
    im = new(32, 30)
    soft_shadow(im, 16, 27, 30, 5, 40)
    rect(im, 2, 6, 28, 20, PAL['wood_d']); rect(im, 3, 7, 26, 4, PAL['wood_l']); rect(im, 3, 11, 26, 13, PAL['wood'])
    rect(im, 12, 14, 8, 6, PAL['wood_d'])
    rect(im, 6, 1, 8, 6, PAL['paper'])
    return im


def cat():
    im = new(16, 16)
    soft_shadow(im, 8, 14, 12, 3, 50)
    rect(im, 3, 7, 10, 6, (244, 236, 226)); rect(im, 2, 4, 6, 6, (244, 236, 226)); px(im, 2, 3, (244, 236, 226)); px(im, 7, 3, (244, 236, 226))
    px(im, 4, 6, PAL['ink']); px(im, 6, 6, PAL['ink']); rect(im, 12, 5, 2, 5, (244, 236, 226))
    rect(im, 3, 12, 2, 2, (220, 210, 200)); rect(im, 10, 12, 2, 2, (220, 210, 200))
    rect(im, 3, 3, 2, 1, (240, 150, 160))
    return outline_soft(im)


def outline_soft(im):
    from .chars import outline
    return outline(im, (110, 96, 96, 255))


# key -> (draw, footprint (fx, fy, fw, fh) in tiles relative to sprite top-left tile)
PROPS = {
    'house_pink': (house('pink'), (0, 1, 6, 4)),
    'house_cream': (house('cream'), (0, 1, 6, 4)),
    'school': (school, (0, 0, 16, 7)),
    'tree_a': (tree(0), (1, 3, 1, 1)), 'tree_b': (tree(1, 0.9), (1, 3, 1, 1)), 'tree_c': (tree(3, 1.05), (1, 3, 1, 1)),
    'bush': (bush(0), (0, 0, 1, 1)), 'bush_f': (bush(1, True), (0, 0, 1, 1)),
    'fence_h': (fence_h, (0, 0, 1, 1)), 'fence_v': (fence_v, (0, 0, 1, 1)),
    'lamp': (lamp, (0, 1, 1, 1)), 'mailbox': (mailbox, (0, 1, 1, 1)), 'bench': (bench, (0, 0, 2, 1)),
    'sign_r': (sign('right'), (0, 1, 1, 1)), 'sign_l': (sign('left'), (0, 1, 1, 1)), 'rock': (rock, (0, 0, 1, 1)),
    'hoop': (hoop, (0, 2, 2, 1)), 'planter': (planter(0), (0, 1, 2, 1)), 'planter_b': (planter(1), (0, 1, 2, 1)),
    'desk': (desk, (0, 0, 2, 2)), 'cake_table': (cake_table, (0, 1, 4, 2)), 'podium': (podium, (0, 0, 2, 2)),
    'shelf': (shelf(0), (0, 1, 4, 2)), 'shelf_b': (shelf(1), (0, 1, 4, 2)), 'shelf_c': (shelf(2), (0, 1, 4, 2)),
    'long_table': (long_table(False, 0), (0, 0, 6, 2)), 'long_table_b': (long_table(False, 1), (0, 0, 6, 2)),
    'laptop_table': (long_table(True, 2), (0, 0, 6, 2)),
    'librarian_desk': (librarian_desk, (0, 0, 3, 2)),
    'plant': (plant(0), (0, 1, 1, 1)), 'plant_b': (plant(1), (0, 1, 1, 1)),
    'bed': (bed, (0, 0, 2, 3)), 'sofa': (sofa, (0, 0, 3, 2)), 'bookcase_home': (bookcase_home, (0, 1, 4, 2)),
    'keepsake_table': (round_table('box'), (0, 0, 2, 2)), 'letter_table': (round_table('letter'), (0, 0, 2, 2)),
    'album_table': (round_table('album'), (0, 0, 2, 2)), 'kitchen': (kitchen, (0, 0, 4, 2)),
    'floor_lamp': (floor_lamp, (0, 1, 1, 1)),
    'cake_big': (cake_big, (0, 2, 4, 3)), 'wheel_stand': (wheel_stand, (0, 2, 3, 2)), 'pillar': (pillar, (0, 3, 1, 1)),
    'vase': (vase(0), (0, 1, 1, 1)), 'vase_b': (vase(1), (0, 1, 1, 1)),
    'gift_a': (gift_box(0), (0, 0, 1, 1)), 'gift_b': (gift_box(1), (0, 0, 1, 1)), 'gift_c': (gift_box(2), (0, 0, 1, 1)),
    'balloon_a': (balloon(0), (0, 9, 0, 0)), 'balloon_b': (balloon(1), (0, 9, 0, 0)), 'balloon_c': (balloon(2), (0, 9, 0, 0)),
    'cat': (cat, (0, 0, 1, 1)), 'note': (classmate_note, (0, 0, 0, 0)),
    # memory objects for the free short (library cookie / track finish)
    'open_book': (open_book, (0, 0, 1, 1)), 'last_cookie': (last_cookie, (0, 0, 1, 1)), 'finish_tape': (finish_tape, (0, 0, 1, 1)),
    # answer-to-game visual actions: the named cup and the neutral keepsake envelope
    'drink_cup': (drink_cup, (0, 0, 1, 1)), 'letter_envelope': (letter_envelope, (0, 0, 1, 1)),
}


def sprite_tiles(img):
    return (img.width + T - 1) // T, (img.height + T - 1) // T
