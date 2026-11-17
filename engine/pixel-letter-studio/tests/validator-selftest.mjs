#!/usr/bin/env node
// Validator self-test: regenerates broken copies of a valid story and asserts that each one is REJECTED with a
// locatable message, and that the original passes.   node tests/validator-selftest.mjs stories/xiaoman.json [fixtureDir]
// Broken fixtures are build artefacts: they go to <fixtureDir> (default out/selftest/<story-basename>), never into
// stories/ — so a variant run can no longer overwrite the checked-in reference fixtures in stories/invalid/.
import fs from 'node:fs';
import path from 'node:path';
import { validateStory, ROOT } from '../tools/validate.mjs';

const src = process.argv[2] || 'stories/xiaoman.json';
const base = () => JSON.parse(fs.readFileSync(src, 'utf8'));
const dir = path.resolve(process.argv[3] || path.join(ROOT, 'out/selftest', path.basename(src, '.json')));
const srcDir = path.dirname(path.resolve(src));
fs.mkdirSync(dir, { recursive: true });
const cases = {
  'bad-exit-scene': (s) => { s.scenes[0].exits[0].to = 'campuss'; },
  'bad-reward-item': (s) => { s.steps[1].reward = ['memory_99']; },
  'missing-anchor': (s) => { s.scenes[2].interactables[0].anchor = 'cake_stand'; },
  'step-order-cycle': (s) => { s.steps[3].requires = ['s09']; },
  'bad-step-target': (s) => { s.steps[0].trigger.target = 'mailbox2'; },
  'mainline-deadlock': (s) => { s.scenes[0].exits[0].requires = 's05'; },
  'schema-missing-field': (s) => { delete s.steps[4].title; },
  'duplicate-id': (s) => { s.scenes[3].interactables.push({ id: 'mailbox', kind: 'object', anchor: 'reader', sprite: 'mailbox' }); },
  'unknown-speaker': (s) => { s.steps[0].lines[0].speaker = 'nobody'; },
  'bad-name-token': (s) => { s.steps[1].title = '去木桥边找{achee}'; },
};
let bad = 0;
console.log(`fixtures → ${path.relative(ROOT, dir) || dir}`);
const ok0 = validateStory(src);
console.log(`${ok0.ok ? 'PASS' : 'FAIL'}  valid story ${src} accepted`); if (!ok0.ok) { bad++; console.log('  ' + ok0.errors.join('\n  ')); }
for (const [name, mut] of Object.entries(cases)) {
  const s = base(); mut(s);
  // keep album src paths resolvable from the fixture's new location
  for (const im of s.album?.images ?? []) if (im.src && !path.isAbsolute(im.src)) im.src = path.resolve(srcDir, im.src);
  const f = path.join(dir, `${name}.json`);
  fs.writeFileSync(f, JSON.stringify(s, null, 1) + '\n');
  const r = validateStory(f);
  console.log(`${!r.ok ? 'PASS' : 'FAIL'}  ${name} rejected → ${r.errors[0] ?? '(accepted!)'}`);
  if (r.ok) bad++;
}
console.log(bad ? `\nFAILED (${bad})` : '\nALL PASSED');
process.exit(bad ? 1 : 0);
