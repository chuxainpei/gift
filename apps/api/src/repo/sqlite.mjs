// Repository implementation on node:sqlite (built into Node >= 22.5; zero native npm dependencies).
// All API/worker code talks to the Repo methods below, never to SQL directly, so a PostgreSQL implementation
// can be swapped in by implementing the same methods (see RUN.md "Storage"). JSON columns hold business documents.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const MIGRATIONS = [
  // 1: initial schema
  `CREATE TABLE actors (id TEXT PRIMARY KEY, kind TEXT NOT NULL, email TEXT UNIQUE, merged_into TEXT, created_at TEXT NOT NULL);
   CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, kind TEXT NOT NULL, actor_id TEXT, gift_id TEXT, access_revision INTEGER, csrf TEXT NOT NULL,
     created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0);
   CREATE INDEX sessions_gift ON sessions(gift_id);
   CREATE TABLE drafts (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, revision INTEGER NOT NULL, plan TEXT NOT NULL, status TEXT NOT NULL,
     data TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT);
   CREATE INDEX drafts_owner ON drafts(owner_id);
   CREATE TABLE snapshots (id TEXT PRIMARY KEY, draft_id TEXT NOT NULL, draft_revision INTEGER NOT NULL, owner_id TEXT NOT NULL, data TEXT NOT NULL,
     confirmation TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(draft_id, draft_revision));
   CREATE TABLE assets (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, draft_id TEXT NOT NULL, purpose TEXT NOT NULL, mime TEXT NOT NULL, bytes INTEGER NOT NULL,
     state TEXT NOT NULL, crop TEXT, caption TEXT, sha256 TEXT, width INTEGER, height INTEGER, reject_reason TEXT, upload_expires_at TEXT,
     created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT);
   CREATE TABLE gifts (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, plan TEXT NOT NULL, draft_id TEXT NOT NULL, current_version_id TEXT,
     access_state TEXT NOT NULL, share_state TEXT NOT NULL, password_hash TEXT, access_revision INTEGER NOT NULL DEFAULT 1,
     expires_at TEXT, disabled_reason TEXT, replaces_gift_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, ready_at TEXT, deleted_at TEXT);
   CREATE INDEX gifts_owner ON gifts(owner_id);
   CREATE TABLE versions (id TEXT PRIMARY KEY, gift_id TEXT NOT NULL, seq INTEGER NOT NULL, snapshot_id TEXT NOT NULL, kind TEXT NOT NULL,
     template_version TEXT NOT NULL, story_schema_version INTEGER NOT NULL, asset_manifest_hash TEXT, artifact_id TEXT, content_hash TEXT,
     state TEXT NOT NULL, dir TEXT, created_at TEXT NOT NULL, verified_at TEXT, UNIQUE(gift_id, seq));
   CREATE TABLE jobs (id TEXT PRIMARY KEY, gift_id TEXT NOT NULL, snapshot_id TEXT NOT NULL, version_id TEXT NOT NULL, owner_id TEXT NOT NULL,
     kind TEXT NOT NULL, state TEXT NOT NULL, stage TEXT, attempt INTEGER NOT NULL DEFAULT 1, error_code TEXT, error_message TEXT, retryable INTEGER,
     needs_input TEXT, stages TEXT NOT NULL DEFAULT '[]', lease_owner TEXT, lease_until INTEGER, fault TEXT, costs TEXT NOT NULL DEFAULT '{"aiCalls":0,"amountMinor":0}',
     created_at TEXT NOT NULL, updated_at TEXT NOT NULL, finished_at TEXT);
   CREATE INDEX jobs_state ON jobs(state);
   CREATE TABLE idempotency (actor_id TEXT NOT NULL, action TEXT NOT NULL, key TEXT NOT NULL, params_hash TEXT NOT NULL, status INTEGER NOT NULL,
     response TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(actor_id, action, key));
   CREATE TABLE quota_usage (job_id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, ip TEXT, day TEXT NOT NULL, state TEXT NOT NULL, created_at TEXT NOT NULL);
   CREATE INDEX quota_owner_day ON quota_usage(owner_id, day);
   CREATE TABLE otp (email TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, sent_at INTEGER NOT NULL);
   CREATE TABLE rate (key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL);
   CREATE TABLE events (event_id TEXT PRIMARY KEY, name TEXT NOT NULL, occurred_at TEXT NOT NULL, session_id TEXT, actor_id TEXT, gift_id TEXT, version_id TEXT,
     template_version TEXT, source TEXT, channel TEXT, device_class TEXT, content_kind TEXT, is_internal INTEGER, foreground_ms INTEGER, received_at TEXT NOT NULL);`,
  // 2: manual QR-transfer payments + paid-gift address slugs (gift-contract 1.1.0)
  `CREATE TABLE quotes (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, gift_id TEXT NOT NULL, draft_id TEXT NOT NULL, version_id TEXT, product_id TEXT NOT NULL,
     product_version TEXT NOT NULL, currency TEXT NOT NULL, amount_minor INTEGER NOT NULL, line_items TEXT NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL);
   CREATE TABLE orders (id TEXT PRIMARY KEY, quote_id TEXT NOT NULL UNIQUE, owner_id TEXT NOT NULL, gift_id TEXT NOT NULL, product_id TEXT NOT NULL,
     currency TEXT NOT NULL, amount_minor INTEGER NOT NULL, reference TEXT NOT NULL UNIQUE, channel TEXT NOT NULL DEFAULT 'manual_qr',
     payment_status TEXT NOT NULL, refund_status TEXT NOT NULL DEFAULT 'NONE', claimed_channel TEXT, claimed_at TEXT, paid_at TEXT, reviewed_at TEXT,
     review_note TEXT, pay_expires_at TEXT NOT NULL, review_expires_at TEXT, canceled_at TEXT, refund_requested_at TEXT, refunded_at TEXT,
     created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
   CREATE INDEX orders_owner ON orders(owner_id);
   CREATE INDEX orders_gift ON orders(gift_id);
   CREATE INDEX orders_status ON orders(payment_status);
   CREATE TABLE order_log (seq INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL, at TEXT NOT NULL, actor TEXT NOT NULL, from_status TEXT, to_status TEXT NOT NULL, note TEXT);
   CREATE INDEX order_log_order ON order_log(order_id);
   CREATE TABLE slugs (slug TEXT PRIMARY KEY, gift_id TEXT NOT NULL UNIQUE, owner_id TEXT NOT NULL, created_at TEXT NOT NULL);
   ALTER TABLE gifts ADD COLUMN paid_order_id TEXT;
   ALTER TABLE gifts ADD COLUMN unpaid_expires_at TEXT;`,
  // 3: answer_to_game_v1 — additive, nullable; every v2 row stays readable
  `ALTER TABLE snapshots ADD COLUMN plan_schema INTEGER;
   ALTER TABLE snapshots ADD COLUMN plan_hash TEXT;
   ALTER TABLE snapshots ADD COLUMN resolved_plan_json TEXT;
   CREATE INDEX snapshots_plan_hash ON snapshots(plan_hash);
   CREATE TABLE snapshot_assets (
     snapshot_id TEXT NOT NULL,
     usage_id TEXT NOT NULL,
     asset_id TEXT NOT NULL,
     purpose TEXT NOT NULL,
     processed_sha256 TEXT NOT NULL,
     relative_path TEXT NOT NULL,
     crop_json TEXT,
     caption TEXT,
     created_at TEXT NOT NULL,
     PRIMARY KEY (snapshot_id, usage_id),
     FOREIGN KEY (snapshot_id) REFERENCES snapshots(id) ON DELETE RESTRICT,
     FOREIGN KEY (asset_id) REFERENCES assets(id) ON DELETE RESTRICT
   );
   CREATE INDEX snapshot_assets_asset ON snapshot_assets(asset_id);
   ALTER TABLE assets ADD COLUMN processed_sha256 TEXT;
   ALTER TABLE assets ADD COLUMN processed_bytes INTEGER;
   ALTER TABLE versions ADD COLUMN bundle_hash TEXT;
   ALTER TABLE versions ADD COLUMN published_at TEXT;
   CREATE INDEX versions_gift_state ON versions(gift_id, state);
   ALTER TABLE jobs ADD COLUMN next_run_at_ms INTEGER NOT NULL DEFAULT 0;
   CREATE INDEX jobs_queue ON jobs(state, next_run_at_ms, created_at);
   ALTER TABLE sessions ADD COLUMN version_id TEXT;
   CREATE INDEX sessions_version ON sessions(version_id);`,
  // 4: funnel (实验准备.md §3) — additive, nullable; every earlier event row stays readable with variant unknown (NULL)
  `ALTER TABLE events ADD COLUMN variant TEXT;
   ALTER TABLE events ADD COLUMN variant_forced INTEGER;
   CREATE INDEX events_name_time ON events(name, occurred_at);
   CREATE INDEX events_gift ON events(gift_id);`,
];

