#!/usr/bin/env python3
"""Asset stage of the pipeline.

  python3 tools/make_assets.py --story stories/xiaoman.json --out <stage_dir>      # render everything the story needs
  python3 tools/make_assets.py --story stories/xiaoman.json --layouts-only          # print layout metadata JSON (for validation)

Everything is procedural (PIL / pure-python audio) and deterministic for a given story file. Each output file is
recorded in <stage>/assets-manifest.json with tool, inputs, size, sha256, licence and how to replace it.
Album images can be replaced by user photos: set album.images[i].src to an image path (relative to the story file).
"""
import argparse, hashlib, json, os, re, subprocess, sys, shutil
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
from tools.art import chars, props, layouts, illus, audio  # noqa: E402
from tools.art.lib import T, new, rect  # noqa: E402

TOOL = 'tools/make_assets.py (PIL procedural)'


def sha(p):
    return hashlib.sha256(open(p, 'rb').read()).hexdigest()


class Manifest:
    def __init__(self, stage):
        self.stage, self.items = stage, []

    def add(self, rel, kind, generation, replace, inputs=None, license='Original work generated for this project (CC0-style, no third-party content)', source='procedural'):
        p = os.path.join(self.stage, rel)
        e = {'file': rel, 'kind': kind, 'bytes': os.path.getsize(p), 'sha256': sha(p), 'tool': TOOL, 'generation': generation,
             'inputs': inputs or [], 'source': source, 'license': license, 'replace': replace}
        if rel.endswith('.png'):
            with Image.open(p) as im:
                e['size'] = list(im.size)
        self.items.append(e)


