#!/usr/bin/env node
// Public fictional samples for /sample (static, no user data):
//  free-short : fixtures/free-draft-a.json (fictional) compiled + produced by the SAME pipeline as user gifts
//  history    : the historical birthday sample (demo/letter-for-xiaoman), copied as-is and labelled "历史生日样品"
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { fileURLToPath } from 'node:url';
import { runPipeline } from '../../../workers/production/pipeline.mjs';
import { CATALOG } from '../../../packages/gift-contract/index.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)); const WP = path.resolve(HERE, '../../..');
const PUB = path.join(WP, 'apps/web/public/sample');
const pack = path.join(WP, '../input/site-pack/hark-web');
const bundleDir = path.join(WP, 'engine/bundle', CATALOG.templateVersion);
const fx = JSON.parse(fs.readFileSync(path.join(WP, 'packages/gift-contract/fixtures/free-draft-a.json'), 'utf8')).data;
fx.characters = [{ id: 'recipient', role: 'recipient', mode: 'template', templateId: 't_bob_glasses' }, { id: 'sender', role: 'sender', mode: 'template', templateId: 't_short_navy' }];
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gift-sample-'));
const res = await runPipeline({ job: { id: 'sample_free_short', giftId: 'samplefreeshort', attempt: 1 }, snapshot: { data: fx }, catalog: CATALOG,
  cfg: { engineDir: path.join(WP, 'engine/pixel-letter-studio'), bundleDir, python: process.env.PYTHON || 'python3', dataDir, workerDir: path.join(WP, 'workers/production') } });
const out = path.join(PUB, 'free-short'); fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
fs.cpSync(res.siteDir, out, { recursive: true });
for (const f of ['index.html', 'app']) fs.cpSync(path.join(bundleDir, f), path.join(out, f), { recursive: true });
fs.writeFileSync(path.join(out, 'SAMPLE.txt'), `虚构样例：数据来自 fixtures/free-draft-a.json（fictional=true），与用户作品走同一条生产线。artifact ${res.artifactId}\n`);
const hist = path.join(PUB, 'history'); fs.rmSync(hist, { recursive: true, force: true });
fs.cpSync(path.join(pack, 'demo/letter-for-xiaoman'), hist, { recursive: true });
console.log(JSON.stringify({ freeShort: { artifactId: res.artifactId, stages: res.stages.map((s) => `${s.name}:${s.ok ? 'ok' : 'fail'}:${s.ms}ms`) }, history: 'copied demo/letter-for-xiaoman' }));
fs.rmSync(dataDir, { recursive: true, force: true });
