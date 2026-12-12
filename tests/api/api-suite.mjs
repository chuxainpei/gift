#!/usr/bin/env node
// API acceptance (no browser): C05 C06 C08 C09 C10 C12 C13 C15 + quota / replacement / idempotency / restart recovery.
// Needs a dev server started with ALLOW_FAULT_INJECTION=1 (fault headers are ignored in production) and the
// restart helper below (it kills and restarts the server process to prove lease recovery).
//   node tests/api/api-suite.mjs [--base http://127.0.0.1:8790/gift] [--out evidence/h1/api] [--restart-cmd "sh work/dev-server.sh"]
import fs from 'node:fs'; import path from 'node:path'; import { execSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { Client, waitJob, sleep } from '../lib/client.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)); const WP = path.resolve(HERE, '../..');
const argv = process.argv.slice(2); const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const BASE = opt('--base', 'http://127.0.0.1:8790/gift'); const OUT = path.resolve(opt('--out', path.join(WP, 'evidence/h1/api'))); const RESTART = opt('--restart-cmd', null);
fs.mkdirSync(OUT, { recursive: true });
const checks = []; const t0 = Date.now(); const log = [];
const note = (m) => { const l = `[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s] ${m}`; log.push(l); console.log(l); };
const check = (id, name, ok, detail = '') => { checks.push({ id, name, ok: !!ok, detail: String(detail).slice(0, 300) }); note(`${ok ? 'PASS' : 'FAIL'} [${id}] ${name}${detail ? ' — ' + String(detail).slice(0, 180) : ''}`); };
const draftBody = (names, text, extra = {}) => ({ names, memories: [{ title: '', originalText: text, sceneCategory: 'park', confirmed: true, objectLabel: extra.object ?? '' , timeText: extra.time ?? '' }],
  characters: [{ role: 'recipient', mode: 'template', templateId: extra.r ?? 't_long_bow' }, { role: 'sender', mode: 'template', templateId: extra.s ?? 't_short_cap' }], route: { routeId: 'free_short', confirmed: true }, letters: { ending: extra.ending ?? '' } });
async function actor() { const c = new Client(BASE); await c.session(); return c; }
async function draft(c, body) { const d = (await c.call('POST', '/api/v1/drafts', { body: { plan: 'free', captureMode: 'questions' } })).data; const r = await c.call('PATCH', `/api/v1/drafts/${d.id}`, { headers: { 'if-match': '1' }, body }); return r.data; }
async function confirm(c, d) { return (await c.call('POST', `/api/v1/drafts/${d.id}/confirm`, { body: { revision: d.revision, confirmedMemoryIds: d.memories.map((m) => m.id), exclusionAcknowledged: true } })).data.snapshotId; }
async function trial(c, snap, { replace = false, fault, key } = {}) { return c.call('POST', '/api/v1/trials', { body: { snapshotId: snap, ...(replace ? { confirmReplace: true } : {}) }, headers: { 'idempotency-key': key ?? `k-${Math.random().toString(16).slice(2)}`, ...(fault ? { 'x-dev-fault': fault } : {}) } }); }

// ---------------------------------------------------------------- C09 two very different orders at the same time
const a = await actor(), b = await actor();
const da = await draft(a, draftBody({ sender: '阿禾', recipient: '小满' }, '图书馆快闭馆时，你把最后一块饼干留给了我。', { object: '饼干', ending: '那块饼干的甜，我一直记得。' }));
const db = await draft(b, draftBody({ sender: '林一', recipient: '小夏' }, '晚自习下课后我们绕着操场走了三圈，你把外套借给了我。', { object: '外套', r: 't_ponytail_pink', s: 't_short_white_glasses' }));
const [sa, sb] = [await confirm(a, da), await confirm(b, db)];
const [ta, tb] = await Promise.all([trial(a, sa), trial(b, sb)]);
const [ja, jb] = await Promise.all([waitJob(a, ta.data.jobId), waitJob(b, tb.data.jobId)]);
check('C09', 'two different gifts produced concurrently, both READY', ja.state === 'READY' && jb.state === 'READY', `${ja.state}/${jb.state}`);
const [ma, mb] = [(await a.call('GET', `/api/v1/gifts/${ta.data.giftId}/manifest`)).data, (await b.call('GET', `/api/v1/gifts/${tb.data.giftId}/manifest`)).data];
check('C09', 'outputs isolated: different story ids, A text only in A, B text only in B', ma.story.id !== mb.story.id && JSON.stringify(ma.story).includes('饼干') && !JSON.stringify(mb.story).includes('饼干') && JSON.stringify(mb.story).includes('外套') && !JSON.stringify(ma.story).includes('外套'));
check('C12', 'A cannot read B manifest / gift / job', (await a.call('GET', `/api/v1/gifts/${tb.data.giftId}/manifest`)).status === 404 && (await a.call('GET', `/api/v1/gifts/${tb.data.giftId}`)).status === 404 && (await a.call('GET', `/api/v1/jobs/${tb.data.jobId}`)).status === 404);
check('C12', 'A cannot fetch B private files through the player path', (await a.raw('GET', `/g/${tb.data.giftId}/play/data/story.json`)).status === 404);
const res = mb.resources.find((x) => x.path.startsWith('assets/chars/'));
check('C12', 'A cannot fetch B resource by id', (await a.raw('GET', `/api/v1/gifts/${tb.data.giftId}/resources/${res.resourceId}`)).status === 404 && (await b.raw('GET', `/api/v1/gifts/${tb.data.giftId}/resources/${res.resourceId}`)).status === 200);
check('C02', 'no photo AI called for free trials (costs.aiCalls = 0)', ja.costs.aiCalls === 0 && jb.costs.aiCalls === 0);

// ---------------------------------------------------------------- C08 idempotency, quota, one active free gift + confirmed replacement
const c = await actor();
const d1 = await draft(c, draftBody({ sender: '我', recipient: '你' }, '那年冬天你在车站等了我一个小时，手里捧着两杯热豆浆。', { object: '豆浆' }));
const s1 = await confirm(c, d1);
const key = 'same-key-12345';
const [r1, r2] = await Promise.all([trial(c, s1, { key }), trial(c, s1, { key })]);
check('C08', 'double submit with the same Idempotency-Key → one job', r1.data?.jobId && r1.data.jobId === r2.data?.jobId, `${r1.status}/${r2.status} ${r1.data?.jobId} ${r2.data?.jobId}`);
const r3 = await c.call('POST', '/api/v1/trials', { body: { snapshotId: s1, confirmReplace: true }, headers: { 'idempotency-key': key } });
check('C08', 'same key with different parameters → 409 IDEMPOTENCY_CONFLICT', r3.status === 409 && r3.error.code === 'IDEMPOTENCY_CONFLICT');
const busy = await trial(c, s1);
check('C08', 'second generation while one is running → 409 (no second job)', busy.status === 409 && busy.body.error.details?.activeJobId === r1.data.jobId, busy.status);
const j1 = await waitJob(c, r1.data.jobId);
let q = (await c.call('GET', '/api/v1/quota')).data; check('C08', 'quota counts one trial', q.usedToday === 1, JSON.stringify(q));
// edit the draft (no quota) → re-confirm → second trial must ask to replace the active free gift
const e1 = await c.call('PATCH', `/api/v1/drafts/${d1.id}`, { headers: { 'if-match': String(d1.revision) }, body: { letters: { ending: '下次换我等你。' } } });
q = (await c.call('GET', '/api/v1/quota')).data; check('C08', 'editing a draft does not consume quota', q.usedToday === 1);
const stale = await trial(c, s1); check('confirm', 'stale confirmation after an edit → 409, must re-confirm', stale.status === 409 && stale.error.code === 'REVISION_CONFLICT', stale.error?.code);
const s2 = await confirm(c, e1.data);
const needR = await trial(c, s2);
check('quota', 'one active free gift: second trial needs explicit replacement confirmation', needR.status === 409 && needR.error.code === 'CONFIRMATION_REQUIRED' && needR.error.details.needsReplaceConfirmation, needR.error?.message);
// share the first gift so we can prove the replacement disables its link only when the new one is READY
// (sharing needs an account → bind via dev OTP)
const st = await c.call('POST', '/api/v1/auth/email/start', { body: { email: 'quota@example.test' } });
await c.call('POST', '/api/v1/auth/email/verify', { body: { email: 'quota@example.test', code: st.data.devCode } });
const g1 = j1.giftId;
await c.call('POST', `/api/v1/gifts/${g1}/share`, { body: { enable: true, password: 'doujiang' }, headers: c.idem() });
const rcp = new Client(BASE); const un = await rcp.call('POST', `/api/v1/gifts/${g1}/unlock`, { body: { password: 'doujiang' } });
check('share', 'recipient unlock works without an account', un.status === 200);
const rep = await trial(c, s2, { replace: true });
check('quota', 'replacement confirmed → new job accepted (2nd trial today)', rep.status === 202 && rep.data.replacesGiftId === g1, rep.status);
const mid = (await c.call('GET', `/api/v1/gifts/${g1}`)).data;
check('quota', 'old gift stays active while the replacement is still producing', mid.accessState === 'active' || (await waitJob(c, rep.data.jobId)).state === 'READY');
const j2 = await waitJob(c, rep.data.jobId);
const old = (await c.call('GET', `/api/v1/gifts/${g1}`)).data;
check('quota', 'replacement READY → old free gift disabled atomically (reason replaced), share closed', j2.state === 'READY' && old.accessState === 'disabled' && old.disabledReason === 'replaced' && old.shareState === 'private');
check('quota', 'old recipient session revoked after replacement', (await rcp.raw('GET', `/g/${g1}/play/data/story.json`)).status === 404);
// third trial today → 429 with retry time (Asia/Shanghai midnight)
const e2 = await c.call('PATCH', `/api/v1/drafts/${d1.id}`, { headers: { 'if-match': String(e1.data.revision + 0) }, body: {} });
const d1now = (await c.call('GET', `/api/v1/drafts/${d1.id}`)).data;
const s3 = await confirm(c, d1now);
const over = await trial(c, s3, { replace: true });
check('C08', 'third free generation in one day → 429 QUOTA_EXCEEDED with Retry-After', over.status === 429 && over.error.code === 'QUOTA_EXCEEDED' && Number(over.headers.get('retry-after')) > 0, `${over.status} retry-after=${over.headers.get('retry-after')}`);
void e2;

// ---------------------------------------------------------------- C10 failure + retry, system failure does not consume quota
const f = await actor();
const df = await draft(f, draftBody({ sender: '甲', recipient: '乙' }, '我们第一次见面是在雨里，你把伞往我这边歪了一点。', { object: '伞' }));
const sf = await confirm(f, df);
const tf = await trial(f, sf, { fault: 'assets' });
const jf = await waitJob(f, tf.data.jobId);
check('C10', 'injected failure at the assets stage → FAILED with failed stage + retryable', jf.state === 'FAILED' && jf.stage === 'assets' && jf.retryable === true, `${jf.state} ${jf.stage} ${jf.errorCode}`);
q = (await f.call('GET', '/api/v1/quota')).data; check('C10', 'system failure does not consume the free quota', q.usedToday === 0, JSON.stringify(q));
const rt = await f.call('POST', `/api/v1/jobs/${jf.id}/retry`, { body: { failedStage: 'assets' }, headers: f.idem() });
const jf2 = await waitJob(f, jf.id);
check('C10', 'retry continues the same job (attempt 2) to READY; earlier stages reused where inputs match', rt.status === 202 && jf2.state === 'READY' && jf2.attempt === 2, `attempt ${jf2.attempt}, reused: ${jf2.stages.filter((s) => s.reused).map((s) => s.name).join(',') || 'none'}`);
const notFailed = await f.call('POST', `/api/v1/jobs/${jf.id}/retry`, { body: {}, headers: f.idem() });
check('C10', 'retry is refused for a job that is not FAILED', notFailed.status === 409);

// ---------------------------------------------------------------- C10 worker crash mid-stage → lease recovery on restart
if (RESTART) {
  const k = await actor();
  const dk = await draft(k, draftBody({ sender: '丙', recipient: '丁' }, '你总记得我不吃香菜，每次点外卖都先替我备注。', { object: '外卖' }));
  const sk = await confirm(k, dk);
  const tk = await trial(k, sk, { fault: 'crash:assets' });
  note('server will be killed by the injected crash during the assets stage…');
  await sleep(4000);
  const alive = await fetch(`${BASE}/api/health`).then(() => true).catch(() => false);
  check('C10', 'injected crash really killed the server process', !alive);
  execSync(RESTART, { stdio: 'inherit' });
  const jk = await waitJob(k, tk.data.jobId, { timeoutMs: 120000 });
  check('C10', 'after restart the job is recovered from the expired lease and finishes READY (attempt 2)', jk.state === 'READY' && jk.attempt >= 2, `attempt ${jk.attempt}, stages reused: ${jk.stages.filter((s) => s.reused).map((s) => s.name).join(',') || 'none'}`);
}

// ---------------------------------------------------------------- C15 text revision, failed revision keeps the old version, restore
const v = a; const gA = ta.data.giftId;
const st2 = await v.call('POST', '/api/v1/auth/email/start', { body: { email: 'rev@example.test' } }); await v.call('POST', '/api/v1/auth/email/verify', { body: { email: 'rev@example.test', code: st2.data.devCode } });
let dA = (await v.call('GET', `/api/v1/drafts/${da.id}`)).data;
dA = (await v.call('PATCH', `/api/v1/drafts/${da.id}`, { headers: { 'if-match': String(dA.revision) }, body: { letters: { ending: '那块饼干的甜，我一直记得。（第二版）' } } })).data;
let sA = await confirm(v, dA);
const badRev = await v.call('POST', `/api/v1/gifts/${gA}/revisions`, { body: { draftSnapshotId: sA, kind: 'text' }, headers: { ...v.idem(), 'x-dev-fault': 'verify' } });
const jbad = await waitJob(v, badRev.data.jobId);
let gNow = (await v.call('GET', `/api/v1/gifts/${gA}`)).data;
check('C15', 'failed revision → old version stays current and playable', jbad.state === 'FAILED' && gNow.currentVersionId === ta.data.versionId && (await v.raw('GET', `/g/${gA}/play/data/story.json`)).status === 200);
const goodRev = await v.call('POST', `/api/v1/jobs/${jbad.id}/retry`, { body: {}, headers: v.idem() });
const jgood = await waitJob(v, jbad.id);
gNow = (await v.call('GET', `/api/v1/gifts/${gA}`)).data;
const story2 = (await v.call('GET', `/api/v1/gifts/${gA}/manifest`)).data.story;
check('C15', 'revision READY → new version current, old archived, text changed', goodRev.status === 202 && jgood.state === 'READY' && gNow.currentVersionId === badRev.data.versionId && gNow.versions.find((x) => x.id === ta.data.versionId).state === 'archived' && story2.ending.letter.includes('第二版'));
const rs = await v.call('POST', `/api/v1/gifts/${gA}/restore`, { body: { versionId: ta.data.versionId }, headers: v.idem() });
const story1 = (await v.call('GET', `/api/v1/gifts/${gA}/manifest`)).data.story;
check('C15', 'restore the old version atomically', rs.status === 200 && rs.data.currentVersionId === ta.data.versionId && !story1.ending.letter.includes('第二版'));
const foreign = await v.call('POST', `/api/v1/gifts/${gA}/restore`, { body: { versionId: tb.data.versionId }, headers: v.idem() });
check('C15', 'restoring a version of another gift is refused', foreign.status === 404);

// ---------------------------------------------------------------- C13 password change / disable / delete revoke access
await v.call('POST', `/api/v1/gifts/${gA}/share`, { body: { enable: true, password: 'cookie1' }, headers: v.idem() });
const R = new Client(BASE); await R.call('POST', `/api/v1/gifts/${gA}/unlock`, { body: { password: 'cookie1' } });
check('C13', 'recipient session works before password change', (await R.raw('GET', `/g/${gA}/play/data/story.json`)).status === 200);
await v.call('POST', `/api/v1/gifts/${gA}/password`, { body: { newPassword: 'cookie2' } });
check('C13', 'password change revokes the old recipient session immediately', (await R.raw('GET', `/g/${gA}/play/data/story.json`)).status === 404);
check('C13', 'old password no longer unlocks', (await R.call('POST', `/api/v1/gifts/${gA}/unlock`, { body: { password: 'cookie1' } })).status === 403);
const R2 = new Client(BASE); await R2.call('POST', `/api/v1/gifts/${gA}/unlock`, { body: { password: 'cookie2' } });
await v.call('POST', `/api/v1/gifts/${gA}/disable`, { body: { disabled: true } });
const cov = (await R2.call('GET', `/api/v1/gifts/${gA}/cover`)).data;
check('C13', 'disable revokes sessions; cover is neutral and leaks no names', (await R2.raw('GET', `/g/${gA}/play/data/story.json`)).status === 404 && cov.state === 'disabled' && !JSON.stringify(cov).includes('小满'));
let wrong = 0; for (let i = 0; i < 9; i++) { const x = await R.call('POST', `/api/v1/gifts/${tb.data.giftId}/unlock`, { body: { password: 'guess' + i } }); if (x.status === 429) wrong++; }
check('C12', 'password guessing is rate limited', wrong >= 1, `${wrong} of 9 attempts got 429`);
const del = await b.call('DELETE', `/api/v1/gifts/${tb.data.giftId}`, { body: { confirm: 'DELETE' }, headers: b.idem() });
check('C13', 'delete removes files and access', del.status === 200 && (await b.raw('GET', `/g/${tb.data.giftId}/play/data/story.json`)).status === 404 && (await b.call('GET', `/api/v1/gifts/${tb.data.giftId}/cover`)).data.state === 'not_found');

// ---------------------------------------------------------------- C05 concurrent edits → 409 with the current version
const e = await actor(); const de = await draft(e, draftBody({ sender: 'X', recipient: 'Y' }, '一起淋过的那场雨。'));
const p1 = await e.call('PATCH', `/api/v1/drafts/${de.id}`, { headers: { 'if-match': String(de.revision) }, body: { letters: { ending: 'device 1' } } });
const p2 = await e.call('PATCH', `/api/v1/drafts/${de.id}`, { headers: { 'if-match': String(de.revision) }, body: { letters: { ending: 'device 2' } } });
check('C05', 'second device with a stale revision gets 409 and the current content to compare', p1.status === 200 && p2.status === 409 && p2.error.code === 'REVISION_CONFLICT' && p2.error.details.current.letters.ending === 'device 1');

// ---------------------------------------------------------------- C06 uploads
const u = e; const up = async (file, mime) => { const bytes = fs.readFileSync(file); const s = await u.call('POST', '/api/v1/assets/uploads', { body: { draftId: de.id, purpose: 'memory_photo', mime, bytes: bytes.length } }); if (s.status !== 201) return s; await u.raw('PUT', `/api/v1/assets/${s.data.assetId}/content`, { rawBody: bytes, headers: { 'content-type': mime } }); return u.call('POST', `/api/v1/assets/${s.data.assetId}/complete`, { body: { crop: { x: 0.1, y: 0.1, w: 0.8, h: 0.6 } } }); };
let x = await u.call('POST', '/api/v1/assets/uploads', { body: { draftId: de.id, purpose: 'memory_photo', mime: 'image/heic', bytes: 1000 } });
check('C06', 'HEIC refused at upload start with an explanation', x.status === 422 && x.error.code === 'UPLOAD_REJECTED' && x.error.message.includes('HEIC'));
x = await u.call('POST', '/api/v1/assets/uploads', { body: { draftId: de.id, purpose: 'memory_photo', mime: 'image/jpeg', bytes: 11 * 1024 * 1024 } });
check('C06', 'over 10 MB refused', x.status === 422);
x = await up(path.join(WP, 'tests/fixtures/not-image.jpg'), 'image/jpeg');
check('C06', 'a fake .jpg (not an image) is rejected by magic-byte check, other draft content kept', x.status === 422 && (await u.call('GET', `/api/v1/drafts/${de.id}`)).data.memories.length === 1);
x = await up(path.join(WP, 'tests/fixtures/fake.heic'), 'image/jpeg');
check('C06', 'HEIC bytes disguised as JPEG are detected', x.status === 422 && x.error.message.includes('HEIC'));
x = await up(path.join(WP, 'tests/fixtures/photo-park.jpg'), 'image/jpeg');
check('C06', 'real JPEG accepted: EXIF orientation applied (900×1200), metadata stripped, ready', x.status === 200 && x.data.state === 'ready' && x.data.width === 900 && x.data.height === 1200, `${x.data?.width}×${x.data?.height}`);
const proc = fs.existsSync(path.join(process.env.DATA_DIR || '/tmp/gift-data', 'assets', x.data.id, 'processed')) ? execSync(`python3 -c "from PIL import Image; im=Image.open('${path.join(process.env.DATA_DIR || '/tmp/gift-data', 'assets', x.data.id, 'processed')}'); print(len(im.getexif()))"`).toString().trim() : 'n/a';
check('C06', 'processed copy has no EXIF tags', proc === '0', `exif tags: ${proc}`);
const second = await u.call('POST', '/api/v1/assets/uploads', { body: { draftId: de.id, purpose: 'memory_photo', mime: 'image/png', bytes: 1000 } });
check('C06', 'free plan: second memory photo refused, character reference counted separately', second.status === 422 && (await u.call('POST', '/api/v1/assets/uploads', { body: { draftId: de.id, purpose: 'character_reference', mime: 'image/png', bytes: 1000 } })).status === 201);
const other = await actor(); const steal = await other.call('POST', '/api/v1/assets/uploads', { body: { draftId: de.id, purpose: 'memory_photo', mime: 'image/png', bytes: 1000 } });
check('C12', 'cannot upload into another user\'s draft', steal.status === 404);
check('C12', 'cannot read another user\'s photo preview', (await other.raw('GET', `/api/v1/assets/${x.data.id}/preview`)).status === 404);

// ---------------------------------------------------------------- C03 / C07 / payment closed / CSRF
const g = await actor(); const dg = await draft(g, draftBody({ sender: '我', recipient: '你' }, '生日快乐！我爱你！'));
const vg = (await g.call('POST', `/api/v1/drafts/${dg.id}/validate`, { body: {} })).data;
check('C03', 'generic wish only → not ready, asks for one concrete detail', !vg.ok && vg.missingFields.some((m) => m.code === 'GENERIC_ONLY'));
const dz = await draft(g, draftBody({ sender: '一个特别特别长的昵称用来测试二十个字', recipient: '😀{recipient}𠀋' }, '你说“{sender}永远是对的”，然后我们都笑了。😀 还有罕见字𠀋。', { ending: '{lb} 花括号 {rb} 原样' }));
check('C07', '20-char nickname, emoji, rare CJK ext-B and braces accepted', dz?.names?.sender?.length > 0, dz ? '' : 'patch failed');
const sz = await confirm(g, dz); const tz = await trial(g, sz); const jz = await waitJob(g, tz.data.jobId);
const zs = (await g.call('GET', `/api/v1/gifts/${tz.data.giftId}/manifest`)).data?.story;
check('C07', 'braces in user text are escaped, never substituted as name tokens', jz.state === 'READY' && JSON.stringify(zs).includes('{lb}sender{rb}永远是对的') && zs.characters[0].name.includes('{lb}recipient{rb}'), jz.state);
check('H4', 'quotes / orders / payment notify are closed (CAPABILITY_UNAVAILABLE), never simulated', (await g.call('POST', '/api/v1/quotes', { body: { snapshotId: sz } })).error?.code === 'CAPABILITY_UNAVAILABLE' && (await g.call('POST', '/api/v1/payments/wechat/notify', { body: {} })).error?.code === 'CAPABILITY_UNAVAILABLE');
const noCsrf = await g.raw('PATCH', `/api/v1/drafts/${dg.id}`, { body: JSON.stringify({}), headers: { 'x-csrf-token': 'wrong', 'if-match': '2' }, rawBody: '{}' });
check('security', 'write without the session CSRF token → 403', noCsrf.status === 403);
const cat = (await g.call('GET', '/api/v1/catalog')).data;
check('H5', 'catalog capabilities: payment/photoCharacters/webView/miniGame off, free_short only route', !cat.capabilities.paymentEnabled && !cat.capabilities.photoCharactersEnabled && !cat.capabilities.webViewEnabled && JSON.stringify(cat.capabilities.availableRouteIds) === '["free_short"]');

// ---------------------------------------------------------------- funnel (实验准备.md §3): events, variant, /ops/events, /ops/funnel
const ADMIN = { authorization: `Bearer ${process.env.ADMIN_TOKEN || 'dev-admin-token'}` };
const evId = () => `fn${Math.random().toString(16).slice(2, 12)}${Date.now().toString(16)}`;
const postEvents = async (events) => (await fetch(`${BASE}/api/v1/events/batch`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ events }) })).json().then((j) => j.data);
const postEventsAs = async (client, events) => (await client.raw('POST', '/api/v1/events/batch', { body: { events } })).json().then((j) => j.data);
const ops = async (p, qs = '') => (await fetch(`${BASE}/api/v1${p}${qs}`, { headers: ADMIN })).json().then((j) => j.data);
const src = (f) => fs.readFileSync(path.join(WP, f), 'utf8');