def save(img, stage, rel):
    p = os.path.join(stage, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    img.save(p, optimize=True)
    return rel


def compute_solid(L):
    solid = [[1 if L.ground[y][x] in layouts.SOLID_GROUND else 0 for x in range(L.w)] for y in range(L.h)]
    for p in L.props:
        if not p['solid']:
            continue
        _, fp = props.PROPS[p['key']]
        for yy in range(p['fy'], p['fy'] + fp[3]):
            for xx in range(p['fx'], p['fx'] + fp[2]):
                if 0 <= xx < L.w and 0 <= yy < L.h:
                    solid[yy][xx] = 1
    for (x, y, w, h) in L.clear:
        for yy in range(y, y + h):
            for xx in range(x, x + w):
                solid[yy][xx] = 0
    return solid


def layout_meta(lid):
    L = layouts.LAYOUTS[lid]()
    return {'id': lid, 'w': L.w, 'h': L.h, 'anchors': L.anchors, 'spawns': L.spawns, 'exits': L.exits,
            'solid': [''.join(str(c) for c in row) for row in compute_solid(L)], 'mood': L.mood}


def names_of(story):
    return {c['id']: c['name'] for c in story['characters']}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--story', required=True)
    ap.add_argument('--out')
    ap.add_argument('--layouts-only', action='store_true')
    a = ap.parse_args()
    story = json.load(open(a.story, encoding='utf-8'))
    if a.layouts_only:
        print(json.dumps({'layouts': {k: layout_meta(k) for k in layouts.LAYOUTS},
                          'props': {k: {'footprint': list(v[1])} for k, v in props.PROPS.items()},
                          'endingLayers': ['bg_kitchen', 'bg_rain', 'bg_dusk', 'a_plate', 'b_pan', 'a_stand', 'b_wave', 'umbrella'],
                          'albumThemes': list(illus.THEME_FNS.keys()),
                          'itemIcons': ['note', 'card', 'wish', 'key', 'photo']}, ensure_ascii=False))
        return
    stage = a.out
    os.makedirs(stage, exist_ok=True)
    M = Manifest(stage)
    story_rel = os.path.relpath(a.story, ROOT) if os.path.isabs(a.story) else a.story
    names = names_of(story)
    looks = {c['id']: c.get('look', {}) for c in story['characters']}
    world = {'tile': T, 'layouts': {}, 'props': {}, 'characters': {}, 'album': {}, 'ending': {}, 'items': {}, 'audio': {}, 'ui': {}}

    # ---- characters (sheet + portrait) ----
    for cid, look in looks.items():
        rel = save(chars.sheet(look), stage, f'assets/chars/{cid}.png')
        M.add(rel, 'character-sheet', 'chars.sheet(look): 3 frames x 4 directions, 16x24 px', f'edit characters[{cid}].look in the story (colours, hairStyle, skirt, bow, glasses, cap) or drop a same-layout 48x96 PNG here', [story_rel])
        prel = save(chars.portrait(look), stage, f'assets/portraits/{cid}.png')
        M.add(prel, 'portrait', 'chars.portrait(look): front frame head crop x4', 'derived from the sheet; replace with any 64x72 PNG', [story_rel])
        world['characters'][cid] = {'sheet': rel, 'portrait': prel, 'frameW': chars.FW, 'frameH': chars.FH}

    # ---- layouts (backgrounds + props) ----
    used_layouts = sorted({s['layout'] for s in story['scenes']})
    used_props = set()
    for s in story['scenes']:
        for it in s['interactables']:
            if it.get('sprite'):
                used_props.add(it['sprite'])
    for lid in used_layouts:
        L = layouts.LAYOUTS[lid]()
        bg, solid, placed = layouts.render(L, names)
        rel = save(bg, stage, f'assets/maps/{lid}.png')
        M.add(rel, 'map-background', f'layouts.{lid}() ground autotiles + decor painted per tile', f'edit tools/art/layouts.py::{lid} (ground codes, props, anchors) and rebuild', [story_rel] if getattr(L, 'text', None) else [])
        for p in placed:
            used_props.add(p['key'])
        world['layouts'][lid] = {'id': lid, 'w': L.w, 'h': L.h, 'bg': rel, 'solid': [''.join(str(c) for c in row) for row in solid],
                                 'props': placed, 'anchors': L.anchors, 'spawns': L.spawns, 'exits': L.exits, 'mood': L.mood}
    # key art for the title screen: first scene fully composed (ground + props by depth + the two leads)
    first = story['scenes'][0]
    L0 = layouts.LAYOUTS[first['layout']]()
    bg0, _, placed0 = layouts.render(L0, names)
    comp0 = bg0.copy()
    for p in sorted(placed0, key=lambda q: q['depth']):
        spr = props.PROPS[p['key']][0]()
        layer = new(comp0.width, comp0.height); layer.paste(spr, (p['x'], p['y'])); comp0.alpha_composite(layer)
    for cid, (ax, ay) in ((story['player'], L0.spawns[story['start']['spawn']][:2]),):
        comp0.alpha_composite(chars.big(looks[cid], 'down', 1), (ax * T, ay * T - 8))
    rel = save(comp0, stage, 'assets/ui/keyart.png')
    M.add(rel, 'key-art', f'first scene ({first["layout"]}) composed with all props and the player sprite', 'replace PNG (any size, shown blurred behind the title card)', [story_rel])
    world['ui']['keyart'] = rel
    for key in sorted(used_props):
        draw, fp = props.PROPS[key]
        im = draw()
        rel = save(im, stage, f'assets/props/{key}.png')
        M.add(rel, 'prop', f'props.PROPS["{key}"] procedural pixel drawing', f'replace PNG keeping the bottom edge as the ground line, or edit tools/art/props.py::{key}')
        world['props'][key] = {'file': rel, 'w': im.width, 'h': im.height, 'footprint': list(fp)}

    # ---- album (generated illustrations or user-supplied replacements) ----
    A, B = looks.get(story['player'], {}), looks.get('ache', looks.get(story['player'], {}))
    comp = [c for c in story['characters'] if c.get('role') == 'companion']
    if comp:
        B = comp[0].get('look', {})
    crowd = [c.get('look', {}) for c in story['characters'] if c.get('role') == 'npc'][1:6]
    rng = illus.rng_for('album', story['id'])
    story_dir = os.path.dirname(os.path.abspath(a.story))
    for img in story['album']['images']:
        rel = f'assets/album/{img["id"]}.png'
        if img.get('src'):
            src = os.path.join(story_dir, img['src'])
            ph = Image.open(src).convert('RGBA')
            w, h = ph.size
            tw = min(w, int(h * 4 / 3)); th = int(tw * 3 / 4)
            ph = ph.crop(((w - tw) // 2, (h - th) // 2, (w - tw) // 2 + tw, (h - th) // 2 + th)).resize((640, 480), Image.LANCZOS)
            save(ph, stage, rel)
            M.add(rel, 'album-photo', 'user-supplied image: centre-cropped to 4:3 and resized to 640x480 (LANCZOS)', 'set album.images[].src in the story to another file', [os.path.relpath(src, ROOT)], license='Supplied by the story author (they must hold the rights)', source='user-file')
            world['album'][img['id']] = {'file': rel, 'pixel': False}
        else:
            fn = illus.THEME_FNS[img['theme']]
            im = fn(A, B, rng, crowd) if img['theme'] == 'cake' else fn(A, B, rng)
            save(im, stage, rel)
            M.add(rel, 'album-illustration', f'illus.{fn.__name__}(): original 160x120 pixel illustration using the story character looks', 'set album.images[].src to a photo/illustration file (any size; centre-cropped to 4:3)', [story_rel])
            world['album'][img['id']] = {'file': rel, 'pixel': True}
    rel = save(illus.locked_card(), stage, 'assets/album/locked.png')
    M.add(rel, 'ui', 'illus.locked_card()', 'replace PNG (160x120)')
    world['album']['_locked'] = {'file': rel, 'pixel': True}

    # ---- ending (soft cartoon layers, non-pixel) ----
    for name, im in illus.ending_layers(A, B).items():
        rel = save(im, stage, f'assets/ending/{name}.png')
        M.add(rel, 'ending-cartoon-layer', f'illus.ending_layers()["{name}"]: smooth 2D vector-like shapes drawn at 2x and LANCZOS-downsampled; animated in the browser with CSS transforms (2D, not 3D)', 'replace PNG with the same size/transparent background', [story_rel])
        world['ending'][name] = {'file': rel, 'w': im.width, 'h': im.height}

    # ---- items / ui sprites ----
    for icon in ('note', 'card', 'wish', 'key', 'photo'):
        rel = save(illus.item_icon(icon).resize((32, 32), Image.NEAREST), stage, f'assets/items/{icon}.png')
        M.add(rel, 'item-icon', f'illus.item_icon("{icon}") x2', 'replace PNG (32x32)')
        world['items'][icon] = rel
    marker = new(9, 11)
    for (x, y, w, h, c) in ((2, 0, 5, 7, (110, 80, 70)), (3, 1, 3, 5, (252, 214, 110)), (3, 8, 3, 3, (110, 80, 70)), (4, 9, 1, 1, (252, 214, 110))):
        rect(marker, x, y, w, h, c)
    rel = save(marker, stage, 'assets/ui/marker.png'); M.add(rel, 'ui', 'quest marker "!" 9x11', 'replace PNG'); world['ui']['marker'] = rel
    shadow = new(14, 6)
    from PIL import ImageDraw
    ImageDraw.Draw(shadow).ellipse([0, 0, 13, 5], fill=(40, 50, 40, 70))
    rel = save(shadow, stage, 'assets/ui/shadow.png'); M.add(rel, 'ui', 'character drop shadow', 'replace PNG'); world['ui']['shadow'] = rel
    arrow = new(9, 9)
    for i in range(5):
        rect(arrow, 2 + i, i, 1, 9 - 2 * i, (252, 240, 210))
    rel = save(arrow, stage, 'assets/ui/arrow.png'); M.add(rel, 'ui', 'exit arrow (points right; rotated in engine)', 'replace PNG'); world['ui']['arrow'] = rel

    # ---- audio ----
    os.makedirs(os.path.join(stage, 'assets/audio'), exist_ok=True)
    audio.music(os.path.join(stage, 'assets/audio/theme.wav'), 92, audio.THEME_MELODY, audio.THEME_CHORDS, 16)
    M.add('assets/audio/theme.wav', 'music', 'audio.music(): 16-bar arpeggio + pulse melody, 92 bpm, 22.05 kHz mono', 'replace WAV/OGG/MP3 with the same name (any loopable track)')
    audio.music(os.path.join(stage, 'assets/audio/ending.wav'), 76, audio.ENDING_MELODY, audio.ENDING_CHORDS, 16, 0.9)
    M.add('assets/audio/ending.wav', 'music', 'audio.music(): ending theme, 76 bpm', 'replace with any loopable track')
    world['audio'] = {'theme': 'assets/audio/theme.wav', 'ending': 'assets/audio/ending.wav', 'sfx': {}}
    for k in audio.SFX:
        rel = f'assets/audio/sfx_{k}.wav'
        audio.sfx(os.path.join(stage, rel), k)
        M.add(rel, 'sfx', f'audio.sfx("{k}")', 'replace WAV with the same name')
        world['audio']['sfx'][k] = rel

    with open(os.path.join(stage, 'data', 'world.json') if os.path.isdir(os.path.join(stage, 'data')) else _mk(stage), 'w', encoding='utf-8') as f:
        json.dump(world, f, ensure_ascii=False, separators=(',', ':'))
    json.dump({'generatedBy': TOOL, 'story': story_rel, 'assets': M.items}, open(os.path.join(stage, 'assets-manifest.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f'assets: {len(M.items)} files, layouts={used_layouts}, props={len(used_props)}')


def _mk(stage):
    os.makedirs(os.path.join(stage, 'data'), exist_ok=True)
    return os.path.join(stage, 'data', 'world.json')


if __name__ == '__main__':
    main()
