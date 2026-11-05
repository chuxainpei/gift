// /api/v1 routes (gift-contract/1.1.0). See packages/gift-contract/openapi.yaml for the contract.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { CONTRACT_VERSION, CATALOG, QUESTION_BANK, CAPS, ENUMS, EVENT_NAMES, EVENT_FIELDS, SERVER_ONLY_EVENTS, cpLen, isGenericText, splitParagraphs, apiOk } from '../../../packages/gift-contract/index.mjs';
import { checkDraft, suggestRoutes, endingFrameFor } from '../../../packages/story-compiler/index.mjs';
import { ApiError, fail, readJson, readBody, sendJson, setCookie, parseCookies, newId, token, hashToken, sha256, hashPassword, verifyPassword, shanghaiDay, secondsToShanghaiMidnight } from './http.mjs';
import { channelPayments, photoCharacters } from './adapters.mjs';
import { registerPayments, paymentState, products } from './payments.mjs';

const nowIso = () => new Date().toISOString();
const AUTHOR_COOKIE = 'gs_sid';
const SESSION_DAYS = 180;

export function createApi({ repo, config, mailer, workerInfo }) {
  const B = config.basePath;
  const cookiePath = `${B}/`;
  const routes = [];
  const on = (method, pattern, handler, opts = {}) => routes.push({ method, re: new RegExp(`^${pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`), handler, opts });

  // ------------------------------------------------------------ capabilities (server-side truth; clients only explain them)
  function capabilities() {
    const pay = paymentState(config);
    return {
      trialEnabled: true,
      photoCharactersEnabled: photoCharacters.enabled,
      paymentEnabled: pay.enabled,
      paymentMode: pay.enabled ? 'manual_qr' : 'none', // manual_qr = static collection QR + reference code + human confirmation
      paymentChannels: pay.enabled ? pay.channels : [],
      paidAddressEnabled: pay.enabled, // {BASE}/s/<slug>/ alias for paid gifts
      webViewEnabled: false,
      miniGameEnabled: false,
      sharingEnabled: true,
      accountBindingEnabled: mailer.enabled,
      accountBindingMode: mailer.kind, // dev | smtp | disabled
      downloadsEnabled: true,
      textFileImportEnabled: true,
      subdomainsEnabled: config.subdomainsLive, // https://<slug>.<subdomainBase>/ is advertised only when wildcard DNS/TLS is live
      subdomainBase: config.subdomainBase,
      availableRouteIds: CATALOG.routes.filter((r) => r.status === 'available').map((r) => r.routeId),
      dataMode: 'live',
      unavailableReasons: { ...(pay.enabled ? {} : { payment: pay.reason }), channelPaymentApi: channelPayments.reason, photoCharacters: photoCharacters.reason,
        ...(config.subdomainsLive ? {} : { subdomains: `*.${config.subdomainBase} 泛域名解析与证书尚未开通；付费作品使用 ${B}/s/<地址>/` }), ...(mailer.enabled ? {} : { accountBinding: '邮件服务未配置，暂时无法绑定账户与开启分享' }) },
    };
  }

  // ------------------------------------------------------------ auth helpers
  function authorSession(req) {
    const t = parseCookies(req)[AUTHOR_COOKIE];
    if (!t) return null;
    const s = repo.session(hashToken(t));
    if (!s || s.kind !== 'author' || s.expires_at < nowIso()) return null;
    const actor = repo.actor(s.actor_id);
    if (!actor) return null;
    return { session: s, actor, tokenHash: hashToken(t) };
  }
  function requireActor(ctx) { if (!ctx.auth) fail('AUTH_REQUIRED', '会话已失效，请刷新页面'); return ctx.auth.actor; }
  function requireAccount(ctx) { const a = requireActor(ctx); if (a.kind !== 'account') fail('AUTH_REQUIRED', '请先绑定邮箱账户再进行此操作', { details: { needsAccount: true } }); return a; }
  function ownDraft(ctx, id) { const a = requireActor(ctx); const d = repo.draft(id); if (!d || d.ownerId !== a.id) fail('NOT_FOUND', '没有找到这份草稿'); return d; }
  function ownGift(ctx, id) { const a = requireActor(ctx); const g = repo.gift(id); if (!g || g.ownerId !== a.id || g.accessState === 'deleted') fail('NOT_FOUND', '没有找到这份作品'); return g; }
  function rate(key, windowMs, max, msg = '操作太频繁了，请稍后再试') {
    const n = repo.hit(key, windowMs);
    if (n > max) fail('RATE_LIMITED', msg, { retryAfterSec: Math.ceil(windowMs / 1000), retryable: true });
  }
  async function idempotent(ctx, action, params, fn) {
    const key = ctx.req.headers['idempotency-key'];
    if (!key || String(key).length < 8 || String(key).length > 128) fail('VALIDATION_FAILED', '缺少 Idempotency-Key', { fieldErrors: [{ field: 'Idempotency-Key', message: 'required (8–128 chars)' }] });
    const actorId = ctx.auth?.actor.id ?? `ip:${ctx.ip}`;
    const ph = sha256(JSON.stringify(params));
    const prev = repo.idem(actorId, action, key);
    if (prev) { if (prev.paramsHash !== ph) fail('IDEMPOTENCY_CONFLICT', '同一个幂等键对应了不同的请求'); return { status: prev.status, data: prev.response, replayed: true }; }
    const r = await fn();
    try { repo.saveIdem(actorId, action, key, ph, r.status, r.data); }
    catch { const again = repo.idem(actorId, action, key); if (again) return { status: again.status, data: again.response, replayed: true }; }
    return r;
  }

  // ------------------------------------------------------------ views
  const draftView = (d) => ({ ...d, contractVersion: CONTRACT_VERSION, assets: repo.assetsForDraft(d.id).map(assetView), endingFrame: endingFrameFor(d) });
  const assetView = (a) => ({ id: a.id, draftId: a.draftId, purpose: a.purpose, mime: a.mime, bytes: a.bytes, state: a.state, crop: a.crop, caption: a.caption, width: a.width, height: a.height, rejectReason: a.rejectReason,
    previewUrl: a.state === 'ready' ? `${B}/api/v1/assets/${a.id}/preview` : null });
  const jobView = (j) => ({ id: j.id, giftId: j.giftId, snapshotId: j.snapshotId, versionId: j.versionId, kind: j.kind, state: j.state, stage: j.stage, attempt: j.attempt, updatedAt: j.updatedAt,
    errorCode: j.errorCode, errorMessage: j.errorCode ? userMessageFor(j) : null, retryable: j.retryable, needsInputFields: j.needsInputFields, percent: null,
    stages: j.stages.map((s) => ({ name: s.name, state: s.state, ms: s.ms ?? null, reused: !!s.reused })), costs: j.costs });
  function giftExpired(g) { return g.expiresAt && g.expiresAt < nowIso(); }
  function effectiveAccess(g) { return g.accessState === 'active' && giftExpired(g) ? 'expired' : g.accessState; }
  function giftView(g, { owner = true } = {}) {
    const versions = repo.versions(g.id);
    const jobs = repo.jobsForGift(g.id);
    const lastJob = jobs[jobs.length - 1];
    const draft = repo.draft(g.draftId);
    return { id: g.id, ...(owner ? { draftId: g.draftId } : {}), plan: g.plan, accessState: effectiveAccess(g), shareState: g.shareState, expiresAt: g.expiresAt, readyAt: g.readyAt, createdAt: g.createdAt, disabledReason: g.disabledReason,
      currentVersionId: g.currentVersionId, hasPassword: !!g.passwordHash, replacesGiftId: g.replacesGiftId,
      title: draft ? `给${draft.names?.recipient || '对方'}的一段回忆` : '一段回忆', names: draft?.names ?? null,
      versions: versions.map((v) => ({ id: v.id, seq: v.seq, kind: v.kind, state: v.state, templateVersion: v.templateVersion, storySchemaVersion: v.storySchemaVersion, artifactId: v.artifactId, assetManifestHash: v.assetManifestHash, createdAt: v.createdAt, verifiedAt: v.verifiedAt })),
      job: lastJob ? jobView(lastJob) : null,
      playUrl: g.currentVersionId ? `${B}/g/${g.id}/play/` : null,
      shareUrl: `${config.publicOrigin}${B}/g/${g.id}`,
      ...paidView(g, owner),
      can: { play: !!g.currentVersionId && effectiveAccess(g) === 'active', share: owner && !!g.currentVersionId, download: !!g.currentVersionId, revise: !!g.currentVersionId && effectiveAccess(g) === 'active',
        buyPaid: owner && !g.paidOrderId && !!g.currentVersionId && effectiveAccess(g) === 'active' && paymentState(config).enabled, setSlug: owner && !!g.paidOrderId } };
  }
  function paidView(g, owner) {
    const slug = repo.slugForGift(g.id);
    const open = owner ? repo.openOrderForGift(g.id) : null;
    return { paid: !!g.paidOrderId, ...(owner ? { paidOrderId: g.paidOrderId, openOrder: open ? { id: open.id, paymentStatus: open.paymentStatus, reference: open.reference } : null } : {}),
      slug, addresses: slug ? { alias: `${config.publicOrigin}${B}/s/${slug}/`, subdomain: config.subdomainsLive ? `https://${slug}.${config.subdomainBase}/` : null } : null };
  }
  function userMessageFor(j) {
    const m = { NEEDS_INPUT: '还缺一项资料，补上后就能继续', PHOTO_NOT_READY: '那张回忆照片还没处理好，请重新上传或移除', INJECTED_FAULT: '制作中有一步没有成功（开发环境故障演练），可以重试', WORKER_LOST: '制作服务中断过，已自动从可恢复的步骤继续',
      ASSETS_FAILED: '生成场景素材时失败了，可以重试', FONT_FAILED: '准备字体时失败了，可以重试', VERIFY_FAILED: '作品检查没有通过，可以重试', STORY_INVALID: '这份内容暂时无法放进当前路线，请检查后再试', COMPILE_FAILED: '整理内容时出了问题，请检查资料' };
    return m[j.errorCode] ?? '制作没有成功，可以重试';
  }

  // ------------------------------------------------------------ draft validation (server side; never edits user text)
  const str = (v, max, field, errs, { required = false, min = 0 } = {}) => {
    if (v == null || v === '') { if (required) errs.push({ field, message: '必填' }); return ''; }
    if (typeof v !== 'string') { errs.push({ field, message: '应为文字' }); return ''; }
    const n = cpLen(v); if (n > max) errs.push({ field, message: `最多 ${max} 个字（现在 ${n}）` }); if (n < min) errs.push({ field, message: `至少 ${min} 个字` });
    return v;
  };
  const EDITABLE = ['names', 'captureMode', 'answers', 'memories', 'characters', 'route', 'letters', 'sourceTexts', 'conflicts', 'title'];
  function applyPatch(d, patch) {
    const errs = [];
    for (const k of Object.keys(patch)) if (!EDITABLE.includes(k)) errs.push({ field: k, message: '不可编辑的字段' });
    const n = { ...d };
    if (patch.names) { n.names = { sender: str(patch.names.sender ?? '', CAPS.nicknameChars, 'names.sender', errs), recipient: str(patch.names.recipient ?? '', CAPS.nicknameChars, 'names.recipient', errs) }; }
    if (patch.title != null) n.title = str(patch.title, CAPS.titleChars, 'title', errs);
    if (patch.captureMode) { if (!ENUMS.captureMode.includes(patch.captureMode)) errs.push({ field: 'captureMode', message: '未知入口' }); else n.captureMode = patch.captureMode; }
    if (patch.answers) {
      if (!Array.isArray(patch.answers) || patch.answers.length > 40) errs.push({ field: 'answers', message: '格式不正确' });
      else n.answers = patch.answers.map((a, i) => {
        const q = QUESTION_BANK.questions.find((x) => x.id === a.questionId);
        if (!q) { errs.push({ field: `answers[${i}].questionId`, message: '未知题目' }); return null; }
        if (!ENUMS.answerState.includes(a.state)) errs.push({ field: `answers[${i}].state`, message: '未知状态' });
        let value = a.value ?? null;
        if (a.state === 'answered') {
          const ids = new Set(q.options.map((o) => o.id));
          if (q.multi) {
            const arr = [].concat(value ?? []).filter((v) => typeof v === 'string');
            if (q.id !== 'Q29' && arr.length > QUESTION_BANK.multiMax) errs.push({ field: `answers[${i}].value`, message: '最多选 3 项' });
            if (arr.some((v) => !ids.has(v))) errs.push({ field: `answers[${i}].value`, message: '未知选项' });
            value = arr;
          } else if (value && typeof value === 'object') { // write_own
            value = { optionId: 'write_own', text: str(value.text, 200, `answers[${i}].value.text`, errs, { required: true }), sceneCategory: ENUMS.sceneCategory.includes(value.sceneCategory) ? value.sceneCategory : 'other' };
          } else if (!ids.has(value)) errs.push({ field: `answers[${i}].value`, message: '未知选项' });
        } else value = a.state === 'skipped' ? (['not_sure', 'later'].includes(a.value) ? a.value : 'later') : value;
        return { questionId: q.id, value, state: a.state, ...(a.sourceTextId ? { sourceTextId: String(a.sourceTextId).slice(0, 40) } : {}) };
      }).filter(Boolean);
    }
    if (patch.memories) {
      if (!Array.isArray(patch.memories) || patch.memories.length > CAPS.maxMemories) errs.push({ field: 'memories', message: `最多 ${CAPS.maxMemories} 张记忆卡` });
      else n.memories = patch.memories.map((m, i) => {
        const w = `memories[${i}]`;
        const id = /^mem_[a-z0-9]{4,32}$/.test(m.id ?? '') ? m.id : newId('mem');
        const src = m.source ?? { kind: 'manual', referenceId: null, paragraphIndex: null };
        if (!ENUMS.sourceKind.includes(src.kind)) errs.push({ field: `${w}.source.kind`, message: '未知来源' });
        if (m.photoAssetId) { const a = repo.asset(m.photoAssetId); if (!a || a.draftId !== d.id || a.purpose !== 'memory_photo') errs.push({ field: `${w}.photoAssetId`, message: '照片不属于这份草稿或用途不对' }); }
        return { id, title: str(m.title ?? '', CAPS.titleChars, `${w}.title`, errs), originalText: str(m.originalText ?? '', CAPS.memoryTextChars, `${w}.originalText`, errs),
          source: { kind: src.kind, referenceId: src.referenceId ?? null, paragraphIndex: Number.isInteger(src.paragraphIndex) ? src.paragraphIndex : null },
          sceneCategory: ENUMS.sceneCategory.includes(m.sceneCategory) ? m.sceneCategory : 'other', confirmed: m.confirmed === true, order: Number.isInteger(m.order) ? m.order : i,
          timeText: str(m.timeText ?? '', 40, `${w}.timeText`, errs), placeLabel: str(m.placeLabel ?? '', 40, `${w}.placeLabel`, errs), actorIds: ['recipient', 'sender'],
          photoAssetId: m.photoAssetId ?? null, objectLabel: str(m.objectLabel ?? '', CAPS.objectLabelChars, `${w}.objectLabel`, errs), interaction: ENUMS.interaction.includes(m.interaction) ? m.interaction : 'find_object' };
      });
      const photos = new Set(n.memories.map((m) => m.photoAssetId).filter(Boolean));
      if (d.plan === 'free' && photos.size > CAPS.freeUserPhotos) errs.push({ field: 'memories', message: '免费短篇最多使用一张回忆照片' });
    }
    if (patch.characters) {
      if (!Array.isArray(patch.characters) || patch.characters.length > 4) errs.push({ field: 'characters', message: '格式不正确' });
      else n.characters = patch.characters.map((c, i) => {
        if (!['recipient', 'sender', 'npc'].includes(c.role)) errs.push({ field: `characters[${i}].role`, message: '未知角色' });
        if (c.mode === 'photo' && !photoCharacters.enabled) errs.push({ field: `characters[${i}].mode`, message: '照片人物能力尚未开放' });
        if (c.mode === 'template' && !CATALOG.characterTemplates.some((t) => t.id === c.templateId)) errs.push({ field: `characters[${i}].templateId`, message: '未知模板人物' });
        return { id: c.role === 'npc' ? `npc_${i}` : c.role, role: c.role, mode: c.mode === 'photo' ? 'photo' : 'template', templateId: c.templateId ?? null, referenceAssetId: c.referenceAssetId ?? null };
      });
    }
    if (patch.route) {
      const r = CATALOG.routes.find((x) => x.routeId === patch.route.routeId);
      if (!r) errs.push({ field: 'route.routeId', message: '未知路线' });
      n.route = { routeId: patch.route.routeId, catalogVersion: CATALOG.catalogVersion, reasonCodes: suggestRoutes({ ...n, route: patch.route }, CATALOG).find((s) => s.routeId === patch.route.routeId)?.reasonCodes ?? [], confirmed: patch.route.confirmed === true };
    }
    if (patch.letters) n.letters = { opening: str(patch.letters.opening ?? '', CAPS.letterChars, 'letters.opening', errs), ending: str(patch.letters.ending ?? '', CAPS.letterChars, 'letters.ending', errs) };
    if (patch.sourceTexts) {
      if (!Array.isArray(patch.sourceTexts) || patch.sourceTexts.length > 5) errs.push({ field: 'sourceTexts', message: '最多 5 段源文本' });
      else n.sourceTexts = patch.sourceTexts.map((s, i) => {
        const text = str(s.text ?? '', CAPS.sourceTextChars, `sourceTexts[${i}].text`, errs);
        const paras = splitParagraphs(text);
        const uses = Array.isArray(s.uses) ? s.uses : [];
        return { id: /^src_[a-z0-9]{4,32}$/.test(s.id ?? '') ? s.id : newId('src'), name: str(s.name ?? '粘贴的文字', 60, `sourceTexts[${i}].name`, errs), text,
          paragraphs: paras.map((p) => ({ ...p, use: ENUMS.paragraphUse.includes(uses[p.index]) ? uses[p.index] : 'unused' })) };
      });
    }
    if (patch.conflicts) n.conflicts = (Array.isArray(patch.conflicts) ? patch.conflicts : []).slice(0, 20).map((c) => ({ field: String(c.field ?? '').slice(0, 60), options: (c.options ?? []).slice(0, 4).map((o) => ({ value: String(o.value ?? '').slice(0, 200), source: String(o.source ?? '').slice(0, 60) })), resolved: c.resolved === true, chosen: c.chosen != null ? String(c.chosen).slice(0, 200) : null }));
    if (errs.length) fail('VALIDATION_FAILED', '有些内容需要调整', { fieldErrors: errs });
    return n;
  }

  // ============================================================ routes
  on('GET', '/health', async () => {
    const py = await pythonCheck();
    return { status: 200, data: { ok: true, contractVersion: CONTRACT_VERSION, node: process.version, nodeEnv: config.nodeEnv, basePath: B, dbSchema: repo.schemaVersion(), worker: workerInfo(), python: py, mailer: mailer.kind, templateVersion: CATALOG.templateVersion, bundle: fs.existsSync(path.join(config.bundleRoot, CATALOG.templateVersion, 'bundle.json')) } };
  });
  on('GET', '/catalog', () => ({ status: 200, data: { catalog: { ...CATALOG, products: products(config) }, capabilities: capabilities(), support: { contact: config.supportContact || null }, questionBank: QUESTION_BANK, caps: CAPS, enums: ENUMS, devMode: !config.isProd } }));

  // ---- sessions
  on('GET', '/session', (ctx) => {
    if (!ctx.auth) return { status: 200, data: { authenticated: false } };
    const a = ctx.auth.actor;
    return { status: 200, data: { authenticated: true, actorId: a.id, kind: a.kind, email: a.email ? a.email.replace(/^(.).*?(@.*)$/, '$1***$2') : null, csrfToken: ctx.auth.session.csrf } };
  });
  on('POST', '/sessions/anonymous', async (ctx) => {
    if (ctx.auth) return { status: 200, data: { actorId: ctx.auth.actor.id, kind: ctx.auth.actor.kind, csrfToken: ctx.auth.session.csrf, reused: true } };
    rate(`anon:${ctx.ip}`, 3600000, 60);
    const actorId = newId('act');
    repo.createActor(actorId, 'anonymous');
    const t = token(); const csrf = token();
    repo.createSession({ tokenHash: hashToken(t), kind: 'author', actorId, csrf, expiresAt: new Date(Date.now() + SESSION_DAYS * 86400000).toISOString() });
    setCookie(ctx.res, AUTHOR_COOKIE, t, { path: cookiePath, maxAge: SESSION_DAYS * 86400, secure: config.cookieSecure });
    return { status: 201, data: { actorId, kind: 'anonymous', csrfToken: csrf } };
  }, { csrf: false });
  on('POST', '/sessions/wechat', () => fail('CAPABILITY_UNAVAILABLE', '微信登录需要小程序 AppID/AppSecret 与 code2Session，当前未配置'), { csrf: false });
  on('POST', '/sessions/link', () => fail('CAPABILITY_UNAVAILABLE', '跨端身份合并需要微信能力，当前未配置；网页端使用邮箱验证码绑定（/auth/email/*）'));
  on('POST', '/auth/email/start', async (ctx) => {
    requireActor(ctx);
    if (!mailer.enabled) fail('CAPABILITY_UNAVAILABLE', '邮件服务未配置，暂时无法绑定账户');
    const b = await readJson(ctx.req);
    const email = String(b.email ?? '').trim().toLowerCase();
    if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(email)) fail('VALIDATION_FAILED', '邮箱格式不正确', { fieldErrors: [{ field: 'email', message: '邮箱格式不正确' }] });
    rate(`otp-email:${email}`, 60000, 1, '验证码一分钟只能发送一次');
    rate(`otp-ip:${ctx.ip}`, 3600000, 10);
    const code = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
    repo.setOtp(email, hashToken(`${email}:${code}`), Date.now() + 10 * 60000);
    const r = await mailer.send(email, '「我记忆里的可爱的你」验证码', `你的验证码是 ${code}，10 分钟内有效。如果不是你本人操作，请忽略这封邮件。`);
    return { status: 202, data: { sent: !!r.delivered, devMode: !!r.devMode, ...(r.devMode ? { devCode: code, devNotice: '开发模式：没有真正发送邮件，验证码仅显示在本页面，生产环境不会出现' } : {}), expiresInSec: 600 } };
  });
  on('POST', '/auth/email/verify', async (ctx) => {
    const me = requireActor(ctx);
    const b = await readJson(ctx.req);
    const email = String(b.email ?? '').trim().toLowerCase(); const code = String(b.code ?? '').trim();
    const o = repo.otp(email);
    if (!o || o.expires_at < Date.now() || o.attempts >= 5) fail('CODE_INVALID', '验证码已失效，请重新获取');
    if (hashToken(`${email}:${code}`) !== o.code_hash) { repo.otpAttempt(email); fail('CODE_INVALID', '验证码不正确'); }
    repo.deleteOtp(email);
    const existing = repo.actorByEmail(email);
    let accountId = me.id, merged = false;
    repo.tx(() => {
      if (existing && existing.id !== me.id) {
        repo.reassignOwner(me.id, existing.id); repo.markMerged(me.id, existing.id); repo.moveSessions(me.id, existing.id);
        accountId = existing.id; merged = true;
      } else if (!existing) repo.setActorAccount(me.id, email);
    });
    return { status: 200, data: { actorId: accountId, kind: 'account', merged } };
  });
  on('POST', '/auth/logout', (ctx) => { if (ctx.auth) repo.revokeSession(ctx.auth.tokenHash); setCookie(ctx.res, AUTHOR_COOKIE, '', { path: cookiePath, maxAge: 0, secure: config.cookieSecure }); return { status: 200, data: { ok: true } }; });

  // ---- drafts
  on('POST', '/drafts', async (ctx) => {
    const a = requireActor(ctx);
    const b = await readJson(ctx.req);
    if (!ENUMS.plan.includes(b.plan ?? 'free')) fail('VALIDATION_FAILED', '未知方案');
    if (b.captureMode && !ENUMS.captureMode.includes(b.captureMode)) fail('VALIDATION_FAILED', '未知入口');
    rate(`draft-create:${a.id}`, 3600000, 30);
    const t = nowIso();
    const mode = b.captureMode ?? 'questions';
    const d = { id: newId('draft'), revision: 1, ownerId: a.id, contractVersion: CONTRACT_VERSION, plan: b.plan ?? 'free', names: { sender: '', recipient: '' }, captureMode: mode,
      answers: [{ questionId: 'Q04', value: `q04.${mode}`, state: 'answered' }], memories: [], assetIds: [], characters: [], sourceTexts: [], conflicts: [],
      route: { routeId: 'free_short', catalogVersion: CATALOG.catalogVersion, reasonCodes: ['FREE_FIXED_ROUTE'], confirmed: false }, letters: { opening: '', ending: '' }, status: 'DRAFT', createdAt: t, updatedAt: t };
    repo.insertDraft(d);
    return { status: 201, data: draftView(d) };
  });
  on('GET', '/drafts', (ctx) => ({ status: 200, data: { items: repo.drafts(requireActor(ctx).id).map((d) => ({ id: d.id, revision: d.revision, plan: d.plan, names: d.names, status: d.status, captureMode: d.captureMode, memoryCount: d.memories.length, updatedAt: d.updatedAt })) } }));
  on('GET', '/drafts/:id', (ctx) => ({ status: 200, data: draftView(ownDraft(ctx, ctx.params.id)) }));
  on('PATCH', '/drafts/:id', async (ctx) => {
    const d = ownDraft(ctx, ctx.params.id);
    const ifMatch = Number(String(ctx.req.headers['if-match'] ?? '').replace(/[^0-9]/g, ''));
    if (!ifMatch) fail('VALIDATION_FAILED', '缺少 If-Match: revision');
    const patch = await readJson(ctx.req, 512 * 1024);
    if (ifMatch !== d.revision) fail('REVISION_CONFLICT', '这份草稿在别处被修改过，请比较后选择保留哪一份', { details: { currentRevision: d.revision, current: draftView(d), yourFields: Object.keys(patch) } });
    const n = applyPatch(d, patch);
    n.revision = d.revision + 1; n.updatedAt = nowIso();
    n.assetIds = repo.assetsForDraft(d.id).map((a) => a.id);
    if (!repo.updateDraft(n, d.revision)) fail('REVISION_CONFLICT', '这份草稿刚刚被修改过，请刷新后再试', { details: { currentRevision: repo.draft(d.id).revision } });
    return { status: 200, data: draftView(n) };
  });
  on('DELETE', '/drafts/:id', (ctx) => { const d = ownDraft(ctx, ctx.params.id); repo.deleteDraft(d.id); return { status: 200, data: { deleted: true } }; });
  on('POST', '/drafts/:id/validate', async (ctx) => {
    const d = ownDraft(ctx, ctx.params.id); const b = await readJson(ctx.req);
    return { status: 200, data: { revision: d.revision, ...checkDraft(d, { catalog: CATALOG, target: b.target === 'quote' ? 'quote' : 'trial', isGeneric: isGenericText }) } };
  });
  on('POST', '/drafts/:id/confirm', async (ctx) => {
    const d = ownDraft(ctx, ctx.params.id); const b = await readJson(ctx.req);
    if (Number(b.revision) !== d.revision) fail('REVISION_CONFLICT', '确认的不是最新内容，请重新检查后确认', { details: { currentRevision: d.revision } });
    const chk = checkDraft(d, { catalog: CATALOG, target: 'trial', isGeneric: isGenericText });
    if (!chk.ok) fail('VALIDATION_FAILED', chk.missingFields[0]?.message ?? '还有内容需要补充', { fieldErrors: chk.missingFields.map((m) => ({ field: m.field, message: m.message })), details: chk });
    const confirmed = d.memories.filter((m) => m.confirmed).map((m) => m.id);
    if (!Array.isArray(b.confirmedMemoryIds) || confirmed.some((id) => !b.confirmedMemoryIds.includes(id))) fail('VALIDATION_FAILED', '请逐一确认要放进作品的回忆', { fieldErrors: [{ field: 'confirmedMemoryIds', message: '与草稿不一致' }] });
    if (b.exclusionAcknowledged !== true) fail('VALIDATION_FAILED', '请确认内容核对说明', { fieldErrors: [{ field: 'exclusionAcknowledged', message: 'required' }] });
    const existing = repo.snapshotFor(d.id, d.revision);
    if (existing) return { status: 200, data: { snapshotId: existing.id, draftRevision: d.revision } };
    const snap = { id: newId('snap'), draftId: d.id, draftRevision: d.revision, ownerId: d.ownerId, data: { ...d, memories: d.memories.filter((m) => m.confirmed) },
      confirmation: { draftRevision: d.revision, confirmedMemoryIds: confirmed, confirmedCharacterIds: d.characters.map((c) => c.id), exclusionAcknowledged: true, confirmedAt: nowIso() } };
    repo.insertSnapshot(snap);
    return { status: 201, data: { snapshotId: snap.id, draftRevision: d.revision, confirmation: snap.confirmation } };
  });
  on('POST', '/drafts/:id/upgrade', async (ctx) => {
    const d = ownDraft(ctx, ctx.params.id);
    const t = nowIso();
    const n = { ...structuredClone(d), id: newId('draft'), revision: 1, plan: 'full', route: { routeId: 'campus', catalogVersion: CATALOG.catalogVersion, reasonCodes: [], confirmed: false }, status: 'DRAFT', upgradedFrom: d.id, createdAt: t, updatedAt: t };
    // photo assets stay with their draft; references are dropped from the copy (re-upload for the full gift)
    n.memories = n.memories.map((m) => ({ ...m, photoAssetId: null }));
    repo.insertDraft(n);
    return { status: 201, data: draftView(n) };
  });

  // ---- assets (upload start → PUT bytes → complete)
  on('POST', '/assets/uploads', async (ctx) => {
    const b = await readJson(ctx.req);
    const d = ownDraft(ctx, b.draftId);
    if (!ENUMS.assetPurpose.includes(b.purpose)) fail('VALIDATION_FAILED', '请先选择照片用途');
    const mime = String(b.mime ?? '').toLowerCase();
    if (/heic|heif/.test(mime)) fail('UPLOAD_REJECTED', '暂不支持 HEIC/HEIF：服务器转换还没有经过手机实测。请在手机相册里选择“兼容格式”或截图后上传 JPEG/PNG。');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) fail('UPLOAD_REJECTED', '只支持 JPEG、PNG、WebP 图片');
    if (!(b.bytes > 0) || b.bytes > CAPS.uploadMaxBytes) fail('UPLOAD_REJECTED', '图片需小于 10 MB');
    const live = repo.assetsForDraft(d.id).filter((a) => a.state !== 'rejected');
    if (b.purpose === 'memory_photo' && d.plan === 'free' && live.filter((a) => a.purpose === 'memory_photo').length >= CAPS.freeUserPhotos) fail('UPLOAD_REJECTED', '免费短篇最多一张回忆照片，可以先移除旧照片再上传');
    if (b.purpose === 'character_reference' && live.filter((a) => a.purpose === 'character_reference').length >= CAPS.freeCharacterReferences) fail('UPLOAD_REJECTED', '角色参考照片最多两张');
    if (live.length >= 10) fail('UPLOAD_REJECTED', '这份草稿的照片太多了');
    rate(`upload:${d.ownerId}`, 3600000, 40);
    const id = newId('ast');
    const exp = new Date(Date.now() + 15 * 60000).toISOString();
    repo.insertAsset({ id, ownerId: d.ownerId, draftId: d.id, purpose: b.purpose, mime, bytes: b.bytes, state: 'uploading', uploadExpiresAt: exp });
    return { status: 201, data: { assetId: id, uploadTarget: { method: 'PUT', url: `${B}/api/v1/assets/${id}/content`, headers: { 'Content-Type': mime } }, expiresAt: exp } };
  });
  on('PUT', '/assets/:id/content', async (ctx) => {
    const a = repo.asset(ctx.params.id); const me = requireActor(ctx);
    if (!a || a.ownerId !== me.id) fail('NOT_FOUND', '没有找到这张图片');
    if (a.state !== 'uploading') fail('VALIDATION_FAILED', '这张图片已经上传过了');
    if (a.uploadExpiresAt < nowIso()) fail('UPLOAD_REJECTED', '上传地址已过期，请重新选择图片');
    const buf = await readBody(ctx.req, CAPS.uploadMaxBytes);
    const dir = path.join(config.dataDir, 'assets', a.id); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'original'), buf);
    repo.updateAsset(a.id, { bytes: buf.length, sha256: sha256(buf) });
    return { status: 200, data: { received: buf.length, sha256: sha256(buf) } };
  });
  on('POST', '/assets/:id/complete', async (ctx) => {
    const a = repo.asset(ctx.params.id); const me = requireActor(ctx);
    if (!a || a.ownerId !== me.id) fail('NOT_FOUND', '没有找到这张图片');
    const b = await readJson(ctx.req);
    if (a.state === 'ready' || a.state === 'rejected') return { status: 200, data: assetView(a) };
    const file = path.join(config.dataDir, 'assets', a.id, 'original');
    if (!fs.existsSync(file)) fail('UPLOAD_REJECTED', '图片还没有上传完成');
    if (b.checksum && b.checksum !== a.sha256) { repo.updateAsset(a.id, { state: 'rejected', reject_reason: 'checksum mismatch' }); fail('UPLOAD_REJECTED', '图片在传输中损坏了，请重新上传'); }
    const head = fs.readFileSync(file).subarray(0, 16);
    const real = head[0] === 0xff && head[1] === 0xd8 ? 'image/jpeg' : head.subarray(0, 4).toString('hex') === '89504e47' ? 'image/png' : head.subarray(0, 4).toString() === 'RIFF' && head.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : head.subarray(4, 12).toString().includes('ftyp') ? 'heic?' : 'unknown';
    const reject = (reason, msg) => { repo.updateAsset(a.id, { state: 'rejected', reject_reason: reason }); fail('UPLOAD_REJECTED', msg, { details: { asset: assetView(repo.asset(a.id)) } }); };
    if (real === 'heic?') reject('heic', '这张图片实际是 HEIC 格式，暂不支持。请转换为 JPEG/PNG 再上传。');
    if (real === 'unknown') reject('not_image', '这个文件不是可识别的 JPEG/PNG/WebP 图片');
    repo.updateAsset(a.id, { state: 'processing', mime: real, crop: normCrop(b.crop), caption: String(b.caption ?? '').slice(0, CAPS.captionChars) });
    const probe = await py(['probe', file]);
    if (!probe.ok) reject('decode', '图片无法读取，可能已损坏');
    if (probe.width * probe.height > CAPS.imageMaxPixels) reject('too_many_pixels', '图片像素太大了（超过 4000 万像素）');
    const proc = await py(['process', file, path.join(config.dataDir, 'assets', a.id, 'processed'), String(CAPS.imageLongEdgePx)]);
    if (!proc.ok) { repo.updateAsset(a.id, { state: 'uploading' }); fail('INTERNAL_ERROR', '图片处理服务暂时不可用，请稍后重试', { retryable: true }); }
    repo.updateAsset(a.id, { state: 'ready', width: proc.width, height: proc.height, mime: proc.mime });
    return { status: 200, data: assetView(repo.asset(a.id)) };
  });
  on('PATCH', '/assets/:id', async (ctx) => {
    const a = repo.asset(ctx.params.id); const me = requireActor(ctx);
    if (!a || a.ownerId !== me.id) fail('NOT_FOUND', '没有找到这张图片');
    const b = await readJson(ctx.req);
    const f = {}; if (b.crop) f.crop = normCrop(b.crop); if (b.caption != null) f.caption = String(b.caption).slice(0, CAPS.captionChars);
    if (b.purpose && b.purpose !== a.purpose) fail('VALIDATION_FAILED', '照片用途不能修改；请移除后按新用途重新上传');
    repo.updateAsset(a.id, f);
    return { status: 200, data: assetView(repo.asset(a.id)) };
  });
  on('DELETE', '/assets/:id', (ctx) => {
    const a = repo.asset(ctx.params.id); const me = requireActor(ctx);
    if (!a || a.ownerId !== me.id) fail('NOT_FOUND', '没有找到这张图片');
    const d = repo.draft(a.draftId);
    if (d?.memories.some((m) => m.photoAssetId === a.id)) fail('VALIDATION_FAILED', '这张照片还在记忆卡里使用，请先在记忆卡中移除或替换');
    repo.deleteAsset(a.id); fs.rmSync(path.join(config.dataDir, 'assets', a.id), { recursive: true, force: true });
    return { status: 200, data: { deleted: true } };
  });
  on('GET', '/assets/:id/preview', (ctx) => {
    const a = repo.asset(ctx.params.id); const me = requireActor(ctx);
    if (!a || a.ownerId !== me.id || a.state !== 'ready') fail('NOT_FOUND', '没有找到这张图片');
    return { file: path.join(config.dataDir, 'assets', a.id, 'processed'), mime: a.mime, private: true };
  });

  // ---- trials (free production)
  on('POST', '/trials', async (ctx) => {
    const me = requireActor(ctx);
    const b = await readJson(ctx.req);
    return idempotent(ctx, 'trial', { snapshotId: b.snapshotId, replace: b.confirmReplace === true }, () => repo.tx(() => {
      const snap = repo.snapshot(b.snapshotId);
      if (!snap || snap.ownerId !== me.id) fail('NOT_FOUND', '没有找到确认记录');
      const d = repo.draft(snap.draftId);
      if (!d) fail('NOT_FOUND', '草稿已删除');
      if (d.plan !== 'free') fail('CAPABILITY_UNAVAILABLE', '完整礼物需要付款后制作，支付尚未开放');
      if (d.revision !== snap.draftRevision) fail('REVISION_CONFLICT', '确认之后草稿又被修改过，请重新确认', { details: { currentRevision: d.revision } });
      const active = repo.activeJobsForOwner(me.id);
      if (active.length) fail('CONFIRMATION_REQUIRED', '已经有一份作品正在制作，完成后再做下一份', { details: { activeJobId: active[0].id }, status: 409 });
      const day = shanghaiDay();
      if (repo.quotaCount(me.id, day) >= config.freeTrialsPerDay) fail('QUOTA_EXCEEDED', `今天的免费生成次数（${config.freeTrialsPerDay} 次）已用完，明天 0 点（北京时间）恢复。编辑草稿不消耗次数。`, { retryAfterSec: secondsToShanghaiMidnight(), retryable: true });
      if (repo.quotaCountIp(ctx.ip, day) >= config.ipTrialsPerDay) fail('QUOTA_EXCEEDED', '这个网络今天的免费生成次数已用完，明天再来吧', { retryAfterSec: secondsToShanghaiMidnight(), retryable: true });
      const activeGifts = repo.activeFreeGifts(me.id).filter((g) => g.currentVersionId);
      if (activeGifts.length >= 1 && b.confirmReplace !== true) fail('CONFIRMATION_REQUIRED', '每位用户同时保留一份免费作品。继续生成后，新作品完成时旧作品会停用（包括已分享的链接）。', { details: { activeGiftIds: activeGifts.map((g) => g.id), needsReplaceConfirmation: true }, status: 409 });
      const giftId = newId('gift'), jobId = newId('job'), versionId = newId('ver');
      let fault = null;
      if (config.allowFaultInjection && ctx.req.headers['x-dev-fault']) fault = String(ctx.req.headers['x-dev-fault']).slice(0, 40);
      repo.insertGift({ id: giftId, ownerId: me.id, plan: 'free', draftId: d.id, accessState: 'active', shareState: 'private', replacesGiftId: activeGifts[0]?.id ?? null });
      repo.insertVersion({ id: versionId, giftId, seq: 1, snapshotId: snap.id, kind: 'initial', templateVersion: CATALOG.templateVersion, storySchemaVersion: CATALOG.storySchemaVersion, state: 'building' });
      repo.insertJob({ id: jobId, giftId, snapshotId: snap.id, versionId, ownerId: me.id, kind: 'trial', state: 'QUEUED', fault });
      repo.addQuota(jobId, me.id, ctx.ip, day);
      return { status: 202, data: { jobId, giftId, versionId, state: 'QUEUED', replacesGiftId: activeGifts[0]?.id ?? null, quota: { usedToday: repo.quotaCount(me.id, day), perDay: config.freeTrialsPerDay } } };
    }));
  });
  on('GET', '/quota', (ctx) => { const me = requireActor(ctx); const day = shanghaiDay(); return { status: 200, data: { day, usedToday: repo.quotaCount(me.id, day), perDay: config.freeTrialsPerDay, activeFreeGifts: repo.activeFreeGifts(me.id).filter((g) => g.currentVersionId).map((g) => g.id) } }; });

  // ---- jobs
  on('GET', '/jobs/:id', (ctx) => { const me = requireActor(ctx); const j = repo.job(ctx.params.id); if (!j || j.ownerId !== me.id) fail('NOT_FOUND', '没有找到这个任务'); return { status: 200, data: jobView(j) }; });
  on('POST', '/jobs/:id/retry', async (ctx) => {
    const me = requireActor(ctx); const b = await readJson(ctx.req);
    return idempotent(ctx, `retry:${ctx.params.id}`, { failedStage: b.failedStage ?? null }, () => repo.tx(() => {
      const j = repo.job(ctx.params.id);
      if (!j || j.ownerId !== me.id) fail('NOT_FOUND', '没有找到这个任务');
      if (j.state !== 'FAILED') fail('JOB_FAILED', '只有失败的任务可以重试', { status: 409 });
      if (!j.retryable) fail('JOB_FAILED', '这个失败需要修改资料后重新生成，不能直接重试', { status: 409 });
      if (j.attempt >= 5) fail('JOB_FAILED', '重试次数已达上限，请联系我们', { status: 409 });
      repo.updateJob(j.id, { state: 'QUEUED', attempt: j.attempt + 1, error_code: null, error_message: null, retryable: null, finished_at: null });
      repo.setQuotaState(j.id, 'counted'); // retry of the same job never consumes a new trial
      return { status: 202, data: jobView(repo.job(j.id)) };
    }));
  });
  on('POST', '/jobs/:id/inputs', async (ctx) => {
    const me = requireActor(ctx); const b = await readJson(ctx.req);
    const j = repo.job(ctx.params.id);
    if (!j || j.ownerId !== me.id) fail('NOT_FOUND', '没有找到这个任务');
    if (j.state !== 'NEEDS_INPUT') fail('JOB_FAILED', '这个任务不需要补充资料', { status: 409 });
    const snap = repo.snapshot(b.snapshotId);
    if (!snap || snap.ownerId !== me.id || snap.draftId !== repo.snapshot(j.snapshotId).draftId) fail('VALIDATION_FAILED', '请先确认补充后的草稿');
    repo.tx(() => { repo.updateJob(j.id, { state: 'QUEUED', snapshot_id: snap.id, attempt: j.attempt + 1, error_code: null, error_message: null, needs_input: [] }); repo.updateVersion(j.versionId, { snapshot_id: snap.id }); repo.setQuotaState(j.id, 'counted'); });
    return { status: 202, data: jobView(repo.job(j.id)) };
  });

  // ---- gifts (author)
  on('GET', '/gifts', (ctx) => { const me = requireActor(ctx); const items = repo.gifts(me.id).map((g) => giftView(g)); return { status: 200, data: { items: items.slice(0, 30), nextCursor: null } }; });
  on('GET', '/gifts/:id', (ctx) => ({ status: 200, data: giftView(ownGift(ctx, ctx.params.id)) }));
  on('GET', '/gifts/:id/versions', (ctx) => ({ status: 200, data: giftView(ownGift(ctx, ctx.params.id)).versions }));
  on('POST', '/gifts/:id/share', async (ctx) => {
    const g = ownGift(ctx, ctx.params.id); requireAccount(ctx);
    const b = await readJson(ctx.req);
    return idempotent(ctx, `share:${g.id}`, { enable: b.enable === true, pw: b.password ? sha256(String(b.password)) : null }, () => {
      if (effectiveAccess(g) !== 'active') fail('GIFT_DISABLED', '作品已停用或过期，不能分享');
      if (!g.currentVersionId) fail('VALIDATION_FAILED', '作品还没有制作完成');
      if (b.openAt) fail('CAPABILITY_UNAVAILABLE', '定时开放还没有实现');
      if (b.enable === true) {
        if (!g.passwordHash && !b.password) fail('VALIDATION_FAILED', '请先设置一个口令', { fieldErrors: [{ field: 'password', message: 'required' }] });
        if (b.password != null && (cpLen(b.password) < 4 || cpLen(b.password) > 32)) fail('VALIDATION_FAILED', '口令需要 4–32 个字', { fieldErrors: [{ field: 'password', message: '4–32' }] });
        repo.updateGift(g.id, { share_state: 'enabled', ...(b.password ? { password_hash: hashPassword(b.password), access_revision: g.accessRevision + 1 } : {}) });
        if (b.password) repo.revokeGiftSessions(g.id);
      } else { repo.updateGift(g.id, { share_state: 'private' }); repo.revokeGiftSessions(g.id); }
      return { status: 200, data: giftView(repo.gift(g.id)) };
    });
  });
  on('POST', '/gifts/:id/password', async (ctx) => {
    const g = ownGift(ctx, ctx.params.id); requireAccount(ctx);
    const b = await readJson(ctx.req);
    if (cpLen(b.newPassword ?? '') < 4 || cpLen(b.newPassword) > 32) fail('VALIDATION_FAILED', '口令需要 4–32 个字', { fieldErrors: [{ field: 'newPassword', message: '4–32' }] });
    repo.tx(() => { repo.updateGift(g.id, { password_hash: hashPassword(b.newPassword), access_revision: g.accessRevision + 1 }); repo.revokeGiftSessions(g.id); });
    return { status: 200, data: giftView(repo.gift(g.id)) };
  });
  on('POST', '/gifts/:id/disable', async (ctx) => {
    const g = ownGift(ctx, ctx.params.id); const b = await readJson(ctx.req);
    if (b.disabled === false) {
      if (g.accessState !== 'disabled' || g.disabledReason === 'replaced') fail('VALIDATION_FAILED', '这份作品不能恢复（已被新作品替换或已删除）');
      if (repo.activeFreeGifts(g.ownerId).filter((x) => x.currentVersionId && x.id !== g.id).length && g.plan === 'free') fail('CONFIRMATION_REQUIRED', '已经有一份启用中的免费作品', { status: 409 });
      repo.updateGift(g.id, { access_state: 'active', disabled_reason: null });
    } else { repo.tx(() => { repo.updateGift(g.id, { access_state: 'disabled', disabled_reason: 'owner', share_state: 'private' }); repo.revokeGiftSessions(g.id); }); }
    return { status: 200, data: giftView(repo.gift(g.id)) };
  });
  on('DELETE', '/gifts/:id', async (ctx) => {
    const g = ownGift(ctx, ctx.params.id); const b = await readJson(ctx.req);
    if (b.confirm !== 'DELETE') fail('VALIDATION_FAILED', '请再次确认删除', { fieldErrors: [{ field: 'confirm', message: '需要 DELETE' }] });
    return idempotent(ctx, `delete:${g.id}`, {}, () => {
      repo.tx(() => { repo.updateGift(g.id, { access_state: 'deleted', share_state: 'private', deleted_at: nowIso(), password_hash: null }); repo.revokeGiftSessions(g.id); repo.releaseSlug(g.id); });
      fs.rmSync(path.join(config.dataDir, 'gifts', g.id), { recursive: true, force: true });
      return { status: 200, data: { deleted: true, scope: '作品文件与访问已立即删除；任务记录保留状态与时间（不含原话）；草稿需在“我的作品”中单独删除' } };
    });
  });
  on('POST', '/gifts/:id/revisions', async (ctx) => {
    const g = ownGift(ctx, ctx.params.id); const me = requireActor(ctx); const b = await readJson(ctx.req);
    if (b.kind !== 'text') fail('CAPABILITY_UNAVAILABLE', '角色重做需要照片角色能力，尚未开放');
    return idempotent(ctx, `revision:${g.id}`, { snapshotId: b.draftSnapshotId }, () => repo.tx(() => {
      if (effectiveAccess(g) !== 'active' || !g.currentVersionId) fail('GIFT_DISABLED', '作品已停用或尚未完成');
      const snap = repo.snapshot(b.draftSnapshotId);
      if (!snap || snap.ownerId !== me.id || snap.draftId !== g.draftId) fail('VALIDATION_FAILED', '修订需要来自这份作品草稿的确认记录');
      if (repo.activeJobsForOwner(me.id).length) fail('CONFIRMATION_REQUIRED', '已经有一份作品正在制作', { status: 409 });
      rate(`revision:${g.id}`, 86400000, 5, '今天的修订次数已达上限');
      const jobId = newId('job'), versionId = newId('ver');
      repo.insertVersion({ id: versionId, giftId: g.id, seq: repo.nextVersionSeq(g.id), snapshotId: snap.id, kind: 'text_revision', templateVersion: CATALOG.templateVersion, storySchemaVersion: CATALOG.storySchemaVersion, state: 'building' });
      repo.insertJob({ id: jobId, giftId: g.id, snapshotId: snap.id, versionId, ownerId: me.id, kind: 'revision', state: 'QUEUED', fault: config.allowFaultInjection && ctx.req.headers['x-dev-fault'] ? String(ctx.req.headers['x-dev-fault']) : null });
      return { status: 202, data: { jobId, versionId, giftId: g.id } };
    }));
  });
  on('POST', '/gifts/:id/restore', async (ctx) => {
    const g = ownGift(ctx, ctx.params.id); const b = await readJson(ctx.req);
    return idempotent(ctx, `restore:${g.id}`, { versionId: b.versionId }, () => repo.tx(() => {
      const v = repo.version(b.versionId);
      if (!v || v.giftId !== g.id) fail('NOT_FOUND', '没有找到这个版本');
      if (!['archived', 'current'].includes(v.state) || !v.verifiedAt) fail('VALIDATION_FAILED', '只能恢复已经检查通过的版本');
      if (g.currentVersionId && g.currentVersionId !== v.id) repo.updateVersion(g.currentVersionId, { state: 'archived' });
      repo.updateVersion(v.id, { state: 'current' }); repo.updateGift(g.id, { current_version_id: v.id });
      return { status: 200, data: giftView(repo.gift(g.id)) };
    }));
  });
  on('GET', '/gifts/:id/download', async (ctx) => {
    const g = ownGift(ctx, ctx.params.id);
    const vid = ctx.url.searchParams.get('versionId') || g.currentVersionId;
    const v = vid && repo.version(vid);
    if (!v || v.giftId !== g.id || !v.dir) fail('NOT_FOUND', '没有找到这个版本');
    const site = path.join(config.dataDir, v.dir, 'site');
    const zip = path.join(config.dataDir, v.dir, 'download.zip');
    if (!fs.existsSync(zip)) {
      fs.writeFileSync(path.join(site, 'README-RUN.txt'), ['我记忆里的可爱的你 · 作品下载副本', `作品 ${g.id} · 版本 ${v.seq}（${v.id}）· 模板 ${v.templateVersion} · artifact ${v.artifactId}`, '',
        '这是静态网页游戏。浏览器不允许在 file:// 下读取数据，所以不能双击 index.html 直接玩，需要用本地 HTTP 服务打开：', '', '  python3 -m http.server 8000      然后打开 http://localhost:8000/', '',
        '所有地址都是相对路径，可放在网站根目录或任意子路径下。进度保存在浏览器本机。字体许可见 licenses/。', '下载到设备上的副本无法被远程收回或停用。', ''].join('\n'));
      const r = await procRun(config.python, ['-c', ZIP_PY, path.join(config.bundleRoot, v.templateVersion), site, zip]);
      if (r.code !== 0) fail('INTERNAL_ERROR', '打包下载失败，请稍后再试', { retryable: true });
    }
    return { file: zip, mime: 'application/zip', private: true, download: `gift-${g.id}-v${v.seq}.zip` };
  });

  // ---- recipient side (public cover + unlock; no names, prices or photos before unlock)
  on('GET', '/gifts/:id/cover', (ctx) => {
    const g = repo.gift(ctx.params.id);
    const state = !g || g.accessState === 'deleted' ? 'not_found' : effectiveAccess(g) === 'expired' ? 'expired' : g.accessState === 'disabled' ? 'disabled' : g.shareState !== 'enabled' || !g.currentVersionId ? 'not_open' : 'locked';
    const unlocked = g && state === 'locked' && recipientOk(ctx.req, g);
    return { status: 200, data: { giftId: ctx.params.id, state: unlocked ? 'unlocked' : state, title: '有一份礼物等你打开', subtitle: '我记忆里的可爱的你', coverImage: `${B}/img/share-cover.png`, isOwner: !!(g && ctx.auth && g.ownerId === ctx.auth.actor.id) } };
  });
  on('POST', '/gifts/:id/unlock', async (ctx) => {
    const g = repo.gift(ctx.params.id);
    rate(`unlock:${ctx.params.id}:${ctx.ip}`, 10 * 60000, 8, '尝试次数太多了，请 10 分钟后再试');
    rate(`unlock-gift:${ctx.params.id}`, 3600000, 60, '尝试次数太多了，请稍后再试');
    const b = await readJson(ctx.req);
    if (!g || g.accessState === 'deleted') fail('NOT_FOUND', '没有找到这份礼物');
    if (effectiveAccess(g) === 'expired') fail('GIFT_EXPIRED', '这份礼物已经过了保存期');
    if (g.accessState === 'disabled') fail('GIFT_DISABLED', '这份礼物暂时不能打开');
    if (g.shareState !== 'enabled' || !g.currentVersionId) fail('GIFT_NOT_OPEN', '这份礼物还没有开放');
    if (!verifyPassword(String(b.password ?? ''), g.passwordHash)) fail('PASSWORD_INVALID', '口令不对，再想想？');
    const t = token();
    repo.createSession({ tokenHash: hashToken(t), kind: 'recipient', giftId: g.id, accessRevision: g.accessRevision, csrf: token(), expiresAt: new Date(Date.now() + 30 * 86400000).toISOString() });
    setCookie(ctx.res, `gr_${g.id}`, t, { path: cookiePath, maxAge: 30 * 86400, secure: config.cookieSecure });
    return { status: 200, data: { unlocked: true, playUrl: `${B}/g/${g.id}/play/` } };
  }, { csrf: false });
  on('GET', '/gifts/:id/manifest', (ctx) => {
    const g = repo.gift(ctx.params.id);
    if (!g || !canPlay(ctx.req, ctx.auth, g)) fail('NOT_FOUND', '没有找到这份礼物');
    const v = repo.version(ctx.url.searchParams.get('versionId') || g.currentVersionId);
    if (!v || v.giftId !== g.id || (v.id !== g.currentVersionId && g.ownerId !== ctx.auth?.actor.id)) fail('NOT_FOUND', '没有找到这个版本');
    const site = path.join(config.dataDir, v.dir, 'site');
    const files = walk(site).map((f) => path.relative(site, f)).filter((f) => !f.endsWith('.zip')).sort();
    return { status: 200, data: { giftId: g.id, versionId: v.id, templateVersion: v.templateVersion, storySchemaVersion: v.storySchemaVersion, artifactId: v.artifactId,
      story: JSON.parse(fs.readFileSync(path.join(site, 'data/story.json'), 'utf8')), world: JSON.parse(fs.readFileSync(path.join(site, 'data/world.json'), 'utf8')),
      engineBundle: `${B}/g/${g.id}/play/`, resources: files.map((f) => ({ resourceId: resId(f), path: f, url: `${B}/api/v1/gifts/${g.id}/resources/${resId(f)}?versionId=${v.id}` })) } };
  });
  on('GET', '/gifts/:id/resources/:rid', (ctx) => {
    const g = repo.gift(ctx.params.id);
    if (!g || !canPlay(ctx.req, ctx.auth, g)) fail('NOT_FOUND', '没有找到');
    const v = repo.version(ctx.url.searchParams.get('versionId') || g.currentVersionId);
    if (!v || v.giftId !== g.id || (v.id !== g.currentVersionId && g.ownerId !== ctx.auth?.actor.id)) fail('NOT_FOUND', '没有找到');
    const site = path.join(config.dataDir, v.dir, 'site');
    const f = walk(site).find((x) => resId(path.relative(site, x)) === ctx.params.rid);
    if (!f) fail('NOT_FOUND', '没有找到');
    return { file: f, private: true };
  });

  // ---- channel payment callbacks: no merchant API is connected → closed. Nothing here can mark an order paid.
  on('POST', '/payments/:channel/notify', () => fail('CAPABILITY_UNAVAILABLE', '没有接入支付渠道回调；转账由人工核对确认', { details: { reason: channelPayments.reason } }), { csrf: false });

  // ---- events (no original text, nicknames, URLs, passwords)
  on('POST', '/events/batch', async (ctx) => {
    const b = await readJson(ctx.req, 64 * 1024);
    const evs = Array.isArray(b.events) ? b.events.slice(0, 50) : [];
    let accepted = 0, dropped = 0;
    rate(`events:${ctx.ip}`, 60000, 120);
    for (const e of evs) {
      if (!e || !EVENT_NAMES.includes(e.eventName) || SERVER_ONLY_EVENTS.includes(e.eventName) || !/^[A-Za-z0-9_-]{8,64}$/.test(e.eventId ?? '')) { dropped++; continue; }
      const clean = {}; for (const k of EVENT_FIELDS) if (e[k] != null) clean[k] = typeof e[k] === 'string' ? e[k].slice(0, 64) : e[k];
      clean.actorId = ctx.auth?.actor.id ?? clean.actorId ?? null;
      clean.isInternalTest = config.internalTest || !!e.isInternalTest;
      clean.occurredAt = /^\d{4}-\d\d-\d\dT/.test(clean.occurredAt ?? '') ? clean.occurredAt : nowIso();
      clean.foregroundMs = Number.isFinite(clean.foregroundMs) ? Math.min(600000, Math.max(0, Math.round(clean.foregroundMs))) : null;
      const c = repo.insertEvent(clean); accepted += c; if (!c) dropped++;
    }
    return { status: 202, data: { accepted, dropped } };
  }, { csrf: false });

  // ---- ops (admin token)
  const requireAdmin = (ctx) => {
    const h = Buffer.from(String(ctx.req.headers.authorization ?? '')); const want = Buffer.from(`Bearer ${config.adminToken}`);
    const ok = !!config.adminToken && h.length === want.length && crypto.timingSafeEqual(h, want);
    if (!ok) { rate(`admin-fail:${ctx.ip}`, 10 * 60000, 30, '运营令牌错误次数太多，请稍后再试'); fail('FORBIDDEN', '需要运营权限'); }
  };
  on('GET', '/ops/jobs', (ctx) => { requireAdmin(ctx); return { status: 200, data: { items: repo.jobs({ state: ctx.url.searchParams.get('state') || undefined, limit: 100 }).map((j) => ({ ...jobView(j), ownerId: j.ownerId.slice(0, 8) + '…', attempt: j.attempt, createdAt: j.createdAt, finishedAt: j.finishedAt, internalErrorMessage: j.errorMessage })) } }; }, { csrf: false });
  on('POST', '/ops/jobs/:id/retry', (ctx) => {
    requireAdmin(ctx);
    const j = repo.job(ctx.params.id); if (!j) fail('NOT_FOUND', 'no job');
    if (j.state !== 'FAILED' || !j.retryable) fail('JOB_FAILED', '只能重试失败且允许重试的任务', { status: 409 });
    repo.updateJob(j.id, { state: 'QUEUED', attempt: j.attempt + 1, error_code: null, error_message: null, retryable: null, finished_at: null });
    return { status: 202, data: jobView(repo.job(j.id)) };
  }, { csrf: false });
  on('GET', '/ops/metrics', (ctx) => { requireAdmin(ctx); return { status: 200, data: metrics(repo.events()) }; }, { csrf: false });

  // ---- manual QR-transfer orders + paid-gift address slugs (payments.mjs)
  const pay = registerPayments({ on, repo, config, mailer, h: { requireActor, requireAccount, ownGift, idempotent, rate, requireAdmin, giftView, effectiveAccess } });

  // ------------------------------------------------------------ play access (used by the static gift server too)
  function recipientOk(req, g) {
    const t = parseCookies(req)[`gr_${g.id}`]; if (!t) return false;
    const s = repo.session(hashToken(t));
    return !!(s && s.kind === 'recipient' && s.gift_id === g.id && s.access_revision === g.accessRevision && s.expires_at > nowIso() && g.shareState === 'enabled' && effectiveAccess(g) === 'active');
  }
  function canPlay(req, auth, g) {
    if (!g || g.accessState === 'deleted' || !g.currentVersionId) return false;
    if (auth && auth.actor.id === g.ownerId) return true; // author-private preview (also while disabled/expired so the owner can manage)
    return recipientOk(req, g);
  }

  return { routes, authorSession, canPlay, capabilities, sweepOrders: pay.sweep };

  // ------------------------------------------------------------ helpers needing config
  function py(args) { return procRun(config.python, [path.join(config.workerDir, 'image_tool.py'), ...args]).then((r) => { try { return JSON.parse(r.out.trim().split('\n').pop()); } catch { return { ok: false }; } }); }
  async function pythonCheck() { if (pythonCheck.cache && Date.now() - pythonCheck.at < 60000) return pythonCheck.cache; const r = await py(['check']); pythonCheck.cache = { PIL: !!r.PIL, fontTools: !!r.fontTools, brotli: !!r.brotli }; pythonCheck.at = Date.now(); return pythonCheck.cache; }
}