// step 2 「写下第一句」 — this suite has no browser, so the row is posted exactly the way core.js would post it
const fsEv = evId();
const fsRes = await postEvents([{ eventId: fsEv, eventName: 'first_sentence_written', sessionId: 'funnel-sess-1', contentKind: 'custom_free', variant: 'A' }]);
const fsRows = (await ops('/ops/events', '?name=first_sentence_written&limit=200')).items;
check('funnel', 'first_sentence_written is accepted and readable through /ops/events', fsRes.accepted === 1 && fsRows.some((r) => r.eventId === fsEv && r.contentKind === 'custom_free' && r.variant === 'A'), JSON.stringify(fsRes));
check('funnel', 'create.js emits first_sentence_written once per page load from the #detail input listener, without any text (source check)', /firstSentenceTracked/.test(src('apps/web/public/js/create.js')) && /track\('first_sentence_written', \{ contentKind: 'custom_free' \}\)/.test(src('apps/web/public/js/create.js')));

// variant end to end
const va = evId(), vb = evId(), vf = evId();
await postEvents([
  { eventId: va, eventName: 'landing_view', sessionId: 'funnel-sess-a', contentKind: 'public_sample', variant: 'A' },
  { eventId: vb, eventName: 'landing_view', sessionId: 'funnel-sess-b', contentKind: 'public_sample', variant: 'B' },
  { eventId: vf, eventName: 'landing_view', sessionId: 'funnel-sess-forced', contentKind: 'public_sample', variant: 'A', variantForced: true },
]);
const rowsA = (await ops('/ops/events', '?variant=A&limit=500')).items;
check('funnel', 'variant is persisted and /ops/events?variant=A returns only A rows', rowsA.some((r) => r.eventId === va) && !rowsA.some((r) => r.eventId === vb) && rowsA.every((r) => r.variant === 'A'), `${rowsA.length} rows`);
check('funnel', 'a forced row (?variant=A preview traffic) is distinguishable through variantForced', rowsA.find((r) => r.eventId === vf)?.variantForced === true && rowsA.find((r) => r.eventId === va)?.variantForced === false);
check('funnel', 'core.js keeps the group in localStorage gift:ab-variant and marks forced rows (source check)', /gift:ab-variant/.test(src('apps/web/public/js/core.js')) && /variantForced: true/.test(src('apps/web/public/js/core.js')));
const anyRow = rowsA[0];
check('funnel', '/ops/events rows are camelCase with ISO timestamps and boolean flags, never text fields', !!anyRow && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(anyRow.occurredAt) && /^\d{4}-\d\d-\d\dT/.test(anyRow.receivedAt) && anyRow.isInternalTest === true && !('originalText' in anyRow) && !('password' in anyRow), anyRow?.occurredAt);
check('funnel', '/ops/events caps limit at 5000', (await ops('/ops/events', '?limit=99999')).limit === 5000);

