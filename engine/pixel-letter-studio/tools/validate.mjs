#!/usr/bin/env node
// Story validation:  node tools/validate.mjs stories/xiaoman.json [more.json ...]
// 1) JSON schema (Ajv)  2) unique ids  3) every reference (scene/exit/zone/spawn/anchor/character/sprite/item/album/minigame/step)
// 4) placement: anchors on free tiles, every interactable and exit reachable from the scene's spawns
// 5) the main line is completable in order (static simulation through the scene graph and exit locks)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let kitCache = null;
export function layoutKit(storyFile) {
  // 与 API 侧 config.python 保持一致：优先用 PYTHON，其次才是 PATH 上的 python3。
  // 宿主机的 python3 可能没有 Pillow（本项目用 venv），硬编码会让校验阶段误报 STORY_INVALID。
  const py = process.env.PYTHON || 'python3';
  if (!kitCache) kitCache = JSON.parse(execFileSync(py, [path.join(ROOT, 'tools/make_assets.py'), '--story', storyFile, '--layouts-only'], { encoding: 'utf8' }));
  return kitCache;
}

export function validateStory(file) {
  const errors = [], warnings = [];
  const err = (where, msg) => errors.push(`${where}: ${msg}`);
  let story;
  try { story = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return { ok: false, errors: [`${file}: cannot parse JSON: ${e.message}`], warnings }; }
  const schema = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema/story.schema.json'), 'utf8'));
  const ajv = new Ajv({ allErrors: true, strict: false });
  if (!ajv.validate(schema, story)) {
    for (const e of ajv.errors) err(`schema ${e.instancePath || '/'}`, `${e.message}${e.params?.additionalProperty ? ` (${e.params.additionalProperty})` : ''}`);
    return { ok: false, errors, warnings, story };
  }
  const kit = layoutKit(file);
  const ids = new Map();
  const uniq = (kind, id, where) => { const k = `${kind}:${id}`; if (ids.has(k)) err(where, `duplicate ${kind} id "${id}" (also at ${ids.get(k)})`); else ids.set(k, where); };
  const chars = new Set(story.characters.map((c) => c.id));
  story.characters.forEach((c, i) => uniq('character', c.id, `characters[${i}]`));
  story.chapters.forEach((c, i) => uniq('chapter', c.id, `chapters[${i}]`));
  story.scenes.forEach((s, i) => uniq('scene', s.id, `scenes[${i}]`));
  story.steps.forEach((s, i) => uniq('step', s.id, `steps[${i}]`));
  const collectibles = new Set();
  story.items.forEach((it, i) => { uniq('collectible', it.id, `items[${i}]`); collectibles.add(it.id); if (!kit.itemIcons.includes(it.icon)) err(`items[${i}].icon`, `unknown icon "${it.icon}" (have ${kit.itemIcons.join(', ')})`); });
  story.album.images.forEach((im, i) => {
    uniq('collectible', im.id, `album.images[${i}]`); collectibles.add(im.id);
    if (!im.src && !kit.albumThemes.includes(im.theme)) err(`album.images[${i}].theme`, `unknown theme "${im.theme}" and no src (themes: ${kit.albumThemes.join(', ')})`);
    if (im.src && !fs.existsSync(path.resolve(path.dirname(file), im.src))) err(`album.images[${i}].src`, `file not found: ${im.src}`);
  });
  if (story.album.images.length !== story.album.slots) err('album', `slots=${story.album.slots} but ${story.album.images.length} images`);
  if (!chars.has(story.player)) err('player', `unknown character "${story.player}"`);
  const playerRole = story.characters.find((c) => c.id === story.player)?.role;
  if (playerRole && playerRole !== 'player') warnings.push(`player "${story.player}" has role ${playerRole}`);
  const scenes = new Map(story.scenes.map((s) => [s.id, s]));
  const its = new Map();
  const tokenCheck = (where, text) => { for (const m of text.matchAll(/\{([a-z0-9_]+)\}/gi)) if (m[1] !== 'lb' && m[1] !== 'rb' && !chars.has(m[1])) err(where, `text token {${m[1]}} is not a character id`); };
  for (const r of ['lb', 'rb']) if (chars.has(r)) err('characters', `character id "${r}" is reserved for the brace escape token {${r}}`);
  const lineCheck = (where, lines) => (lines ?? []).forEach((l, j) => { if (!chars.has(l.speaker)) err(`${where}[${j}].speaker`, `unknown character "${l.speaker}"`); tokenCheck(`${where}[${j}].text`, l.text); });

  // ---- scenes / exits / interactables / placement
  for (const [si, s] of story.scenes.entries()) {
    const W = `scenes[${si}](${s.id})`;
    const L = kit.layouts[s.layout];
    if (!L) { err(`${W}.layout`, `unknown layout "${s.layout}" (have ${Object.keys(kit.layouts).join(', ')})`); continue; }
    const solid = L.solid.map((r) => [...r].map((c) => c === '1'));
    const occupied = [];
    for (const [ii, it] of s.interactables.entries()) {
      const w = `${W}.interactables[${ii}](${it.id})`;
      if (its.has(it.id)) err(w, `duplicate interactable id "${it.id}" (also in scene ${its.get(it.id).scene})`);
      its.set(it.id, { ...it, scene: s.id });
      const a = L.anchors[it.anchor];
      if (!a) { err(`${w}.anchor`, `anchor "${it.anchor}" not in layout "${s.layout}" (anchors: ${Object.keys(L.anchors).join(', ')})`); continue; }
      let fw = 1, fh = 1;
      if (it.kind === 'npc') { if (!it.character || !chars.has(it.character)) err(`${w}.character`, `unknown character "${it.character}"`); }
      else if (!it.sprite) err(`${w}.sprite`, 'object interactables need a sprite');
      if (it.sprite) { const p = kit.props[it.sprite]; if (!p) err(`${w}.sprite`, `unknown prop sprite "${it.sprite}"`); else { fw = Math.max(1, p.footprint[2]); fh = Math.max(1, p.footprint[3]); } }
      for (let y = a[1]; y < a[1] + fh; y++) for (let x = a[0]; x < a[0] + fw; x++) {
        if (y >= L.h || x >= L.w || solid[y][x]) err(`${w}.anchor`, `footprint tile (${x},${y}) overlaps a wall/prop in layout "${s.layout}"`);
        if (occupied.some(([ox, oy]) => ox === x && oy === y)) err(`${w}.anchor`, `footprint tile (${x},${y}) overlaps another interactable`);
        occupied.push([x, y]);
      }
      if (it.replay && !story.minigames[it.replay]) err(`${w}.replay`, `unknown minigame "${it.replay}"`);
      for (const k of ['before', 'idle', 'trigger']) lineCheck(`${w}.${k}`, it[k]);
    }
    for (const [ox, oy] of occupied) solid[oy][ox] = true;
    for (const [ei, ex] of s.exits.entries()) {
      const w = `${W}.exits[${ei}](${ex.id})`;
      uniq('exit', ex.id, w);
      if (!L.exits[ex.zone]) err(`${w}.zone`, `zone "${ex.zone}" not in layout "${s.layout}" (zones: ${Object.keys(L.exits).join(', ')})`);
      const to = scenes.get(ex.to);
      if (!to) err(`${w}.to`, `unknown scene "${ex.to}"`);
      else if (kit.layouts[to.layout] && !kit.layouts[to.layout].spawns[ex.spawn]) err(`${w}.spawn`, `spawn "${ex.spawn}" not in layout "${to.layout}" (spawns: ${Object.keys(kit.layouts[to.layout].spawns).join(', ')})`);
      if (ex.requires && !story.steps.some((st) => st.id === ex.requires)) err(`${w}.requires`, `unknown step "${ex.requires}"`);
      if (ex.lockedText) tokenCheck(`${w}.lockedText`, ex.lockedText);
    }
    // reachability from every spawn used to enter this scene
    const entries = Object.entries(L.spawns).filter(([n]) => story.scenes.some((o) => o.exits.some((e) => e.to === s.id && e.spawn === n)) || (story.start.scene === s.id && story.start.spawn === n));
    for (const [sn, sp] of entries) {
      if (solid[sp[1]]?.[sp[0]]) { err(`${W}`, `spawn "${sn}" is on a blocked tile`); continue; }
      const seen = new Set([`${sp[0]},${sp[1]}`]); const q = [[sp[0], sp[1]]];
      while (q.length) { const [x, y] = q.shift(); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= L.w || ny >= L.h || solid[ny][nx] || seen.has(`${nx},${ny}`)) continue; seen.add(`${nx},${ny}`); q.push([nx, ny]); } }
      for (const it of s.interactables) {
        const a = L.anchors[it.anchor]; if (!a) continue;
        let fw = 1, fh = 1; if (it.sprite && kit.props[it.sprite]) { fw = Math.max(1, kit.props[it.sprite].footprint[2]); fh = Math.max(1, kit.props[it.sprite].footprint[3]); }
        let ok = false;
        for (let y = a[1] - 1; y <= a[1] + fh && !ok; y++) for (let x = a[0] - 1; x <= a[0] + fw && !ok; x++) if (seen.has(`${x},${y}`)) ok = true;
        if (!ok) err(`${W}.interactables(${it.id})`, `not reachable from spawn "${sn}"`);
      }
      for (const ex of s.exits) { const z = L.exits[ex.zone]; if (!z) continue; const [x, y, w, h] = z.rect; let ok = false; for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (seen.has(`${xx},${yy}`)) ok = true; if (!ok) err(`${W}.exits(${ex.id})`, `zone "${ex.zone}" not reachable from spawn "${sn}"`); }
    }
  }
  if (!scenes.has(story.start.scene)) err('start.scene', `unknown scene "${story.start.scene}"`);
  else if (!kit.layouts[scenes.get(story.start.scene).layout]?.spawns[story.start.spawn]) err('start.spawn', `spawn "${story.start.spawn}" not in start scene layout`);

  // ---- steps
  const chapterIdx = new Map(story.chapters.map((c, i) => [c.id, i]));
  let lastCh = 0;
  const stepIdx = new Map(story.steps.map((s, i) => [s.id, i]));
  const awarded = new Map();
  for (const [i, st] of story.steps.entries()) {
    const w = `steps[${i}](${st.id})`;
    if (!chapterIdx.has(st.chapter)) err(`${w}.chapter`, `unknown chapter "${st.chapter}"`);
    else { if (chapterIdx.get(st.chapter) < lastCh) err(`${w}.chapter`, 'chapters must not go backwards in step order'); lastCh = chapterIdx.get(st.chapter); }
    if (!scenes.has(st.scene)) err(`${w}.scene`, `unknown scene "${st.scene}"`);
    tokenCheck(`${w}.title`, st.title); if (st.hint) tokenCheck(`${w}.hint`, st.hint);
    const t = st.trigger;
    const needIt = (id, wh) => { const it = its.get(id); if (!it) err(wh, `unknown interactable "${id}"`); else if (it.scene !== st.scene) err(wh, `interactable "${id}" is in scene "${it.scene}", step is in "${st.scene}"`); return it; };
    if (t.type === 'enter') { if (!scenes.has(t.target)) err(`${w}.trigger.target`, `unknown scene "${t.target}"`); }
    else if (t.type === 'interact_all') { if (!t.targets) err(`${w}.trigger.targets`, 'required'); else t.targets.forEach((x, j) => needIt(x, `${w}.trigger.targets[${j}]`)); }
    else {
      if (!t.target) err(`${w}.trigger.target`, 'required'); else {
        const it = needIt(t.target, `${w}.trigger.target`);
        if (t.type === 'minigame' && !story.minigames[t.via]) err(`${w}.trigger.via`, `unknown minigame "${t.via}"`);
        if (t.type === 'album' && it && it.action !== 'album') warnings.push(`${w}: album step target "${t.target}" has no action:"album"`);
      }
    }
    for (const r of st.requires ?? []) { if (!stepIdx.has(r)) err(`${w}.requires`, `unknown step "${r}"`); else if (stepIdx.get(r) >= i) err(`${w}.requires`, `"${r}" is not an earlier step (cycle / order error)`); }
    if (st.visualAction) {
      const va = st.visualAction;
      for (const k of ['actor', 'target']) if (va[k] && !chars.has(va[k])) err(`${w}.visualAction.${k}`, `unknown character "${va[k]}"`);
      if (va.type === 'handoff' || va.type === 'keepsake') {
        const it = va.prop && its.get(va.prop);
        if (!it) err(`${w}.visualAction.prop`, `unknown interactable "${va.prop}"`);
        else if (it.kind !== 'object') err(`${w}.visualAction.prop`, `"${va.prop}" must be an object interactable`);
        else if (it.scene !== st.scene) err(`${w}.visualAction.prop`, `"${va.prop}" is in scene "${it.scene}", step is in "${st.scene}"`);
      }
      if (va.type === 'walk_together') {
        if (!va.actor) err(`${w}.visualAction.actor`, 'walk_together needs the companion character');
        const scene = scenes.get(st.scene);
        const L = scene && kit.layouts[scene.layout];
        if (!va.destinationAnchor) err(`${w}.visualAction.destinationAnchor`, 'walk_together needs a destination anchor');
        else if (L && !L.anchors[va.destinationAnchor]) err(`${w}.visualAction.destinationAnchor`, `anchor "${va.destinationAnchor}" not in layout "${scene.layout}"`);
      }
    }
    for (const r of st.reward ?? []) { if (!collectibles.has(r)) err(`${w}.reward`, `unknown item/album id "${r}"`); if (awarded.has(r)) err(`${w}.reward`, `"${r}" already awarded by ${awarded.get(r)}`); awarded.set(r, st.id); }
    lineCheck(`${w}.lines`, st.lines); lineCheck(`${w}.done`, st.done);
  }
  for (const c of story.chapters) if (!story.steps.some((s) => s.chapter === c.id)) err(`chapters(${c.id})`, 'chapter has no steps');
  for (const im of story.album.images) if (!awarded.has(im.id)) err(`album(${im.id})`, 'never awarded by any step (album slot could never be filled)');
  // ---- minigames
  for (const [k, m] of Object.entries(story.minigames)) {
    if (m.type === 'picture_swap' && !story.album.images.some((a) => a.id === m.image)) err(`minigames.${k}.image`, `unknown album image "${m.image}"`);
    if (!story.steps.some((s) => s.trigger.via === k)) warnings.push(`minigames.${k}: not used by any step`);
  }
  // ---- ending
  for (const k of ['letterTo', 'letterFrom']) if (!chars.has(story.ending[k])) err(`ending.${k}`, `unknown character "${story.ending[k]}"`);
  tokenCheck('ending.letter', story.ending.letter); tokenCheck('ending.finale', story.ending.finale);
  story.ending.scenes.forEach((sc, i) => [sc.bg, ...sc.layers].forEach((l) => { if (!kit.endingLayers.includes(l)) err(`ending.scenes[${i}]`, `unknown layer "${l}"`); }));
  if (!story.steps.some((s) => its.get(s.trigger.target)?.action === 'ending')) err('steps', 'no step triggers the ending (an interactable with action:"ending")');

  // ---- static playthrough simulation (exits + locks + order)
  if (!errors.length) {
    const done = new Set(); let at = story.start.scene;
    const route = (from, to) => { const prev = new Map([[from, null]]); const q = [from]; while (q.length) { const s = q.shift(); if (s === to) break; for (const ex of scenes.get(s).exits) { if (ex.requires && !done.has(ex.requires)) continue; if (!prev.has(ex.to)) { prev.set(ex.to, s); q.push(ex.to); } } } return prev.has(to); };
    for (const st of story.steps) {
      const goal = st.trigger.type === 'enter' ? st.trigger.target : st.scene;
      if (!route(at, goal)) { err(`steps(${st.id})`, `main line blocked: cannot get from "${at}" to "${goal}" with the exits unlocked so far`); break; }
      at = goal; done.add(st.id);
    }
  }
  return { ok: errors.length === 0, errors, warnings, story, summary: { characters: story.characters.length, chapters: story.chapters.length, scenes: story.scenes.length, steps: story.steps.length, interactables: its.size, album: story.album.images.length, minigames: Object.keys(story.minigames).length } };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = process.argv.slice(2);
  let bad = 0;
  for (const f of files) {
    kitCache = null;
    const r = validateStory(f);
    if (r.ok) console.log(`✓ ${f}  ${JSON.stringify(r.summary)}${r.warnings.length ? '\n  warnings:\n  - ' + r.warnings.join('\n  - ') : ''}`);
    else { bad++; console.log(`✗ ${f}\n  - ${r.errors.join('\n  - ')}`); }
  }
  process.exit(bad ? 1 : 0);
}