function normCrop(c) {
  if (!c) return { x: 0, y: 0, w: 1, h: 1 };
  const n = (v, d) => (Number.isFinite(+v) ? Math.min(1, Math.max(0, +v)) : d);
  const x = n(c.x, 0), y = n(c.y, 0); const w = Math.max(0.05, Math.min(1 - x, n(c.w, 1))); const h = Math.max(0.05, Math.min(1 - y, n(c.h, 1)));
  return { x: +x.toFixed(4), y: +y.toFixed(4), w: +w.toFixed(4), h: +h.toFixed(4) };
}
const resId = (p) => sha256(p).slice(0, 16);
function walk(d) { return fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : []; }
function procRun(cmd, args) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args); let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
    const t = setTimeout(() => p.kill('SIGKILL'), 60000);
    p.on('close', (code) => { clearTimeout(t); resolve({ code, out, err }); });
    p.on('error', () => { clearTimeout(t); resolve({ code: -1, out: '', err: 'spawn failed' }); });
  });
}
const ZIP_PY = `import sys, os, zipfile
bundle, site, out = sys.argv[1:4]
tmp = out + '.tmp'
with zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as z:
    for root in (bundle, site):
        for dp, dn, fn in os.walk(root):
            dn.sort()
            for f in sorted(fn):
                p = os.path.join(dp, f); rel = os.path.relpath(p, root)
                if rel in ('bundle.json',) or rel.endswith('.zip'): continue
                zi = zipfile.ZipInfo(rel, (2026, 1, 1, 0, 0, 0)); zi.compress_type = zipfile.ZIP_DEFLATED
                z.writestr(zi, open(p, 'rb').read())
os.replace(tmp, out)`;

