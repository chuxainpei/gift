#!/usr/bin/env python3
"""Web imagery from the real engine art pipeline (no stock, no CSS drawings):
character template portraits + 4-direction walk strips, logo, entry icons, pixel label font subset."""
import json, os, sys, subprocess
HERE = os.path.dirname(os.path.abspath(__file__))
WP = os.path.abspath(os.path.join(HERE, '../../..'))
ENGINE = os.path.join(WP, 'engine/pixel-letter-studio')
PUB = os.path.join(WP, 'apps/web/public')
sys.path.insert(0, ENGINE)
from tools.art import chars, illus  # noqa
from PIL import Image
cat = json.load(open(os.path.join(WP, 'packages/gift-contract/catalog.json')))
os.makedirs(os.path.join(PUB, 'img/chars'), exist_ok=True)
for t in cat['characterTemplates']:
    look = t['look']
    chars.portrait(look).save(os.path.join(PUB, f"img/chars/{t['id']}-portrait.png"))
    sheet = chars.sheet(look)  # 48x96: rows down/left/right/up, 3 frames of 16x24
    strip = Image.new('RGBA', (64, 24), (0, 0, 0, 0))
    for i, row in enumerate((0, 1, 3, 2)):  # down, left, up, right
        strip.paste(sheet.crop((16, row * 24, 32, row * 24 + 24)), (i * 16, 0))
    strip.save(os.path.join(PUB, f"img/chars/{t['id']}-walk.png"))
# logo: the two default leads facing down
a = chars.sheet(cat['characterTemplates'][0]['look']).crop((16, 0, 32, 24))
b = chars.sheet(cat['characterTemplates'][2]['look']).crop((16, 0, 32, 24))
logo = Image.new('RGBA', (40, 40), (0, 0, 0, 0)); logo.paste(a, (3, 10), a); logo.paste(b, (21, 10), b)
logo.save(os.path.join(PUB, 'img/logo-duo.png')); logo.resize((64, 64), Image.NEAREST).save(os.path.join(PUB, 'img/favicon.png'))
for name, icon in (('questions', 'card'), ('photo', 'photo'), ('text', 'note')):
    illus.item_icon(icon).resize((48, 48), Image.NEAREST).save(os.path.join(PUB, f'img/icon-{name}.png'))
# pixel font subset for logo / kicker labels only (OFL Fusion Pixel)
os.makedirs(os.path.join(PUB, 'fonts'), exist_ok=True)
text = '我记忆里的可爱的你ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz0123456789·-'
subprocess.check_call([sys.executable, '-m', 'fontTools.subset', os.path.join(ENGINE, 'vendor/fonts/fusion-pixel-12px-proportional-zh_hans.ttf'), f'--text={text}', f"--output-file={os.path.join(PUB, 'fonts/pixel-labels.woff2')}", '--flavor=woff2', '--no-hinting'])
import shutil; os.makedirs(os.path.join(PUB, 'licenses'), exist_ok=True)
shutil.copy(os.path.join(ENGINE, 'vendor/fonts/OFL-fusion-pixel.txt'), os.path.join(PUB, 'licenses/OFL-fusion-pixel.txt'))
print('images ok')
