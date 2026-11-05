#!/usr/bin/env python3
"""Side-by-side visual comparison: reference video frame (research only, browser bar cropped) vs. this build's screenshot.
  python3 tools/make_comparison.py <frames_dir> <evidence_dir> <out_dir>
"""
import os, sys
from PIL import Image, ImageDraw, ImageFont

frames, ev, out = sys.argv[1:4]
os.makedirs(out, exist_ok=True)
PAIRS = [
    ('town', 'f_004.jpg', 'scene-town', '温柔小镇：粉棕屋顶、奶油小路、河与木桥、章节/任务卡、D-Pad/E'),
    ('campus', 'f_028.jpg', 'scene-campus', '校园：红棕球场、灰米砖地、长椅、树'),
    ('library', 'f_044.jpg', 'scene-library', '图书馆：低饱和绿灰、书架、长桌、暖光台灯'),
    ('album', 'f_008.jpg', 'album', '六格相册弹层（参考为真人照片；本作为原创插画）'),
    ('celebration', 'f_112.jpg', 'wheel-result', '庆祝空间 + 祝福转盘'),
    ('ending', 'f_104.jpg', 'ending-toon-1', '结局画风切换：柔和卡通双角色生活画面'),
]
font = ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', 26)
sheets = []
for key, ref, shot_key, label in PAIRS:
    shot = next((f for f in sorted(os.listdir(ev)) if shot_key in f), None)
    if not shot:
        print(f'skip {key}: no screenshot matching {shot_key}')
        continue
    a = Image.open(os.path.join(frames, ref)).convert('RGB')
    a = a.crop((0, 110, a.width, a.height))
    b = Image.open(os.path.join(ev, shot)).convert('RGB')
    H = 520
    a = a.resize((int(a.width * H / a.height), H)); b = b.resize((int(b.width * H / b.height), H))
    W = a.width + b.width + 30
    s = Image.new('RGB', (W, H + 60), (250, 244, 232))
    s.paste(a, (10, 50)); s.paste(b, (a.width + 20, 50))
    d = ImageDraw.Draw(s)
    d.text((10, 10), f'参考帧 {ref}（仅研究用）', fill=(120, 90, 80), font=font)
    d.text((a.width + 20, 10), f'本作 {shot}', fill=(120, 90, 80), font=font)
    p = os.path.join(out, f'compare-{key}.png'); s.save(p, optimize=True); sheets.append(s)
    print(p)
if sheets:
    W = max(x.width for x in sheets); H = sum(x.height for x in sheets)
    big = Image.new('RGB', (W, H), (250, 244, 232)); y = 0
    for x in sheets:
        big.paste(x, (0, y)); y += x.height
    big = big.resize((W // 2, H // 2)); big.save(os.path.join(out, 'compare-all.png'), optimize=True)
