# Pixel Letter Studio · 像素来信生产线

One story file in → one playable, deployable pixel narrative web game out, with a real-browser playthrough as the
acceptance gate. First work produced with it: **《给小满的一封像素来信》** (original short, fictional 小满 & 阿澈).

```bash
npm run produce -- --story stories/xiaoman.json --out out/xiaoman            # full line incl. 3 browser runs + video
npm run produce -- --story stories/variant-xiaoyu.json --out out/variant-xiaoyu --e2e desktop --no-video
npm run serve -- out/xiaoman/dist --port 8080                                  # local preview → http://127.0.0.1:8080/
npm run serve -- out/xiaoman/dist --port 8080 --prefix /games/letter/          # same build under a sub-path
```

All commands above were run in this environment; their logs are in `out/<name>/logs/` and `out/<name>/production-run.json`.

## Requirements
* Node 22 (`npm ci` installs Phaser 3.90, TypeScript 5.8, Vite 6, Ajv 8, playwright-core 1.56 from `package-lock.json`)
* Python 3 with Pillow, fontTools (`pyftsubset`) and brotli (`pip install pillow fonttools brotli`)
* Chromium for the playthrough (`/usr/bin/chromium`, override with `CHROMIUM=/path`); ffmpeg for the mp4 (optional, `--no-video`)

## What `produce` does (each stage → `out/<name>/logs/NN-stage.log`)
| # | stage | tool | fails when |
|---|---|---|---|
| 1 | validate | `tools/validate.mjs` (Ajv schema `schema/story.schema.json` + semantic checks) | bad JSON/schema, duplicate ids, unknown scene / exit zone / spawn / anchor / character / sprite / item / album id / minigame, unknown `{name}` token or speaker, anchor on a wall, interactable or exit unreachable from a spawn, step order cycle, album slot never awarded, **main line not completable** (static simulation through exits and locks) |
| 2 | validator-selftest | `tests/validator-selftest.mjs` | any of 10 deliberately broken copies (written to `out/<name>/selftest-fixtures/`; xiaoman-based reference copies kept in `stories/invalid/`) is accepted |
| 3 | assets | `tools/make_assets.py` → `stage/assets/**`, `stage/data/world.json`, `stage/assets-manifest.json` | — |
| 4 | font | `tools/make_font.py` (subset of OFL Fusion Pixel 12px to the characters this build uses) | — |
| 5 | assemble | story + `data/build.json` (input/template/asset hashes, artifactId) + licences | — |
| 6 | typecheck | `tsc --noEmit` | type errors |
| 7 | build | `vite build` with `base: './'` (relative URLs → works at `/` and under any sub-path) | build errors |
| 8 | check-dist | `tools/check-dist.mjs` | non-relative URL, missing/orphan/unhashed asset, private path or localhost in shipped text, story text compiled into JS, any file ≠ 200 when served at `/` or `/deploy/sub/path/letter/` |
| 9 | e2e-desktop / e2e-mobile / e2e-resume | `tests/e2e/playthrough.mjs` | any step of the main line not reached by real input, console/page error, failed or cross-origin request |
| 10 | zip | `tools/zipdir.py` → `out/<name>/<story-id>-game.zip` (sorted entries, fixed timestamps) | — |

`--skip-e2e`, `--e2e desktop,mobile,resume`, `--no-video` select browser runs.

## The browser playthrough (no state injection)
`tests/e2e/playthrough.mjs` reads the story shipped in the dist and plays **every step in order** with real input only:
held arrow/WASD keys and `E`/Space (desktop, 1280×720) or CDP touch events on the on-screen D-pad and E button
(mobile, 390×844 iPhone emulation, served under a sub-path). `window.__PIXELLETTER__` is a frozen read-only probe
(position, collision grid for path planning, modal name, progress snapshot); the script never writes game state or
localStorage. Mini-games are played by clicking/tapping the pieces and the spin button. It also checks: prerequisites
cannot be skipped, a locked exit blocks, album/photo viewer open/next/close, wheel result equals the segment under the
pointer, letter → cartoon interlude → finale, restart needs confirmation, save → reload → 继续 restores scene, position,
steps, items and partial progress, music toggle stops/starts music, audio only starts after the first click.
Desktop runs record `playthrough.mp4` (CDP screencast → ffmpeg).

