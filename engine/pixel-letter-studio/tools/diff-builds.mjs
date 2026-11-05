#!/usr/bin/env node
// Prove a variant build differs only by content:  node tools/diff-builds.mjs out/xiaoman out/variant-xiaoyu
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const [A, B] = process.argv.slice(2).map((p) => path.resolve(p));
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = (root) => new Map(walk(path.join(root, 'dist')).map((f) => [path.relative(path.join(root, 'dist'), f), sha(f)]));
const fa = files(A), fb = files(B);
const changed = [...fa.keys()].filter((k) => fb.has(k) && fa.get(k) !== fb.get(k)).sort();
const only = [...fa.keys()].filter((k) => !fb.has(k)).concat([...fb.keys()].filter((k) => !fa.has(k)));
const sa = JSON.parse(fs.readFileSync(path.join(A, 'dist/data/story.json'), 'utf8'));
const sb = JSON.parse(fs.readFileSync(path.join(B, 'dist/data/story.json'), 'utf8'));
const diffs = [];
(function cmp(x, y, p) {
  if (typeof x !== 'object' || x === null || typeof y !== 'object' || y === null) { if (JSON.stringify(x) !== JSON.stringify(y)) diffs.push({ path: p, main: x, variant: y }); return; }
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) cmp(x[k], y[k], `${p}${Array.isArray(x) ? `[${k}]` : `.${k}`}`);
})(sa, sb, 'story');
const jsA = [...fa.keys()].filter((k) => k.startsWith('app/')).map((k) => fa.get(k)).sort().join();
const jsB = [...fb.keys()].filter((k) => k.startsWith('app/')).map((k) => fb.get(k)).sort().join();
const metaA = JSON.parse(fs.readFileSync(path.join(A, 'dist/data/build.json'), 'utf8'));
const metaB = JSON.parse(fs.readFileSync(path.join(B, 'dist/data/build.json'), 'utf8'));
const out = {
  main: path.basename(A), variant: path.basename(B),
  storyFieldDiffs: diffs,
  changedFiles: changed, filesOnlyInOne: only,
  sameEngineBundle: jsA === jsB,
  artifactIds: [metaA.artifactId, metaB.artifactId],
  templateHashEqual: metaA.templateHash === metaB.templateHash,
};
console.log(JSON.stringify(out, null, 2));