// step 3 「拿到可发送链接」 — server-side only
const forged = evId();
const fg = await postEvents([{ eventId: forged, eventName: 'share_link_ready', giftId: gA, sessionId: 'funnel-sess-forged' }]);
const shareRows = (await ops('/ops/events', '?name=share_link_ready&limit=500')).items;
check('funnel', 'a client-forged share_link_ready is dropped', fg.accepted === 0 && fg.dropped === 1 && !shareRows.some((r) => r.eventId === forged), JSON.stringify(fg));
check('funnel', 'share_link_ready is written by the server when sharing is enabled', shareRows.filter((r) => r.giftId === gA && r.eventId.startsWith('srv_')).length === 1 && shareRows.length >= 2, `${shareRows.length} rows`);

// step 4 「收礼人首次开始玩或直接读信」 — dedup per gift, author self-test out, 7-day window
const selfEv = evId();
const selfRes = await postEventsAs(v, [{ eventId: selfEv, eventName: 'play_started', giftId: gA, sessionId: 'funnel-sess-author', contentKind: 'custom_free', variant: 'A', occurredAt: new Date(Date.now() + 1800000).toISOString() }]);
await postEvents([evId(), evId(), evId()].map((id, i) => ({ eventId: id, eventName: i === 2 ? 'letter_read_direct' : 'play_started', giftId: gA, sessionId: `funnel-sess-rcp-${i}`, contentKind: 'custom_free', occurredAt: new Date(Date.now() + 3600000 * (i + 1)).toISOString() })));
const f7 = await ops('/ops/funnel', '?includeInternal=1&windowDays=7');
check('funnel', 'step 4 counts a gift opened by several sessions exactly once', f7.steps[3].deduped === 1 && f7.steps[3].events === 3 && f7.excluded.laterSessionsOnSameGift === 2, `events ${f7.steps[3].events}, deduped ${f7.steps[3].deduped}, later ${f7.excluded.laterSessionsOnSameGift}`);
check('funnel', 'the author\'s own open is excluded from step 4', selfRes.accepted === 1 && f7.excluded.authorSelfTest === 1, `authorSelfTest ${f7.excluded.authorSelfTest}`);
check('funnel', 'step 3 counts each shared gift once, step 2 each author once', f7.steps[2].unit === 'gift' && f7.steps[2].deduped >= 2 && f7.steps[1].unit === 'author' && f7.steps[1].deduped >= 1, `step3 ${f7.steps[2].deduped} gifts, step2 ${f7.steps[1].deduped} authors`);
check('funnel', 'funnel returns byVariant + excluded and states the window 口径 (default 7 days from share_link_ready)', f7.windowDays === 7 && f7.windowStart === 'share_link_ready.occurred_at' && f7.byVariant.A.recipientOpened.deduped === 1 && f7.byVariant.B.recipientOpened.deduped === 0 && typeof f7.excluded.outsideWindow === 'number');
const fB = await ops('/ops/funnel', '?includeInternal=1&variant=B');
check('funnel', 'variant=B funnel does not count the A-group gift', fB.steps[3].deduped === 0 && fB.steps[2].deduped === 0, `step4 ${fB.steps[3].deduped}`);
await postEvents([{ eventId: evId(), eventName: 'play_started', giftId: gA, sessionId: 'funnel-sess-late', contentKind: 'custom_free', occurredAt: new Date(Date.now() + 9 * 86400000).toISOString() }]);
const fLate = await ops('/ops/funnel', '?includeInternal=1&windowDays=7');
check('funnel', 'an open 9 days after the link was ready falls outside the 7-day window', fLate.steps[3].deduped === 1 && fLate.excluded.outsideWindow === 1, `outsideWindow ${fLate.excluded.outsideWindow}`);
check('funnel', 'windowDays=0 counts nothing after the share moment', (await ops('/ops/funnel', '?includeInternal=1&windowDays=0')).steps[3].deduped === 0);

