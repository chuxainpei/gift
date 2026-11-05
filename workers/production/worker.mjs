// Production worker: claims QUEUED jobs with a lease, renews it while working, recovers jobs whose worker died,
// and publishes a verified version atomically. Runs inside the API process by default (WORKER=1) or standalone:
//   node workers/production/worker.mjs   (same env as the API)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { runPipeline } from './pipeline.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const now = () => new Date().toISOString();
const STATE_FOR_STAGE = { compile: 'ASSEMBLING', validate: 'ASSEMBLING', assets: 'ASSEMBLING', font: 'ASSEMBLING', assemble: 'ASSEMBLING', verify: 'VERIFYING' };

export function startWorker({ repo, config, catalog, log = console.log }) {
  const workerId = `w-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;
  const bundleDir = path.join(config.bundleRoot, catalog.templateVersion);
  const cfg = { engineDir: config.engineDir, bundleDir, python: config.python, dataDir: config.dataDir, workerDir: HERE };
  let running = 0, stopped = false;
  const recovered = repo.recoverExpiredLeases();
  if (recovered.length) log(`[worker] recovered ${recovered.length} job(s) after restart: ${recovered.join(', ')}`);

  async function work(job) {
    running++;
    const renew = () => repo.renewLease(job.id, workerId, config.leaseMs);
    const timer = setInterval(renew, Math.max(2000, config.leaseMs / 4));
    try {
      const snapshot = repo.snapshot(job.snapshotId);
      // resolve the (single, free-plan) memory photo — must belong to the same owner AND the same draft (order isolation)
      const mem = [...snapshot.data.memories].filter((m) => m.confirmed).sort((a, b) => a.order - b.order)[0];
      let albumPhoto = null;
      if (mem?.photoAssetId) {
        const a = repo.asset(mem.photoAssetId);
        if (!a || a.ownerId !== job.ownerId || a.draftId !== snapshot.draftId || a.state !== 'ready' || a.purpose !== 'memory_photo') {
          repo.updateJob(job.id, { state: 'NEEDS_INPUT', stage: 'compile', error_code: 'PHOTO_NOT_READY', error_message: 'the memory photo is missing or not processed', retryable: 0, needs_input: ['memories[0].photoAssetId'], lease_owner: null, lease_until: null });
          repo.setQuotaState(job.id, 'refunded');
          return;
        }
        albumPhoto = { file: path.join(config.dataDir, 'assets', a.id, 'processed'), crop: a.crop, caption: a.caption };
      }
      const res = await runPipeline({
        job, snapshot, catalog, cfg, albumPhoto, fault: job.fault, renew,
        onStage: (name, st, rec) => {
          const j = repo.job(job.id); const stages = j.stages.filter((s) => s.name !== name);
          stages.push(st === 'start' ? { name, state: 'running', startedAt: now() } : { name, state: 'done', ms: rec.ms, reused: !!rec.reused, inputHash: rec.inputHash });
          repo.updateJob(job.id, { stage: name, state: STATE_FOR_STAGE[name], stages });
        },
      });
      // publish: move the verified site into the version directory, then switch currentVersion in one transaction
      const vdir = path.join(config.dataDir, 'gifts', job.giftId, 'versions', job.versionId);
      fs.rmSync(vdir, { recursive: true, force: true }); fs.mkdirSync(vdir, { recursive: true });
      fs.renameSync(res.siteDir, path.join(vdir, 'site'));
      fs.cpSync(res.metaDir, path.join(vdir, 'meta'), { recursive: true });
      repo.tx(() => {
        const gift = repo.gift(job.giftId);
        const prevCurrent = gift.currentVersionId;
        repo.updateVersion(job.versionId, { state: 'current', dir: path.relative(config.dataDir, vdir), artifact_id: res.artifactId, asset_manifest_hash: res.assetManifestHash, content_hash: res.contentHash, verified_at: now() });
        if (prevCurrent && prevCurrent !== job.versionId) repo.updateVersion(prevCurrent, { state: 'archived' });
        const f = { current_version_id: job.versionId };
        if (!gift.readyAt) { f.ready_at = now(); f.expires_at = new Date(Date.now() + (gift.plan === 'free' ? 30 : 365) * 86400000).toISOString(); }
        repo.updateGift(job.giftId, f);
        // confirmed free-gift replacement: the old one is disabled only now that the new one is READY (atomic with publish)
        if (gift.replacesGiftId) {
          const old = repo.gift(gift.replacesGiftId);
          // a gift that became paid meanwhile is never replaced
          if (old && old.accessState === 'active' && !old.paidOrderId) { repo.updateGift(old.id, { access_state: 'disabled', disabled_reason: 'replaced', share_state: 'private' }); repo.revokeGiftSessions(old.id); }
        }
        const j = repo.job(job.id);
        repo.updateJob(job.id, { state: 'READY', stage: 'done', error_code: null, error_message: null, retryable: null, lease_owner: null, lease_until: null, finished_at: now(), stages: j.stages });
      });
      log(`[worker] job ${job.id} READY gift=${job.giftId} version=${job.versionId} artifact=${res.artifactId}`);
    } catch (e) {
      const needs = e.code === 'NEEDS_INPUT';
      repo.updateJob(job.id, { state: needs ? 'NEEDS_INPUT' : 'FAILED', stage: e.stage || repo.job(job.id).stage, error_code: e.code || 'INTERNAL_ERROR', error_message: String(e.message || e).slice(0, 300), retryable: e.retryable === false ? 0 : 1, needs_input: e.needsInputFields ?? [], lease_owner: null, lease_until: null, finished_at: now() });
      repo.setQuotaState(job.id, 'refunded'); // system failures / missing input never consume the final quota
      repo.updateVersion(job.versionId, { state: 'building' });
      log(`[worker] job ${job.id} ${needs ? 'NEEDS_INPUT' : 'FAILED'} at ${e.stage}: ${e.code}`);
    } finally { clearInterval(timer); running--; }
  }

  // retention sweep (hourly): expire gifts past their保存期, drop upload originals 30 days after upload,
  // delete version files of gifts expired for more than 7 days (the business record stays, without content)
  let lastSweep = 0;
  const sweep = () => {
    const nowIso = now();
    for (const g of repo.q("SELECT id FROM gifts WHERE access_state='active' AND expires_at IS NOT NULL AND expires_at < ?", nowIso)) { repo.updateGift(g.id, { access_state: 'expired', share_state: 'private' }); repo.revokeGiftSessions(g.id); }
    const cutoff = new Date(Date.now() - 30 * 86400000).toISOString();
    for (const a of repo.q('SELECT id FROM assets WHERE created_at < ?', cutoff)) fs.rmSync(path.join(config.dataDir, 'assets', a.id, 'original'), { force: true });
    const grace = new Date(Date.now() - 7 * 86400000).toISOString();
    for (const g of repo.q("SELECT id FROM gifts WHERE access_state='expired' AND expires_at < ?", grace)) fs.rmSync(path.join(config.dataDir, 'gifts', g.id), { recursive: true, force: true });
    for (const j of repo.q("SELECT id FROM jobs WHERE state IN ('READY') AND finished_at < ?", grace)) fs.rmSync(path.join(config.dataDir, 'jobs', j.id), { recursive: true, force: true });
  };
  const tick = async () => {
    if (stopped) return;
    try {
      if (Date.now() - lastSweep > 3600000) { lastSweep = Date.now(); sweep(); }
      repo.recoverExpiredLeases();
      while (running < config.workerConcurrency) {
        const job = repo.claimJob(workerId, config.leaseMs);
        if (!job) break;
        work(job);
      }
    } catch (e) { log(`[worker] tick error ${e.message}`); }
    setTimeout(tick, 700);
  };
  setTimeout(tick, 200);
  return { workerId, stop: () => { stopped = true; }, running: () => running };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { config } = await import('../../apps/api/src/config.mjs');
  const { SqliteRepo } = await import('../../apps/api/src/repo/sqlite.mjs');
  const { CATALOG } = await import('../../packages/gift-contract/index.mjs');
  const repo = new SqliteRepo(path.join(config.dataDir, 'gift.db'));
  startWorker({ repo, config, catalog: CATALOG });
}
