#!/usr/bin/env node
// One entry for the whole production line:
//   node tools/produce.mjs --story stories/xiaoman.json --out out/xiaoman [--skip-e2e] [--e2e desktop,mobile,resume] [--no-video]
// Stages: validate → assets → font → assemble → typecheck → build → check-dist → e2e playthroughs → zip.
// Every stage writes <out>/logs/NN-<stage>.log; <out>/production-run.json records command, exit code and duration.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const storyArg = opt('--story');
const outArg = opt('--out');
if (!storyArg || !outArg) { console.error('usage: produce.mjs --story <story.json> --out <dir> [--skip-e2e] [--e2e desktop,mobile,resume] [--no-video]'); process.exit(2); }
const STORY = path.resolve(storyArg);
const OUT = path.resolve(outArg);
const skipE2E = args.includes('--skip-e2e');
const e2eModes = (opt('--e2e', 'desktop,mobile,resume')).split(',').filter(Boolean);
const video = !args.includes('--no-video');
const STAGE = path.join(OUT, 'stage'), DIST = path.join(OUT, 'dist'), LOGS = path.join(OUT, 'logs'), EVID = path.join(OUT, 'evidence');
for (const d of [STAGE, DIST, LOGS, EVID]) fs.rmSync(d, { recursive: true, force: true });
fs.mkdirSync(LOGS, { recursive: true });

