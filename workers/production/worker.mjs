// Production worker: claims QUEUED jobs with a lease, renews it while working, recovers jobs whose worker died,
// and publishes a verified version atomically. Runs inside the API process by default (WORKER=1) or standalone:
//   node workers/production/worker.mjs   (same env as the API)
//
// Determinism / lost-lease rules enforced here (R07):
//   1. Generation input (crop, caption, source path, processed digest) comes only from the frozen
//      snapshot_assets rows of the job's snapshot — never from the mutable assets table. The digests are
//      checked again before commit; a replaced photo fails the job instead of silently changing the product.
//   2. Work happens in the per-attempt directory jobs/<jobId>/attempt-<n>. Only the attempt that wins the
//      lease+attempt fence (updateJobIfLease inside one transaction) may move its output into
//      gifts/<giftId>/versions/<versionId> and write the version/job rows. A late writer that lost its lease
//      is rejected before touching any file or row — winner files, versions.dir, artifact_id and
//      content_hash stay untouched.
//   3. Failure handling never deletes anything outside this attempt's own directory: a replaced version
//      directory is moved aside (never removed) and rollback is done by rename only.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { runPipeline, StageError } from './pipeline.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const now = () => new Date().toISOString();
const STATE_FOR_STAGE = { compile: 'ASSEMBLING', validate: 'ASSEMBLING', assets: 'ASSEMBLING', font: 'ASSEMBLING', assemble: 'ASSEMBLING', verify: 'VERIFYING' };
const shaFile = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const parseCrop = (s) => { try { return JSON.parse(s) ?? undefined; } catch { return undefined; } };

