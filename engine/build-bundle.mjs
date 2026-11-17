#!/usr/bin/env node
// Build the shared engine bundle ONCE per templateVersion (H3 "共享引擎 + 每单数据/素材").
// The bundle contains no story text (the engine fetches ./data/story.json at runtime), so every gift version reuses it.
//   node engine/build-bundle.mjs            → engine/bundle/<templateVersion>/{index.html, app/*, bundle.json}
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENGINE = path.join(HERE, 'pixel-letter-studio');
const catalog = JSON.parse(fs.readFileSync(path.join(HERE, '../packages/gift-contract/catalog.json'), 'utf8'));
const OUT = path.join(HERE, 'bundle', catalog.templateVersion);
fs.rmSync(OUT, { recursive: true, force: true });
const r = spawnSync(path.join(ENGINE, 'node_modules/.bin/vite'), ['build', '-c', 'game/vite.config.ts', '--mode', 'gift', '--logLevel', 'warn'], { cwd: ENGINE, env: { ...process.env, OUT_DIR: OUT }, encoding: 'utf8' });
process.stdout.write(r.stdout); process.stderr.write(r.stderr);
if (r.status !== 0) process.exit(r.status);
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = walk(OUT).map((f) => ({ file: path.relative(OUT, f), sha256: crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') })).sort((a, b) => a.file.localeCompare(b.file));
const srcFiles = walk(path.join(ENGINE, 'game')).sort();
const sourceHash = crypto.createHash('sha256').update(srcFiles.map((f) => `${path.relative(ENGINE, f)}:${crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')}`).join('\n')).digest('hex');
const meta = { templateVersion: catalog.templateVersion, engineSourceHash: sourceHash, files, bundleHash: crypto.createHash('sha256').update(files.map((f) => `${f.file}:${f.sha256}`).join('\n')).digest('hex') };
fs.writeFileSync(path.join(OUT, 'bundle.json'), JSON.stringify(meta, null, 1));
console.log(`bundle ${catalog.templateVersion} → ${path.relative(process.cwd(), OUT)} (${files.length} files, bundleHash ${meta.bundleHash.slice(0, 16)})`);