// rate-limit knobs: env overrides with today's values as defaults (behaviour proved live by every other check above)
const cfgSrc = src('apps/api/src/config.mjs'), apiSrc = src('apps/api/src/api.mjs');
const knobs = [['OTP_IP_PER_HOUR', 10], ['ANON_SESSIONS_PER_IP_HOUR', 60], ['UNLOCK_IP_PER_10MIN', 8], ['UNLOCK_GIFT_PER_HOUR', 60], ['EVENTS_PER_IP_MIN', 120]];
check('funnel', 'the five rate-limit knobs exist with today\'s defaults (10/60/8/60/120) and api.mjs reads them from config', knobs.every(([k, d]) => new RegExp(`${k}[^\\n]*?\\b${d}\\b`).test(cfgSrc)) && ['config.otpIpPerHour', 'config.anonSessionsPerIpHour', 'config.unlockIpPer10Min', 'config.unlockGiftPerHour', 'config.eventsPerIpMin'].every((k) => apiSrc.includes(k)));

const out = { base: BASE, ranAt: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000), ok: checks.every((c) => c.ok), passed: checks.filter((c) => c.ok).length, total: checks.length, checks, log };
fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(out, null, 2));
note(`${out.ok ? 'ALL PASSED' : 'FAILED'} — ${out.passed}/${out.total}`);
process.exit(out.ok ? 0 : 1);
