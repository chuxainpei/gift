// Production pipeline for one job attempt (no browser, no AI):
//   compile → validate → assets → font → assemble → verify
// Work happens in DATA_DIR/jobs/<jobId>/attempt-<n>/ ; the verified site is then moved atomically to
// DATA_DIR/gifts/<giftId>/versions/<versionId>/site/ by the worker. Each stage records its input hash, duration and log.
// Stages whose input hash matches a completed stage of the previous attempt are reused (restart recovery).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { compileStory } from '../../packages/story-compiler/index.mjs';

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : []);
const dirHash = (d) => sha(walk(d).sort().map((f) => `${path.relative(d, f)}:${sha(fs.readFileSync(f))}`).join('\n'));

export class StageError extends Error {
  constructor(stage, code, message, { retryable = true, needsInputFields = null } = {}) { super(message); Object.assign(this, { stage, code, retryable, needsInputFields }); }
}

function runProc(cmd, args, { cwd, log, timeoutMs = 180000, scrub }) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
    const t = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.on('close', (code) => {
      clearTimeout(t);
      const text = `$ ${[path.basename(cmd), ...args.map((a) => path.basename(String(a)))].join(' ')}\n${scrub ? scrub(out) : out}${err ? `\n--- stderr ---\n${scrub ? scrub(err) : err.slice(-4000)}` : ''}\nexit ${code}\n`;
      fs.writeFileSync(log, text);
      resolve({ code, out, err });
    });
    p.on('error', (e) => { clearTimeout(t); fs.writeFileSync(log, `spawn error ${e.code}\n`); resolve({ code: -1, out: '', err: String(e) }); });
  });
}

/**
 * @param ctx { job, snapshot, catalog, cfg:{engineDir, bundleDir, python, dataDir}, albumPhoto:{file, crop, caption}|null,
 *              onStage(name, state, rec), renew(), fault }
 * @returns { siteDir, metaDir, artifactId, assetManifestHash, contentHash, stages }
 */
