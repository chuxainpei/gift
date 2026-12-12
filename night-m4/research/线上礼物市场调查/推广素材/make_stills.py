#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
推广材料.md §2.3 镜头 A / C 的静帧生成脚本（把「必须另拍」降到 0）。

只用仓库里已经存在的素材，不拍任何新东西、不联网：
  A: gift/apps/web/public/sample/free-short/assets/props/last_cookie.png (14x12)
     gift/preview/m4-night/assets/open_book.png                          (24x16)
  C: gift/apps/web/public/img/share-cover.png                            (640x480)

运行（在本文件所在目录的上一级，即 research/线上礼物市场调查/）：
  python3 推广素材/make_stills.py
输出 5 个 PNG 到本目录（推广素材/），并打印每个文件的尺寸与字节数。
所有随机量都用固定种子，重复运行得到逐字节相同的图。
"""
import os
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))  # /home/ubuntu/night-gift

SRC_COOKIE = os.path.join(ROOT, 'gift/apps/web/public/sample/free-short/assets/props/last_cookie.png')
SRC_BOOK = os.path.join(ROOT, 'gift/preview/m4-night/assets/open_book.png')
SRC_COVER = os.path.join(ROOT, 'gift/apps/web/public/img/share-cover.png')

SANS_BOLD = ('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', 2)      # Noto Sans CJK SC Bold
SANS_REG = ('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', 2)    # Noto Sans CJK SC Regular
SERIF_BOLD = ('/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc', 2)    # Noto Serif CJK SC Bold

BADGE = '故事示例'
TITLE_BAR = '明天是她生日。今晚，把那块饼干还给她。'
Q_LINE1 = '如果能把一件小事送还给一个人，'
Q_LINE2 = '你会选哪一件？'
SMALL = [
    '公开样例（虚构故事）：pkusi.com/gift/sample/free-short/',
    '免费短篇 ¥0 · 生成后保存 30 天 · 分享前需绑定邮箱并设置口令',
    '做好的私人礼物由你自己发给她',
]


def font(spec, size):
    return ImageFont.truetype(spec[0], size, index=spec[1])


def fit_font(spec, text, max_w, start, floor=18):
    """shrink until the rendered width fits max_w; returns (font, width)"""
    size = start
    while size > floor:
        f = font(spec, size)
        w = f.getlength(text)
        if w <= max_w:
            return f, w
        size -= 2
    f = font(spec, floor)
    return f, f.getlength(text)


def lcg(seed):
    s = seed
    while True:
        s = (s * 1103515245 + 12345) & 0x7FFFFFFF
        yield s


# ---------------------------------------------------------------- 镜头 A
def desk_background(w, h):
    """暖色木桌底：竖向渐变 + 固定种子的木纹 + 顶部台灯暖光。纯程序生成，不是实拍。"""
    base = Image.new('RGB', (w, h))
    d = ImageDraw.Draw(base)
    for y in range(h):
        t = y / max(1, h - 1)
        r = int(43 + (74 - 43) * t)
        g = int(29 + (50 - 29) * t)
        b = int(20 + (33 - 20) * t)
        d.line([(0, y), (w, y)], fill=(r, g, b))
    # 木纹：每 46px 一条板缝，板内加几条细纹
    rnd = lcg(20261209)
    for y in range(0, h, 46):
        d.line([(0, y), (w, y)], fill=(30, 20, 14), width=2)
        for _ in range(5):
            yy = y + 4 + next(rnd) % 40
            x0 = next(rnd) % (w // 2)
            x1 = x0 + (w // 4) + next(rnd) % (w // 2)
            d.line([(x0, yy), (min(w, x1), yy)], fill=(52, 35, 24), width=1)
    # 台灯暖光
    glow = Image.new('L', (w, h), 0)
    gd = ImageDraw.Draw(glow)
    gd.ellipse([w // 2 - 760, -560, w // 2 + 760, 900], fill=150)
    glow = glow.filter(ImageFilter.GaussianBlur(220))
    warm = Image.new('RGB', (w, h), (255, 196, 128))
    base = Image.composite(warm, base, glow.point(lambda v: int(v * 0.55)))
    # 暗角
    vig = Image.new('L', (w, h), 0)
    vd = ImageDraw.Draw(vig)
    vd.ellipse([-w // 3, -h // 6, w + w // 3, h + h // 6], fill=255)
    vig = vig.filter(ImageFilter.GaussianBlur(160))
    dark = Image.new('RGB', (w, h), (14, 9, 6))
    base = Image.composite(base, dark, vig)
    return base


def paste_sprite(canvas, path, scale, xy, shadow=True):
    spr = Image.open(path).convert('RGBA')
    spr = spr.resize((spr.width * scale, spr.height * scale), Image.NEAREST)
    if shadow:
        sh = Image.new('RGBA', canvas.size, (0, 0, 0, 0))
        sd = ImageDraw.Draw(sh)
        sd.ellipse([xy[0] - 10, xy[1] + spr.height - 46, xy[0] + spr.width + 10, xy[1] + spr.height + 34], fill=(0, 0, 0, 120))
        sh = sh.filter(ImageFilter.GaussianBlur(22))
        canvas.alpha_composite(sh)
    canvas.alpha_composite(spr, xy)
    return spr.size


def badge(img, margin=44):
    """右上角「故事示例」角标：全程固定图层，成片里不随推近缩放。"""
    d = ImageDraw.Draw(img, 'RGBA')
    f = font(SANS_BOLD, 34)
    tw = f.getlength(BADGE)
    pad_x, pad_y = 22, 12
    x1 = img.width - margin
    x0 = x1 - tw - pad_x * 2
    y0 = margin
    y1 = y0 + 34 + pad_y * 2
    d.rounded_rectangle([x0, y0, x1, y1], radius=14, fill=(18, 12, 8, 200), outline=(255, 226, 178, 230), width=2)
    d.text((x0 + pad_x, y0 + pad_y - 2), BADGE, font=f, fill=(255, 240, 214, 255))
    return (x0, y0, x1, y1)


def title_bar(img, y=150):
    d = ImageDraw.Draw(img, 'RGBA')
    f, tw = fit_font(SANS_BOLD, TITLE_BAR, img.width - 180, 46)
    x = (img.width - tw) / 2
    d.rounded_rectangle([x - 26, y - 14, x + tw + 26, y + f.size + 20], radius=16, fill=(18, 12, 8, 170))
    d.text((x, y), TITLE_BAR, font=f, fill=(255, 244, 222, 255))
    return f.size


def shot_a():
    W, H = 1296, 2304          # 1.2x 母版：成片 1080x1920 从它裁切，推近 1.00 -> 1.20 不放大不糊
    S = 40                     # 精灵放大倍数：14x12 -> 560x480，24x16 -> 960x640
    canvas = desk_background(W, H).convert('RGBA')
    book_xy = (168, 560)
    cookie_xy = (646, 1180)
    paste_sprite(canvas, SRC_BOOK, S, book_xy)
    paste_sprite(canvas, SRC_COOKIE, S, cookie_xy)
    master = canvas.convert('RGB')
    master.save(os.path.join(HERE, 'A-cookie-pushin-master.png'))

    # 首帧：整张母版缩到 1080x1920（缩放 0.833）
    start = master.resize((1080, 1920), Image.LANCZOS).convert('RGBA')
    title_bar(start)
    badge(start)
    start.convert('RGB').save(os.path.join(HERE, 'A-cookie-pushin-start.png'))

    # 尾帧：从母版 1:1 裁 1080x1920（缩放 1.00），窗口中心落在书与饼干的交界
    cx, cy = 648, 1150
    x0 = max(0, min(W - 1080, cx - 540))
    y0 = max(0, min(H - 1920, cy - 960))
    end = master.crop((x0, y0, x0 + 1080, y0 + 1920)).convert('RGBA')
    title_bar(end)
    badge(end)
    end.convert('RGB').save(os.path.join(HERE, 'A-cookie-pushin-end.png'))
    return {'master': (W, H), 'crop': (x0, y0)}


# ---------------------------------------------------------------- 镜头 C
def shot_c():
    W, H = 1080, 1920
    cover = Image.open(SRC_COVER).convert('RGB')
    scale = max(W / cover.width, H / cover.height)          # 640x480 -> 2560x1920
    big = cover.resize((int(cover.width * scale), int(cover.height * scale)), Image.LANCZOS)
    x0 = (big.width - W) // 2
    y0 = (big.height - H) // 2
    bg = big.crop((x0, y0, x0 + W, y0 + H)).filter(ImageFilter.GaussianBlur(26))
    # 压暗 + 暖调，保证排字可读
    tint = Image.new('RGB', (W, H), (26, 18, 12))
    bg = Image.blend(bg, tint, 0.62)
    plate = bg.convert('RGBA')
    badge(plate)
    plate.convert('RGB').save(os.path.join(HERE, 'C-endcard-bg.png'))

    full = plate.copy()
    d = ImageDraw.Draw(full, 'RGBA')
    max_w = W - 180
    f1, w1 = fit_font(SERIF_BOLD, Q_LINE1, max_w, 60)
    f2, w2 = fit_font(SERIF_BOLD, Q_LINE2, max_w, 60)
    y = 560
    d.text(((W - w1) / 2, y), Q_LINE1, font=f1, fill=(255, 244, 222, 255))
    y += f1.size + 34
    d.text(((W - w2) / 2, y), Q_LINE2, font=f2, fill=(255, 226, 178, 255))
    y += f2.size + 90
    d.line([(W // 2 - 120, y), (W // 2 + 120, y)], fill=(255, 226, 178, 150), width=2)
    y += 56
    sizes = []
    for line in SMALL:
        f, w = fit_font(SANS_REG, line, max_w, 30, floor=20)
        d.text(((W - w) / 2, y), line, font=f, fill=(240, 226, 204, 255))
        sizes.append(f.size)
        y += f.size + 26
    full.convert('RGB').save(os.path.join(HERE, 'C-endcard-full.png'))
    return {'q1': f1.size, 'q2': f2.size, 'small': sizes}


def main():
    a = shot_a()
    c = shot_c()
    print('A master size', a['master'], 'end-frame crop origin', a['crop'])
    print('C font sizes: 问句', c['q1'], c['q2'], '小字', c['small'])
    for name in ['A-cookie-pushin-master.png', 'A-cookie-pushin-start.png', 'A-cookie-pushin-end.png',
                 'C-endcard-bg.png', 'C-endcard-full.png']:
        p = os.path.join(HERE, name)
        im = Image.open(p)
        print(f'{name}\t{im.width}x{im.height}\t{os.path.getsize(p)} bytes')


if __name__ == '__main__':
    main()
