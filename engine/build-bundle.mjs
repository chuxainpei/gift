#!/usr/bin/env node
// Build the shared engine bundle ONCE per templateVersion (H3 "共享引擎 + 每单数据/素材").
// The bundle contains no story text (the engine fetches ./data/story.json at runtime), so every gift version reuses it.
//   node engine/build-bundle.mjs            → engine/bundle/<templateVersion>/{index.html, app/*, bundle.json}
// Also syncs public sample players: free-short & track use gift mode; history uses full mode (cartoon ending + finale).
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENGINE = path.join(HERE, 'pixel-letter-studio');
const VITE = path.join(ENGINE, 'node_modules/.bin/vite');
const SAMPLES = path.join(HERE, '../apps/web/public/sample');
const catalog = JSON.parse(fs.readFileSync(path.join(HERE, '../packages/gift-contract/catalog.json'), 'utf8'));
const OUT = path.join(HERE, 'bundle', catalog.templateVersion);
fs.rmSync(OUT, { recursive: true, force: true });
const runVite = (outDir, extraArgs = []) => {
  const r = spawnSync(VITE, ['build', '-c', 'game/vite.config.ts', ...extraArgs, '--logLevel', 'warn'], { cwd: ENGINE, env: { ...process.env, OUT_DIR: outDir }, encoding: 'utf8' });
  process.stdout.write(r.stdout); process.stderr.write(r.stderr);
  if (r.status !== 0) process.exit(r.status);
};
runVite(OUT, ['--mode', 'gift']);
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = walk(OUT).map((f) => ({ file: path.relative(OUT, f), sha256: crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') })).sort((a, b) => a.file.localeCompare(b.file));
const srcFiles = walk(path.join(ENGINE, 'game')).sort();
const sourceHash = crypto.createHash('sha256').update(srcFiles.map((f) => `${path.relative(ENGINE, f)}:${crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')}`).join('\n')).digest('hex');
const meta = { templateVersion: catalog.templateVersion, engineSourceHash: sourceHash, files, bundleHash: crypto.createHash('sha256').update(files.map((f) => `${f.file}:${f.sha256}`).join('\n')).digest('hex') };
fs.writeFileSync(path.join(OUT, 'bundle.json'), JSON.stringify(meta, null, 1));
console.log(`bundle ${catalog.templateVersion} → ${path.relative(process.cwd(), OUT)} (${files.length} files, bundleHash ${meta.bundleHash.slice(0, 16)})`);

const syncSamplePlayer = (fromDir, sampleDir) => {
  if (!fs.existsSync(sampleDir)) return;
  fs.rmSync(path.join(sampleDir, 'app'), { recursive: true, force: true });
  fs.cpSync(path.join(fromDir, 'app'), path.join(sampleDir, 'app'), { recursive: true });
  fs.copyFileSync(path.join(fromDir, 'index.html'), path.join(sampleDir, 'index.html'));
  const storyFile = path.join(sampleDir, 'data/story.json');
  const fontOut = path.join(sampleDir, 'assets/fonts/game.woff2');
  if (fs.existsSync(storyFile)) {
    const py = process.env.PYTHON || 'python3';
    const fr = spawnSync(py, [path.join(ENGINE, 'tools/make_font.py'), '--story', storyFile, '--out', fontOut], { cwd: ENGINE, encoding: 'utf8' });
    if (fr.status !== 0) { process.stderr.write(fr.stderr); process.exit(fr.status); }
  }
};
for (const name of ['free-short', 'track']) syncSamplePlayer(OUT, path.join(SAMPLES, name));
const fullTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pls-full-'));
try {
  runVite(fullTmp);
  const histDir = path.join(SAMPLES, 'history');
  syncSamplePlayer(fullTmp, histDir);
  // Ensure sample/history has its soft-cartoon ending layers in assets/ending + data/world.json
  const histWorldPath = path.join(histDir, 'data/world.json');
  if (fs.existsSync(histWorldPath)) {
    const hw = JSON.parse(fs.readFileSync(histWorldPath, 'utf8'));
    if (!hw.ending || !Object.keys(hw.ending).length || !fs.existsSync(path.join(histDir, 'assets/ending/bg_kitchen.png'))) {
      const py = process.env.PYTHON || 'python3';
      const ar = spawnSync(py, [path.join(ENGINE, 'tools/make_assets.py'), '--story', path.join(histDir, 'data/story.json'), '--out', fullTmp], { cwd: ENGINE, encoding: 'utf8' });
      if (ar.status !== 0) { process.stderr.write(ar.stderr); process.exit(ar.status); }
      fs.rmSync(path.join(histDir, 'assets/ending'), { recursive: true, force: true });
      fs.cpSync(path.join(fullTmp, 'assets/ending'), path.join(histDir, 'assets/ending'), { recursive: true });
      const genWorld = JSON.parse(fs.readFileSync(path.join(fullTmp, 'data/world.json'), 'utf8'));
      hw.ending = genWorld.ending;
      fs.writeFileSync(histWorldPath, JSON.stringify(hw));
    }
  }
  console.log('samples synced: free-short, track (gift mode) + history (full mode)');
} finally {
  fs.rmSync(fullTmp, { recursive: true, force: true });
}