export class SqliteRepo {
  constructor(file) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');
    this.migrate();
  }
  migrate() {
    this.db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
    const have = new Set(this.db.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version));
    const applied = [];
    MIGRATIONS.forEach((sql, i) => {
      const v = i + 1; if (have.has(v)) return;
      this.tx(() => { this.db.exec(sql); this.db.prepare('INSERT INTO schema_migrations VALUES (?, ?)').run(v, new Date().toISOString()); });
      applied.push(v);
    });
    return applied;
  }
  schemaVersion() { return this.db.prepare('SELECT MAX(version) v FROM schema_migrations').get().v; }
  tx(fn) {
    if (this._inTx) return fn();
    this.db.exec('BEGIN IMMEDIATE'); this._inTx = true;
    try { const r = fn(); this.db.exec('COMMIT'); return r; } catch (e) { this.db.exec('ROLLBACK'); throw e; } finally { this._inTx = false; }
  }
  q(sql, ...a) { return this.db.prepare(sql).all(...a); }
  one(sql, ...a) { return this.db.prepare(sql).get(...a) ?? null; }
  run(sql, ...a) { return this.db.prepare(sql).run(...a); }

  // ---- actors / sessions
  createActor(id, kind, email = null) { this.run('INSERT INTO actors (id, kind, email, created_at) VALUES (?,?,?,?)', id, kind, email, now()); return this.actor(id); }
  actor(id) { return this.one('SELECT * FROM actors WHERE id=?', id); }
  actorByEmail(email) { return this.one('SELECT * FROM actors WHERE email=?', email); }
  setActorAccount(id, email) { this.run("UPDATE actors SET kind='account', email=? WHERE id=?", email, id); }
  markMerged(id, into) { this.run('UPDATE actors SET merged_into=? WHERE id=?', into, id); }
  createSession(s) { this.run('INSERT INTO sessions (token_hash, kind, actor_id, gift_id, access_revision, version_id, csrf, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?,?)', s.tokenHash, s.kind, s.actorId ?? null, s.giftId ?? null, s.accessRevision ?? null, s.versionId ?? null, s.csrf, now(), s.expiresAt); }
  session(tokenHash) { return this.one('SELECT * FROM sessions WHERE token_hash=? AND revoked=0', tokenHash); }
  revokeSession(tokenHash) { this.run('UPDATE sessions SET revoked=1 WHERE token_hash=?', tokenHash); }
  revokeGiftSessions(giftId) { return this.run("UPDATE sessions SET revoked=1 WHERE kind='recipient' AND gift_id=?", giftId).changes; }
  moveSessions(fromActor, toActor) { this.run("UPDATE sessions SET actor_id=? WHERE actor_id=? AND kind='author'", toActor, fromActor); }
  reassignOwner(from, to) {
    for (const t of ['drafts', 'snapshots', 'assets', 'gifts', 'jobs', 'quota_usage']) this.run(`UPDATE ${t} SET owner_id=? WHERE owner_id=?`, to, from);
  }

  // ---- drafts
  insertDraft(d) { this.run('INSERT INTO drafts (id, owner_id, revision, plan, status, data, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', d.id, d.ownerId, d.revision, d.plan, d.status, JSON.stringify(d), d.createdAt, d.updatedAt); }
  draft(id) { const r = this.one('SELECT * FROM drafts WHERE id=? AND deleted_at IS NULL', id); return r ? { ...JSON.parse(r.data), ownerId: r.owner_id, revision: r.revision } : null; }
  drafts(ownerId) { return this.q('SELECT data, owner_id, revision FROM drafts WHERE owner_id=? AND deleted_at IS NULL ORDER BY updated_at DESC', ownerId).map((r) => ({ ...JSON.parse(r.data), ownerId: r.owner_id, revision: r.revision })); }
  /** compare-and-swap on revision; returns false on conflict */
  updateDraft(d, expectedRevision) { return this.run('UPDATE drafts SET revision=?, status=?, plan=?, data=?, updated_at=? WHERE id=? AND revision=? AND deleted_at IS NULL', d.revision, d.status, d.plan, JSON.stringify(d), d.updatedAt, d.id, expectedRevision).changes === 1; }
  deleteDraft(id) { this.run('UPDATE drafts SET deleted_at=? WHERE id=?', now(), id); }

  // ---- snapshots
  insertSnapshot(s) { this.run('INSERT INTO snapshots (id, draft_id, draft_revision, owner_id, data, confirmation, plan_schema, plan_hash, resolved_plan_json, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    s.id, s.draftId, s.draftRevision, s.ownerId, JSON.stringify(s.data), JSON.stringify(s.confirmation), s.planSchema ?? null, s.planHash ?? null, s.resolvedPlan == null ? null : JSON.stringify(s.resolvedPlan), now()); }
  snapshot(id) { const r = this.one('SELECT * FROM snapshots WHERE id=?', id); return r ? { id: r.id, draftId: r.draft_id, draftRevision: r.draft_revision, ownerId: r.owner_id, data: JSON.parse(r.data), confirmation: JSON.parse(r.confirmation),
    planSchema: r.plan_schema ?? null, planHash: r.plan_hash ?? null, resolvedPlan: r.resolved_plan_json == null ? null : JSON.parse(r.resolved_plan_json), createdAt: r.created_at } : null; }
  snapshotFor(draftId, rev) { const r = this.one('SELECT id FROM snapshots WHERE draft_id=? AND draft_revision=?', draftId, rev); return r ? this.snapshot(r.id) : null; }
  insertSnapshotAsset(a) {
    this.run('INSERT INTO snapshot_assets (snapshot_id, usage_id, asset_id, purpose, processed_sha256, relative_path, crop_json, caption, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      a.snapshotId, a.usageId, a.assetId, a.purpose, a.processedSha256, a.relativePath, a.cropJson ?? null, a.caption ?? null, a.createdAt ?? now());
  }
  snapshotAssets(snapshotId) {
    return this.q('SELECT * FROM snapshot_assets WHERE snapshot_id=? ORDER BY usage_id', snapshotId).map((r) => ({ snapshotId: r.snapshot_id, usageId: r.usage_id, assetId: r.asset_id, purpose: r.purpose, processedSha256: r.processed_sha256, relativePath: r.relative_path, cropJson: r.crop_json, caption: r.caption ?? '', createdAt: r.created_at }));
  }
  assetReferencedBySnapshot(assetId) { return !!this.one('SELECT 1 x FROM snapshot_assets WHERE asset_id=?', assetId); }

  // ---- assets
  insertAsset(a) { this.run('INSERT INTO assets (id, owner_id, draft_id, purpose, mime, bytes, state, upload_expires_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)', a.id, a.ownerId, a.draftId, a.purpose, a.mime, a.bytes, a.state, a.uploadExpiresAt, now(), now()); }
  asset(id) { const r = this.one('SELECT * FROM assets WHERE id=? AND deleted_at IS NULL', id); return r ? mapAsset(r) : null; }
  assetsForDraft(draftId) { return this.q('SELECT * FROM assets WHERE draft_id=? AND deleted_at IS NULL ORDER BY created_at', draftId).map(mapAsset); }
  updateAsset(id, f) { const cols = Object.keys(f); this.run(`UPDATE assets SET ${cols.map((c) => `${c}=?`).join(', ')}, updated_at=? WHERE id=?`, ...cols.map((c) => (f[c] != null && typeof f[c] === 'object' ? JSON.stringify(f[c]) : f[c])), now(), id); }
  deleteAsset(id) { this.run('UPDATE assets SET deleted_at=? WHERE id=?', now(), id); }

  // ---- gifts / versions
  insertGift(g) { this.run('INSERT INTO gifts (id, owner_id, plan, draft_id, access_state, share_state, replaces_gift_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)', g.id, g.ownerId, g.plan, g.draftId, g.accessState, g.shareState, g.replacesGiftId ?? null, now(), now()); }
  gift(id) { const r = this.one('SELECT * FROM gifts WHERE id=?', id); return r ? mapGift(r) : null; }
  gifts(ownerId) { return this.q("SELECT * FROM gifts WHERE owner_id=? AND access_state!='deleted' ORDER BY created_at DESC", ownerId).map(mapGift); }
  updateGift(id, f) { const cols = Object.keys(f); this.run(`UPDATE gifts SET ${cols.map((c) => `${c}=?`).join(', ')}, updated_at=? WHERE id=?`, ...cols.map((c) => f[c]), now(), id); }
  /** free gifts that count against the one-active-free-gift rule (a paid gift no longer does) */
  activeFreeGifts(ownerId) { return this.q("SELECT * FROM gifts WHERE owner_id=? AND plan='free' AND access_state='active' AND deleted_at IS NULL AND paid_order_id IS NULL", ownerId).map(mapGift); }
  insertVersion(v) { this.run('INSERT INTO versions (id, gift_id, seq, snapshot_id, kind, template_version, story_schema_version, state, dir, bundle_hash, published_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', v.id, v.giftId, v.seq, v.snapshotId, v.kind, v.templateVersion, v.storySchemaVersion, v.state, v.dir ?? null, v.bundleHash ?? null, v.publishedAt ?? null, now()); }
  nextVersionSeq(giftId) { return (this.one('SELECT MAX(seq) m FROM versions WHERE gift_id=?', giftId)?.m ?? 0) + 1; }
  version(id) { const r = this.one('SELECT * FROM versions WHERE id=?', id); return r ? mapVersion(r) : null; }
  versions(giftId) { return this.q('SELECT * FROM versions WHERE gift_id=? ORDER BY seq', giftId).map(mapVersion); }
  updateVersion(id, f) { const cols = Object.keys(f); this.run(`UPDATE versions SET ${cols.map((c) => `${c}=?`).join(', ')} WHERE id=?`, ...cols.map((c) => f[c]), id); }

  // ---- jobs
  insertJob(j) { this.run('INSERT INTO jobs (id, gift_id, snapshot_id, version_id, owner_id, kind, state, stage, attempt, fault, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', j.id, j.giftId, j.snapshotId, j.versionId, j.ownerId, j.kind, j.state, j.stage ?? null, 1, j.fault ?? null, now(), now()); }
  job(id) { const r = this.one('SELECT * FROM jobs WHERE id=?', id); return r ? mapJob(r) : null; }
  jobsForGift(giftId) { return this.q('SELECT * FROM jobs WHERE gift_id=? ORDER BY created_at', giftId).map(mapJob); }
  jobs({ state, limit = 50 } = {}) { return (state ? this.q('SELECT * FROM jobs WHERE state=? ORDER BY created_at DESC LIMIT ?', state, limit) : this.q('SELECT * FROM jobs ORDER BY created_at DESC LIMIT ?', limit)).map(mapJob); }
  activeJobsForOwner(ownerId) { return this.q("SELECT * FROM jobs WHERE owner_id=? AND state IN ('QUEUED','GENERATING','ASSEMBLING','VERIFYING')", ownerId).map(mapJob); }
  updateJob(id, f) { const cols = Object.keys(f); this.run(`UPDATE jobs SET ${cols.map((c) => `${c}=?`).join(', ')}, updated_at=? WHERE id=?`, ...cols.map((c) => (f[c] != null && typeof f[c] === 'object' ? JSON.stringify(f[c]) : f[c])), now(), id); }
  /** atomic claim of the oldest eligible queued job */
  claimJob(workerId, leaseMs) {
    return this.tx(() => {
      const r = this.one("SELECT id FROM jobs WHERE state='QUEUED' AND next_run_at_ms <= ? ORDER BY next_run_at_ms, created_at LIMIT 1", Date.now());
      if (!r) return null;
      const ok = this.run("UPDATE jobs SET state='ASSEMBLING', stage='compile', lease_owner=?, lease_until=?, updated_at=? WHERE id=? AND state='QUEUED'", workerId, Date.now() + leaseMs, now(), r.id).changes === 1;
      return ok ? this.job(r.id) : null;
    });
  }
  renewLease(jobId, workerId, leaseMs) { return this.renewLeaseIf(jobId, workerId, null, leaseMs); }
  /** fenced renewal: only the owner of the current attempt can extend it */
  renewLeaseIf(jobId, workerId, attempt, leaseMs) {
    const where = attempt == null
      ? 'WHERE id=? AND lease_owner=? AND lease_until>? AND state IN (\'ASSEMBLING\',\'GENERATING\',\'VERIFYING\')'
      : 'WHERE id=? AND lease_owner=? AND attempt=? AND lease_until>? AND state IN (\'ASSEMBLING\',\'GENERATING\',\'VERIFYING\')';
    const args = attempt == null ? [Date.now() + leaseMs, jobId, workerId, Date.now()] : [Date.now() + leaseMs, jobId, workerId, attempt, Date.now()];
    return this.run(`UPDATE jobs SET lease_until=? ${where}`, ...args).changes === 1;
  }
  /** fenced update: a worker whose lease expired or attempt changed can no longer write back */
  updateJobIfLease(jobId, workerId, attempt, f) {
    const cols = Object.keys(f);
    const args = cols.map((c) => (f[c] != null && typeof f[c] === 'object' ? JSON.stringify(f[c]) : f[c]));
    return this.run(`UPDATE jobs SET ${cols.map((c) => `${c}=?`).join(', ')}, updated_at=? WHERE id=? AND lease_owner=? AND attempt=? AND lease_until>=? AND state IN ('ASSEMBLING','GENERATING','VERIFYING')`,
      ...args, now(), jobId, workerId, attempt, Date.now()).changes === 1;
  }
  updateVersionIfOwned(versionId, jobId, f) {
    const cols = Object.keys(f);
    return this.run(`UPDATE versions SET ${cols.map((c) => `${c}=?`).join(', ')} WHERE id=? AND snapshot_id=(SELECT snapshot_id FROM jobs WHERE id=?)`,
      ...cols.map((c) => f[c]), versionId, jobId).changes === 1;
  }
  publishVersion({ giftId, versionId, expectedCurrentVersionId, now, expiresAt, allowArchived = false }) {
    return this.tx(() => {
      const gift = this.one('SELECT current_version_id FROM gifts WHERE id=?', giftId);
      if (!gift) return false;
      const expected = expectedCurrentVersionId ?? null;
      const actual = gift.current_version_id ?? null;
      if (actual !== expected) return false;
      const current = this.one("SELECT state FROM versions WHERE id=? AND gift_id=?", versionId, giftId);
      if (!current) return false;
      if (current.state === 'current' && expected === versionId) return true;
      const states = allowArchived ? "('verified','archived')" : "('verified')";
      const moved = this.run(`UPDATE versions SET state='current', published_at=? WHERE id=? AND gift_id=? AND state IN ${states}`, now, versionId, giftId).changes === 1;
      if (!moved) return false;
      if (actual && actual !== versionId) this.run("UPDATE versions SET state='archived' WHERE id=?", actual);
      return this.run('UPDATE gifts SET current_version_id=?, ready_at=COALESCE(ready_at,?), expires_at=?, updated_at=? WHERE id=? AND current_version_id IS ?',
        versionId, now, expiresAt, now, giftId, expected).changes === 1;
    });
  }
  /** jobs whose worker died (lease expired while in a working state) go back to the queue as a new attempt */
  recoverExpiredLeases() {
    return this.tx(() => {
      const rows = this.q("SELECT * FROM jobs WHERE state IN ('ASSEMBLING','VERIFYING','GENERATING') AND (lease_until IS NULL OR lease_until < ?)", Date.now());
      for (const r of rows) this.run("UPDATE jobs SET state='QUEUED', attempt=attempt+1, lease_owner=NULL, lease_until=NULL, error_code='WORKER_LOST', error_message='worker stopped while holding the lease; resumed as a new attempt', updated_at=? WHERE id=?", now(), r.id);
      return rows.map((r) => r.id);
    });
  }

  // ---- quotes / orders (manual QR transfer)
  insertQuote(q) { this.run('INSERT INTO quotes (id, owner_id, gift_id, draft_id, version_id, product_id, product_version, currency, amount_minor, line_items, expires_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    q.id, q.ownerId, q.giftId, q.draftId, q.versionId ?? null, q.productId, q.productVersion, q.currency, q.amountMinor, JSON.stringify(q.lineItems), q.expiresAt, now()); }
  quote(id) { const r = this.one('SELECT * FROM quotes WHERE id=?', id); return r ? { id: r.id, ownerId: r.owner_id, giftId: r.gift_id, draftId: r.draft_id, versionId: r.version_id, productId: r.product_id, productVersion: r.product_version, currency: r.currency, amountMinor: r.amount_minor, lineItems: JSON.parse(r.line_items), expiresAt: r.expires_at, createdAt: r.created_at } : null; }
  insertOrder(o) { this.run('INSERT INTO orders (id, quote_id, owner_id, gift_id, product_id, currency, amount_minor, reference, channel, payment_status, pay_expires_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
    o.id, o.quoteId, o.ownerId, o.giftId, o.productId, o.currency, o.amountMinor, o.reference, o.channel, o.paymentStatus, o.payExpiresAt, now(), now()); }
  order(id) { const r = this.one('SELECT * FROM orders WHERE id=?', id); return r ? mapOrder(r) : null; }
  orderByQuote(quoteId) { const r = this.one('SELECT * FROM orders WHERE quote_id=?', quoteId); return r ? mapOrder(r) : null; }
  orderByReference(ref) { const r = this.one('SELECT * FROM orders WHERE reference=?', ref); return r ? mapOrder(r) : null; }
  referenceTaken(ref) { return !!this.one('SELECT 1 x FROM orders WHERE reference=?', ref); }
  ordersForOwner(ownerId) { return this.q('SELECT * FROM orders WHERE owner_id=? ORDER BY created_at DESC LIMIT 50', ownerId).map(mapOrder); }
  ordersForGift(giftId) { return this.q('SELECT * FROM orders WHERE gift_id=? ORDER BY created_at DESC', giftId).map(mapOrder); }
  openOrderForGift(giftId) { const r = this.one("SELECT * FROM orders WHERE gift_id=? AND payment_status IN ('UNPAID','PENDING_REVIEW') ORDER BY created_at DESC LIMIT 1", giftId); return r ? mapOrder(r) : null; }
  ordersAdmin({ status, reference, limit = 100 } = {}) {
    if (reference) return this.q('SELECT * FROM orders WHERE reference=?', reference).map(mapOrder);
    const st = status ? String(status).split(',') : null;
    return (st ? this.q(`SELECT * FROM orders WHERE payment_status IN (${st.map(() => '?').join(',')}) ORDER BY COALESCE(claimed_at, created_at) DESC LIMIT ?`, ...st, limit)
      : this.q('SELECT * FROM orders ORDER BY created_at DESC LIMIT ?', limit)).map(mapOrder);
  }
  /** compare-and-set on payment_status; returns true when this call made the change */
  updateOrderIf(id, fromStatuses, f) {
    const cols = Object.keys(f);
    return this.run(`UPDATE orders SET ${cols.map((c) => `${c}=?`).join(', ')}, updated_at=? WHERE id=? AND payment_status IN (${fromStatuses.map(() => '?').join(',')})`,
      ...cols.map((c) => f[c]), now(), id, ...fromStatuses).changes === 1;
  }
  updateOrder(id, f) { const cols = Object.keys(f); this.run(`UPDATE orders SET ${cols.map((c) => `${c}=?`).join(', ')}, updated_at=? WHERE id=?`, ...cols.map((c) => f[c]), now(), id); }
  logOrder(orderId, actor, from, to, note = null) { this.run('INSERT INTO order_log (order_id, at, actor, from_status, to_status, note) VALUES (?,?,?,?,?,?)', orderId, now(), actor, from, to, note ? String(note).slice(0, 300) : null); }
  orderLog(orderId) { return this.q('SELECT at, actor, from_status, to_status, note FROM order_log WHERE order_id=? ORDER BY seq', orderId); }
  expireOrders(nowIso) {
    return this.tx(() => {
      const a = this.q("SELECT id, payment_status FROM orders WHERE (payment_status='UNPAID' AND pay_expires_at < ?) OR (payment_status='PENDING_REVIEW' AND review_expires_at < ?)", nowIso, nowIso);
      for (const r of a) { if (this.updateOrderIf(r.id, [r.payment_status], { payment_status: 'EXPIRED' })) this.logOrder(r.id, 'system', r.payment_status, 'EXPIRED', r.payment_status === 'UNPAID' ? 'not paid in time' : 'review window passed'); }
      return a.map((r) => r.id);
    });
  }

  // ---- slugs
  slug(slug) { const r = this.one('SELECT * FROM slugs WHERE slug=?', slug); return r ? { slug: r.slug, giftId: r.gift_id, ownerId: r.owner_id, createdAt: r.created_at } : null; }
  slugForGift(giftId) { return this.one('SELECT slug FROM slugs WHERE gift_id=?', giftId)?.slug ?? null; }
  /** assigns (or replaces) the gift's single slug; returns false when the slug belongs to another gift */
  setSlug(giftId, ownerId, slug) {
    return this.tx(() => {
      const cur = this.one('SELECT gift_id FROM slugs WHERE slug=?', slug);
      if (cur && cur.gift_id !== giftId) return false;
      if (cur) return true;
      this.run('DELETE FROM slugs WHERE gift_id=?', giftId);
      this.run('INSERT INTO slugs (slug, gift_id, owner_id, created_at) VALUES (?,?,?,?)', slug, giftId, ownerId, now());
      return true;
    });
  }
  releaseSlug(giftId) { return this.run('DELETE FROM slugs WHERE gift_id=?', giftId).changes; }

  // ---- idempotency
  idem(actorId, action, key) { const r = this.one('SELECT * FROM idempotency WHERE actor_id=? AND action=? AND key=?', actorId, action, key); return r ? { paramsHash: r.params_hash, status: r.status, response: JSON.parse(r.response) } : null; }
  saveIdem(actorId, action, key, paramsHash, status, response) { this.run('INSERT INTO idempotency (actor_id, action, key, params_hash, status, response, created_at) VALUES (?,?,?,?,?,?,?)', actorId, action, key, paramsHash, status, JSON.stringify(response), now()); }

  // ---- quota
  quotaCount(ownerId, day) { return this.one("SELECT COUNT(*) n FROM quota_usage WHERE owner_id=? AND day=? AND state='counted'", ownerId, day).n; }
  quotaCountIp(ip, day) { return this.one("SELECT COUNT(*) n FROM quota_usage WHERE ip=? AND day=? AND state='counted'", ip, day).n; }
  addQuota(jobId, ownerId, ip, day) { this.run("INSERT INTO quota_usage (job_id, owner_id, ip, day, state, created_at) VALUES (?,?,?,?,'counted',?)", jobId, ownerId, ip, day, now()); }
  setQuotaState(jobId, state) { this.run('UPDATE quota_usage SET state=? WHERE job_id=?', state, jobId); }

  // ---- otp / rate
  setOtp(email, codeHash, expiresAt) { this.run('INSERT INTO otp (email, code_hash, expires_at, attempts, sent_at) VALUES (?,?,?,0,?) ON CONFLICT(email) DO UPDATE SET code_hash=excluded.code_hash, expires_at=excluded.expires_at, attempts=0, sent_at=excluded.sent_at', email, codeHash, expiresAt, Date.now()); }
  otp(email) { return this.one('SELECT * FROM otp WHERE email=?', email); }
  otpAttempt(email) { this.run('UPDATE otp SET attempts=attempts+1 WHERE email=?', email); }
  deleteOtp(email) { this.run('DELETE FROM otp WHERE email=?', email); }
  /** fixed-window counter; returns the count after increment */
  hit(key, windowMs) {
    const t = Date.now();
    return this.tx(() => {
      const r = this.one('SELECT * FROM rate WHERE key=?', key);
      if (!r || t - r.window_start > windowMs) { this.run('INSERT INTO rate (key, window_start, count) VALUES (?,?,1) ON CONFLICT(key) DO UPDATE SET window_start=excluded.window_start, count=1', key, t); return 1; }
      this.run('UPDATE rate SET count=count+1 WHERE key=?', key); return r.count + 1;
    });
  }
  rateCount(key, windowMs) { const r = this.one('SELECT * FROM rate WHERE key=?', key); return !r || Date.now() - r.window_start > windowMs ? 0 : r.count; }

  // ---- events
  insertEvent(e) { return this.run('INSERT OR IGNORE INTO events (event_id, name, occurred_at, session_id, actor_id, gift_id, version_id, template_version, source, channel, device_class, content_kind, is_internal, foreground_ms, variant, variant_forced, received_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    e.eventId, e.eventName, e.occurredAt, e.sessionId ?? null, e.actorId ?? null, e.giftId ?? null, e.versionId ?? null, e.templateVersion ?? null, e.source ?? null, e.channel ?? null, e.deviceClass ?? null, e.contentKind ?? null, e.isInternalTest ? 1 : 0, e.foregroundMs ?? null, e.variant ?? null, e.variantForced ? 1 : 0, now()).changes; }
  events() { return this.q('SELECT * FROM events'); }
  /** every gift id with its owner (the funnel excludes an author's own opens without N single-row reads) */
  giftOwners() { return this.q('SELECT id, owner_id FROM gifts').map((r) => ({ id: r.id, ownerId: r.owner_id })); }
}

const now = () => new Date().toISOString();
const J = (s, d = null) => (s == null ? d : JSON.parse(s));
function mapAsset(r) { return { id: r.id, ownerId: r.owner_id, draftId: r.draft_id, purpose: r.purpose, mime: r.mime, bytes: r.bytes, state: r.state, crop: J(r.crop), caption: r.caption ?? '', sha256: r.sha256, processedSha256: r.processed_sha256 ?? null, processedBytes: r.processed_bytes ?? null, width: r.width, height: r.height, rejectReason: r.reject_reason, uploadExpiresAt: r.upload_expires_at, createdAt: r.created_at }; }
function mapOrder(r) { return { id: r.id, quoteId: r.quote_id, ownerId: r.owner_id, giftId: r.gift_id, productId: r.product_id, currency: r.currency, amountMinor: r.amount_minor, reference: r.reference, channel: r.channel,
  paymentStatus: r.payment_status, refundStatus: r.refund_status, claimedChannel: r.claimed_channel, claimedAt: r.claimed_at, paidAt: r.paid_at, reviewedAt: r.reviewed_at, reviewNote: r.review_note,
  payExpiresAt: r.pay_expires_at, reviewExpiresAt: r.review_expires_at, canceledAt: r.canceled_at, refundRequestedAt: r.refund_requested_at, refundedAt: r.refunded_at, createdAt: r.created_at, updatedAt: r.updated_at }; }
function mapGift(r) { return { paidOrderId: r.paid_order_id ?? null, unpaidExpiresAt: r.unpaid_expires_at ?? null, id: r.id, ownerId: r.owner_id, plan: r.plan, draftId: r.draft_id, currentVersionId: r.current_version_id, accessState: r.access_state, shareState: r.share_state, passwordHash: r.password_hash, accessRevision: r.access_revision, expiresAt: r.expires_at, disabledReason: r.disabled_reason, replacesGiftId: r.replaces_gift_id, createdAt: r.created_at, updatedAt: r.updated_at, readyAt: r.ready_at, deletedAt: r.deleted_at }; }
function mapVersion(r) { return { id: r.id, giftId: r.gift_id, seq: r.seq, snapshotId: r.snapshot_id, kind: r.kind, templateVersion: r.template_version, storySchemaVersion: r.story_schema_version, assetManifestHash: r.asset_manifest_hash, artifactId: r.artifact_id, contentHash: r.content_hash, bundleHash: r.bundle_hash ?? null, state: r.state, dir: r.dir, createdAt: r.created_at, verifiedAt: r.verified_at ?? null, publishedAt: r.published_at ?? null }; }
function mapJob(r) { return { id: r.id, giftId: r.gift_id, snapshotId: r.snapshot_id, versionId: r.version_id, ownerId: r.owner_id, kind: r.kind, state: r.state, stage: r.stage, attempt: r.attempt, errorCode: r.error_code, errorMessage: r.error_message, retryable: r.retryable == null ? null : !!r.retryable, needsInputFields: J(r.needs_input, []), stages: J(r.stages, []), leaseOwner: r.lease_owner, leaseUntil: r.lease_until, nextRunAtMs: r.next_run_at_ms ?? 0, fault: r.fault, costs: J(r.costs, {}), createdAt: r.created_at, updatedAt: r.updated_at, finishedAt: r.finished_at }; }
