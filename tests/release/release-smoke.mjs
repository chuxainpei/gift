#!/usr/bin/env node
// Release smoke test: extract the tarball, run the extracted app/ in production mode (local Node; the bundled x64 Node is
// for the server), and prove it is self-contained: health, web, sample, closed capabilities, and one real free gift
// produced by the extracted worker with NODE_ENV=production (fault headers ignored, dev mailer off).
//   node tests/release/release-smoke.mjs deploy/out/gift-site-<ver>.tgz [--port 8799]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execSync, spawn } from 'node:child_process';
import http from 'node:http';
import { Client, waitJob, sleep } from '../lib/client.mjs';
const tgz = path.resolve(process.argv[2]); const port = Number(process.argv[process.argv.indexOf('--port') + 1] || 8799) || 8799;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gift-rel-')); execSync(`tar xzf ${tgz} -C ${dir}`);
const out = { tarball: path.basename(tgz), extractedTo: dir, checks: [] };
const check = (n, ok, d = '') => { out.checks.push({ name: n, ok: !!ok, detail: String(d).slice(0, 200) }); console.log(`${ok ? 'PASS' : 'FAIL'} ${n} ${d}`); };
check('SHA256SUMS verifies', execSync('sha256sum -c --quiet SHA256SUMS && echo ok', { cwd: dir }).toString().trim() === 'ok');
check('install.sh present + bash syntax ok', execSync(`bash -n ${dir}/install.sh && echo ok`).toString().trim() === 'ok');
check('set-smtp.sh shipped (deploy/ and app/deploy/) + bash syntax ok', execSync(`bash -n ${dir}/deploy/set-smtp.sh && bash -n ${dir}/app/deploy/set-smtp.sh && echo ok`).toString().trim() === 'ok');
check('wildcard nginx template shipped (written only with GIFT_WILDCARD=1)', fs.readFileSync(path.join(dir, 'deploy/gift-wildcard.nginx.conf'), 'utf8').includes('server_name *.__BASE__;') && /GIFT_WILDCARD:-0/.test(fs.readFileSync(path.join(dir, 'install.sh'), 'utf8')));
check('rollback.sh shipped (deploy/ and app/deploy/) + bash syntax ok', execSync(`bash -n ${dir}/deploy/rollback.sh && bash -n ${dir}/app/deploy/rollback.sh && echo ok`).toString().trim() === 'ok');
for (const tv of ['pls-gift-1.0.0', 'pls-gift-1.1.0']) check(`engine bundle ${tv} shipped (old gifts keep their player)`, fs.existsSync(path.join(dir, 'app/engine/bundle', tv, 'index.html')), fs.existsSync(path.join(dir, 'app/engine/bundle', tv)) ? fs.readdirSync(path.join(dir, 'app/engine/bundle', tv)).join(',').slice(0, 120) : 'missing');
check('RELEASE.json templateVersion is pls-gift-1.1.0', JSON.parse(fs.readFileSync(path.join(dir, 'app/RELEASE.json'), 'utf8')).templateVersion === 'pls-gift-1.1.0');
check('no DB / env / key files inside the release', execSync(`find ${dir} -type f \\( -name '*.db' -o -name '*.db-wal' -o -name '*.sqlite' -o -name '*.env' -o -name '.env*' -o -name '*.pem' -o -name '*.key' -o -name 'storage*.json' \\) | grep -v '/runtime/' || true`).toString().trim() === '');
check('RELEASE.json contract version is gift-contract/1.1.0', JSON.parse(fs.readFileSync(path.join(dir, 'app/RELEASE.json'), 'utf8')).contractVersion === 'gift-contract/1.1.0');
{ let code = 0; try { execSync(`${process.execPath} ${dir}/app/apps/api/src/mail-test.mjs`, { stdio: 'pipe' }); } catch (e) { code = e.status; } check('mail-test CLI present (usage → exit 2)', code === 2); }
check('no node_modules except engine runtime deps', execSync(`find ${dir}/app -name node_modules -type d | sed 's#${dir}/##'`).toString().trim() === 'app/engine/pixel-letter-studio/node_modules');
const data = path.join(dir, 'data'); fs.mkdirSync(data);
const env = { ...process.env, NODE_ENV: 'production', PORT: String(port), BASE_PATH: '/gift', DATA_DIR: data, COOKIE_SECURE: '0', ALLOW_FAULT_INJECTION: '1', MAILER: 'dev', PUBLIC_ORIGIN: '', ADMIN_TOKEN: 'smoke-admin' };
const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'apps/api/src/server.mjs'], { cwd: path.join(dir, 'app'), env });
let logs = ''; srv.stdout.on('data', (d) => { logs += d; }); srv.stderr.on('data', (d) => { logs += d; });
for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/gift/api/health`); break; } catch { await sleep(250); } }
const base = `http://127.0.0.1:${port}/gift`;
const h = await (await fetch(`${base}/api/health`)).json();
check('health ok in production mode', h.data.ok && h.data.nodeEnv === 'production' && h.data.bundle, JSON.stringify({ env: h.data.nodeEnv, mailer: h.data.mailer, python: h.data.python }));
check('MAILER=dev is forced off in production', h.data.mailer === 'disabled');
check('web index under /gift/ with <base href="/gift/">', (await (await fetch(`${base}/`)).text()).includes('<base href="/gift/">'));
check('public sample served', (await fetch(`${base}/sample/free-short/data/story.json`)).status === 200);
check('nothing served outside /gift/', (await fetch(`http://127.0.0.1:${port}/`)).status === 404);
const hostGet = (host, p) => new Promise((res, rej) => { const r = http.request({ host: '127.0.0.1', port, path: p, headers: { host } }, (x) => { x.resume(); x.on('end', () => res(x.statusCode)); }); r.on('error', rej); r.end(); });
check('unknown paid subdomain host → 404, unknown /gift/s/<slug>/ alias → 404', (await hostGet('nobody-here.gift.pkusi.com', '/')) === 404 && (await fetch(`${base}/s/nobody-here/`)).status === 404);
const cat0 = (await (await fetch(`${base}/api/v1/catalog`)).json()).data;
check('production default: paid checkout closed (no price / QR), subdomains not advertised', cat0.capabilities.paymentEnabled === false && cat0.capabilities.subdomainsEnabled === false && (await fetch(`${base}/api/v1/quotes`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status === 403);
const c = new Client(base); await c.session();
const bind = await c.call('POST', '/api/v1/auth/email/start', { body: { email: 'x@example.test' } });
check('account binding reports CAPABILITY_UNAVAILABLE without a mail provider', bind.status === 403 && bind.error.code === 'CAPABILITY_UNAVAILABLE');
const d = (await c.call('POST', '/api/v1/drafts', { body: { plan: 'free' } })).data;
const p = await c.call('PATCH', `/api/v1/drafts/${d.id}`, { headers: { 'if-match': '1' }, body: { names: { sender: '阿禾', recipient: '小满' }, memories: [{ originalText: '你在图书馆把最后一块饼干留给了我。', confirmed: true, objectLabel: '饼干', sceneCategory: 'library' }], characters: [{ role: 'recipient', mode: 'template', templateId: 't_bob_glasses' }, { role: 'sender', mode: 'template', templateId: 't_short_navy' }], route: { routeId: 'free_short', confirmed: true } } });
const conf = await c.call('POST', `/api/v1/drafts/${d.id}/confirm`, { body: { revision: p.data.revision, confirmedMemoryIds: p.data.memories.map((m) => m.id), exclusionAcknowledged: true } });
const t = await c.call('POST', '/api/v1/trials', { body: { snapshotId: conf.data.snapshotId }, headers: { 'idempotency-key': 'smoke-trial-1', 'x-dev-fault': 'assets' } });
const j = await waitJob(c, t.data.jobId, { timeoutMs: 90000 });
check('extracted worker produces a READY gift (fault header ignored in production)', j.state === 'READY' && j.attempt === 1, `${j.state} attempt ${j.attempt} ${j.stages.map((s) => `${s.name}:${s.ms}ms`).join(' ')}`);
// R04 plan path (storyPlan → gift mode, template pls-gift-1.1.0) through the extracted worker
{
  const c2 = new Client(base); await c2.session();
  const d2 = (await c2.call('POST', '/api/v1/drafts', { body: { plan: 'free' } })).data;
  let p2 = await c2.call('PATCH', `/api/v1/drafts/${d2.id}`, { headers: { 'if-match': '1' }, body: { names: { sender: '阿禾', recipient: '小满' }, memories: [{ originalText: '你把最后一块饼干留给了我。', confirmed: true, objectLabel: '饼干', placeLabel: '图书馆', sceneCategory: 'other' }] } });
  const memId = p2.data.memories[0].id;
  p2 = await c2.call('PATCH', `/api/v1/drafts/${d2.id}`, { headers: { 'if-match': String(p2.data.revision) }, body: { storyPlan: { memoryId: memId }, characters: [{ role: 'recipient', mode: 'template', templateId: 't_bob_glasses' }, { role: 'sender', mode: 'template', templateId: 't_short_navy' }], route: { routeId: 'free_short', confirmed: true } } });
  const ph = p2.data?.resolvedPlan?.planHash;
  p2 = await c2.call('PATCH', `/api/v1/drafts/${d2.id}`, { headers: { 'if-match': String(p2.data.revision) }, body: { storyPlan: { memoryId: memId, confirmedHash: ph } } });
  const conf2 = await c2.call('POST', `/api/v1/drafts/${d2.id}/confirm`, { body: { revision: p2.data.revision, confirmedMemoryIds: [memId], exclusionAcknowledged: true, planHash: ph } });
  const t2 = await c2.call('POST', '/api/v1/trials', { body: { snapshotId: conf2.data?.snapshotId }, headers: { 'idempotency-key': 'smoke-trial-2' } });
  const j2 = t2.data?.jobId ? await waitJob(c2, t2.data.jobId, { timeoutMs: 90000 }) : { state: `trial ${t2.status} ${JSON.stringify(t2.error ?? conf2.error ?? {}).slice(0, 120)}` };
  const st2 = j2.state === 'READY' ? await (await c2.raw('GET', `/g/${t2.data.giftId}/play/data/story.json`)).json() : null;
  check('R04 plan gift (give the cookie, pls-gift-1.1.0) READY in the extracted release', j2.state === 'READY' && JSON.stringify(st2).includes('饼干') && (await c2.raw('GET', `/g/${t2.data.giftId}/play/`)).status === 200, `${j2.state} plan ${ph?.slice(0, 8)} ${p2.data?.resolvedPlan?.summary ?? ''}`.slice(0, 200));
}
check('author can open the gated player files', (await c.raw('GET', `/g/${t.data.giftId}/play/data/story.json`)).status === 200);
check('anonymous visitor blocked', (await fetch(`${base}/g/${t.data.giftId}/play/data/story.json`)).status === 404);
const ops = await fetch(`${base}/api/v1/ops/jobs`, { headers: { authorization: 'Bearer smoke-admin' } });
check('ops endpoint requires and accepts the admin token', ops.status === 200 && (await fetch(`${base}/api/v1/ops/jobs`)).status === 403);
srv.kill('SIGTERM'); await sleep(500);
out.ok = out.checks.every((x) => x.ok); out.serverLogTail = logs.split('\n').slice(-12);
const dest = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : null;
if (dest) { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, JSON.stringify(out, null, 2)); }
fs.rmSync(dir, { recursive: true, force: true });
console.log(out.ok ? 'RELEASE SMOKE PASSED' : 'RELEASE SMOKE FAILED'); process.exit(out.ok ? 0 : 1);