/** effective plays (shared/05 §3): operable + (foreground ≥ 60 s and ≥1 core interaction, or completed), deduped, internal tests excluded */
export function metrics(events) {
  const ext = events.filter((e) => !e.is_internal);
  const by = new Map();
  for (const e of ext) {
    if (!e.gift_id && e.content_kind !== 'public_sample') continue;
    const k = `${e.session_id}|${e.gift_id ?? 'sample'}|${e.version_id ?? ''}`;
    const s = by.get(k) ?? { actor: e.actor_id ?? e.session_id, kind: e.content_kind ?? 'custom_free', fg: 0, core: false, done: false, started: false };
    if (e.name === 'play_started') s.started = true;
    if (e.name === 'play_foreground_tick') s.fg += e.foreground_ms ?? 0;
    if (e.name === 'meaningful_interaction') s.core = true;
    if (e.name === 'play_completed') s.done = true;
    by.set(k, s);
  }
  const eff = [...by.values()].filter((s) => s.started && ((s.fg >= 60000 && s.core) || s.done));
  const people = (kind) => new Set(eff.filter((s) => !kind || s.kind === kind).map((s) => s.actor)).size;
  return { effectivePlaySessions: eff.length, effectivePlayers: people(), byContentKind: { public_sample: people('public_sample'), custom_free: people('custom_free'), paid: people('paid') }, excludedInternalEvents: events.length - ext.length, note: 'internal test traffic (MARK_INTERNAL_TEST / non-production) is excluded' };
}
import crypto from 'node:crypto';
