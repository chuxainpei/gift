"""Scene layout kit. A layout = ground codes + props (with footprints) + anchors + spawns + exit zones.
Stories reference layouts by id and place their interactables on named anchors, so a new story can reuse
or re-arrange content without touching engine code.

Ground codes: g grass, p path, w water(solid), b bridge, f flowerbed(solid), B brick plaza, c court,
W classroom floor, L library floor, H home floor, C celebration checker, X wall(solid), V void(solid)
"""
from .lib import T, PAL, new, rect, px, ellipse, shade, rng_for, blend_rect, mix
from .props import PROPS
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import os

SOLID_GROUND = set('wfXV')


class Layout:
    def __init__(self, lid, w, h, fill, wall=None):
        self.id, self.w, self.h = lid, w, h
        self.ground = [[fill] * w for _ in range(h)]
        self.props, self.anchors, self.spawns, self.exits, self.decor, self.clear = [], {}, {}, {}, [], []
        self.wall = wall or {}
        self.mood = 'day'

    def g(self, x, y, w, h, code):
        for yy in range(y, y + h):
            for xx in range(x, x + w):
                if 0 <= xx < self.w and 0 <= yy < self.h:
                    self.ground[yy][xx] = code

    def prop(self, key, fx, fy, solid=True):
        self.props.append({'key': key, 'fx': fx, 'fy': fy, 'solid': solid})

    def anchor(self, name, tx, ty):
        self.anchors[name] = [tx, ty]

    def spawn(self, name, tx, ty, facing):
        self.spawns[name] = [tx, ty, facing]

    def exit(self, name, x, y, w, h, arrow):
        self.exits[name] = {'rect': [x, y, w, h], 'arrow': arrow}


# =================================================================== layouts
def town():
    L = Layout('town', 40, 26, 'g')
    L.g(35, 0, 4, 26, 'w')
    L.g(0, 13, 35, 3, 'p'); L.g(35, 13, 4, 3, 'b'); L.g(39, 13, 1, 3, 'p')
    L.g(16, 0, 3, 26, 'p')
    L.g(4, 6, 2, 7, 'p'); L.g(23, 6, 2, 7, 'p'); L.g(28, 23, 2, 1, 'p'); L.g(19, 24, 11, 2, 'p')
    L.g(3, 19, 10, 4, 'f')
    L.prop('house_pink', 2, 2); L.prop('house_cream', 21, 2); L.prop('house_pink', 26, 19)
    for x in list(range(0, 4)) + list(range(6, 12)):
        L.prop('fence_h', x, 7)
    for x in list(range(19, 23)) + list(range(25, 31)):
        L.prop('fence_h', x, 7)
    for x in range(2, 14):
        L.prop('fence_h', x, 18); L.prop('fence_h', x, 23)
    for y in range(19, 23):
        L.prop('fence_v', 2, y); L.prop('fence_v', 13, y)
    for (x, y, k) in ((12, 3, 'tree_a'), (14, 5, 'tree_b'), (32, 4, 'tree_c'), (30, 10, 'tree_a'), (1, 10, 'tree_b'),
                      (11, 10, 'tree_c'), (14, 21, 'tree_a'), (22, 21, 'tree_b'), (33, 19, 'tree_c'), (33, 24, 'tree_a'),
                      (1, 17, 'tree_c'), (8, 25, 'tree_b'), (21, 10, 'tree_c')):
        L.prop(k, x, y)
    for (x, y, k) in ((0, 6, 'bush_f'), (8, 5, 'bush'), (19, 5, 'bush_f'), (27, 6, 'bush'), (9, 11, 'bush'), (13, 9, 'bush_f'),
                      (20, 17, 'bush'), (25, 16, 'bush_f'), (31, 16, 'rock'), (6, 17, 'rock'), (24, 12, 'bush')):
        L.prop(k, x, y)
    L.prop('lamp', 15, 12); L.prop('lamp', 19, 16)
    L.anchor('mailbox', 7, 10); L.anchor('ache', 32, 12); L.anchor('bench', 22, 18); L.anchor('bridge_sign', 33, 16)
    L.anchor('cat', 10, 16); L.anchor('neighbor', 26, 10)
    L.spawn('start', 5, 8, 'down'); L.spawn('from_campus', 38, 14, 'left')
    L.exit('east_road', 39, 13, 1, 3, 'right')

    def deco(img, rng):
        # bridge rails over the water rows above/below the bridge
        for (yy, top) in ((12, True), (16, False)):
            y0 = yy * T + (10 if top else 0)
            rect(img, 35 * T - 2, y0, 4 * T + 4, 4, PAL['wood_d']); rect(img, 35 * T - 2, y0, 4 * T + 4, 1, PAL['wood_l'])
            for x in range(35 * T, 39 * T + 1, 16):
                rect(img, x - 2, y0 - 4, 4, 9, PAL['wood_dd'])
        # flowerbed rows
        for y in range(19 * T + 3, 23 * T, 8):
            for x in range(3 * T + 3, 13 * T - 2, 8):
                c = rng.choice([(244, 178, 190), (250, 214, 120), (236, 140, 156), (252, 236, 210)])
                rect(img, x, y, 4, 4, c); px(img, x + 1, y + 1, (255, 250, 240)); rect(img, x + 1, y + 4, 2, 2, PAL['leaf_d'])
    L.decor.append(deco)
    return L


