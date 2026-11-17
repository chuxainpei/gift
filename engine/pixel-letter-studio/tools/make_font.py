#!/usr/bin/env python3
"""Subset the bundled Fusion Pixel 12px (OFL-1.1) font to exactly the characters the build needs.

  python3 tools/make_font.py --story stories/xiaoman.json --out <stage>/assets/fonts/game.woff2

Characters = everything in the story file + every non-ASCII character in game/src + printable ASCII + UI symbols.
Missing glyphs (if any) fall back to the system CJK font via the CSS font stack, so text never turns into tofu.
"""
import argparse, glob, json, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.path.join(ROOT, 'vendor/fonts/fusion-pixel-12px-proportional-zh_hans.ttf')

ap = argparse.ArgumentParser()
ap.add_argument('--story', required=True)
ap.add_argument('--out', required=True)
a = ap.parse_args()
chars = set(open(a.story, encoding='utf-8').read())
for f in glob.glob(os.path.join(ROOT, 'game/src/**/*.ts'), recursive=True) + [os.path.join(ROOT, 'game/index.html')]:
    chars |= set(open(f, encoding='utf-8').read())
chars |= set(chr(c) for c in range(0x20, 0x7f))
chars |= set('，。！？、：；“”‘’（）《》…—·♡♥×▸◀▶▲▼▣☰☀♨♡☂♪★！')
chars = sorted(c for c in chars if c >= ' ')
os.makedirs(os.path.dirname(a.out), exist_ok=True)
txt = a.out + '.chars.txt'
open(txt, 'w', encoding='utf-8').write(''.join(chars))
flavor = []
try:
    import brotli  # noqa: F401
    flavor = ['--flavor=woff2']
except ImportError:
    print('brotli missing: writing an uncompressed TTF under the .woff2 name is NOT done; falling back to --flavor=woff', file=sys.stderr)
    flavor = ['--flavor=woff']
subprocess.check_call([sys.executable, '-m', 'fontTools.subset', SRC, f'--text-file={txt}', f'--output-file={a.out}', '--layout-features=*', '--no-hinting', *flavor])
os.remove(txt)
from fontTools.ttLib import TTFont
cmap = TTFont(a.out).getBestCmap()
missing = [c for c in chars if ord(c) not in cmap and not c.isspace()]
print(json.dumps({'font': os.path.relpath(a.out), 'requested': len(chars), 'covered': len(chars) - len(missing), 'missing': ''.join(missing), 'bytes': os.path.getsize(a.out)}, ensure_ascii=False))