## Story file (`stories/*.json`, schema v2)
* `characters[]` — `name` (used everywhere via `{id}` tokens in any text), `role`, `look` (skin/hair/top/bottom colours,
  `hairStyle` short|long|bob|bun|ponytail, `skirt`, `bow`, `glasses`, `cap`). Sprites, portraits, album illustrations and
  ending cartoon figures are all generated from `look`.
* `chapters[]` — `period` + `title` + `goal` → chapter card `01 / 04 · 童年时期` and the HUD.
* `scenes[]` — `layout` (town, campus, classroom, library, memory_home, celebration in `tools/art/layouts.py`),
  `exits[]` (layout zone → scene/spawn, optional `requires` step + `lockedText`), `interactables[]` (npc/object on a named
  layout anchor, `before` / `idle` / `trigger` dialogue, `action: album|ending`, `replay` minigame).
* `steps[]` — the quest line in order: `title`, `hint`, `trigger` (`interact`, `interact_all`, `enter`, `minigame`,
  `album`), optional `requires`, `lines`, `done`, `reward` (items or album ids).
* `album.images[]` — 6 slots: `theme` (generated illustration) **or `src`: path to your own image** (centre-cropped to 4:3,
  640×480; recorded as `user-file` in the manifest). `stories/variant-xiaoyu.json` uses this for slot 6.
* `minigames` — `picture_swap` (cols × rows, image = album id) and `fortune_spin` (2–6 prizes, N spins).
* `ending` — letter, `scenes[]` of cartoon layers + captions, finale line.

Change a name: edit `characters[].name`. Change quest text: edit `steps[].title/hint`. No engine code changes needed —
the bundle is identical for every story (`check-dist` proves story text is not compiled into the JS).

## How things are made
* **Engine**: Phaser 3 scene (`game/src/game/WorldScene.ts`) for the walkable map — 4-direction movement with
  tile collision + corner assist, y-sorted props/characters, NPCs, quest marker "!", `E` prompt bubble, exit arrows;
  DOM UI (`game/src/ui/*`) for HUD, dialogue, album, mini-games, menus and ending. Renderer is **Phaser CANVAS** by
  default: the scenes have few sprites and the canvas path measured 58 fps vs 12 fps for WebGL under software GL in
  headless Chromium, so the tested configuration is the shipped one (`?renderer=webgl` switches).
* **Art**: 100 % procedural PIL pixel art (`tools/art/*.py`): tiles/autotile edges, 49 props, 12 character sheets,
  6 album illustrations (160×120 pixel scenes), title key art. Every file is in `assets-manifest.json` with tool,
  generation method, inputs, sha256, licence and how to replace it.
* **Ending style shift**: soft, rounded **2D** figures and rooms drawn at 2× and LANCZOS-downsampled (non-pixel), shown
  as layered PNGs animated with CSS transforms (sway, steam, rain, twinkle) after a pixel-block dissolve. Pre-rendered 2D —
  not 3D.
* **Audio**: procedural chiptune theme + ending theme + 8 SFX (pure-python synth). Starts only after the first click;
  music / SFX toggles persist.
* **Text**: subset of Fusion Pixel 12px (OFL-1.1) bundled as woff2, CSS fallback to system CJK fonts.
* **Save**: localStorage key `pixelletter:<storyId>:<artifactId>`, autosave on every step, scene change, every 2.5 s
  of movement and on page hide; 继续 restores exact position.

## Where this came from (base project)
Copied from the earlier `gift-factory` project (not modified there): `package.json`/`package-lock.json` and its
`node_modules` (same toolchain, works offline), `tests/e2e/serve.mjs`, `tools/zipdir.py`, and the *approach* of its
playthrough (BFS over a read-only collision probe + held real keys/CDP touch) and dist checks. Its quiz/flower game
model, map, assets and OpenGame vendor code were **not** reused: this game has a different content model
(chapters/scenes/steps/album/mini-games), so the runtime, story schema, validator, asset generators and tests here are new.

## Layout
`stories/` inputs (+ `invalid/` fixtures, `photos/` replacement image) · `schema/` · `tools/` pipeline + art ·
`game/` runtime template · `tests/` validator self-test + e2e · `vendor/fonts/` font + licences · `out/` build outputs (not in source zip).

## Known limits
* Layouts are a fixed kit of 6 hand-coded maps; a new map means adding a function in `tools/art/layouts.py`.
* No AI image generation / photo-to-sprite; album photos are swapped in as-is.
* Tested in headless Chromium only (desktop + iPhone emulation); no real-device or Safari/Firefox run.