def campus():
    L = Layout('campus', 40, 26, 'B')
    L.g(0, 22, 40, 4, 'g'); L.g(34, 0, 6, 22, 'g'); L.g(0, 0, 15, 7, 'g'); L.g(0, 7, 2, 15, 'g')
    L.g(0, 13, 2, 3, 'B')
    L.g(2, 9, 12, 12, 'c')
    L.prop('school', 16, 0); L.clear.append((23, 6, 2, 1))
    L.prop('hoop', 7, 8)
    for (x, y) in ((20, 16), (27, 16)):
        L.prop('bench', x, y)
    L.prop('planter', 20, 10); L.prop('planter_b', 28, 10)
    for (x, y, k) in ((36, 3, 'tree_a'), (38, 8, 'tree_b'), (35, 13, 'tree_c'), (37, 18, 'tree_a'), (4, 23, 'tree_b'),
                      (13, 24, 'tree_c'), (24, 24, 'tree_a'), (31, 23, 'tree_b'), (2, 3, 'tree_c'), (7, 2, 'tree_a'), (12, 4, 'tree_b')):
        L.prop(k, x, y)
    for x in range(16, 34, 3):
        L.prop('bush_f' if x % 2 else 'bush', x, 21)
    L.prop('lamp', 33, 10); L.prop('lamp', 15, 7)
    L.anchor('memory_bench', 15, 13); L.anchor('ache', 18, 11); L.anchor('student', 30, 13); L.anchor('student2', 9, 22)
    # answer-to-game campus entrance: the place the author explicitly confirmed
    L.anchor('entry_giver', 22, 11); L.anchor('entry_receiver', 18, 13); L.anchor('cup_spot', 22, 13); L.anchor('entry_walk_end', 28, 13)
    L.spawn('from_town', 1, 14, 'right'); L.spawn('from_classroom', 23, 8, 'down'); L.spawn('entry_start', 18, 15, 'up')
    L.exit('classroom_door', 23, 6, 2, 1, 'up'); L.exit('west_gate', 0, 13, 1, 3, 'left')

    def deco(img, rng):
        x0, y0, w, h = 2 * T, 9 * T, 12 * T, 12 * T
        c = PAL['line']
        rect(img, x0 + 6, y0 + 6, w - 12, 2, c); rect(img, x0 + 6, y0 + h - 8, w - 12, 2, c)
        rect(img, x0 + 6, y0 + 6, 2, h - 12, c); rect(img, x0 + w - 8, y0 + 6, 2, h - 12, c)
        rect(img, x0 + 6, y0 + h // 2 - 1, w - 12, 2, c)
        d = ImageDraw.Draw(img)
        d.ellipse([x0 + w // 2 - 22, y0 + h // 2 - 22, x0 + w // 2 + 22, y0 + h // 2 + 22], outline=c + (255,), width=2)
        d.arc([x0 + w // 2 - 34, y0 + 6 - 30, x0 + w // 2 + 34, y0 + 6 + 40], 0, 180, fill=c + (255,), width=2)
        d.arc([x0 + w // 2 - 34, y0 + h - 8 - 40, x0 + w // 2 + 34, y0 + h - 8 + 30], 180, 360, fill=c + (255,), width=2)
    L.decor.append(deco)
    return L


def classroom():
    L = Layout('classroom', 28, 18, 'W', wall={'face': (214, 222, 206), 'trim': (150, 168, 150), 'base': (176, 150, 120)})
    L.g(0, 0, 28, 4, 'X'); L.g(0, 17, 28, 1, 'X'); L.g(13, 17, 2, 1, 'W')
    for x in (3, 7, 18, 22):
        for y in (8, 11, 14):
            L.prop('desk', x, y)
    L.prop('plant', 1, 4); L.prop('plant_b', 26, 4); L.prop('plant', 26, 15); L.prop('bookcase_home', 1, 15)
    L.anchor('cake', 12, 5); L.anchor('classmate_a', 10, 9); L.anchor('classmate_b', 17, 12); L.anchor('classmate_c', 11, 15)
    for i, (x, y) in enumerate(((20, 7), (25, 10), (2, 11), (6, 7), (24, 14))):
        L.anchor(f'crowd_{i}', x, y)
    L.spawn('from_campus', 13, 15, 'up')
    L.exit('hall_door', 13, 17, 2, 1, 'down')
    L.mood = 'warm'

    def deco(img, rng):
        # blackboard
        bx, by, bw, bh = 7 * T, 6, 14 * T, 3 * T + 2
        rect(img, bx - 3, by - 3, bw + 6, bh + 6, (150, 116, 84)); rect(img, bx, by, bw, bh, (78, 108, 92))
        for _ in range(40):
            rect(img, bx + rng.randrange(bw - 8), by + rng.randrange(bh - 3), rng.randrange(3, 8), 1, (94, 124, 108))
        rect(img, bx, by + bh - 4, bw, 4, (120, 92, 70)); rect(img, bx + 20, by + bh - 6, 6, 2, PAL['white']); rect(img, bx + 30, by + bh - 6, 5, 2, (240, 180, 190))
        # windows
        for wx in (1 * T, 22 * T):
            rect(img, wx, 10, 4 * T + 8, 36, (170, 150, 120)); rect(img, wx + 3, 13, 4 * T + 2, 30, (186, 220, 228))
            rect(img, wx + 3 + (2 * T), 13, 2, 30, (170, 150, 120)); rect(img, wx + 6, 16, 10, 6, (230, 244, 246))
        # clock
        ellipse(img, 25 * T + 8, 1, 12, 12, PAL['white']); rect(img, 25 * T + 13, 3, 1, 5, PAL['ink'])
        # door mat
        rect(img, 13 * T, 17 * T, 2 * T, T, (170, 140, 104)); rect(img, 13 * T + 2, 17 * T + 2, 2 * T - 4, T - 4, (200, 120, 120))
    L.decor.append(deco)
    L.text = [{'text': '{xiaoman}，生日快乐！', 'x': 14 * T, 'y': 18, 'size': 12, 'color': (244, 240, 230)},
              {'text': '高二(3)班 · 欢迎回来', 'x': 14 * T, 'y': 36, 'size': 12, 'color': (230, 210, 150)}]
    return L


def library():
    L = Layout('library', 32, 22, 'L', wall={'face': (92, 104, 100), 'trim': (66, 78, 76), 'base': (120, 100, 80)})
    L.g(0, 0, 32, 3, 'X'); L.g(0, 21, 32, 1, 'X'); L.g(15, 21, 2, 1, 'L')
    for y in (4, 8, 12, 16):
        L.prop(['shelf', 'shelf_b', 'shelf_c', 'shelf'][y // 4 - 1], 1, y)
    for y in (4, 8, 16):
        L.prop('shelf_b' if y == 8 else 'shelf', 27, y)
    L.prop('long_table', 8, 6); L.prop('long_table_b', 18, 6); L.prop('long_table_b', 8, 11); L.prop('long_table', 8, 16)
    L.prop('librarian_desk', 20, 18)
    L.prop('plant', 13, 3); L.prop('plant_b', 18, 3); L.prop('plant', 6, 19)
    L.anchor('old_book', 27, 12); L.anchor('memory_puzzle', 18, 11); L.anchor('librarian', 21, 17); L.anchor('reader', 24, 8)
    # 2026-11-06: the free short's library memory — the open book, the last cookie beside it, and the letter
    # at the end of the same long table. Anchors sit on free tiles at the table's edge (tables occupy x8–13).
    L.anchor('reading_table', 14, 7); L.anchor('cookie_spot', 15, 7); L.anchor('library_letter', 14, 17)
    L.spawn('from_classroom', 15, 19, 'up')
    L.exit('library_door', 15, 21, 2, 1, 'down')
    L.mood = 'dim'

    def deco(img, rng):
        # tall windows with a night sky + wall shelves
        for wx in (4 * T, 11 * T, 20 * T, 26 * T):
            rect(img, wx, 4, 2 * T, 36, (66, 78, 76)); rect(img, wx + 3, 7, 2 * T - 6, 30, (58, 74, 104))
            for _ in range(5):
                px(img, wx + 4 + rng.randrange(2 * T - 8), 8 + rng.randrange(26), (230, 230, 200))
            rect(img, wx + T - 1, 7, 2, 30, (66, 78, 76))
        # warm light pools under the table lamps
        glow = new(img.width, img.height)
        d = ImageDraw.Draw(glow)
        for (cx, cy) in ((13 * T + 6, 7 * T), (23 * T + 6, 7 * T), (13 * T + 6, 12 * T), (13 * T + 6, 17 * T), (21 * T, 19 * T)):
            for r, a in ((70, 26), (52, 30), (34, 34)):
                d.ellipse([cx - r, cy - r * 0.7, cx + r, cy + r * 0.7], fill=(255, 220, 150, a))
        img.alpha_composite(glow)
        rect(img, 15 * T, 21 * T, 2 * T, T, (120, 96, 72))
    L.decor.append(deco)
    return L


def memory_home():
    L = Layout('memory_home', 26, 18, 'H', wall={'face': (240, 214, 206), 'trim': (206, 160, 156), 'base': (190, 150, 120)})
    L.g(0, 0, 26, 4, 'X'); L.g(0, 17, 26, 1, 'X'); L.g(12, 17, 2, 1, 'H')
    L.prop('bed', 21, 4); L.prop('bookcase_home', 15, 4); L.prop('kitchen', 1, 4); L.prop('sofa', 3, 12)
    L.prop('floor_lamp', 24, 9); L.prop('plant', 6, 4); L.prop('plant_b', 1, 14); L.prop('plant', 24, 15); L.prop('cat', 18, 13)
    L.anchor('keepsake_box', 12, 9); L.anchor('album', 8, 6); L.anchor('ache', 16, 8)
    L.spawn('from_library', 12, 15, 'up')
    L.exit('home_door', 12, 17, 2, 1, 'down')
    L.mood = 'warm'

    def deco(img, rng):
        # rug
        rect(img, 9 * T, 8 * T, 8 * T, 5 * T, (226, 160, 160)); rect(img, 9 * T + 3, 8 * T + 3, 8 * T - 6, 5 * T - 6, (244, 206, 200))
        for x in range(9 * T + 8, 17 * T - 8, 8):
            rect(img, x, 8 * T + 6, 4, 2, (226, 160, 160)); rect(img, x, 13 * T - 8, 4, 2, (226, 160, 160))
        # window + photo frames on the wall
        rect(img, 9 * T, 6, 3 * T, 40, (200, 160, 140)); rect(img, 9 * T + 3, 9, 3 * T - 6, 34, (196, 226, 236))
        rect(img, 10 * T + 6, 9, 2, 34, (200, 160, 140)); rect(img, 9 * T + 6, 12, 10, 8, (236, 246, 248))
        for i, (fx, fy, fw, fh) in enumerate(((13 * T, 10, 18, 14), (14 * T + 6, 6, 14, 18), (13 * T + 4, 30, 22, 14))):
            rect(img, fx, fy, fw, fh, (176, 128, 104)); rect(img, fx + 2, fy + 2, fw - 4, fh - 4, [(230, 200, 180), (190, 210, 220), (240, 214, 170)][i])
        # string lights
        for x in range(2 * T, 8 * T, 6):
            px(img, x, 8 + (x // 6) % 3, (255, 230, 150)); px(img, x + 1, 8 + (x // 6) % 3, (255, 230, 150))
        rect(img, 12 * T, 17 * T, 2 * T, T, (190, 150, 120))
    L.decor.append(deco)
    return L


def celebration():
    L = Layout('celebration', 30, 20, 'C', wall={'face': (246, 240, 228), 'trim': (214, 184, 120), 'base': (220, 200, 160)})
    L.g(0, 0, 30, 3, 'X'); L.g(0, 19, 30, 1, 'X')
    L.prop('cake_big', 13, 5)
    for (x, y) in ((3, 6), (26, 6), (3, 14), (26, 14)):
        L.prop('pillar', x, y)
    for (x, y, k) in ((10, 4, 'vase'), (19, 4, 'vase_b'), (1, 17, 'vase_b'), (28, 17, 'vase'), (11, 8, 'gift_a'), (18, 8, 'gift_b'), (12, 9, 'gift_c')):
        L.prop(k, x, y)
    for (x, y, k) in ((6, 4, 'balloon_a'), (7, 4, 'balloon_b'), (23, 4, 'balloon_c'), (24, 4, 'balloon_a')):
        L.prop(k, x, y, solid=False)
    L.anchor('fortune_wheel', 21, 8); L.anchor('final_letter', 7, 8); L.anchor('ache', 16, 10)
    L.spawn('from_home', 14, 17, 'up')
    L.mood = 'bright'

    def deco(img, rng):
        rect(img, 13 * T, 8 * T, 4 * T, 11 * T, (240, 206, 212)); rect(img, 13 * T + 3, 8 * T, 4 * T - 6, 11 * T, (248, 222, 226))
        # garland on the wall
        for x in range(0, 30 * T, 12):
            y = 8 + int(5 * abs(((x // 12) % 6) - 3))
            rect(img, x, y, 6, 6, rng.choice([(244, 190, 200), (250, 230, 190), (214, 230, 206), PAL['white']]))
            px(img, x + 2, y + 6, PAL['leaf'])
        for wx in (5 * T, 22 * T):
            rect(img, wx, 14, 3 * T, 30, PAL['gold']); rect(img, wx + 3, 17, 3 * T - 6, 27, (214, 232, 236))
            rect(img, wx + 3 * T // 2 - 1, 17, 2, 27, PAL['gold'])
    L.decor.append(deco)
    return L


def park():
    """S04 公园长椅 (gift product, added 2026-11-05): grass park east of the town road, pond, flower beds,
    a bench with a keepsake spot next to it, a letter table and a lamp-lit path. Entered from the west."""
    L = Layout('park', 32, 22, 'g')
    L.g(0, 10, 32, 3, 'p')                      # main east-west path (spawn side)
    L.g(14, 3, 3, 7, 'p'); L.g(14, 13, 3, 6, 'p')  # north-south path
    L.g(21, 2, 9, 6, 'w')                       # pond (solid)
    L.g(3, 15, 8, 4, 'f'); L.g(20, 15, 8, 3, 'f')  # flower beds (solid)
    for (x, y, k) in ((1, 2, 'tree_a'), (5, 3, 'tree_b'), (9, 2, 'tree_c'), (12, 6, 'tree_a'), (19, 8, 'tree_b'),
                      (30, 9, 'tree_c'), (1, 19, 'tree_b'), (12, 20, 'tree_a'), (18, 20, 'tree_c'), (29, 19, 'tree_a'), (31, 15, 'tree_b')):
        L.prop(k, x, y)
    for (x, y, k) in ((3, 8, 'bush_f'), (8, 7, 'bush'), (18, 4, 'bush_f'), (26, 9, 'bush'), (11, 14, 'bush_f'), (19, 13, 'rock'), (2, 13, 'rock')):
        L.prop(k, x, y)
    L.prop('bench', 9, 8)                       # the bench of the memory
    L.prop('bench', 22, 13)
    L.prop('lamp', 7, 9); L.prop('lamp', 18, 9); L.prop('lamp', 27, 13)
    L.anchor('keepsake', 11, 8)                 # memory object right of the bench
    L.anchor('companion', 13, 12)
    L.anchor('letter_spot', 23, 9)             # letter table on the grass between path and pond
    L.anchor('park_sign', 4, 9)
    L.anchor('walker', 25, 14)
    L.spawn('from_town', 1, 11, 'right')
    L.exit('west_path', 0, 10, 1, 3, 'left')
    L.mood = 'day'

    def deco(img, rng):
        for (bx, by, bw, bh) in ((3, 15, 8, 4), (20, 15, 8, 3)):
            for y in range(by * T + 3, (by + bh) * T, 8):
                for x in range(bx * T + 3, (bx + bw) * T - 2, 8):
                    c = rng.choice([(244, 178, 190), (250, 214, 120), (236, 140, 156), (252, 236, 210), (200, 190, 240)])
                    rect(img, x, y, 4, 4, c); px(img, x + 1, y + 1, (255, 250, 240)); rect(img, x + 1, y + 4, 2, 2, PAL['leaf_d'])
        # lily pads on the pond
        for (x, y) in ((23 * T + 4, 3 * T + 6), (26 * T + 2, 5 * T + 4), (28 * T, 3 * T + 2)):
            ellipse(img, x, y, 9, 6, (120, 170, 110)); px(img, x + 4, y + 2, (240, 200, 210))
    L.decor.append(deco)
    return L


def track():
    """操场跑道 (gift product, added 2026-11-06): a 400 m style oval painted on the grass, four white lanes,
    a checkered finish line on the east straight and a bench with the letter outside the south bend.
    The whole ring is walkable, so "走完最后一圈" is a real walk, not a menu choice."""
    L = Layout('track', 36, 22, 'g')
    for (x, y, k) in ((0, 7, 'tree_a'), (0, 14, 'tree_b'), (35, 8, 'tree_c'), (35, 15, 'tree_a'),
                      (6, 20, 'tree_b'), (12, 21, 'tree_c'), (20, 20, 'tree_a'), (33, 20, 'tree_b')):
        L.prop(k, x, y)
    L.prop('lamp', 2, 6); L.prop('lamp', 33, 6)
    L.prop('sign_r', 3, 19)
    L.prop('bench', 26, 20)
    L.anchor('companion', 14, 4)          # the sender waits on the north straight
    L.anchor('finish_line', 31, 10)       # east straight, on the checkered line
    L.anchor('track_letter', 28, 18)       # letter table outside the south bend (the story supplies the sprite)
    L.anchor('track_sign', 3, 19)
    # answer-to-game walk-together: start and end are close enough that both people stay on screen
    L.anchor('walk_companion', 28, 12); L.anchor('walk_end', 31, 8)
    L.spawn('from_gate', 3, 11, 'right')
    L.spawn('walk_start', 29, 13, 'up')
    L.spawn('at_finish', 31, 13, 'up')
    L.mood = 'day'

    def deco(img, rng):
        d = ImageDraw.Draw(img)
        outer = [2 * T, 2 * T, 33 * T, 19 * T]
        d.ellipse(outer, fill=(198, 108, 92, 255))
        # subtle rubber grain
        for _ in range(2200):
            x = rng.randrange(outer[0], outer[2]); y = rng.randrange(outer[1], outer[3])
            if ((x - (outer[0] + outer[2]) / 2) / ((outer[2] - outer[0]) / 2)) ** 2 + ((y - (outer[1] + outer[3]) / 2) / ((outer[3] - outer[1]) / 2)) ** 2 <= 1:
                px(img, x, y, rng.choice([(186, 100, 86), (212, 124, 104), (190, 104, 90)]))
        # four lanes
        for k in range(1, 5):
            i = k * 11
            d.ellipse([outer[0] + i, outer[1] + i, outer[2] - i, outer[3] - i], outline=(246, 238, 226, 255), width=1)
        # infield
        inner = [outer[0] + 46, outer[1] + 46, outer[2] - 46, outer[3] - 46]
        d.ellipse(inner, fill=(146, 191, 112, 255))
        for _ in range(900):
            x = rng.randrange(inner[0] + 2, inner[2] - 2); y = rng.randrange(inner[1] + 2, inner[3] - 2)
            if ((x - (inner[0] + inner[2]) / 2) / ((inner[2] - inner[0]) / 2)) ** 2 + ((y - (inner[1] + inner[3]) / 2) / ((inner[3] - inner[1]) / 2)) ** 2 <= 0.98:
                px(img, x, y, rng.choice([(128, 175, 98), (166, 206, 128)]))
        # infield centre circle (reads as a school ground, not a bare racetrack)
        cx, cy = (inner[0] + inner[2]) // 2, (inner[1] + inner[3]) // 2
        d.ellipse([cx - 34, cy - 26, cx + 34, cy + 26], outline=(246, 238, 226, 90), width=1)
        # checkered finish line across the east straight
        y0 = (outer[1] + outer[3]) // 2
        for i in range(0, 48, 4):
            for j in range(2):
                c = (250, 246, 238) if (i // 4 + j) % 2 == 0 else (68, 58, 62)
                rect(img, outer[2] - 48 + i, y0 - 4 + j * 4, 4, 4, c)
    L.decor.append(deco)
    return L


def memory_path():
    """One long memory path for the 3-beat answer sample: handoff -> walk -> keepsake -> photo/letter."""
    L = Layout('memory_path', 54, 24, 'g')
    L.g(0, 11, 54, 3, 'p')
    L.g(8, 8, 8, 3, 'p'); L.g(20, 8, 8, 3, 'p'); L.g(32, 8, 8, 3, 'p'); L.g(42, 8, 10, 3, 'p')
    for (x, y, k) in ((2, 3, 'tree_a'), (10, 3, 'tree_b'), (18, 3, 'tree_c'), (28, 3, 'tree_a'), (38, 3, 'tree_b'), (48, 3, 'tree_c'),
                      (3, 18, 'tree_b'), (12, 19, 'tree_c'), (23, 18, 'tree_a'), (34, 19, 'tree_b'), (46, 18, 'tree_c')):
        L.prop(k, x, y)
    for (x, y) in ((7, 9), (19, 9), (31, 9), (41, 9)):
        L.prop('bench', x, y)
    L.prop('mailbox', 6, 12)
    L.anchor('beat_giver', 12, 10); L.anchor('cup_spot', 13, 11); L.anchor('beat_receiver', 15, 10)
    # 多幕按幕拆物件：每一幕的交接物件各占一处（compile-answer-plan.mjs 按 cup_spot_1..N 分配），
    # 这样第 2 幕不用在第 1 幕的同一个杯子上复位，「往前走几步」也真的是几步路。
    L.anchor('cup_spot_1', 13, 11); L.anchor('cup_spot_2', 19, 12); L.anchor('cup_spot_3', 25, 12)
    L.anchor('walk_companion', 22, 10); L.anchor('walk_start', 23, 11); L.anchor('finish_line', 33, 10); L.anchor('walk_end', 37, 11)
    L.anchor('keepsake', 43, 10); L.anchor('photo_frame', 47, 10); L.anchor('final_letter', 50, 10)
    L.spawn('start', 4, 12, 'right')
    L.mood = 'day'
    return L


LAYOUTS = {f.__name__: f for f in (town, campus, classroom, library, memory_home, celebration, park, track, memory_path)}


# =================================================================== rendering
def _ground_tile(img, L, x, y, rng):
    code = L.ground[y][x]
    X, Y = x * T, y * T

    def nb(dx, dy):
        xx, yy = x + dx, y + dy
        if 0 <= xx < L.w and 0 <= yy < L.h:
            return L.ground[yy][xx]
        return code
    if code == 'g':
        rect(img, X, Y, T, T, PAL['grass'])
        for _ in range(3):
            xx, yy = X + rng.randrange(14), Y + rng.randrange(14)
            rect(img, xx, yy, 2, 1, PAL['grass_d']); px(img, xx + 1, yy - 1, PAL['grass_d'])
        if rng.random() < 0.35:
            px(img, X + rng.randrange(16), Y + rng.randrange(16), PAL['grass_l'])
        if rng.random() < 0.06:
            xx, yy = X + rng.randrange(3, 12), Y + rng.randrange(3, 12)
            c = rng.choice([(246, 196, 206), (252, 246, 236), (250, 224, 140)])
            rect(img, xx - 1, yy, 3, 1, c); rect(img, xx, yy - 1, 1, 3, c); px(img, xx, yy, (250, 214, 110)); px(img, xx, yy + 2, PAL['leaf_d'])
    elif code == 'p':
        rect(img, X, Y, T, T, PAL['path'])
        if rng.random() < 0.5:
            rect(img, X + rng.randrange(12), Y + rng.randrange(14), rng.randrange(2, 5), 1, PAL['path_d'])
        if rng.random() < 0.3:
            rect(img, X + rng.randrange(12), Y + rng.randrange(14), 3, 1, PAL['path_l'])
        for (dx, dy, rx, ry, rw, rh) in ((0, -1, 0, 0, T, 2), (0, 1, 0, T - 2, T, 2), (-1, 0, 0, 0, 2, T), (1, 0, T - 2, 0, 2, T)):
            if nb(dx, dy) == 'g':
                rect(img, X + rx, Y + ry, rw, rh, PAL['path_e'])
    elif code == 'w':
        rect(img, X, Y, T, T, PAL['water'])
        if (x * 7 + y * 3) % 4 == 0:
            rect(img, X + 3, Y + 6, 8, 1, PAL['water_l'])
        if (x * 5 + y) % 5 == 1:
            rect(img, X + 6, Y + 12, 6, 1, PAL['water_d'])
        if nb(-1, 0) not in 'wb':
            rect(img, X, Y, 3, T, PAL['grass_dd']); rect(img, X + 3, Y, 1, T, PAL['water_l'])
        if nb(1, 0) not in 'wb':
            rect(img, X + T - 3, Y, 3, T, PAL['grass_dd']); rect(img, X + T - 4, Y, 1, T, PAL['water_l'])
    elif code == 'b':
        rect(img, X, Y, T, T, PAL['wood'])
        for i in range(0, T, 4):
            rect(img, X + i, Y, 1, T, PAL['wood_d'])
        rect(img, X, Y, T, 1, PAL['wood_l'])
    elif code == 'f':
        rect(img, X, Y, T, T, (150, 112, 84)); rect(img, X, Y + 6, T, 2, (132, 98, 74)); rect(img, X, Y + 14, T, 2, (132, 98, 74))
    elif code == 'B':
        base = PAL['brick'] if (x + y) % 2 == 0 else PAL['brick_l']
        rect(img, X, Y, T, T, base)
        rect(img, X, Y + T - 1, T, 1, PAL['brick_d']); rect(img, X + T - 1, Y, 1, T, PAL['brick_d'])
        rect(img, X, Y + 7, T, 1, mix(base, PAL['brick_d'], 0.5)); rect(img, X + (7 if y % 2 else 3), Y, 1, 7, mix(base, PAL['brick_d'], 0.5))
        if rng.random() < 0.08:
            rect(img, X + 4, Y + 10, 2, 2, PAL['brick_d'])
        for (dx, dy, rx, ry, rw, rh) in ((0, -1, 0, 0, T, 2), (0, 1, 0, T - 2, T, 2), (-1, 0, 0, 0, 2, T), (1, 0, T - 2, 0, 2, T)):
            if nb(dx, dy) == 'g':
                rect(img, X + rx, Y + ry, rw, rh, PAL['stone_d'])
    elif code == 'c':
        rect(img, X, Y, T, T, PAL['court'])
        if rng.random() < 0.3:
            rect(img, X + rng.randrange(14), Y + rng.randrange(14), 2, 1, PAL['court_d'])
    elif code == 'W':
        rect(img, X, Y, T, T, (222, 196, 154))
        rect(img, X, Y + 7, T, 1, (204, 176, 134)); rect(img, X, Y + 15, T, 1, (204, 176, 134))
        rect(img, X + (5 if y % 2 else 12), Y, 1, 7, (204, 176, 134)); rect(img, X + (10 if y % 2 else 2), Y + 8, 1, 7, (204, 176, 134))
    elif code == 'L':
        base = (104, 118, 112) if (x + y) % 2 == 0 else (98, 112, 106)
        rect(img, X, Y, T, T, base); rect(img, X, Y + T - 1, T, 1, (86, 98, 94)); rect(img, X + T - 1, Y, 1, T, (86, 98, 94))
    elif code == 'H':
        rect(img, X, Y, T, T, (226, 194, 152)); rect(img, X, Y + 5, T, 1, (210, 176, 134)); rect(img, X, Y + 11, T, 1, (210, 176, 134))
        rect(img, X + ((x * 7 + y * 3) % 12) + 2, Y, 1, 5, (210, 176, 134))
    elif code == 'C':
        rect(img, X, Y, T, T, (246, 242, 232) if (x + y) % 2 == 0 else (234, 228, 214))
        if (x + y) % 2 == 0:
            px(img, X + 8, Y + 8, (226, 214, 190))
    elif code == 'X':
        wall = L.wall
        top_wall = y < L.h // 2
        rect(img, X, Y, T, T, wall['face'])
        if top_wall:
            last = nb(0, 1) != 'X'
            if y == 0:
                rect(img, X, Y, T, 4, wall['trim'])
            if last:
                rect(img, X, Y + T - 6, T, 6, wall['base']); rect(img, X, Y + T - 6, T, 1, shade(wall['base'], 1.15))
            elif (x % 2 == 0):
                rect(img, X, Y + 4, 1, T - 4, shade(wall['face'], 0.94))
        else:
            rect(img, X, Y, T, T, wall['trim']); rect(img, X, Y, T, 3, shade(wall['trim'], 1.15))
    elif code == 'V':
        rect(img, X, Y, T, T, (40, 36, 44))


def _font(size):
    here = os.path.dirname(os.path.abspath(__file__))
    for p in (os.path.join(here, '../../vendor/fonts/fusion-pixel-12px-proportional-zh_hans.ttf'),
              '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'):
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def render(L, names):
    """Returns (background RGBA, solid grid, props [{key,x,y,depth}]) ; names maps {id} tokens -> display names."""
    rng = rng_for('ground', L.id)
    img = new(L.w * T, L.h * T, (0, 0, 0, 255))
    for y in range(L.h):
        for x in range(L.w):
            _ground_tile(img, L, x, y, rng)
    drng = rng_for('decor', L.id)
    for fn in L.decor:
        fn(img, drng)
    for t in getattr(L, 'text', []):
        txt = t['text']
        for k, v in names.items():
            txt = txt.replace('{' + k + '}', v)
        f = _font(t['size'])
        d = ImageDraw.Draw(img)
        w = d.textlength(txt, font=f)
        d.text((t['x'] - w / 2, t['y']), txt, font=f, fill=t['color'] + (255,))
    solid = [[1 if L.ground[y][x] in SOLID_GROUND else 0 for x in range(L.w)] for y in range(L.h)]
    placed = []
    for p in L.props:
        draw, fp = PROPS[p['key']]
        _, fy0, fw, fh = fp
        placed.append(place_sprite(p['key'], p['fx'], p['fy'], draw(), fp))
        if p['solid']:
            for yy in range(p['fy'], p['fy'] + fh):
                for xx in range(p['fx'], p['fx'] + fw):
                    if 0 <= xx < L.w and 0 <= yy < L.h:
                        solid[yy][xx] = 1
    for (x, y, w, h) in L.clear:
        for yy in range(y, y + h):
            for xx in range(x, x + w):
                solid[yy][xx] = 0
    return img, solid, placed


def place_sprite(key, fx, fy, im, fp):
    """Footprint top-left tile (fx,fy) -> sprite top-left px + depth (y-sort key)."""
    _, _, fw, fh = fp
    base = im.height - 2
    bottom = (fy + max(fh, 1)) * T
    x = fx * T + (max(fw, 1) * T - im.width) // 2
    y = bottom - base - (0 if fh else 0)
    return {'key': key, 'x': x, 'y': y, 'depth': bottom - 1, 'w': im.width, 'h': im.height}
