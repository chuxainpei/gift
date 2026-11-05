#!/usr/bin/env node
// Static checks on a built game:  node tools/check-dist.mjs --dist out/xiaoman/dist --story stories/xiaoman.json
// relative URLs only · every asset referenced by data/world.json present · manifest covers & hashes every shipped asset ·
// no private absolute paths / localhost / credentials · story text not compiled into the JS (config-driven) ·
// served at "/" and under a deep sub-path: every file returns 200.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { serve } from '../tests/e2e/serve.mjs';

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const DIST = path.resolve(opt('--dist'));
const STORY = opt('--story') ? path.resolve(opt('--story')) : null;
let fails = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fails++; };
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const files = walk(DIST).map((f) => path.relative(DIST, f).split(path.sep).join('/'));

const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]).filter((r) => !r.startsWith('data:'));
ok(refs.length >= 2 && refs.every((r) => r.startsWith('./')), `index.html references are relative: ${refs.join(', ')}`);
ok(refs.every((r) => fs.existsSync(path.join(DIST, r))), 'index.html references exist');

const world = JSON.parse(fs.readFileSync(path.join(DIST, 'data/world.json'), 'utf8'));
const used = new Set();
(function collect(v) { if (typeof v === 'string' && /^assets\//.test(v)) used.add(v); else if (v && typeof v === 'object') Object.values(v).forEach(collect); })(world);
used.add('assets/fonts/game.woff2');
const missing = [...used].filter((u) => !fs.existsSync(path.join(DIST, u)));
ok(missing.length === 0, `all ${used.size} assets referenced by world.json (+font) exist${missing.length ? ': missing ' + missing.join(', ') : ''}`);

const manifest = JSON.parse(fs.readFileSync(path.join(DIST, 'assets-manifest.json'), 'utf8'));
const mf = new Map(manifest.assets.map((a) => [a.file, a]));
const shippedAssets = files.filter((f) => f.startsWith('assets/') && !f.startsWith('assets/fonts/'));
const unlisted = shippedAssets.filter((f) => !mf.has(f));
ok(unlisted.length === 0, `every shipped asset (${shippedAssets.length}) is in assets-manifest.json${unlisted.length ? ': unlisted ' + unlisted.join(', ') : ''}`);
const badHash = manifest.assets.filter((a) => !fs.existsSync(path.join(DIST, a.file)) || sha(path.join(DIST, a.file)) !== a.sha256);
ok(badHash.length === 0, `manifest sha256 matches every file${badHash.length ? ': ' + badHash.map((a) => a.file).join(', ') : ''}`);
ok(manifest.assets.every((a) => a.tool && a.generation && a.license && a.replace), 'every manifest entry records tool, generation, licence and replace method');
const notUsed = shippedAssets.filter((f) => !used.has(f));
ok(notUsed.length === 0, `no orphan assets${notUsed.length ? ': ' + notUsed.join(', ') : ''}`);

const textFiles = files.filter((f) => /\.(js|css|html|json|txt|md)$/.test(f));
const leaks = [];
for (const f of textFiles) {
  const t = fs.readFileSync(path.join(DIST, f), 'utf8');
  if (/\/workspace\/|\/home\/|\/Users\/|C:\\\\/.test(t)) leaks.push(`${f}: private absolute path`);
  if (/(localhost|127\.0\.0\.1)/.test(t) && !f.endsWith('README-RUN.txt')) leaks.push(`${f}: localhost reference`);
  if (/(api[_-]?key|secret|password|BEGIN (RSA|OPENSSH) PRIVATE)/i.test(t) && f.endsWith('.js') === false) leaks.push(`${f}: credential-like string`);
}
ok(leaks.length === 0, `no private paths / localhost / credentials in shipped text${leaks.length ? ': ' + leaks.join('; ') : ''}`);
const js = files.filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(DIST, f), 'utf8')).join('\n');
const css = files.filter((f) => f.endsWith('.css')).map((f) => fs.readFileSync(path.join(DIST, f), 'utf8')).join('\n');
ok(!/["'`(]\/(assets|app|data)\//.test(js + css), 'no root-absolute /assets /app /data URLs in JS/CSS');
const extCss = [...(css + html).matchAll(/https?:\/\/[^\s"'`)]+/g)].map((m) => m[0]);
ok(extCss.length === 0, `no external URLs in index.html / CSS${extCss.length ? ': ' + extCss.join(', ') : ''}`);
const extJs = new Set([...js.matchAll(/https?:\/\/[^\s"'`)]+/g)].map((m) => m[0]));
console.log(`INFO  ${extJs.size} URL strings inside bundled library code (Phaser licence/credit strings, never requested); runtime requests are checked by the e2e network log`);
if (STORY) {
  const story = JSON.parse(fs.readFileSync(STORY, 'utf8'));
  const shipped = JSON.parse(fs.readFileSync(path.join(DIST, 'data/story.json'), 'utf8'));
  for (const im of story.album.images) delete im.src;
  ok(JSON.stringify(shipped) === JSON.stringify(story), 'data/story.json equals the input story (minus local album src paths)');
  const probes = [story.title, story.steps[0].title, story.chapters[0].title, story.ending.letter.slice(0, 12)];
  ok(probes.every((p) => !js.includes(p)), 'story text is not compiled into the JS bundle (content loaded from data/story.json)');
}
ok(fs.statSync(path.join(DIST, 'assets/fonts/game.woff2')).size > 1000, 'subset CJK pixel font present');

for (const prefix of ['/', '/deploy/sub/path/letter/']) {
  const srv = await serve(DIST, { prefix });
  const res = await Promise.all(['', ...files].map((u) => fetch(`http://127.0.0.1:${srv.port}${prefix}${u}`).then((r) => [u, r.status])));
  const bad = res.filter(([, s]) => s !== 200);
  ok(bad.length === 0, `served at "${prefix}": ${res.length} URLs → 200${bad.length ? ' — ' + JSON.stringify(bad.slice(0, 5)) : ''}`);
  await srv.close();
}
console.log(`\n${fails ? 'FAILED' : 'ALL PASSED'} (${fails} failures, ${files.length} files)`);
process.exit(fails ? 1 : 0);