export async function runPipeline(ctx) {
  const { job, snapshot, catalog, cfg } = ctx;
  const jobDir = path.join(cfg.dataDir, 'jobs', job.id);
  const dir = path.join(jobDir, `attempt-${job.attempt}`);
  const prevDir = job.attempt > 1 ? path.join(jobDir, `attempt-${job.attempt - 1}`) : null;
  fs.rmSync(dir, { recursive: true, force: true });
  for (const d of ['input', 'stage', 'logs', 'meta']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  const prev = prevDir && fs.existsSync(path.join(prevDir, 'stages.json')) ? JSON.parse(fs.readFileSync(path.join(prevDir, 'stages.json'), 'utf8')) : [];
  const stages = [];
  const save = () => fs.writeFileSync(path.join(dir, 'stages.json'), JSON.stringify(stages, null, 1));
  let n = 0;
  async function stage(name, inputHash, fn, { reusable = false, copy = [] } = {}) {
    const log = path.join(dir, 'logs', `${String(++n).padStart(2, '0')}-${name}.log`);
    const t0 = Date.now();
    await ctx.onStage?.(name, 'start');
    const old = prev.find((s) => s.name === name && s.ok && s.inputHash === inputHash);
    if (reusable && old && copy.every((c) => fs.existsSync(path.join(prevDir, c)))) {
      for (const c of copy) fs.cpSync(path.join(prevDir, c), path.join(dir, c), { recursive: true });
      fs.writeFileSync(log, `reused from attempt-${job.attempt - 1} (same input hash ${inputHash.slice(0, 16)})\n`);
      const rec = { name, inputHash, ok: true, ms: Date.now() - t0, reused: true, log: path.relative(dir, log) };
      stages.push(rec); save(); await ctx.onStage?.(name, 'done', rec); return;
    }
    if (ctx.fault === name && job.attempt === 1) {
      fs.writeFileSync(log, `DEV FAULT INJECTION (ALLOW_FAULT_INJECTION=1, never in production): stage ${name} forced to fail on attempt 1\n`);
      stages.push({ name, inputHash, ok: false, ms: 0, log: path.relative(dir, log), injected: true }); save();
      throw new StageError(name, 'INJECTED_FAULT', `dev fault injected at ${name}`, { retryable: true });
    }
    if (ctx.fault === `crash:${name}` && job.attempt === 1) {
      fs.writeFileSync(log, `DEV CRASH INJECTION: worker process killed during ${name} (attempt 1)\n`);
      process.kill(process.pid, 'SIGKILL');
      await new Promise(() => {});
    }
    try { await fn(log); }
    catch (e) {
      const rec = { name, inputHash, ok: false, ms: Date.now() - t0, log: path.relative(dir, log), code: e.code || 'STAGE_FAILED' };
      stages.push(rec); save();
      if (e instanceof StageError) throw e;
      throw new StageError(name, 'STAGE_FAILED', String(e.message || e).slice(0, 300));
    }
    const rec = { name, inputHash, ok: true, ms: Date.now() - t0, log: path.relative(dir, log) };
    stages.push(rec); save(); await ctx.onStage?.(name, 'done', rec); await ctx.renew?.();
  }

  // 1 compile
  const storyFile = path.join(dir, 'input/story.json');
  let compiled;
  let albumPhoto = null;
  const snapHash = sha(JSON.stringify(snapshot.data) + catalog.catalogVersion + catalog.templateVersion + JSON.stringify(ctx.albumPhoto ?? null));
  await stage('compile', snapHash, async (log) => {
    if (ctx.albumPhoto) {
      const c = ctx.albumPhoto.crop ?? { x: 0, y: 0, w: 1, h: 1 };
      const r = await runProc(cfg.python, [path.join(cfg.workerDir, 'image_tool.py'), 'crop', ctx.albumPhoto.file, path.join(dir, 'input/photo-memory_01.png'), c.x, c.y, c.w, c.h, 640, 480], { cwd: dir, log: log + '.crop' });
      if (r.code !== 0) throw new StageError('compile', 'PHOTO_CROP_FAILED', 'photo crop failed', { retryable: true });
      albumPhoto = { src: 'photo-memory_01.png', caption: ctx.albumPhoto.caption || '' };
    }
    try { compiled = compileStory(snapshot.data, { catalog, storyId: `gift-${job.giftId.toLowerCase().replace(/[^a-z0-9]/g, '')}`, albumPhoto }); }
    catch (e) { throw new StageError('compile', e.code === 'NEEDS_INPUT' ? 'NEEDS_INPUT' : 'COMPILE_FAILED', e.message, { retryable: false, needsInputFields: e.fields ?? null }); }
    fs.writeFileSync(storyFile, JSON.stringify(compiled.story, null, 1));
    fs.writeFileSync(path.join(dir, 'meta/compile-diagnostics.json'), JSON.stringify(compiled.diagnostics, null, 1));
    fs.writeFileSync(log, `compiled ${compiled.story.scenes.length} scenes / ${compiled.story.steps.length} steps, contentHash ${compiled.contentHash}\nuser-text mappings: ${compiled.diagnostics.mapping.length}, system texts: ${compiled.diagnostics.systemText.length}, album: ${compiled.diagnostics.album.kind}\n`);
  });
  const storyHash = sha(fs.readFileSync(storyFile));
  // 2 validate (engine validator: schema, references, placement, reachability, main-line simulation)
  await stage('validate', storyHash, async (log) => {
    const r = await runProc(process.execPath, [path.join(cfg.engineDir, 'tools/validate.mjs'), storyFile], { cwd: cfg.engineDir, log, scrub: (s) => s.replace(/"[^"]{0,400}"/g, '"…"') });
    if (r.code !== 0) throw new StageError('validate', 'STORY_INVALID', 'engine validator rejected the compiled story', { retryable: false });
  }, { reusable: true, copy: [] });
  // 3 assets (procedural pixel art + maps + album + ending layers + audio)
  const stage1 = path.join(dir, 'stage');
  await stage('assets', storyHash, async (log) => {
    const r = await runProc(cfg.python, [path.join(cfg.engineDir, 'tools/make_assets.py'), '--story', storyFile, '--out', stage1], { cwd: cfg.engineDir, log });
    if (r.code !== 0) throw new StageError('assets', 'ASSETS_FAILED', 'asset generation failed (python3 + Pillow required)', { retryable: true });
  }, { reusable: true, copy: ['stage'] });
  // 4 font subset
  await stage('font', storyHash, async (log) => {
    const out = path.join(stage1, 'assets/fonts/game.woff2');
    const r = await runProc(cfg.python, [path.join(cfg.engineDir, 'tools/make_font.py'), '--story', storyFile, '--out', out], { cwd: cfg.engineDir, log, scrub: (s) => s.replace(/"missing": "([^"]*)"/, (m, x) => `"missingCount": ${[...x].length}`).replace(/"font": "[^"]*"/, '"font": "game.woff2"') });
    if (r.code !== 0) throw new StageError('font', 'FONT_FAILED', 'font subset failed (python3 + fontTools + brotli required)', { retryable: true });
  }, { reusable: true, copy: ['stage/assets/fonts'] });
  // 5 assemble
  let meta;
  await stage('assemble', storyHash, async (log) => {
    const story = JSON.parse(fs.readFileSync(storyFile, 'utf8'));
    for (const im of story.album.images) delete im.src;
    fs.mkdirSync(path.join(stage1, 'data'), { recursive: true });
    fs.writeFileSync(path.join(stage1, 'data/story.json'), JSON.stringify(story, null, 1) + '\n');
    const bundle = JSON.parse(fs.readFileSync(path.join(cfg.bundleDir, 'bundle.json'), 'utf8'));
    const assetsHash = dirHash(path.join(stage1, 'assets'));
    const artifactId = sha(`${bundle.bundleHash}|${storyHash}|${assetsHash}`).slice(0, 16);
    meta = { storyId: story.id, title: '我记忆里的可爱的你', inputHash: storyHash, templateHash: bundle.bundleHash, templateVersion: catalog.templateVersion, assetsHash, artifactId, builtAt: '1970-01-01T00:00:00.000Z' };
    fs.writeFileSync(path.join(stage1, 'data/build.json'), JSON.stringify(meta, null, 2) + '\n');
    fs.mkdirSync(path.join(stage1, 'licenses'), { recursive: true });
    fs.copyFileSync(path.join(cfg.engineDir, 'vendor/fonts/OFL-fusion-pixel.txt'), path.join(stage1, 'licenses/OFL-fusion-pixel-font.txt'));
    fs.copyFileSync(path.join(cfg.engineDir, 'THIRD_PARTY_NOTICES.md'), path.join(stage1, 'licenses/THIRD_PARTY_NOTICES.md'));
    // the asset manifest stays outside the served site (it records generation inputs)
    if (fs.existsSync(path.join(stage1, 'assets-manifest.json'))) fs.renameSync(path.join(stage1, 'assets-manifest.json'), path.join(dir, 'meta/assets-manifest.json'));
    else if (prevDir && fs.existsSync(path.join(prevDir, 'meta/assets-manifest.json'))) fs.copyFileSync(path.join(prevDir, 'meta/assets-manifest.json'), path.join(dir, 'meta/assets-manifest.json'));
    else throw new StageError('assemble', 'MANIFEST_MISSING', 'asset manifest missing', { retryable: true });
    fs.writeFileSync(log, `artifactId=${artifactId}\nassetsHash=${assetsHash}\nbundleHash=${bundle.bundleHash}\nfiles=${walk(stage1).length}\n`);
  });
  // 6 verify (static checks — the browser playthrough is a dev/CI step, not a server dependency)
  await stage('verify', meta.artifactId, async (log) => {
    const problems = [];
    const world = JSON.parse(fs.readFileSync(path.join(stage1, 'data/world.json'), 'utf8'));
    const refs = new Set();
    const collect = (o) => { if (typeof o === 'string') { if (/^assets\//.test(o)) refs.add(o); } else if (o && typeof o === 'object') Object.values(o).forEach(collect); };
    collect(world);
    for (const r of refs) if (!fs.existsSync(path.join(stage1, r))) problems.push(`missing ${r}`);
    const story = JSON.parse(fs.readFileSync(path.join(stage1, 'data/story.json'), 'utf8'));
    if (story.album.images.some((i) => i.src)) problems.push('local src path left in shipped story');
    const text = JSON.stringify(story);
    if (/\/(workspace|opt|var|home|tmp)\//.test(text)) problems.push('private path in shipped story');
    for (const f of ['data/story.json', 'data/world.json', 'data/build.json', 'assets/fonts/game.woff2']) if (!fs.existsSync(path.join(stage1, f))) problems.push(`missing ${f}`);
    const bundle = JSON.parse(fs.readFileSync(path.join(cfg.bundleDir, 'bundle.json'), 'utf8'));
    for (const f of bundle.files) if (!fs.existsSync(path.join(cfg.bundleDir, f.file))) problems.push(`engine bundle missing ${f.file}`);
    const bytes = walk(stage1).reduce((a, f) => a + fs.statSync(f).size, 0);
    fs.writeFileSync(log, `world asset refs: ${refs.size}\nsite bytes: ${bytes}\nproblems: ${problems.length}\n${problems.join('\n')}\n`);
    if (problems.length) throw new StageError('verify', 'VERIFY_FAILED', `${problems.length} verification problems`, { retryable: true });
  });
  return { dir, siteDir: stage1, metaDir: path.join(dir, 'meta'), artifactId: meta.artifactId, assetManifestHash: sha(fs.readFileSync(path.join(dir, 'meta/assets-manifest.json'))), contentHash: storyHash, stages };
}
