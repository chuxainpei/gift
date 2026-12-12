// /api/v1 routes (gift-contract/1.1.0). See packages/gift-contract/openapi.yaml for the contract.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { CONTRACT_VERSION, CATALOG, QUESTION_BANK, CAPS, ENUMS, EVENT_NAMES, EVENT_FIELDS, SERVER_ONLY_EVENTS, cpLen, isGenericText, splitParagraphs, apiOk } from '../../../packages/gift-contract/index.mjs';
import { ANSWER_COMBO_TREE, hasScene, hasAction, hasProp } from '../../../packages/gift-contract/answer-combos.mjs';
import { checkDraft, suggestRoutes, endingFrameFor } from '../../../packages/story-compiler/index.mjs';
import { resolveAnswerPlan, stableHash, isAnswerToGameDraft, ANSWER_FLOW_VERSION, QUICK_QUESTION_IDS } from '../../../packages/story-compiler/resolve-plan.mjs';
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
      // read-only display value: the landing page and the review page must never hardcode "2 次"
      freeTrialsPerDay: config.freeTrialsPerDay,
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
      answerToGameEnabled: config.answerToGameEnabled,
      answerToGameFlowVersion: config.answerToGameEnabled ? ANSWER_FLOW_VERSION : null,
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
  // Idempotency receipt, authoritative business checks, writes and quota share ONE BEGIN IMMEDIATE
  // transaction (repo.tx): a committed request always carries its receipt, so replaying a key after a
  // lost response returns the original result and can never enqueue a second job/version/publish.
  // The handler fn must be synchronous so the whole critical section stays inside the transaction.
  async function idempotent(ctx, action, params, fn) {
    const key = ctx.req.headers['idempotency-key'];
    if (!key || String(key).length < 8 || String(key).length > 128) fail('VALIDATION_FAILED', '缺少 Idempotency-Key', { fieldErrors: [{ field: 'Idempotency-Key', message: 'required (8–128 chars)' }] });
    const actorId = ctx.auth?.actor.id ?? `ip:${ctx.ip}`;
    const ph = sha256(JSON.stringify(params));
    return repo.tx(() => {
      const prev = repo.idem(actorId, action, key);
      if (prev) {
        if (prev.paramsHash !== ph) fail('IDEMPOTENCY_CONFLICT', '同一个幂等键对应了不同的请求');
        return { status: prev.status, data: prev.response, replayed: true };
      }
      const r = fn();
      if (r && typeof r.then === 'function') fail('INTERNAL_ERROR', '幂等处理器必须同步执行');
      repo.saveIdem(actorId, action, key, ph, r.status, r.data);
      return r;
    });
  }

  // ------------------------------------------------------------ views
  // 草稿权威数据是多幕 facts（1–3 项有序）；读旧草稿时把单个 fact 规范化为 facts=[fact]。
  const draftFacts = (d) => (Array.isArray(d.facts) && d.facts.length ? d.facts : d.fact ? [d.fact] : []);
  const draftView = (d) => {
    const facts = draftFacts(d);
    return { ...d, facts, fact: facts[0] ?? null, contractVersion: CONTRACT_VERSION, assets: repo.assetsForDraft(d.id).map(assetView), endingFrame: endingFrameFor(d) };
  };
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
    const candidate = versions.filter((v) => v.state === 'verified').sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)).at(-1) ?? null;
    const snap = candidate ? repo.snapshot(candidate.snapshotId) : null;
    return { id: g.id, ...(owner ? { draftId: g.draftId } : {}), plan: g.plan, accessState: effectiveAccess(g), shareState: g.shareState, expiresAt: g.expiresAt, readyAt: g.readyAt, createdAt: g.createdAt, disabledReason: g.disabledReason,
      currentVersionId: g.currentVersionId, hasPassword: !!g.passwordHash, replacesGiftId: g.replacesGiftId, candidateVersionId: candidate?.id ?? null, planHash: snap?.planHash ?? null, planSchema: snap?.planSchema ?? null,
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
      ASSETS_FAILED: '生成场景素材时失败了，可以重试', FONT_FAILED: '准备字体时失败了，可以重试', VERIFY_FAILED: '作品检查没有通过，可以重试', STORY_INVALID: '这份内容暂时无法放进当前路线，请检查后再试', COMPILE_FAILED: '整理内容时出了问题，请检查资料',
      ENGINE_UNAVAILABLE: '制作服务这边缺了一个渲染依赖，你的内容没有问题，可以直接重试' };
    return m[j.errorCode] ?? '制作没有成功，可以重试';
  }

  // ------------------------------------------------------------ draft validation (server side; never edits user text)
  const str = (v, max, field, errs, { required = false, min = 0 } = {}) => {
    if (v == null || v === '') { if (required) errs.push({ field, message: '必填' }); return ''; }
    if (typeof v !== 'string') { errs.push({ field, message: '应为文字' }); return ''; }
    const n = cpLen(v); if (n > max) errs.push({ field, message: `最多 ${max} 个字（现在 ${n}）` }); if (n < min) errs.push({ field, message: `至少 ${min} 个字` });
    return v;
  };
  const EDITABLE = ['names', 'captureMode', 'answers', 'memories', 'characters', 'route', 'letters', 'sourceTexts', 'conflicts', 'title', 'fact', 'facts'];
  function normalizeAnswerFact(v, d, errs, expectedMemoryId = 'm01') {
    const f = v && typeof v === 'object' ? v : {};
    const roles = ['sender', 'recipient'];
    if (f.memoryId != null && f.memoryId !== expectedMemoryId) errs.push({ field: 'fact.memoryId', message: `这一幕应为 ${expectedMemoryId}，不能静默改写` });
    // 文本保存绝不清空未替换的 photoAssetId：入参没带照片（null/缺省）时按 memoryId 沿用原照片。
    // removePhoto: true 是唯一清空途径（只写指令、不落库）：清空指定幕且不回落 prior；
    // 与非空 photoAssetId 同给为互斥错误（换新照片只带 photoAssetId，移除照片只带 removePhoto）。
    const prior = draftFacts(d).find((x) => String(x?.memoryId ?? '') === expectedMemoryId) ?? null;
    const incomingPhoto = f.photoAssetId || null;
    const removePhoto = f.removePhoto === true;
    if (removePhoto && incomingPhoto) fail('VALIDATION_FAILED', 'removePhoto 与 photoAssetId 不能同时给出：换新照片只带 photoAssetId，移除照片只带 removePhoto', { fieldErrors: [{ field: 'fact.removePhoto', message: '与 photoAssetId 互斥，只能二选一' }] });
    const out = {
      memoryId: expectedMemoryId,
      quote: str(f.quote ?? '', CAPS.memoryTextChars, 'fact.quote', errs),
      sceneId: String(f.sceneId ?? ''),
      actionId: String(f.actionId ?? ''),
      actorRole: String(f.actorRole ?? ''),
      targetRole: String(f.targetRole ?? ''),
      propId: String(f.propId ?? ''),
      propLabel: str(f.propLabel ?? '', CAPS.objectLabelChars, 'fact.propLabel', errs),
      approvedForGift: f.approvedForGift === true,
      revealAt: ['after_action', 'on_enter', 'on_read'].includes(f.revealAt) ? f.revealAt : 'after_action',
      closingText: str(f.closingText ?? '', CAPS.memoryTextChars, 'fact.closingText', errs),
      photoAssetId: removePhoto ? null : (incomingPhoto || prior?.photoAssetId || null),
      acceptedFallbacks: [],
    };
    if (out.photoAssetId) {
      const a = repo.asset(out.photoAssetId);
      if (!a || a.draftId !== d.id || a.purpose !== 'memory_photo') errs.push({ field: 'fact.photoAssetId', message: '照片不属于这份草稿或用途不对' });
    }
    // 地点×动作×道具的验收集合来自 packages/gift-contract/answer-combos.mjs（GET /catalog 同源下发）
    if (!hasScene(out.sceneId)) errs.push({ field: 'fact.sceneId', message: '未知或未验收的地点' });
    else if (!hasAction(out.sceneId, out.actionId)) errs.push({ field: 'fact.actionId', message: '这个动作还没有在该地点验收' });
    else if (!hasProp(out.sceneId, out.actionId, out.propId)) errs.push({ field: 'fact.propId', message: '这个道具还没有与该动作一起验收' });
    if (!roles.includes(out.actorRole)) errs.push({ field: 'fact.actorRole', message: '请选择发起者' });
    if (!roles.includes(out.targetRole)) errs.push({ field: 'fact.targetRole', message: '请选择接受者' });
    if (out.actorRole === out.targetRole && roles.includes(out.actorRole)) errs.push({ field: 'fact.targetRole', message: '发起者和接受者不能相同' });
    if (out.approvedForGift !== true) errs.push({ field: 'fact.approvedForGift', message: '需要确认这件事真的发生过并允许放进礼物' });
    if (f.acceptedFallbacks != null && !Array.isArray(f.acceptedFallbacks)) errs.push({ field: 'fact.acceptedFallbacks', message: '格式不正确' });
    else {
      const list = f.acceptedFallbacks ?? [];
      if (list.length > 4) errs.push({ field: 'fact.acceptedFallbacks', message: '最多 4 条替代；多幕请分别确认' });
      out.acceptedFallbacks = list.slice(0, 4).map((x, i) => {
        if (!x || x.code !== 'ATMOSPHERE_UNSUPPORTED' || x.choice !== 'default_lighting') errs.push({ field: `fact.acceptedFallbacks[${i}]`, message: '未知替代项' });
        if (x?.memoryId != null && x.memoryId !== expectedMemoryId) errs.push({ field: `fact.acceptedFallbacks[${i}].memoryId`, message: `这一幕应为 ${expectedMemoryId}，不能静默改写` });
        return { memoryId: expectedMemoryId, code: 'ATMOSPHERE_UNSUPPORTED', choice: 'default_lighting' };
      });
    }
    return out;
  }
  function applyPatch(d, patch) {
    const errs = [];
    for (const k of Object.keys(patch)) if (!EDITABLE.includes(k)) errs.push({ field: k, message: '不可编辑的字段' });
    const isAnswerFlow = isAnswerToGameDraft(d);
    if (isAnswerFlow) {
      for (const k of Object.keys(patch)) if (!['names', 'answers', 'fact', 'facts'].includes(k)) errs.push({ field: k, message: '新流程这份草稿只接受称呼、问题回答和事实确认' });
    } else if (patch.fact !== undefined || patch.facts !== undefined) errs.push({ field: 'fact', message: '旧草稿不能写入新流程事实' });
    const n = { ...d };
    if (patch.names) { n.names = { sender: str(patch.names.sender ?? '', CAPS.nicknameChars, 'names.sender', errs), recipient: str(patch.names.recipient ?? '', CAPS.nicknameChars, 'names.recipient', errs) }; }
    if (patch.title != null) n.title = str(patch.title, CAPS.titleChars, 'title', errs);
    if (patch.captureMode) { if (!ENUMS.captureMode.includes(patch.captureMode)) errs.push({ field: 'captureMode', message: '未知入口' }); else n.captureMode = patch.captureMode; }
    if (patch.answers) {
      if (!Array.isArray(patch.answers) || patch.answers.length > 40) errs.push({ field: 'answers', message: '格式不正确' });
      else {
        const seen = new Set();
        n.answers = patch.answers.map((a, i) => {
          const q = QUESTION_BANK.questions.find((x) => x.id === a.questionId);
          if (!q) { errs.push({ field: `answers[${i}].questionId`, message: '未知题目' }); return null; }
          if (seen.has(q.id)) errs.push({ field: `answers[${i}].questionId`, message: '同一道题只能有一条回答' });
          seen.add(q.id);
          if (!ENUMS.answerState.includes(a.state)) errs.push({ field: `answers[${i}].state`, message: '未知状态' });
          let value = a.value ?? null;
          if (a.state === 'answered') {
            const ids = new Set(q.options.map((o) => o.id));
            if (q.multi) {
              const arr = [].concat(value ?? []).filter((v) => typeof v === 'string');
              if (q.id !== 'Q29' && arr.length > QUESTION_BANK.multiMax) errs.push({ field: `answers[${i}].value`, message: `最多选 ${QUESTION_BANK.multiMax} 项` });
              if (arr.some((v) => !ids.has(v))) errs.push({ field: `answers[${i}].value`, message: '未知选项' });
              value = arr;
            } else if (value && typeof value === 'object') { // write_own
              if (Array.isArray(value)) errs.push({ field: `answers[${i}].value`, message: '单选题不能放多个选项' });
              value = { optionId: 'write_own', text: str(value.text ?? value.detailText ?? '', 200, `answers[${i}].value.text`, errs, { required: true }), sceneCategory: ENUMS.sceneCategory.includes(value.sceneCategory) ? value.sceneCategory : 'other' };
            } else if (!ids.has(value)) errs.push({ field: `answers[${i}].value`, message: '未知选项' });
          } else value = a.state === 'skipped' ? (['not_sure', 'later'].includes(a.value) ? a.value : 'later') : value;
          if (a.memoryId != null && !/^m0[1-3]$/.test(String(a.memoryId))) errs.push({ field: `answers[${i}].memoryId`, message: '当前只支持 m01–m03' });
          return { questionId: q.id, value, state: a.state, ...(a.memoryId ? { memoryId: String(a.memoryId) } : {}), ...(a.sourceTextId ? { sourceTextId: String(a.sourceTextId).slice(0, 40) } : {}) };
        }).filter(Boolean);
      }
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
    // PATCH 语义（多幕回改核心）：
    //   只带 fact  → 现有多幕（facts.length>1）返回 422（单字段表达不了多幕，绝不静默丢幕），否则 facts=[fact]；
    //   只带 facts → 整体替换并同步 fact=facts[0]；
    //   fact 与 facts 同带 → 422 明确错误。
    const hasFact = patch.fact !== undefined;
    const hasFacts = patch.facts !== undefined;
    if (hasFact && hasFacts) fail('VALIDATION_FAILED', 'fact 与 facts 不能同时提交：多幕草稿请只用 facts 整体提交全部幕', { fieldErrors: [{ field: 'facts', message: '与 fact 互斥，只能二选一' }] });
    if (hasFact) {
      if (!isAnswerFlow) errs.push({ field: 'fact', message: '旧草稿不能写入新流程事实' });
      else if (draftFacts(d).length > 1) fail('VALIDATION_FAILED', `这份草稿有 ${draftFacts(d).length} 幕，单个 fact 表达不了多幕；请用 facts 整体提交全部幕，不会静默丢掉其余幕`, { fieldErrors: [{ field: 'fact', message: '多幕草稿请用 facts 整体提交' }] });
      else {
        n.facts = [normalizeAnswerFact(patch.fact, d, errs, 'm01')];
        n.fact = n.facts[0] ?? null;
      }
    }
    if (hasFacts) {
      if (!isAnswerFlow) errs.push({ field: 'facts', message: '旧草稿不能写入新流程事实' });
      else if (!Array.isArray(patch.facts) || patch.facts.length < 1 || patch.facts.length > 3) errs.push({ field: 'facts', message: '需要 1–3 幕事实' });
      else {
        n.facts = patch.facts.map((f, i) => normalizeAnswerFact(f, d, errs, `m0${i + 1}`));
        n.fact = n.facts[0] ?? null;
      }
    }
    if (errs.length) fail('VALIDATION_FAILED', '有些内容需要调整', { fieldErrors: errs });
    return n;
  }

  function collectAssetUsages(d) {
    const out = [];
    // single-fact (d.fact) and multi-beat (d.facts) drafts both freeze their photo usages
    const memoryLike = [...draftFacts(d).map((f, i) => ({ id: String(f.memoryId ?? `m0${i + 1}`), photoAssetId: f.photoAssetId, confirmed: f.approvedForGift === true })),
      ...(d.memories ?? []).map((m) => ({ id: m.id, photoAssetId: m.photoAssetId, confirmed: m.confirmed }))];
    for (const m of memoryLike) {
      if (!m.confirmed || !m.photoAssetId) continue;
      const a = repo.asset(m.photoAssetId);
      if (!a) continue;
      out.push({ usageId: `memory:${m.id}.photo`, assetId: a.id, purpose: 'memory_photo', processedSha256: a.processedSha256 ?? sha256('missing'), relativePath: `assets/${a.id}/processed`, cropJson: JSON.stringify(a.crop ?? { x: 0, y: 0, w: 1, h: 1 }), caption: a.caption ?? '' });
    }
    for (const c of d.characters ?? []) {
      if (c.mode === 'photo' && c.referenceAssetId) {
        const a = repo.asset(c.referenceAssetId);
        if (a) out.push({ usageId: `character:${c.role}.reference`, assetId: a.id, purpose: 'character_reference', processedSha256: a.processedSha256 ?? sha256('missing'), relativePath: `assets/${a.id}/processed`, cropJson: JSON.stringify(a.crop ?? { x: 0, y: 0, w: 1, h: 1 }), caption: a.caption ?? '' });
      }
    }
    return out;
  }
  // ---- 免费草稿照片额度（r09）：区分「当前草稿还认的」与「只被历史快照保留的」
  //   ①当前草稿仍绑定的（facts[].photoAssetId / memories[].photoAssetId 命中）计入；
  //   ②还没绑定、也没有被任何快照引用的（含 uploading 上传预约、processing、ready 待绑定）计入；
  //   ③已从草稿解绑、只被旧快照引用的历史照片不计入——否则作者换图发 v2 会被自己的历史占额挡死。
  // 删除保护不变：DELETE /assets/:id 仍按草稿绑定与快照引用拒绝删除。
  function draftBoundPhotoIds(d) {
    const ids = new Set();
    for (const f of draftFacts(d)) if (f && f.photoAssetId) ids.add(f.photoAssetId);
    for (const m of d.memories ?? []) if (m && m.photoAssetId) ids.add(m.photoAssetId);
    return ids;
  }
  function photoQuotaCount(d, live) {
    const bound = draftBoundPhotoIds(d);
    let n = 0;
    for (const a of live) {
      if (a.purpose !== 'memory_photo') continue;
      if (bound.has(a.id) || !repo.assetReferencedBySnapshot(a.id)) n += 1;
    }
    return n;
  }
  // Q29 exclusions are hard constraints only the author can verify. Every required author check must be
  // confirmed one by one (confirmedCheckIds → resolve opts.exclusionConfirmations): the blanket
  // exclusionAcknowledged switch alone never discharges a check, and publish re-runs this gate against
  // the candidate snapshot so a snapshot without per-item records can never ship.
  function checkIdSet(...lists) {
    const out = new Set();
    for (const list of lists) for (const v of Array.isArray(list) ? list : []) {
      const id = typeof v === 'string' ? v : v && typeof v === 'object' ? String(v.optionId ?? '') : '';
      if (id) out.add(id);
    }
    return out;
  }
  function authorCheckGate(r, ...confirmedLists) {
    const required = r.constraints?.requiredAuthorChecks ?? [];
    if (!required.length) return [];
    const ok = checkIdSet(...confirmedLists);
    const unconfirmed = required.filter((id) => !ok.has(id));
    if (unconfirmed.length) fail('AUTHOR_CHECK_REQUIRED', '还有排除项需要你逐项核对确认后才能继续', {
      status: 422, details: { requiredAuthorChecks: required, unconfirmed, authorChecks: r.authorChecks },
      fieldErrors: unconfirmed.map((id) => ({ field: `exclusionConfirmations[${id}]`, message: '需要逐项核对确认（机器不能自动识别）' })),
    });
    return required;
  }
  function confirmAnswerPlan(ctx, d, b) {
    if (Number(b.revision) !== d.revision) fail('REVISION_CONFLICT', '确认的不是最新内容，请重新检查后确认', { details: { currentRevision: d.revision } });
    const confirmedCheckIds = [...checkIdSet(b.confirmedCheckIds, b.exclusionConfirmations)];
    const resolveOpts = { questionBank: QUESTION_BANK, catalogVersion: CATALOG.catalogVersion, exclusionConfirmations: confirmedCheckIds, requireExclusionConfirmation: true };
    const r = resolveAnswerPlan(d, resolveOpts);
    // per-item gate first: AUTHOR_CHECK_REQUIRED is more specific than the generic NEEDS_INPUT below
    const confirmedChecks = authorCheckGate(r, confirmedCheckIds, d.exclusionConfirmations);
    if (r.status !== 'READY_TO_CONFIRM') fail('VALIDATION_FAILED', '计划还有需要补齐或明确接受的内容', { details: r, fieldErrors: r.blockers.map((x) => ({ field: x.field, message: x.message })) });
    if (String(b.planHash ?? '') !== r.planHash) fail('REVISION_CONFLICT', '计划内容已经变化，请重新核对', { details: { currentPlanHash: r.planHash } });
    if (b.exclusionAcknowledged !== true && b.acknowledged !== true) fail('VALIDATION_FAILED', '请逐项核对计划后确认', { fieldErrors: [{ field: 'acknowledged', message: 'required' }] });
    return repo.tx(() => {
      const d2 = repo.draft(d.id);
      if (!d2 || d2.revision !== d.revision) fail('REVISION_CONFLICT', '这份草稿刚刚被修改过，请刷新后重试', { details: { currentRevision: d2?.revision ?? null } });
      const r2 = resolveAnswerPlan(d2, resolveOpts);
      if (r2.planHash !== r.planHash) fail('REVISION_CONFLICT', '计划刚刚发生变化，请重新核对', { details: { currentPlanHash: r2.planHash } });
      const usages = collectAssetUsages(d2);
      for (const u of usages) {
        const a = repo.asset(u.assetId);
        if (!a || a.ownerId !== d2.ownerId || a.draftId !== d2.id) fail('VALIDATION_FAILED', '素材不属于这份草稿');
        if (a.state !== 'ready' || !a.processedSha256) fail('VALIDATION_FAILED', '素材还没处理完成');
      }
      // Keep the two confirmation records in agreement: freezing the snapshot already proves
      // revision + planHash, so a stored confirmation left over from another plan (or the absence of
      // one) is normalised here instead of lingering as a record the review page must report as
      // "计划内容已变化，请重新确认". Same revision, only the confirmation/document fields change.
      const recordPlanConfirmation = () => {
        const s = d2.answerPlanConfirmation;
        if (s && s.draftRevision === d2.revision && s.planHash === r2.planHash) return;
        repo.updateDraft({ ...d2, answerPlanConfirmation: { planHash: r2.planHash, draftRevision: d2.revision, confirmedCheckIds: [...confirmedChecks], confirmedAt: nowIso(), check: 'answer-plan/1' }, updatedAt: nowIso() }, d2.revision);
      };
      const existing = repo.snapshotFor(d.id, d.revision);
      if (existing) {
        // Same revision but a different hash means the frozen snapshot came from an older hash
        // calibre (round 8 widened it with sceneLabel/sharedLayout*), not that the author edited two
        // plans at once. Refuse — never rewrite the snapshot or silently bump the revision — but say
        // exactly what the author can do: touch any field to get a new revision, then reconfirm.
        if (existing.planHash !== r2.planHash) fail('REVISION_CONFLICT', '这份修订的快照是旧版本生成的，哈希口径已更新；请先修改任意一处内容（会自动产生新修订），再重新核对确认', { details: { currentPlanHash: r2.planHash, snapshotPlanHash: existing.planHash, draftRevision: d.revision, recovery: 'edit_any_field_then_reconfirm' } });
        recordPlanConfirmation();
        return { status: 200, data: { snapshotId: existing.id, draftRevision: d.revision, planHash: existing.planHash, planSchema: existing.planSchema, reused: true, assets: usages.length } };
      }
      const snap = { id: newId('snap'), draftId: d.id, draftRevision: d.revision, ownerId: d.ownerId, data: { ...d2 }, confirmation: { draftRevision: d.revision, confirmedMemoryIds: b.confirmedMemoryIds ?? [], confirmedCharacterIds: [], exclusionAcknowledged: true, confirmedCheckIds: [...confirmedChecks], confirmedAt: nowIso(), check: 'answer-plan/1' },
        planSchema: r2.plan.planSchema, planHash: r2.planHash, resolvedPlan: r2.plan };
      try { repo.insertSnapshot(snap); } catch (e) {
        const again = repo.snapshotFor(d.id, d.revision);
        if (again && again.planHash === r2.planHash) { recordPlanConfirmation(); return { status: 200, data: { snapshotId: again.id, draftRevision: d.revision, planHash: again.planHash, planSchema: again.planSchema, reused: true, assets: usages.length } }; }
        fail('REVISION_CONFLICT', '同一修订已经冻结了另一份计划');
      }
      for (const u of usages) repo.insertSnapshotAsset({ snapshotId: snap.id, ...u, createdAt: nowIso() });
      recordPlanConfirmation();
      return { status: 201, data: { snapshotId: snap.id, draftRevision: d.revision, planHash: snap.planHash, planSchema: snap.planSchema, assets: usages.length } };
    });
  }

  // ============================================================ routes
  on('GET', '/health', async () => {
    const py = await pythonCheck();
    return { status: 200, data: { ok: true, contractVersion: CONTRACT_VERSION, node: process.version, nodeEnv: config.nodeEnv, basePath: B, dbSchema: repo.schemaVersion(), worker: workerInfo(), python: py, mailer: mailer.kind, templateVersion: CATALOG.templateVersion, bundle: fs.existsSync(path.join(config.bundleRoot, CATALOG.templateVersion, 'bundle.json')) } };
  });
  on('GET', '/catalog', () => ({ status: 200, data: { catalog: { ...CATALOG, products: products(config) }, capabilities: capabilities(), support: { contact: config.supportContact || null }, questionBank: QUESTION_BANK, caps: CAPS, enums: ENUMS, answerCombos: ANSWER_COMBO_TREE, devMode: !config.isProd } }));

  // ---- sessions
  on('GET', '/session', (ctx) => {
    if (!ctx.auth) return { status: 200, data: { authenticated: false } };
    const a = ctx.auth.actor;
    return { status: 200, data: { authenticated: true, actorId: a.id, kind: a.kind, email: a.email ? a.email.replace(/^(.).*?(@.*)$/, '$1***$2') : null, csrfToken: ctx.auth.session.csrf } };
  });
  on('POST', '/sessions/anonymous', async (ctx) => {
    if (ctx.auth) return { status: 200, data: { actorId: ctx.auth.actor.id, kind: ctx.auth.actor.kind, csrfToken: ctx.auth.session.csrf, reused: true } };
    rate(`anon:${ctx.ip}`, 3600000, config.anonSessionsPerIpHour);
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
    rate(`otp-ip:${ctx.ip}`, 3600000, config.otpIpPerHour);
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
    const answerFlow = b.flowVersion === ANSWER_FLOW_VERSION;
    if (b.flowVersion != null && String(b.flowVersion) !== ANSWER_FLOW_VERSION) fail('VALIDATION_FAILED', '未知制作流程');
    if (answerFlow && !config.answerToGameEnabled) fail('CAPABILITY_UNAVAILABLE', '新的“答案变游戏”流程尚未开启');
    rate(`draft-create:${a.id}`, 3600000, 30);
    const t = nowIso();
    const mode = b.captureMode ?? 'questions';
    const d = { id: newId('draft'), revision: 1, ownerId: a.id, contractVersion: CONTRACT_VERSION, plan: b.plan ?? 'free', names: { sender: '', recipient: '' }, captureMode: mode,
      ...(answerFlow ? { flowVersion: ANSWER_FLOW_VERSION, answerTemplateVersion: CATALOG.templateVersion, fact: null, facts: [], answerPlanConfirmation: null } : {}),
      answers: answerFlow ? [] : [{ questionId: 'Q04', value: `q04.${mode}`, state: 'answered' }], memories: [], assetIds: [], characters: [], sourceTexts: [], conflicts: [],
      route: { routeId: 'free_short', catalogVersion: CATALOG.catalogVersion, reasonCodes: answerFlow ? ['ANSWER_TO_GAME_PLAN'] : ['FREE_FIXED_ROUTE'], confirmed: false }, letters: { opening: '', ending: '' }, status: 'DRAFT', createdAt: t, updatedAt: t };
    repo.insertDraft(d);
    return { status: 201, data: draftView(d) };
  });
  on('GET', '/drafts', (ctx) => ({ status: 200, data: { items: repo.drafts(requireActor(ctx).id).map((d) => ({ id: d.id, revision: d.revision, plan: d.plan, flowVersion: d.flowVersion ?? 'legacy', names: d.names, status: d.status, captureMode: d.captureMode, memoryCount: d.memories.length, factCount: draftFacts(d).length, updatedAt: d.updatedAt })) } }));
  on('GET', '/drafts/:id', (ctx) => ({ status: 200, data: draftView(ownDraft(ctx, ctx.params.id)) }));
  on('PATCH', '/drafts/:id', async (ctx) => {
    const d = ownDraft(ctx, ctx.params.id);
    const ifMatch = Number(String(ctx.req.headers['if-match'] ?? '').replace(/[^0-9]/g, ''));
    if (!ifMatch) fail('VALIDATION_FAILED', '缺少 If-Match: revision');
    const patch = await readJson(ctx.req, 512 * 1024);
    if (ifMatch !== d.revision) fail('REVISION_CONFLICT', '这份草稿在别处被修改过，请比较后选择保留哪一份', { details: { currentRevision: d.revision, current: draftView(d), yourFields: Object.keys(patch) } });
    const n = applyPatch(d, patch);
    n.revision = d.revision + 1; n.updatedAt = nowIso();
    if (isAnswerToGameDraft(n)) n.answerPlanConfirmation = null;
    n.assetIds = repo.assetsForDraft(d.id).map((a) => a.id);
    if (!repo.updateDraft(n, d.revision)) fail('REVISION_CONFLICT', '这份草稿刚刚被修改过，请刷新后再试', { details: { currentRevision: repo.draft(d.id).revision } });
    return { status: 200, data: draftView(n) };
  });
  on('DELETE', '/drafts/:id', (ctx) => { const d = ownDraft(ctx, ctx.params.id); repo.deleteDraft(d.id); return { status: 200, data: { deleted: true } }; });
  const answerDraft = (ctx) => {
    if (!config.answerToGameEnabled) fail('CAPABILITY_UNAVAILABLE', '新的“答案变游戏”流程尚未开启');
    const d = ownDraft(ctx, ctx.params.id);
    if (!isAnswerToGameDraft(d)) fail('VALIDATION_FAILED', '这份草稿不是“答案变游戏”流程');
    return d;
  };
  // Single source of truth for "is this plan confirmed for THIS revision and THIS content?".
  // Two records can prove it: the stored plan confirmation (POST /drafts/:id/answer-plan/confirm) and
  // the frozen snapshot (POST /drafts/:id/confirm). Both are only valid when they point at the current
  // revision AND at the current planHash — a snapshot alone never means "confirmed" (round 7 compared
  // the snapshot hash against a hash that round 8 had widened with display labels, so the page said
  // confirmed while every confirm/generate call answered 409).
  //   confirmed        -> one of the two is valid
  //   source           -> which record proved it ('stored' | 'snapshot' | null)
  //   stale            -> nothing proves the CURRENT plan, yet a record for this revision exists with a
  //                       different hash => the author must re-review and re-confirm (UI: needsReconfirm).
  //                       A valid record always wins: if the snapshot still matches, the leftover stored
  //                       record must not keep the page in "rerconfirm" state.
  //   confirmation     -> the valid record (or null)
  //   snapshotId       -> the frozen snapshot with the matching hash, if any
  function effectiveConfirmation(d, r) {
    const c = d.answerPlanConfirmation;
    const stored = c && c.draftRevision === d.revision && c.planHash === r.planHash ? c : null;
    const frozen = repo.snapshotFor(d.id, d.revision);
    const snapshot = frozen && frozen.planHash === r.planHash ? frozen : null;
    const confirmed = !!stored || !!snapshot;
    const stale = !confirmed && !!((c && c.draftRevision === d.revision) || frozen);
    return {
      confirmed,
      source: stored ? 'stored' : snapshot ? 'snapshot' : null,
      stale,
      confirmation: stored ?? (snapshot ? { planHash: snapshot.planHash, draftRevision: snapshot.draftRevision, confirmedAt: snapshot.createdAt, check: 'answer-plan/1' } : null),
      snapshotId: snapshot?.id ?? null,
    };
  }
  // One resolve-options builder for every caller (view, /trials, revisions): the Q29 per-item
  // confirmations recorded at confirmation time are replayed, so the same draft always resolves to the
  // same plan/effects no matter which endpoint re-checks it. Records from an older revision count for
  // nothing; a current-revision snapshot's own records are the same author confirmations.
  const planResolveOpts = (d) => {
    const c = d.answerPlanConfirmation;
    const frozen = repo.snapshotFor(d.id, d.revision);
    return {
      questionBank: QUESTION_BANK, catalogVersion: CATALOG.catalogVersion,
      exclusionConfirmations: [...checkIdSet(c && c.draftRevision === d.revision ? c.confirmedCheckIds : [], frozen?.confirmation?.confirmedCheckIds)],
    };
  };
  const answerPlanView = (d) => {
    const r = resolveAnswerPlan(d, planResolveOpts(d));
    const eff = effectiveConfirmation(d, r);
    return { revision: d.revision, ...r, confirmed: eff.confirmed, needsReconfirm: eff.stale, confirmationSource: eff.source, confirmation: eff.confirmation, snapshotId: eff.snapshotId };
  };
  on('GET', '/drafts/:id/answer-plan', (ctx) => ({ status: 200, data: answerPlanView(answerDraft(ctx)) }));
  on('POST', '/drafts/:id/resolve-plan', async (ctx) => {
    const d = answerDraft(ctx);
    const b = await readJson(ctx.req).catch(() => ({}));
    if (b && Number.isFinite(Number(b.revision)) && Number(b.revision) !== d.revision) fail('REVISION_CONFLICT', '请求的不是最新草稿', { details: { currentRevision: d.revision } });
    return { status: 200, data: answerPlanView(d) };
  });
  on('POST', '/drafts/:id/answer-plan/confirm', async (ctx) => {
    const d = answerDraft(ctx);
    const b = await readJson(ctx.req);
    if (Number(b.revision) !== d.revision) fail('REVISION_CONFLICT', '这份计划已经不在最新版本，请重新核对', { details: { currentRevision: d.revision } });
    if (b.acknowledged !== true) fail('VALIDATION_FAILED', '请逐项核对计划后确认', { fieldErrors: [{ field: 'acknowledged', message: 'required' }] });
    const confirmedCheckIds = [...checkIdSet(b.confirmedCheckIds, b.exclusionConfirmations)];
    const r = resolveAnswerPlan(d, { questionBank: QUESTION_BANK, catalogVersion: CATALOG.catalogVersion, exclusionConfirmations: confirmedCheckIds, requireExclusionConfirmation: true });
    authorCheckGate(r, confirmedCheckIds, d.exclusionConfirmations);
    if (r.status !== 'READY_TO_CONFIRM') fail('VALIDATION_FAILED', '计划还有需要补齐或明确接受的内容', { details: r, fieldErrors: r.blockers.map((x) => ({ field: x.field, message: x.message })) });
    if (String(b.planHash ?? '') !== r.planHash) fail('REVISION_CONFLICT', '计划内容已经变化，请重新核对', { details: { currentPlanHash: r.planHash } });
    const n = { ...d, answerPlanConfirmation: { planHash: r.planHash, draftRevision: d.revision, confirmedCheckIds, confirmedAt: nowIso(), check: 'answer-plan/1' }, updatedAt: nowIso() };
    if (!repo.updateDraft(n, d.revision)) fail('REVISION_CONFLICT', '这份计划刚刚发生变化，请刷新后重试');
    return { status: 200, data: answerPlanView(n) };
  });
  on('POST', '/drafts/:id/validate', async (ctx) => {
    const d = ownDraft(ctx, ctx.params.id); const b = await readJson(ctx.req);
    return { status: 200, data: { revision: d.revision, ...checkDraft(d, { catalog: CATALOG, target: b.target === 'quote' ? 'quote' : 'trial', isGeneric: isGenericText }) } };
  });
  on('POST', '/drafts/:id/confirm', async (ctx) => {
    const d = ownDraft(ctx, ctx.params.id); const b = await readJson(ctx.req);
    if (isAnswerToGameDraft(d)) return confirmAnswerPlan(ctx, d, b);
    if (Number(b.revision) !== d.revision) fail('REVISION_CONFLICT', '确认的不是最新内容，请重新检查后确认', { details: { currentRevision: d.revision } });
    const chk = checkDraft(d, { catalog: CATALOG, target: 'trial', isGeneric: isGenericText });
    if (!chk.ok) fail('VALIDATION_FAILED', chk.missingFields[0]?.message ?? '还有内容需要补充', { fieldErrors: chk.missingFields.map((m) => ({ field: m.field, message: m.message })), details: chk });
    const confirmed = d.memories.filter((m) => m.confirmed).map((m) => m.id);
    if (!Array.isArray(b.confirmedMemoryIds) || confirmed.some((id) => !b.confirmedMemoryIds.includes(id))) fail('VALIDATION_FAILED', '请逐一确认要放进作品的回忆', { fieldErrors: [{ field: 'confirmedMemoryIds', message: '与草稿不一致' }] });
    if (b.exclusionAcknowledged !== true) fail('VALIDATION_FAILED', '请确认内容核对说明', { fieldErrors: [{ field: 'exclusionAcknowledged', message: 'required' }] });
    return repo.tx(() => {
      // freeze photo usages into snapshot_assets here too (plan_schema IS NULL legacy path): the worker
      // reads crop/caption/processedSha256/relativePath from these rows; snapshots frozen before this
      // change have no rows and keep the worker's one-attempt live-table compat branch.
      const usages = collectAssetUsages(d);
      for (const u of usages) {
        const a = repo.asset(u.assetId);
        if (!a || a.ownerId !== d.ownerId || a.draftId !== d.id) fail('VALIDATION_FAILED', '素材不属于这份草稿');
        if (a.state !== 'ready' || !a.processedSha256) fail('VALIDATION_FAILED', '素材还没处理完成');
      }
      const existing = repo.snapshotFor(d.id, d.revision);
      if (existing) return { status: 200, data: { snapshotId: existing.id, draftRevision: d.revision, reused: true, assets: repo.snapshotAssets(existing.id).length } };
      const snap = { id: newId('snap'), draftId: d.id, draftRevision: d.revision, ownerId: d.ownerId, data: { ...d, memories: d.memories.filter((m) => m.confirmed) },
        confirmation: { draftRevision: d.revision, confirmedMemoryIds: confirmed, confirmedCharacterIds: d.characters.map((c) => c.id), exclusionAcknowledged: true, confirmedCheckIds: [], confirmedAt: nowIso() } };
      repo.insertSnapshot(snap);
      for (const u of usages) repo.insertSnapshotAsset({ snapshotId: snap.id, ...u, createdAt: nowIso() });
      return { status: 201, data: { snapshotId: snap.id, draftRevision: d.revision, confirmation: snap.confirmation, assets: usages.length } };
    });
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
    if (b.purpose === 'memory_photo' && d.plan === 'free') {
      const counted = photoQuotaCount(d, live);
      if (counted >= CAPS.freeUserPhotos) fail('UPLOAD_REJECTED', `免费短篇同时只能有 ${CAPS.freeUserPhotos} 张回忆照片；已发布版本用过的旧照片不占当前额度，请先移除当前照片再上传`, { details: { quota: 'memory_photo', limit: CAPS.freeUserPhotos, counted } });
    }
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
    const processed = path.join(config.dataDir, 'assets', a.id, 'processed');
    repo.updateAsset(a.id, { state: 'ready', width: proc.width, height: proc.height, mime: proc.mime, processed_sha256: sha256(fs.readFileSync(processed)), processed_bytes: fs.statSync(processed).size });
    return { status: 200, data: assetView(repo.asset(a.id)) };
  });
  on('PATCH', '/assets/:id', async (ctx) => {
    const a = repo.asset(ctx.params.id); const me = requireActor(ctx);
    if (!a || a.ownerId !== me.id) fail('NOT_FOUND', '没有找到这张图片');
    const b = await readJson(ctx.req);
    const f = {}; if (b.crop) f.crop = normCrop(b.crop); if (b.caption != null) f.caption = String(b.caption).slice(0, CAPS.captionChars);
    if (b.purpose && b.purpose !== a.purpose) fail('VALIDATION_FAILED', '照片用途不能修改；请移除后按新用途重新上传');
    repo.tx(() => {
      repo.updateAsset(a.id, f);
      // asset freeze: crop/caption edits advance the owning draft revision so frozen snapshots stay authoritative
      if (Object.keys(f).length) {
        const d = repo.draft(a.draftId);
        if (d) {
          const n = { ...d, revision: d.revision + 1, updatedAt: nowIso(), assetIds: repo.assetsForDraft(d.id).map((x) => x.id) };
          if (!repo.updateDraft(n, d.revision)) fail('REVISION_CONFLICT', '这份草稿刚刚被修改过，请刷新后再试');
        }
      }
    });
    return { status: 200, data: assetView(repo.asset(a.id)) };
  });
  on('DELETE', '/assets/:id', (ctx) => {
    const a = repo.asset(ctx.params.id); const me = requireActor(ctx);
    if (!a || a.ownerId !== me.id) fail('NOT_FOUND', '没有找到这张图片');
    const d = repo.draft(a.draftId);
    if (d?.memories.some((m) => m.photoAssetId === a.id)) fail('VALIDATION_FAILED', '这张照片还在记忆卡里使用，请先在记忆卡中移除或替换');
    if (d?.fact?.photoAssetId === a.id || d?.facts?.some((ft) => ft.photoAssetId === a.id)) fail('VALIDATION_FAILED', '这张照片还在事实里使用，请先移除或替换');
    if (repo.assetReferencedBySnapshot(a.id)) fail('VALIDATION_FAILED', '这张照片已经冻结进已确认的快照，不能删除');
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
      if (snap.planSchema != null) {
        if (!isAnswerToGameDraft(d)) fail('VALIDATION_FAILED', '快照与草稿流程不一致');
        const r = resolveAnswerPlan(d, planResolveOpts(d));
        if (r.planHash !== snap.planHash) fail('REVISION_CONFLICT', '计划内容已经变化，请重新确认', { details: { currentPlanHash: r.planHash } });
        // Plan-status gate: a matching hash only proves the snapshot was frozen over this same plan body —
        // blockers (e.g. REVEAL_UNAVAILABLE) are not part of the hash, so an old on_enter snapshot keeps
        // hashing identically while the plan page already says NEEDS_INPUT. Enqueue must reach the same
        // verdict as the confirm endpoint (same code, same details shape) or the two disagree.
        if (r.status !== 'READY_TO_CONFIRM') fail('VALIDATION_FAILED', '计划还有需要补齐或明确接受的内容，处理并重新确认后才能生成', { details: { blockers: r.blockers, currentPlanHash: r.planHash } });
      }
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
      repo.insertVersion({ id: versionId, giftId, seq: 1, snapshotId: snap.id, kind: snap.planSchema != null ? 'answer_initial' : 'initial',
        templateVersion: snap.resolvedPlan?.templateVersion ?? CATALOG.templateVersion, storySchemaVersion: snap.resolvedPlan?.planSchema ? 2 : CATALOG.storySchemaVersion, state: 'building', bundleHash: snap.resolvedPlan ? null : null });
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
  // funnel step 3 「拿到可发送链接」: written by the server only (a client beacon can be lost), so it is in SERVER_ONLY_EVENTS.
  // No variant is attached here: the gift's group is resolved from the author's client events, never from a request field.
  function emitShareLinkReady(g) {
    repo.insertEvent({ eventId: `srv_${crypto.randomBytes(12).toString('hex')}`, eventName: 'share_link_ready', occurredAt: nowIso(), actorId: g.ownerId, giftId: g.id,
      contentKind: g.plan === 'full' ? 'paid' : 'custom_free', channel: 'web', source: 'server', isInternalTest: config.internalTest });
  }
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
        emitShareLinkReady(g);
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
      const draft = repo.draft(g.draftId);
      if (!draft || snap.draftRevision !== draft.revision) fail('REVISION_CONFLICT', '这份确认记录已经不是最新修订', { details: { currentRevision: draft?.revision ?? null } });
      if (snap.planSchema != null) {
        const r = isAnswerToGameDraft(draft) ? resolveAnswerPlan(draft, planResolveOpts(draft)) : null;
        if (!r || r.planHash !== snap.planHash) fail('REVISION_CONFLICT', '计划已经变化，请重新确认', { details: { currentPlanHash: r?.planHash ?? null } });
        // Same plan-status gate as POST /trials: a revision must not be a side door around the blockers.
        if (r.status !== 'READY_TO_CONFIRM') fail('VALIDATION_FAILED', '计划还有需要补齐或明确接受的内容，处理并重新确认后才能生成', { details: { blockers: r.blockers, currentPlanHash: r.planHash } });
      }
      if (repo.activeJobsForOwner(me.id).length) fail('CONFIRMATION_REQUIRED', '已经有一份作品正在制作', { status: 409 });
      rate(`revision:${g.id}`, 86400000, 5, '今天的修订次数已达上限');
      const jobId = newId('job'), versionId = newId('ver');
      repo.insertVersion({ id: versionId, giftId: g.id, seq: repo.nextVersionSeq(g.id), snapshotId: snap.id, kind: snap.planSchema != null ? 'answer_text_revision' : 'text_revision',
        templateVersion: snap.resolvedPlan?.templateVersion ?? CATALOG.templateVersion, storySchemaVersion: 2, state: 'building' });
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
      if (!repo.publishVersion({ giftId: g.id, versionId: v.id, expectedCurrentVersionId: g.currentVersionId ?? null, now: nowIso(), expiresAt: g.expiresAt ?? new Date(Date.now() + 30 * 86400000).toISOString(), allowArchived: true })) fail('REVISION_CONFLICT', '这份作品刚刚被发布过，请刷新后再试');
      return { status: 200, data: giftView(repo.gift(g.id)) };
    }));
  });
  on('POST', '/gifts/:id/publish', async (ctx) => {
    const g = ownGift(ctx, ctx.params.id); requireAccount(ctx);
    const b = await readJson(ctx.req);
    return idempotent(ctx, `publish:${g.id}`, { versionId: b.versionId, expectedCurrentVersionId: b.expectedCurrentVersionId ?? null, planHash: b.planHash, pw: b.password ? sha256(String(b.password)) : null, enableShare: b.enableShare === true }, () => repo.tx(() => {
      const g2 = repo.gift(g.id);
      if (effectiveAccess(g2) !== 'active') fail('GIFT_DISABLED', '作品已停用或过期');
      const v = repo.version(b.versionId);
      if (!v || v.giftId !== g.id) fail('NOT_FOUND', '没有找到这个版本');
      if (v.state !== 'verified' || !v.verifiedAt || !v.dir) fail('VALIDATION_FAILED', '候选还没有验证完成');
      const snap = repo.snapshot(v.snapshotId);
      if (!snap || snap.planSchema == null) fail('VALIDATION_FAILED', '旧版本不走这个发布接口');
      if (snap.planHash !== b.planHash) fail('REVISION_CONFLICT', '候选计划与确认的计划不一致', { details: { currentPlanHash: snap.planHash } });
      // publish gate re-check: the candidate snapshot's required author checks (Q29 exclusions) must all
      // have been confirmed one by one at freeze time. The blanket exclusionAcknowledged flag alone never
      // gets a snapshot past this gate.
      authorCheckGate(resolveAnswerPlan(snap.data, { questionBank: QUESTION_BANK, catalogVersion: CATALOG.catalogVersion }), snap.confirmation?.confirmedCheckIds, snap.data?.exclusionConfirmations);
      if (!fs.existsSync(path.join(config.dataDir, v.dir, 'site/data/story.json'))) fail('VALIDATION_FAILED', '候选文件缺失');
      const bundle = JSON.parse(fs.readFileSync(path.join(config.bundleRoot, v.templateVersion, 'bundle.json'), 'utf8'));
      if (v.bundleHash && v.bundleHash !== bundle.bundleHash) fail('REVISION_CONFLICT', '模板已变化，请重新生成候选');
      if (b.password != null && (cpLen(b.password) < 4 || cpLen(b.password) > 32)) fail('VALIDATION_FAILED', '口令需要 4–32 个字', { fieldErrors: [{ field: 'password', message: '4–32' }] });
      if (b.enableShare === true && !g2.passwordHash && !b.password) fail('VALIDATION_FAILED', '请先设置一个口令', { fieldErrors: [{ field: 'password', message: 'required' }] });
      const expected = b.expectedCurrentVersionId === undefined ? (g2.currentVersionId ?? null) : (b.expectedCurrentVersionId ?? null);
      const first = !g2.currentVersionId;
      if (!repo.publishVersion({ giftId: g.id, versionId: v.id, expectedCurrentVersionId: expected, now: nowIso(), expiresAt: new Date(Date.now() + (g2.plan === 'free' ? 30 : 365) * 86400000).toISOString() })) fail('REVISION_CONFLICT', '这份作品刚刚被发布过，请刷新后再试', { details: { currentVersionId: repo.gift(g.id).currentVersionId } });
      const f = {};
      if (b.password) { f.password_hash = hashPassword(b.password); f.access_revision = g2.accessRevision + 1; }
      if (b.enableShare === true) f.share_state = 'enabled';
      if (Object.keys(f).length) repo.updateGift(g.id, f);
      if (b.password) repo.revokeGiftSessions(g.id);
      if (b.enableShare === true) emitShareLinkReady(g2);
      if (first && g2.replacesGiftId && b.confirmReplace === true) {
        const old = repo.gift(g2.replacesGiftId);
        if (old && old.accessState === 'active' && !old.paidOrderId) { repo.updateGift(old.id, { access_state: 'disabled', disabled_reason: 'replaced', share_state: 'private' }); repo.revokeGiftSessions(old.id); }
      }
      return { status: 200, data: giftView(repo.gift(g.id)) };
    }));
  });
  on('GET', '/gifts/:id/download', async (ctx) => {
    const g = ownGift(ctx, ctx.params.id);
    const vid = ctx.url.searchParams.get('versionId') || g.currentVersionId;
    const v = vid && repo.version(vid);
    if (!v || v.giftId !== g.id || !v.dir) fail('NOT_FOUND', '没有找到这个版本');
    const source = path.join(config.dataDir, v.dir, 'site');
    const staging = path.join(config.dataDir, 'downloads', `${g.id}-${v.id}`);
    const zip = path.join(staging, 'download.zip');
    if (!fs.existsSync(zip)) {
      fs.rmSync(staging, { recursive: true, force: true });
      fs.mkdirSync(path.join(staging, 'site'), { recursive: true });
      fs.cpSync(source, path.join(staging, 'site'), { recursive: true });
      fs.writeFileSync(path.join(staging, 'site', 'README-RUN.txt'), ['我记忆里的可爱的你 · 作品下载副本', `作品 ${g.id} · 版本 ${v.seq}（${v.id}）· 模板 ${v.templateVersion} · artifact ${v.artifactId}`, '',
        '这是静态网页游戏。浏览器不允许在 file:// 下读取数据，所以不能双击 index.html 直接玩，需要用本地 HTTP 服务打开：', '', '  python3 -m http.server 8000      然后打开 http://localhost:8000/', '',
        '所有地址都是相对路径，可放在网站根目录或任意子路径下。进度保存在浏览器本机。字体许可见 licenses/。', '下载到设备上的副本无法被远程收回或停用。', ''].join('\n'));
      const r = await procRun(config.python, ['-c', ZIP_PY, path.join(config.bundleRoot, v.templateVersion), path.join(staging, 'site'), zip]);
      if (r.code !== 0) { fs.rmSync(staging, { recursive: true, force: true }); fail('INTERNAL_ERROR', '打包下载失败，请稍后再试', { retryable: true }); }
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
    rate(`unlock:${ctx.params.id}:${ctx.ip}`, 10 * 60000, config.unlockIpPer10Min, '尝试次数太多了，请 10 分钟后再试');
    rate(`unlock-gift:${ctx.params.id}`, 3600000, config.unlockGiftPerHour, '尝试次数太多了，请稍后再试');
    const b = await readJson(ctx.req);
    if (!g || g.accessState === 'deleted') fail('NOT_FOUND', '没有找到这份礼物');
    if (effectiveAccess(g) === 'expired') fail('GIFT_EXPIRED', '这份礼物已经过了保存期');
    if (g.accessState === 'disabled') fail('GIFT_DISABLED', '这份礼物暂时不能打开');
    if (g.shareState !== 'enabled' || !g.currentVersionId) fail('GIFT_NOT_OPEN', '这份礼物还没有开放');
    if (!verifyPassword(String(b.password ?? ''), g.passwordHash)) fail('PASSWORD_INVALID', '口令不对，再想想？');
    const t = token();
    repo.createSession({ tokenHash: hashToken(t), kind: 'recipient', giftId: g.id, accessRevision: g.accessRevision, versionId: g.currentVersionId, csrf: token(), expiresAt: new Date(Date.now() + 30 * 86400000).toISOString() });
    setCookie(ctx.res, `gr_${g.id}`, t, { path: cookiePath, maxAge: 30 * 86400, secure: config.cookieSecure });
    return { status: 200, data: { unlocked: true, playUrl: `${B}/g/${g.id}/play/` } };
  }, { csrf: false });
  on('GET', '/gifts/:id/manifest', (ctx) => {
    const g = repo.gift(ctx.params.id);
    if (!g || !canPlay(ctx.req, ctx.auth, g, ctx.url.searchParams.get('versionId') || g.currentVersionId)) fail('NOT_FOUND', '没有找到这份礼物');
    const v = resolvePlayVersion(ctx, g, ctx.url.searchParams.get('versionId'));
    const site = path.join(config.dataDir, v.dir, 'site');
    const files = walk(site).map((f) => path.relative(site, f)).filter((f) => !f.endsWith('.zip')).sort();
    return { status: 200, data: { giftId: g.id, versionId: v.id, templateVersion: v.templateVersion, storySchemaVersion: v.storySchemaVersion, artifactId: v.artifactId,
      story: JSON.parse(fs.readFileSync(path.join(site, 'data/story.json'), 'utf8')), world: JSON.parse(fs.readFileSync(path.join(site, 'data/world.json'), 'utf8')),
      engineBundle: `${B}/g/${g.id}/play/`, resources: files.map((f) => ({ resourceId: resId(f), path: f, url: `${B}/api/v1/gifts/${g.id}/resources/${resId(f)}?versionId=${v.id}` })) } };
  });
  on('GET', '/gifts/:id/resources/:rid', (ctx) => {
    const g = repo.gift(ctx.params.id);
    if (!g || !canPlay(ctx.req, ctx.auth, g, ctx.url.searchParams.get('versionId') || g.currentVersionId)) fail('NOT_FOUND', '没有找到');
    const v = resolvePlayVersion(ctx, g, ctx.url.searchParams.get('versionId'));
    const site = path.join(config.dataDir, v.dir, 'site');
    const f = walk(site).find((x) => resId(path.relative(site, x)) === ctx.params.rid);
    if (!f) fail('NOT_FOUND', '没有找到');
    return { file: f, private: true };
  });
  // the ending letter on its own, for recipients who would rather read than play (2026-11-06).
  // Same access rules as the player; the caller is expected to send `letter_read_direct` so this is never
  // counted as a play (metrics keeps the two apart).
  on('GET', '/gifts/:id/letter', (ctx) => {
    const g = repo.gift(ctx.params.id);
    const target = ctx.url.searchParams.get('versionId') || g?.currentVersionId;
    if (!g || !canPlay(ctx.req, ctx.auth, g, target)) fail('NOT_FOUND', '没有找到这封信');
    const v = resolvePlayVersion(ctx, g, ctx.url.searchParams.get('versionId'));
    if (!v) fail('NOT_FOUND', '没有找到这封信');
    const story = JSON.parse(fs.readFileSync(path.join(config.dataDir, v.dir, 'site/data/story.json'), 'utf8'));
    return { status: 200, data: { giftId: g.id, versionId: v.id, title: fmtStory(story, story.title), to: fmtStory(story, `{${story.ending.letterTo}}`), from: fmtStory(story, `{${story.ending.letterFrom}}`), letter: fmtStory(story, story.ending.letter), credits: fmtStory(story, story.credits ?? '') } };
  });

  // ---- channel payment callbacks: no merchant API is connected → closed. Nothing here can mark an order paid.
  on('POST', '/payments/:channel/notify', () => fail('CAPABILITY_UNAVAILABLE', '没有接入支付渠道回调；转账由人工核对确认', { details: { reason: channelPayments.reason } }), { csrf: false });

  // ---- events (no original text, nicknames, URLs, passwords)
  on('POST', '/events/batch', async (ctx) => {
    const b = await readJson(ctx.req, 64 * 1024);
    const evs = Array.isArray(b.events) ? b.events.slice(0, 50) : [];
    let accepted = 0, dropped = 0;
    rate(`events:${ctx.ip}`, 60000, config.eventsPerIpMin);
    for (const e of evs) {
      if (!e || !EVENT_NAMES.includes(e.eventName) || SERVER_ONLY_EVENTS.includes(e.eventName) || !/^[A-Za-z0-9_-]{8,64}$/.test(e.eventId ?? '')) { dropped++; continue; }
      const clean = {}; for (const k of EVENT_FIELDS) if (e[k] != null) clean[k] = typeof e[k] === 'string' ? e[k].slice(0, 64) : e[k];
      clean.actorId = ctx.auth?.actor.id ?? clean.actorId ?? null;
      clean.isInternalTest = config.internalTest || !!e.isInternalTest;
      // A/B group is a single letter; anything else is not a group and must not land in the column
      clean.variant = /^[A-Za-z]$/.test(clean.variant ?? '') ? clean.variant.toUpperCase() : null;
      clean.variantForced = !!clean.variantForced;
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
  // raw event export for offline 口径 work (never any original text, nickname, URL or password: events do not carry them)
  on('GET', '/ops/events', (ctx) => {
    requireAdmin(ctx);
    const q = ctx.url.searchParams;
    const limit = Math.min(5000, Math.max(1, Math.floor(Number(q.get('limit') || 1000)) || 1000));
    const from = timeParam(q, 'from'), to = timeParam(q, 'to');
    const variant = q.get('variant') ? q.get('variant').toUpperCase() : null;
    const name = q.get('name') || null;
    const rows = repo.events().filter((e) => {
      const t = eventMs(e.occurred_at);
      if (from != null && (t == null || t < from)) return false;
      if (to != null && (t == null || t > to)) return false;
      if (variant && (e.variant ?? null) !== variant) return false;
      if (name && e.name !== name) return false;
      return true;
    }).sort((a, b) => (eventMs(b.occurred_at) ?? 0) - (eventMs(a.occurred_at) ?? 0));
    const items = rows.slice(0, limit).map(eventView);
    return { status: 200, data: { items, count: items.length, totalMatched: rows.length, limit, order: 'occurredAt desc', filters: { from: q.get('from') || null, to: q.get('to') || null, variant, name } } };
  }, { csrf: false });
  on('GET', '/ops/funnel', (ctx) => {
    requireAdmin(ctx);
    const q = ctx.url.searchParams;
    const windowDays = Number(q.get('windowDays') ?? 7);
    if (!Number.isFinite(windowDays) || windowDays < 0 || windowDays > 365) fail('VALIDATION_FAILED', 'windowDays 需要在 0–365 之间', { fieldErrors: [{ field: 'windowDays', message: '0–365' }] });
    timeParam(q, 'from'); timeParam(q, 'to'); // reject malformed bounds instead of silently ignoring them
    const data = funnel(repo.events(), { giftOwners: repo.giftOwners(), windowDays, from: q.get('from') || null, to: q.get('to') || null,
      variant: q.get('variant') ? q.get('variant').toUpperCase() : null, includeInternal: q.get('includeInternal') === '1', includeForced: q.get('includeForced') === '1' });
    return { status: 200, data };
  }, { csrf: false });

  // ---- manual QR-transfer orders + paid-gift address slugs (payments.mjs)
  const pay = registerPayments({ on, repo, config, mailer, h: { requireActor, requireAccount, ownGift, idempotent, rate, requireAdmin, giftView, effectiveAccess } });

  // ------------------------------------------------------------ play access (used by the static gift server too)
  function recipientSession(req, g) {
    const t = parseCookies(req)[`gr_${g.id}`]; if (!t) return null;
    const s = repo.session(hashToken(t));
    return s && s.kind === 'recipient' && s.gift_id === g.id && s.access_revision === g.accessRevision && s.expires_at > nowIso() && g.shareState === 'enabled' && effectiveAccess(g) === 'active' ? s : null;
  }
  function recipientOk(req, g, versionId = null) {
    const s = recipientSession(req, g); if (!s) return false;
    if (s.version_id == null) return versionId == null || versionId === g.currentVersionId;
    return versionId == null || s.version_id === versionId;
  }
  function canPlay(req, auth, g, versionId = null) {
    if (!g) return false;
    const v = versionId ?? g.currentVersionId;
    if (!v) return false;
    // a version only ever plays under its own gift: giftA/versionB must never read files
    const rec = repo.version(v);
    if (!rec || rec.giftId !== g.id) return false;
    if (auth && auth.actor.id === g.ownerId) return true; // author-private preview (also while disabled/expired so the owner can manage)
    return recipientOk(req, g, v);
  }
  function resolvePlayVersion(ctx, g, requested = null) {
    const target = requested ?? ctx.url.searchParams.get('versionId') ?? g.currentVersionId;
    const v = target && repo.version(target);
    if (!v || v.giftId !== g.id) fail('NOT_FOUND', '没有找到这个版本');
    if (ctx.auth && g.ownerId === ctx.auth.actor.id) return v;
    const s = recipientSession(ctx.req, g);
    if (!s) fail('NOT_FOUND', '没有找到这份礼物');
    const allowed = s.version_id == null ? v.id === g.currentVersionId : s.version_id === v.id;
    if (!allowed) fail('NOT_FOUND', '没有找到这个版本');
    return v;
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
/** the engine's {characterId} substitution, done once on the server for the read-the-letter endpoint */
function fmtStory(story, text) {
  const unesc = (v) => String(v ?? '').replace(/\{lb\}/g, '{').replace(/\{rb\}/g, '}');
  const names = Object.fromEntries((story.characters ?? []).map((c) => [c.id, unesc(c.name)]));
  return String(text ?? '').replace(/\{([a-z0-9_]+)\}/gi, (m, id) => (id === 'lb' ? '{' : id === 'rb' ? '}' : names[id] ?? ''));
}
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
  // direct letter reads are reported on their own line so they can never be added to the play funnel
  const direct = new Set(ext.filter((e) => e.name === 'letter_read_direct').map((e) => `${e.session_id}|${e.gift_id ?? ''}`));
  return { effectivePlaySessions: eff.length, effectivePlayers: people(), byContentKind: { public_sample: people('public_sample'), custom_free: people('custom_free'), paid: people('paid') }, directLetterReads: direct.size, excludedInternalEvents: events.length - ext.length, note: 'internal test traffic (MARK_INTERNAL_TEST / non-production) is excluded; directLetterReads is not part of effectivePlay*' };
}

// ------------------------------------------------------------ raw events + funnel (实验准备.md §3)
const eventMs = (iso) => { const n = Date.parse(iso ?? ''); return Number.isFinite(n) ? n : null; };
const isoOut = (v) => { const n = v == null ? null : eventMs(v); return n == null ? null : new Date(n).toISOString(); };
/** one exported row: camelCase, ISO timestamps, booleans as booleans. Events never hold original text, nicknames, URLs or passwords. */
const eventView = (e) => ({ eventId: e.event_id, eventName: e.name, occurredAt: isoOut(e.occurred_at), receivedAt: isoOut(e.received_at), sessionId: e.session_id ?? null, actorId: e.actor_id ?? null,
  giftId: e.gift_id ?? null, versionId: e.version_id ?? null, templateVersion: e.template_version ?? null, source: e.source ?? null, channel: e.channel ?? null, deviceClass: e.device_class ?? null,
  contentKind: e.content_kind ?? null, isInternalTest: !!e.is_internal, foregroundMs: e.foreground_ms ?? null, variant: e.variant ?? null, variantForced: !!e.variant_forced });
function timeParam(q, k) { const v = q.get(k); if (v == null || v === '') return null; const n = eventMs(v); if (n == null) fail('VALIDATION_FAILED', `${k} 不是有效时间`, { fieldErrors: [{ field: k, message: 'ISO 8601' }] }); return n; }

const FUNNEL_STEPS = [
  { step: 1, key: 'landingView', events: ['landing_view'], label: '到站', unit: 'session', unitOf: (e) => e.session_id ?? e.actor_id ?? e.event_id, giftLevel: false },
  { step: 2, key: 'firstSentence', events: ['first_sentence_written'], label: '写下第一句', unit: 'author', unitOf: (e) => e.actor_id ?? e.session_id ?? e.event_id, giftLevel: false },
  { step: 3, key: 'shareLink', events: ['share_link_ready'], label: '拿到可发送链接', unit: 'gift', unitOf: (e) => e.gift_id, giftLevel: true },
  { step: 4, key: 'recipientOpened', events: ['play_started', 'letter_read_direct'], label: '收礼人首次开始玩或直接读信', unit: 'gift', unitOf: (e) => e.gift_id, giftLevel: true },
];
/**
 * The four-step funnel of 实验准备.md §3.1 / §3.4 over raw event rows (so the same 口径 can be re-run offline).
 * Every step is deduped to its own unit; step 4 keeps only the earliest eligible open per gift and only inside the
 * window that starts at that gift's `share_link_ready`.
 */
export function funnel(events, { giftOwners = [], windowDays = 7, includeInternal = false, includeForced = false, variant = null, from = null, to = null } = {}) {
  const ownerOf = new Map(giftOwners.map((g) => [g.id, g.ownerId]));
  const fromT = from ? eventMs(from) : null, toT = to ? eventMs(to) : null;
  const windowMs = Math.max(0, Number(windowDays) || 0) * 86400000;
  const rows = [...events].sort((a, b) => (eventMs(a.occurred_at) ?? 0) - (eventMs(b.occurred_at) ?? 0));
  const excluded = { outOfRange: 0, internalTest: 0, forcedVariant: 0, variantMismatch: 0, noGiftId: 0, publicSample: 0, authorSelfTest: 0, missingWindowStart: 0, outsideWindow: 0, laterSessionsOnSameGift: 0 };
  // a gift's A/B group comes from its author's own client events; server events carry no variant, and forced rows never define a group
  const giftGroup = new Map(), shareAt = new Map();
  for (const e of rows) {
    if (!e.gift_id) continue;
    if (e.variant && !e.variant_forced && !giftGroup.has(e.gift_id)) giftGroup.set(e.gift_id, e.variant);
    if (e.name === 'share_link_ready') { const t = eventMs(e.occurred_at); if (t != null && !shareAt.has(e.gift_id)) shareAt.set(e.gift_id, t); } // rows are sorted: the first one is the earliest
  }
  const traffic = (e) => {
    const t = eventMs(e.occurred_at);
    if ((fromT != null && (t == null || t < fromT)) || (toT != null && (t == null || t > toT))) { excluded.outOfRange++; return false; }
    if (!includeInternal && e.is_internal) { excluded.internalTest++; return false; }
    if (!includeForced && e.variant_forced) { excluded.forcedVariant++; return false; }
    return true;
  };
  const acc = FUNNEL_STEPS.map(() => ({ events: 0, units: new Set(), by: new Map() }));
  const bump = (i, unit, group) => {
    const a = acc[i], g = group ?? 'unassigned', b = a.by.get(g) ?? { events: 0, units: new Set() };
    a.events++; a.units.add(unit); b.events++; b.units.add(unit); a.by.set(g, b);
  };
  const groupOf = (s, e) => (s.giftLevel ? giftGroup.get(e.gift_id) ?? null : e.variant ?? null);
  const stepOf = new Map(); FUNNEL_STEPS.forEach((s, i) => s.events.forEach((n) => stepOf.set(n, i)));
  const opened = [];
  for (const e of rows) {
    const i = stepOf.get(e.name); if (i == null) continue;
    if (i === 3) { opened.push(e); continue; } // step 4 has its own exclusions, handled below
    if (!traffic(e)) continue;
    const unit = FUNNEL_STEPS[i].unitOf(e); if (unit == null) { excluded.noGiftId++; continue; }
    const group = groupOf(FUNNEL_STEPS[i], e);
    if (variant && group !== variant) { excluded.variantMismatch++; continue; }
    bump(i, unit, group);
  }
  const seen = new Set();
  for (const e of opened) {
    if (!traffic(e)) continue;
    if (!e.gift_id) { excluded.noGiftId++; continue; }
    if (e.content_kind === 'public_sample') { excluded.publicSample++; continue; }
    if (e.actor_id && e.actor_id === ownerOf.get(e.gift_id)) { excluded.authorSelfTest++; continue; }
    const group = giftGroup.get(e.gift_id) ?? null;
    if (variant && group !== variant) { excluded.variantMismatch++; continue; }
    const start = shareAt.get(e.gift_id);
    if (start == null) { excluded.missingWindowStart++; continue; }
    const t = eventMs(e.occurred_at);
    if (t == null || t < start || t > start + windowMs) { excluded.outsideWindow++; continue; }
    if (seen.has(e.gift_id)) excluded.laterSessionsOnSameGift++;
    seen.add(e.gift_id); // first occurrence per gift is the one that counts; later sessions only add to `events`
    bump(3, e.gift_id, group);
  }
  const groups = new Set(['A', 'B', 'unassigned']); for (const a of acc) for (const g of a.by.keys()) groups.add(g);
  const byVariant = Object.fromEntries([...groups].map((g) => [g, Object.fromEntries(FUNNEL_STEPS.map((s, i) => [s.key, { events: acc[i].by.get(g)?.events ?? 0, deduped: acc[i].by.get(g)?.units.size ?? 0 }]))]));
  return {
    windowDays, windowStart: 'share_link_ready.occurred_at', filters: { from, to, variant, includeInternal, includeForced },
    steps: FUNNEL_STEPS.map((s, i) => ({ step: s.step, key: s.key, eventNames: s.events, label: s.label, unit: s.unit, events: acc[i].events, deduped: acc[i].units.size })),
    byVariant, excluded, totalEvents: rows.length,
    notes: [
      '窗口起点是口径选择：每份作品从它自己的 share_link_ready.occurred_at 起算 windowDays 个自然日（实验准备.md §3.4，需负责人确认）',
      '第 4 步按作品去重，只留最早一次 play_started / letter_read_direct；作者自测、公开样例、内部测试、强制 variant、窗口外、同一作品的后续会话都被剔除并计入 excluded',
      '第 3、4 步按作品分组，分组取该作品最早一条带 variant 的非强制客户端事件；服务端事件本身不带 variant',
      '事件里没有原话、昵称、链接或口令，导出与漏斗都不返回它们',
    ],
  };
}
import crypto from 'node:crypto';
