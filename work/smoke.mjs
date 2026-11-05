import { Client, waitJob } from '../tests/lib/client.mjs';
const c = new Client('http://127.0.0.1:8790/gift');
await c.session();
let d = (await c.call('POST', '/api/v1/drafts', { body: { plan: 'free', captureMode: 'questions' } })).data;
let r = await c.call('PATCH', `/api/v1/drafts/${d.id}`, { headers: { 'if-match': String(d.revision) }, body: {
  names: { sender: '阿禾', recipient: '小满' },
  memories: [{ title: '最后一块饼干', originalText: '图书馆快闭馆时，你把最后一块饼干留给了我。', sceneCategory: 'library', confirmed: true, objectLabel: '饼干', placeLabel: '图书馆' }],
  characters: [{ role: 'recipient', mode: 'template', templateId: 't_bob_glasses' }, { role: 'sender', mode: 'template', templateId: 't_short_navy' }],
  route: { routeId: 'free_short', confirmed: true }, letters: { ending: '那块饼干的甜，我一直记得。' } } });
console.log('patch', r.status, r.error?.code, JSON.stringify(r.error?.fieldErrors));
d = r.data;
r = await c.call('POST', `/api/v1/drafts/${d.id}/confirm`, { body: { revision: d.revision, confirmedMemoryIds: d.memories.map(m=>m.id), exclusionAcknowledged: true } });
console.log('confirm', r.status, r.error?.message);
const snap = r.data.snapshotId;
r = await c.call('POST', '/api/v1/trials', { body: { snapshotId: snap }, headers: c.idem() });
console.log('trial', r.status, JSON.stringify(r.data ?? r.error));
const job = await waitJob(c, r.data.jobId);
console.log('job', JSON.stringify(job));
const g = (await c.call('GET', `/api/v1/gifts/${r.data.giftId}`)).data;
console.log('gift', g.accessState, g.shareState, g.playUrl);
for (const f of ['', 'data/story.json', 'data/world.json', 'assets/fonts/game.woff2']) { const x = await c.raw('GET', `/g/${g.id}/play/${f}`); console.log(f||'index', x.status); }
const anon = new Client('http://127.0.0.1:8790/gift');
for (const f of ['', 'data/story.json']) { const x = await anon.raw('GET', `/g/${g.id}/play/${f}`); console.log('anon', f||'index', x.status); }
import fs from 'node:fs';
fs.writeFileSync('work/author-state.json', JSON.stringify({ cookies: [...c.jar].map(([name, value]) => ({ name, value, domain: '127.0.0.1', path: '/gift/', httpOnly: true, secure: false, sameSite: 'Lax', expires: -1 })), origins: [] }));
fs.writeFileSync('work/last-gift.txt', g.id);