export function startWorker({ repo, config, catalog, log = console.log, pipeline = runPipeline }) {
  const workerId = `w-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;
  let running = 0, stopped = false;
  const recovered = repo.recoverExpiredLeases();
  if (recovered.length) log(`[worker] recovered ${recovered.length} job(s) after restart: ${recovered.join(', ')}`);

  function work(job) {
    running++;
    runJobAttempt({ repo, config, catalog, log, workerId, job, pipeline }).finally(() => { running--; });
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

/**
 * One job attempt. Every write back to the job row is fenced by lease+attempt (updateJobIfLease) inside a
 * single transaction; the version directory is only swapped in by the attempt that wins that same fence.
 * `pipeline` is injectable for fault tests (defaults to the real production pipeline).
 */
export async function runJobAttempt({ repo, config, catalog, log = console.log, workerId, job, pipeline = runPipeline }) {
  let lost = false;
  const renew = () => { if (!repo.renewLeaseIf(job.id, workerId, job.attempt, config.leaseMs)) lost = true; return !lost; };
  const guard = (fn) => {
    if (lost || !repo.updateJobIfLease(job.id, workerId, job.attempt, fn)) { lost = true; return false; }
    return true;
  };
  /** fenced write: the job update and its follow-up writes commit (or roll back) together, and only while
   *  this attempt still owns the lease — a stale attempt can never touch rows owned by the winner. */
  const fenced = (fields, after) => repo.tx(() => {
    if (lost || !repo.updateJobIfLease(job.id, workerId, job.attempt, fields)) { lost = true; return false; }
    after?.();
    return true;
  });
  const timer = setInterval(renew, Math.max(2000, config.leaseMs / 4));
  try {
    const snapshot = repo.snapshot(job.snapshotId);
    const version = repo.version(job.versionId);
    const templateVersion = snapshot?.resolvedPlan?.templateVersion || version?.templateVersion || catalog.templateVersion;
    const cfg = { engineDir: config.engineDir, bundleDir: path.join(config.bundleRoot, templateVersion), python: config.python, dataDir: config.dataDir, workerDir: config.workerDir ?? HERE };
    // photo inputs are frozen in snapshot_assets at confirm time (crop, caption, relativePath, processedSha256);
    // the mutable assets table is never consulted for output content
    const mem = [...(snapshot.data.memories ?? [])].filter((m) => m.confirmed).sort((a, b) => a.order - b.order)[0];
    let albumPhoto = null;
    const albumPhotos = {};
    const frozenPhotos = repo.snapshotAssets(snapshot.id).filter((u) => u.purpose === 'memory_photo');
    const notReady = (usageId) => {
      fenced({ state: 'NEEDS_INPUT', stage: 'compile', error_code: 'PHOTO_NOT_READY', error_message: 'the memory photo is missing or not processed', retryable: 0, needs_input: [usageId], lease_owner: null, lease_until: null }, () => repo.setQuotaState(job.id, 'refunded'));
    };
    if (frozenPhotos.length) {
      for (const u of frozenPhotos) {
        const file = path.resolve(config.dataDir, u.relativePath);
        if (!fs.existsSync(file)) { notReady(u.usageId); return; }
        const pinned = { file, crop: parseCrop(u.cropJson), caption: u.caption ?? '', sha256: u.processedSha256 };
        albumPhotos[u.usageId.replace(/^memory:/, '').replace(/\.photo$/, '')] = pinned;
        albumPhoto ??= pinned;
      }
    } else if (mem?.photoAssetId) {
      // legacy snapshots frozen before snapshot_assets existed: pin the mutable row once for this attempt;
      // the pinned digest is enforced before and after generation like any frozen input.
      // TODO(api): freeze snapshot_assets on the legacy confirm path too, then drop this branch.
      const a = repo.asset(mem.photoAssetId);
      if (!a || a.ownerId !== job.ownerId || a.draftId !== snapshot.draftId || a.state !== 'ready' || a.purpose !== 'memory_photo') { notReady('memories[0].photoAssetId'); return; }
      const file = path.join(config.dataDir, 'assets', a.id, 'processed');
      if (!fs.existsSync(file)) { notReady('memories[0].photoAssetId'); return; }
      albumPhoto = { file, crop: a.crop, caption: a.caption, sha256: a.processedSha256 ?? shaFile(file) };
    }
    const res = await pipeline({
      job, snapshot, catalog: { ...catalog, templateVersion }, cfg, albumPhoto, albumPhotos, fault: job.fault, renew,
      onStage: (name, st, rec) => {
        if (lost) return;
        const j = repo.job(job.id); const stages = j.stages.filter((s) => s.name !== name);
        stages.push(st === 'start' ? { name, state: 'running', startedAt: now() } : { name, state: 'done', ms: rec.ms, reused: !!rec.reused, inputHash: rec.inputHash });
        if (!guard({ stage: name, state: STATE_FOR_STAGE[name], stages })) return;
      },
    });
    if (lost) throw new StageError('lease', 'WORKER_LOST', 'lease was lost while building; a new attempt owns this job', { retryable: true });
    // publish: the fence winner moves its own output into the version directory and writes the rows in one
    // transaction. Anything else (lost lease, newer attempt) is rejected before a single file is touched.
    const vdir = path.join(config.dataDir, 'gifts', job.giftId, 'versions', job.versionId);
    let displaced = null, swapped = false;
    try {
      const won = repo.tx(() => {
        if (!repo.updateJobIfLease(job.id, workerId, job.attempt, { stage: 'commit', state: 'VERIFYING' })) return false;
        // hold the fence: previous content (e.g. a crashed commit) is moved aside, never deleted
        if (fs.existsSync(vdir)) { displaced = `${vdir}.replaced-${workerId}-${job.attempt}-${Date.now()}`; fs.renameSync(vdir, displaced); }
        fs.mkdirSync(vdir, { recursive: true });
        fs.renameSync(res.siteDir, path.join(vdir, 'site'));
        fs.cpSync(res.metaDir, path.join(vdir, 'meta'), { recursive: true });
        swapped = true;
        const f = { state: 'verified', dir: path.relative(config.dataDir, vdir), artifact_id: res.artifactId, asset_manifest_hash: res.assetManifestHash, content_hash: res.contentHash, bundle_hash: res.bundleHash, verified_at: now() };
        if (!repo.updateVersionIfOwned(job.versionId, job.id, f)) throw new StageError('lease', 'WORKER_LOST', 'version changed while this attempt was working', { retryable: true });
        if (snapshot.planSchema != null) {
          // answer flow: candidate only. Publishing is a separate, explicit author action.
          if (!repo.updateJobIfLease(job.id, workerId, job.attempt, { state: 'READY', stage: 'done', error_code: null, error_message: null, retryable: null, lease_owner: null, lease_until: null, finished_at: now() })) throw new StageError('lease', 'WORKER_LOST', 'lease expired before candidate was marked ready', { retryable: true });
        } else {
          const gift = repo.gift(job.giftId);
          const prevCurrent = gift.currentVersionId;
          if (!repo.updateJobIfLease(job.id, workerId, job.attempt, { state: 'VERIFYING', stage: 'done' })) throw new StageError('lease', 'WORKER_LOST', 'lease expired before old publish', { retryable: true });
          repo.updateVersion(job.versionId, { state: 'current', published_at: now() });
          if (prevCurrent && prevCurrent !== job.versionId) repo.updateVersion(prevCurrent, { state: 'archived' });
          const pf = { current_version_id: job.versionId };
          if (!gift.readyAt) { pf.ready_at = now(); pf.expires_at = new Date(Date.now() + (gift.plan === 'free' ? 30 : 365) * 86400000).toISOString(); }
          repo.updateGift(job.giftId, pf);
          // confirmed free-gift replacement: the old one is disabled only now that the new one is READY (atomic with publish)
          if (gift.replacesGiftId) {
            const old = repo.gift(gift.replacesGiftId);
            if (old && old.accessState === 'active' && !old.paidOrderId) { repo.updateGift(old.id, { access_state: 'disabled', disabled_reason: 'replaced', share_state: 'private' }); repo.revokeGiftSessions(old.id); }
          }
          const j = repo.job(job.id);
          if (!repo.updateJobIfLease(job.id, workerId, job.attempt, { state: 'READY', stage: 'done', error_code: null, error_message: null, retryable: null, lease_owner: null, lease_until: null, finished_at: now(), stages: j.stages })) throw new StageError('lease', 'WORKER_LOST', 'lease expired before job was marked ready', { retryable: true });
        }
        return true;
      });
      if (!won) throw new StageError('lease', 'WORKER_LOST', 'a newer attempt owns this job; nothing was committed', { retryable: true });
    } catch (e) {
      // roll the files back to the pre-swap layout; renames only — nothing of this or any other attempt is deleted
      if (swapped) {
        const failed = `${vdir}.failed-${workerId}-${job.attempt}-${Date.now()}`;
        try { fs.renameSync(vdir, failed); } catch { /* keep whatever is on disk; rows already rolled back */ }
        if (displaced) { try { fs.renameSync(displaced, vdir); } catch { /* same */ } }
      }
      throw e;
    }
    log(`[worker] job ${job.id} READY gift=${job.giftId} version=${job.versionId} artifact=${res.artifactId}${snapshot.planSchema != null ? ' (candidate)' : ''}`);
  } catch (e) {
    const needs = e.code === 'NEEDS_INPUT';
    const wrote = fenced({
      state: needs ? 'NEEDS_INPUT' : 'FAILED', stage: e.stage || repo.job(job.id).stage, error_code: e.code || 'INTERNAL_ERROR',
      error_message: String(e.message || e).slice(0, 300), retryable: e.retryable === false ? 0 : 1, needs_input: e.needsInputFields ?? [],
      lease_owner: null, lease_until: null, finished_at: now(),
    }, () => {
      repo.setQuotaState(job.id, 'refunded'); // system failures / missing input never consume the final quota
      repo.updateVersionIfOwned(job.versionId, job.id, { state: 'building' });
    });
    log(`[worker] job ${job.id} ${wrote ? (needs ? 'NEEDS_INPUT' : 'FAILED') : 'LOST'} at ${e.stage}: ${e.code}`);
  } finally { clearInterval(timer); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { config } = await import('../../apps/api/src/config.mjs');
  const { SqliteRepo } = await import('../../apps/api/src/repo/sqlite.mjs');
  const { CATALOG } = await import('../../packages/gift-contract/index.mjs');
  const repo = new SqliteRepo(path.join(config.dataDir, 'gift.db'));
  startWorker({ repo, config, catalog: CATALOG });
}
