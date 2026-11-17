"""Procedural chibi pixel characters: 16x24 frames, rows = down, left, right, up; cols = stand, stepA, stepB.
A character is fully described by its `look` dict in the story file, so new/renamed characters need no art edits.
"""
from PIL import Image
from .lib import new, rect, px, shade, rgba, PAL

FW, FH = 16, 24
DIRS = ['down', 'left', 'right', 'up']

DEFAULT_LOOK = {
    'skin': '#f6d7c3', 'hair': '#4a3a3a', 'hairStyle': 'short', 'top': '#f3e6cf', 'bottom': '#8fae86',
    'shoes': '#6b5450', 'accent': '#e58c9a', 'glasses': False, 'skirt': False,
}


def hexc(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def _frame(look, d, step):
    L = {**DEFAULT_LOOK, **look}
    skin, hair, top, bottom, shoes, acc = (hexc(L[k]) for k in ('skin', 'hair', 'top', 'bottom', 'shoes', 'accent'))
    hair_d, top_d, bottom_d, skin_d = shade(hair, 0.78), shade(top, 0.84), shade(bottom, 0.82), shade(skin, 0.88)
    hair_l = shade(hair, 1.18)
    style = L['hairStyle']
    im = new(FW, FH)
    bob = 1 if step else 0  # body dips 1px on step frames
    # ---------- back hair (behind body) ----------
    if style in ('long', 'ponytail') and d != 'up':
        if d == 'down':
            rect(im, 2, 7, 2, 9 if style == 'long' else 5, hair_d); rect(im, 12, 7, 2, 9 if style == 'long' else 5, hair_d)
        elif d == 'left':
            rect(im, 9, 6, 4, 10 if style == 'long' else 4, hair_d)
            if style == 'ponytail': rect(im, 12, 6, 2, 8, hair_d)
        elif d == 'right':
            rect(im, 3, 6, 4, 10 if style == 'long' else 4, hair_d)
            if style == 'ponytail': rect(im, 2, 6, 2, 8, hair_d)
    # ---------- legs ----------
    ly = 19 + bob
    lA = -1 if step == 1 else 0
    lB = -1 if step == 2 else 0
    if d in ('down', 'up'):
        rect(im, 5, ly + lA, 2, 4 - lA - bob, bottom_d if L['skirt'] else bottom); rect(im, 9, ly + lB, 2, 4 - lB - bob, bottom_d if L['skirt'] else bottom)
        if L['skirt']:
            rect(im, 5, ly + lA + 1, 2, 3 - lA - bob, skin); rect(im, 9, ly + lB + 1, 2, 3 - lB - bob, skin)
        rect(im, 5, 22 + lA, 2, 2, shoes); rect(im, 9, 22 + lB, 2, 2, shoes)
    else:
        f = 1 if d == 'right' else -1
        o1, o2 = (f, -f) if step == 1 else ((-f, f) if step == 2 else (0, 0))
        rect(im, 6 + o1, ly, 2, 4 - bob, bottom if not L['skirt'] else skin); rect(im, 8 + o2, ly, 2, 4 - bob, bottom_d if not L['skirt'] else skin)
        rect(im, 6 + o1, 22, 2, 2, shoes); rect(im, 8 + o2, 22, 2, 2, shade(shoes, 0.8))
    # ---------- body ----------
    by = 12 + bob
    rect(im, 4, by, 8, 7, top)
    rect(im, 4, by + 5, 8, 2, top_d)
    if L['skirt']:
        rect(im, 3, by + 6, 10, 3, bottom); rect(im, 3, by + 8, 10, 1, bottom_d)
    else:
        rect(im, 4, by + 6, 8, 2, bottom)
    if d == 'down':
        rect(im, 7, by, 2, 1, skin_d)  # collar
        if L.get('apron'): rect(im, 5, by + 2, 6, 5, hexc(L['apron']))
        px(im, 6, by + 2, acc); px(im, 9, by + 2, acc)
    swing = (1 if step == 1 else -1 if step == 2 else 0)
    if d in ('down', 'up'):
        rect(im, 3, by + 1 + max(0, swing), 1, 5, top_d); rect(im, 12, by + 1 + max(0, -swing), 1, 5, top_d)
        px(im, 3, by + 6 + max(0, swing), skin); px(im, 12, by + 6 + max(0, -swing), skin)
    else:
        ax = 7 + (swing if d == 'right' else -swing)
        rect(im, ax, by + 1, 2, 5, top_d); rect(im, ax, by + 6, 2, 1, skin)
    # ---------- head ----------
    hy = 1 + bob
    rect(im, 3, hy + 2, 10, 9, skin)
    rect(im, 4, hy + 1, 8, 1, skin)
    if d == 'down':
        rect(im, 5, hy + 6, 1, 2, PAL['ink']); rect(im, 10, hy + 6, 1, 2, PAL['ink'])
        px(im, 4, hy + 8, (238, 160, 160)); px(im, 11, hy + 8, (238, 160, 160))
        px(im, 7, hy + 9, shade(skin, 0.7)); px(im, 8, hy + 9, shade(skin, 0.7))
        if L['glasses']:
            for gx in (4, 9):
                rect(im, gx, hy + 5, 3, 1, PAL['ink_l']); px(im, gx, hy + 6, PAL['ink_l']); px(im, gx + 2, hy + 6, PAL['ink_l'])
    elif d in ('left', 'right'):
        ex = 4 if d == 'left' else 11
        rect(im, ex, hy + 6, 1, 2, PAL['ink'])
        px(im, ex + (1 if d == 'left' else -1), hy + 8, (238, 160, 160))
        if L['glasses']:
            rect(im, ex - 1 if d == 'left' else ex - 1, hy + 5, 3, 1, PAL['ink_l'])
    # ---------- hair ----------
    rect(im, 3, hy, 10, 3, hair); rect(im, 4, hy - 1 if hy > 0 else 0, 8, 1, hair)
    rect(im, 2, hy + 2, 1, 5, hair); rect(im, 13, hy + 2, 1, 5, hair)
    if d == 'down':
        rect(im, 3, hy + 3, 10, 2, hair)
        px(im, 7, hy + 4, skin); px(im, 8, hy + 4, skin); px(im, 4, hy + 4, skin); px(im, 11, hy + 4, skin)
        rect(im, 3, hy + 5, 1, 4 if style != 'short' else 2, hair); rect(im, 12, hy + 5, 1, 4 if style != 'short' else 2, hair)
        rect(im, 5, hy, 5, 1, hair_l)
    elif d == 'up':
        rect(im, 3, hy + 2, 10, 8 if style in ('long', 'bob') else 6, hair)
        rect(im, 3, hy + 9 if style in ('long', 'bob') else hy + 7, 10, 1, hair_d)
        if style == 'long':
            rect(im, 3, hy + 9, 10, 7, hair); rect(im, 4, hy + 15, 8, 1, hair_d); px(im, 6, hy + 11, hair_l); px(im, 9, hy + 12, hair_l)
        if style == 'ponytail':
            rect(im, 7, hy + 9, 2, 6, hair_d)
        rect(im, 5, hy, 5, 1, hair_l)
    else:
        back = 9 if d == 'left' else 3
        rect(im, back, hy + 2, 4, 6 if style != 'short' else 4, hair)
        rect(im, 3 if d == 'left' else 9, hy + 3, 4, 1, hair)
        rect(im, 5 if d == 'left' else 7, hy, 4, 1, hair_l)
    if style == 'short':
        px(im, 4, hy - 1 if hy > 0 else 0, hair); px(im, 10, hy - 1 if hy > 0 else 0, hair); px(im, 7, max(0, hy - 2), hair)
    if style == 'bun':
        rect(im, 6, max(0, hy - 2), 4, 3, hair_d); rect(im, 7, max(0, hy - 2), 2, 1, hair)
    if style == 'bob' and d == 'down':
        rect(im, 2, hy + 6, 2, 4, hair); rect(im, 12, hy + 6, 2, 4, hair)
    # accessory (hair clip / bow) on the visible side
    if L.get('bow'):
        if d == 'down': rect(im, 10, hy + 1, 3, 2, acc); px(im, 11, hy + 1, shade(acc, 0.8))
        elif d == 'right': rect(im, 4, hy + 1, 3, 2, acc)
        elif d == 'left': rect(im, 9, hy + 1, 3, 2, acc)
        else: rect(im, 10, hy + 1, 3, 2, acc)
    if L.get('cap'):
        cap = hexc(L['cap'])
        rect(im, 3, hy - 1 if hy > 0 else 0, 10, 3, cap)
        if d == 'down': rect(im, 3, hy + 2, 10, 1, shade(cap, 0.8))
        elif d == 'left': rect(im, 1, hy + 2, 5, 1, shade(cap, 0.8))
        elif d == 'right': rect(im, 10, hy + 2, 5, 1, shade(cap, 0.8))
    return outline(im)


def outline(im, col=(84, 66, 70, 255)):
    """1px soft dark outline around the opaque silhouette."""
    out = im.copy()
    W, H = im.size
    a = im.split()[3].load()
    for y in range(H):
        for x in range(W):
            if a[x, y] == 0:
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < W and 0 <= ny < H and a[nx, ny] > 0:
                        out.putpixel((x, y), col)
                        break
    # keep the frame inside 16x24: outline only where room exists
    return out


def sheet(look):
    """48x96 sheet: 3 columns (stand, stepA, stepB) x 4 rows (down, left, right, up)."""
    s = new(FW * 3, FH * 4)
    for r, d in enumerate(DIRS):
        for c in range(3):
            s.alpha_composite(_frame(look, d, c), (c * FW, r * FH))
    return s


def portrait(look, k=4):
    """Head-and-shoulders crop of the front frame, upscaled (for dialogue boxes)."""
    f = _frame(look, 'down', 0)
    crop = f.crop((0, 0, 16, 18))
    return crop.resize((16 * k, 18 * k), Image.NEAREST)


def big(look, d='down', k=2, step=0):
    f = _frame(look, d, step)
    return f.resize((FW * k, FH * k), Image.NEAREST)