const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const walk = (d) => fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : [];
const run = { story: path.relative(ROOT, STORY), out: path.relative(ROOT, OUT), startedAt: new Date().toISOString(), node: process.version, stages: [] };
let n = 0;
function stage(name, cmd, argv, env = {}) {
  const log = path.join(LOGS, `${String(++n).padStart(2, '0')}-${name}.log`);
  const t0 = Date.now();
  process.stdout.write(`▶ ${name.padEnd(16)} `);
  const r = spawnSync(cmd, argv, { cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const text = `$ ${[cmd, ...argv].map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}\n${Object.keys(env).length ? `env: ${JSON.stringify(env)}\n` : ''}\n${r.stdout ?? ''}${r.stderr ? `\n--- stderr ---\n${r.stderr}` : ''}\nexit ${r.status}\n`;
  fs.writeFileSync(log, text);
  const rec = { name, command: [cmd, ...argv].join(' '), exitCode: r.status, ms: Date.now() - t0, log: path.relative(OUT, log) };
  run.stages.push(rec);
  console.log(`${r.status === 0 ? 'ok ' : 'FAIL'} ${String(rec.ms).padStart(6)} ms  → ${rec.log}`);
  if (r.status !== 0) {
    console.log((r.stdout || '').split('\n').slice(-25).join('\n'));
    if (r.stderr) console.log(r.stderr.split('\n').slice(-15).join('\n'));
    finish(1);
  }
  return r;
}
function finish(code) {
  run.finishedAt = new Date().toISOString(); run.exitCode = code;
  fs.writeFileSync(path.join(OUT, 'production-run.json'), JSON.stringify(run, null, 2) + '\n');
  console.log(code ? `\n✗ production FAILED (see ${path.relative(ROOT, LOGS)})` : `\n✓ production complete → ${path.relative(ROOT, OUT)}`);
  process.exit(code);
}

// 1 validate (schema + references + placement + main-line simulation)
stage('validate', 'node', ['tools/validate.mjs', STORY]);
stage('validator-selftest', 'node', ['tests/validator-selftest.mjs', STORY, path.join(OUT, 'selftest-fixtures')]);
// 2 assets (procedural art, maps, album, ending layers, audio) + manifest
stage('assets', 'python3', ['tools/make_assets.py', '--story', STORY, '--out', STAGE]);
// 3 font subset (OFL Fusion Pixel → only the characters this build uses)
stage('font', 'python3', ['tools/make_font.py', '--story', STORY, '--out', path.join(STAGE, 'assets/fonts/game.woff2')]);
// 4 assemble: story + build meta + licences into the stage dir
{
  const t0 = Date.now();
  const log = path.join(LOGS, `${String(++n).padStart(2, '0')}-assemble.log`);
  const story = JSON.parse(fs.readFileSync(STORY, 'utf8'));
  const storyBytes = fs.readFileSync(STORY);
  const inputHash = sha256(storyBytes);
  const templateFiles = [...walk(path.join(ROOT, 'game')).filter((f) => !f.includes('dist-tmp')), ...walk(path.join(ROOT, 'tools/art')).filter((f) => f.endsWith('.py')), path.join(ROOT, 'tools/make_assets.py'), path.join(ROOT, 'package-lock.json')].sort();
  const templateHash = sha256(templateFiles.map((f) => `${path.relative(ROOT, f)}:${sha256(fs.readFileSync(f))}`).join('\n'));
  const assetsHash = sha256(walk(path.join(STAGE, 'assets')).sort().map((f) => `${path.relative(STAGE, f)}:${sha256(fs.readFileSync(f))}`).join('\n'));
  const artifactId = sha256(`${templateHash}|${inputHash}|${assetsHash}`).slice(0, 16);
  fs.mkdirSync(path.join(STAGE, 'data'), { recursive: true });
  fs.copyFileSync(STORY, path.join(STAGE, 'data/story.json'));
  // user-supplied album photos are already copied/processed by the assets stage; strip local src paths from the shipped story
  const shipped = JSON.parse(fs.readFileSync(path.join(STAGE, 'data/story.json'), 'utf8'));
  for (const im of shipped.album.images) delete im.src;
  fs.writeFileSync(path.join(STAGE, 'data/story.json'), JSON.stringify(shipped, null, 1) + '\n');
  const meta = { storyId: story.id, title: story.title, inputHash, templateHash, assetsHash, artifactId, builtAt: new Date().toISOString() };
  fs.writeFileSync(path.join(STAGE, 'data/build.json'), JSON.stringify(meta, null, 2) + '\n');
  fs.mkdirSync(path.join(STAGE, 'licenses'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'vendor/fonts/OFL-fusion-pixel.txt'), path.join(STAGE, 'licenses/OFL-fusion-pixel-font.txt'));
  fs.copyFileSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'), path.join(STAGE, 'licenses/THIRD_PARTY_NOTICES.md'));
  fs.writeFileSync(path.join(STAGE, 'README-RUN.txt'), [
    `${story.title}  (story ${story.id}, artifact ${artifactId})`, '',
    'Static web game. Browsers block fetch() on file://, so serve this folder over HTTP:', '',
    '  python3 -m http.server 8000        # then open http://localhost:8000/', '',
    'All URLs are relative: the folder works at a domain root or under any sub-path.',
    'Progress is saved in localStorage; controls: WASD/arrows + E (desktop), on-screen D-pad + E (touch).', '',
  ].join('\n'));
  const msg = `story ${path.relative(ROOT, STORY)} sha256=${inputHash}\ntemplateHash=${templateHash}\nassetsHash=${assetsHash}\nartifactId=${artifactId}\nfiles in stage: ${walk(STAGE).length}\n`;
  fs.writeFileSync(log, msg + 'exit 0\n');
  run.meta = meta;
  run.stages.push({ name: 'assemble', command: 'internal (tools/produce.mjs)', exitCode: 0, ms: Date.now() - t0, log: path.relative(OUT, log) });
  console.log(`▶ ${'assemble'.padEnd(16)} ok  ${String(Date.now() - t0).padStart(6)} ms  artifact=${artifactId}`);
}
// 5 typecheck  6 build (relative base)  7 static checks
stage('typecheck', path.join(ROOT, 'node_modules/.bin/tsc'), ['--noEmit', '-p', 'tsconfig.json']);
stage('build', path.join(ROOT, 'node_modules/.bin/vite'), ['build', '-c', 'game/vite.config.ts', '--logLevel', 'info'], { STAGE_DIR: STAGE, OUT_DIR: DIST });
stage('check-dist', 'node', ['tools/check-dist.mjs', '--dist', DIST, '--story', STORY]);
// 8 real-browser playthroughs on the built dist
if (!skipE2E) {
  for (const m of e2eModes) {
    const extra = m === 'desktop' && video ? ['--video'] : [];
    stage(`e2e-${m}`, 'node', ['tests/e2e/playthrough.mjs', '--dist', DIST, '--out', path.join(EVID, m), '--mode', m, ...extra]);
  }
} else run.stages.push({ name: 'e2e', skipped: true });
// 9 package
const story = JSON.parse(fs.readFileSync(STORY, 'utf8'));
stage('zip', 'python3', ['tools/zipdir.py', DIST, path.join(OUT, `${story.id}-game.zip`), story.id]);
if (!skipE2E) stage('release-smoke', 'node', ['tests/e2e/release-smoke.mjs', path.join(OUT, `${story.id}-game.zip`)]);
run.outputs = { dist: path.relative(ROOT, DIST), zip: path.relative(ROOT, path.join(OUT, `${story.id}-game.zip`)), zipSha256: sha256(fs.readFileSync(path.join(OUT, `${story.id}-game.zip`))), evidence: path.relative(ROOT, EVID) };
finish(0);
