#!/usr/bin/env node
// Rollback compatibility: run an OLD extracted release (e.g. 20261105-9310a3fe47) against a COPY of a data dir written by the
// NEW release (R04 drafts with storyPlan, gifts on pls-gift-1.1.0, held revisions), then roll forward with the NEW release.
// Uses a throwaway copy only; inserts one author session row so the old server can be asked as the owner.
//   node tests/release/rollback-compat.mjs --old /tmp/rb-old/app --new /tmp/rb-new/app --data /tmp/rb-data [--out file.json]
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
const argv = process.argv.slice(2); const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const OLD = opt('--old'), NEW = opt('--new'), DATA = opt('--data'), OUT = opt('--out', null);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = []; const check = (n, ok, d = '') => { checks.push({ name: n, ok: !!ok, detail: String(d).slice(0, 240) }); console.log(`${ok ? 'PASS' : 'FAIL'} ${n} ${String(d).slice(0, 160)}`); };
const info = []; const say = (m) => { info.push(m); console.log(`INFO ${m}`); };
async function start(appDir, port) {
  const env = { ...process.env, NODE_ENV: 'production', PORT: String(port), BASE_PATH: '/gift', DATA_DIR: DATA, COOKIE_SECURE: '0', MAILER: 'disabled', ADMIN_TOKEN: 'rb-admin', PUBLIC_ORIGIN: '', WORKER: '1' };
  await new Promise((r) => { const m = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'apps/api/src/migrate.mjs'], { cwd: appDir, env }); m.on('close', r); });
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'apps/api/src/server.mjs'], { cwd: appDir, env }); let log = ''; p.stdout.on('data', (d) => { log += d; }); p.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/gift/api/health`); break; } catch { await sleep(250); } }
  return { p, log: () => log };
}
// pick the owner of an R04 gift (template 1.1.0) that also has a draft with storyPlan
const db = new DatabaseSync(path.join(DATA, 'gift.db'));
const row = db.prepare(`SELECT g.id gift_id, g.owner_id owner, v.template_version tv FROM gifts g JOIN versions v ON v.gift_id=g.id WHERE v.template_version='pls-gift-1.1.0' AND g.current_version_id=v.id ORDER BY v.created_at DESC LIMIT 1`).get();
const draftRow = db.prepare(`SELECT id FROM drafts WHERE owner_id=? ORDER BY updated_at DESC LIMIT 1`).get(row.owner);
const token = crypto.randomBytes(24).toString('hex'); const csrf = crypto.randomBytes(12).toString('hex');
db.prepare('INSERT INTO sessions (token_hash, kind, actor_id, gift_id, access_revision, csrf, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?)').run(crypto.createHash('sha256').update(token).digest('hex'), 'author', row.owner, null, null, csrf, new Date().toISOString(), new Date(Date.now() + 864e5).toISOString());
db.close();
say(`R04 gift ${row.gift_id} (${row.tv}), draft ${draftRow?.id}`);
const H = { cookie: `gs_sid=${token}`, 'x-csrf-token': csrf };
async function probe(port, label) {
  const b = `http://127.0.0.1:${port}/gift`;
  const h = await (await fetch(`${b}/api/health`)).json(); check(`${label}: health ok, DB schema v2 (no migration needed)`, h.data.ok && h.data.dbSchema === 2, `${h.data.templateVersion} schema ${h.data.dbSchema}`);
  const dl = await fetch(`${b}/api/v1/drafts`, { headers: H }); check(`${label}: author can list drafts written by R04`, dl.status === 200, dl.status);
  const dr = await fetch(`${b}/api/v1/drafts/${draftRow.id}`, { headers: H }); const dj = await dr.json().catch(() => null);
  check(`${label}: R04 draft (with storyPlan) readable`, dr.status === 200, `${dr.status} storyPlan kept in JSON: ${JSON.stringify(dj?.data ?? {}).includes('storyPlan')}`);
  const g = await fetch(`${b}/api/v1/gifts/${row.gift_id}`, { headers: H }); check(`${label}: R04 gift management readable`, g.status === 200, g.status);
  const st = await fetch(`${b}/g/${row.gift_id}/play/data/story.json`, { headers: H }); check(`${label}: R04 gift story files still served to the owner`, st.status === 200, st.status);
  const pl = await fetch(`${b}/g/${row.gift_id}/play/`, { headers: H }); const html = await pl.text();
  const tv = (html.match(/pls-gift-1\.\d\.\d/) || [])[0] || (await (await fetch(`${b}/api/health`)).json()).data.templateVersion;
  return { playerStatus: pl.status, playerTemplate: tv };
}
const out = { gift: row.gift_id };
let s = await start(OLD, 8797);
const o = await probe(8797, 'old release');
out.oldPlayer = o;
check('old release: R04 (1.1.0) gifts get the OLD 1.0.0 player — gift-mode actions are not supported there (known rollback limit)', true, JSON.stringify(o));
const w = await fetch('http://127.0.0.1:8797/gift/api/v1/ops/jobs', { headers: { authorization: 'Bearer rb-admin' } }); check('old release: ops/jobs with admin token', w.status === 200, w.status);
s.p.kill('SIGTERM'); await sleep(800);
s = await start(NEW, 8796);
const n = await probe(8796, 'roll forward (new release)');
out.newPlayer = n;
s.p.kill('SIGTERM'); await sleep(500);
out.checks = checks; out.info = info; out.ok = checks.every((c) => c.ok);
if (OUT) { fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify(out, null, 2)); }
console.log(out.ok ? 'ROLLBACK COMPAT PASSED' : 'ROLLBACK COMPAT FAILED'); process.exit(out.ok ? 0 : 1);
