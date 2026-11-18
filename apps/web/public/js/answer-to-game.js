// Answer-to-game author flow (ANSWER_TO_GAME_V1).
// The form collects explicit facts and preferences; the server is the only place that resolves a plan.
import { api, ApiFail, esc, href, go, catalog, track, toast, confirmDialog, cp, uuid, $, $$, csrfToken } from './core.js';

const FLOW = 'answer_to_game_v1';
const QIDS = ['Q01', 'Q10', 'Q16', 'Q28'];
// 地点/动作/道具的回退常量（标签对齐 packages/gift-contract/answer-combos.mjs）。优先用 GET /catalog 的
// answerCombos（形态 [{ sceneId, sceneLabel, actions: [{ actionId, actionLabel, props: [{ propId, propLabel }] }] }]）；
// 字段就绪后由 combosFromCatalog 直接切换，本常量只作缺省回退。walk_together（操场同行）本轮已开放。
const SCENES = [
  ['campus_entry', '校门口'],
  ['campus_track', '操场跑道'],
  ['neutral_mailbox', '信箱旁'],
];
const ACTIONS = {
  campus_entry: [['handoff', '递上一杯']],
  campus_track: [['walk_together', '操场同行']],
  neutral_mailbox: [['keepsake', '留下纪念卡']],
};
const PROPS = {
  campus_entry: [['drink_cup', '饮料杯']],
  campus_track: [['finish_flag', '终点线']],
  neutral_mailbox: [['letter_envelope', '信封']],
};
const ROLE_LABEL = { sender: '我（送礼的人）', recipient: '对方（收礼的人）' };
const STATUS_LABEL = { applied: '已应用', advisory: '仅建议', pending_author: '待你确认', unsupported: '暂不支持', excluded: '已排除', skipped: '已跳过' };
// revealAt is a real single variable: it decides when the player first sees the author's original words.
// 只提供已能兑现的两个选项；on_enter（一进入场景就显示原话）当前引擎没有对应触发
//（main.ts 先播动作再显示台词），从新建/编辑表单移除，仅旧草稿展示时保留原值并提示改选。
const REVEAL = [['after_action', '动作之后显示原话'], ['on_read', '读信时才显示原话']];
const REVEAL_LEGACY = { on_enter: '一进入场景就显示原话（旧选项，已失效）' };
const REVEAL_LABEL = { ...Object.fromEntries(REVEAL), ...REVEAL_LEGACY };
const REVEAL_LEGACY_NOTICE = '「一进入场景就显示原话」是旧选项：当前引擎没有对应触发（互动流程先播动作再显示台词），不能用于新生成。请改选「动作之后显示原话」或「读信时才显示原话」，重新确认计划后再生成。已生成成品的读取不受影响。';
const ANSWER_FIELD_LABELS = {
  'names.sender': '你的称呼',
  'names.recipient': '对方的称呼',
  'fact.quote': '当时的原话或具体动作',
  'fact.sceneId': '地点',
  'fact.actionId': '动作',
  'fact.actorRole': '谁做这个动作',
  'fact.targetRole': '动作交到谁手里',
  'fact.propId': '道具',
  'fact.propLabel': '道具在游戏里的名字',
  'fact.approvedForGift': '确认这件事真的发生过',
  'fact.closingText': '落款原话',
  'fact.photoAssetId': '回忆照片',
};
function formatAnswerFieldErrors(fieldErrors, cards = null) {
  if (!fieldErrors?.length) return '';
  const items = [];
  for (const x of fieldErrors) {
    const raw = String(x.field || '');
    const m = raw.match(/^facts\[(\d+)\](?:\.(.+))?$/);
    if (m) {
      const sub = m[2] ? (ANSWER_FIELD_LABELS[`fact.${m[2]}`] || m[2]) : '';
      items.push(`第 ${Number(m[1]) + 1} 幕${sub ? `（${sub}）` : ''}：${x.message}`);
      continue;
    }
    if (cards?.length && raw.startsWith('fact.')) {
      const matchedBeats = [];
      cards.forEach((card, idx) => {
        const get = (k) => card.querySelector(`[data-f=${k}]`)?.value ?? '';
        if (raw === 'fact.targetRole' && get('actorRole') === get('targetRole')) matchedBeats.push(idx + 1);
        else if (raw === 'fact.approvedForGift' && !card.querySelector('[data-f=approved]')?.checked) matchedBeats.push(idx + 1);
      });
      const sub = ANSWER_FIELD_LABELS[raw] || raw;
      const prefix = matchedBeats.length ? `第 ${matchedBeats.join('、')} 幕（${sub}）` : sub;
      const line = `${prefix}：${x.message}`;
      if (!items.includes(line)) items.push(line);
      continue;
    }
    items.push(`${ANSWER_FIELD_LABELS[raw] || raw}：${x.message}`);
  }
  return `<ul>${items.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>`;
}

function combosFromCatalog(cat) {
  const raw = cat?.answerCombos;
  if (Array.isArray(raw) && raw.length && raw.every((s) => s && s.sceneId && Array.isArray(s.actions))) {
    return {
      scenes: raw.map((s) => [s.sceneId, s.sceneLabel || s.sceneId]),
      actions: Object.fromEntries(raw.map((s) => [s.sceneId, s.actions.map((a) => [a.actionId, a.actionLabel || a.actionId])])),
      props: Object.fromEntries(raw.map((s) => [s.sceneId, s.actions.flatMap((a) => (a.props || []).map((p) => [p.propId, p.propLabel || p.propId]))])),
    };
  }
  return { scenes: SCENES, actions: ACTIONS, props: PROPS };
}
// 揭示时机下拉：旧草稿的 on_enter 只作为已失效的当前值展示，不再出现在可选项里。
function revealOptions(current) {
  const legacy = current === 'on_enter';
  return `${legacy ? `<option value="on_enter" selected>${REVEAL_LEGACY.on_enter}</option>` : ''}${REVEAL.map(([v, t]) => `<option value="${v}" ${current === v ? 'selected' : ''}>${t}</option>`).join('')}`;
}
function questionMulti(qb, qid, selected, { idPrefix, testid }) {
  const q = qb.questions.find((x) => x.id === qid);
  if (!q) return '';
  return `<fieldset class="field" data-testid="${testid}"><legend>${esc(q.text)} <span class="hint">可多选</span></legend>
    ${q.options.map((o) => `<label class="check"><input type="checkbox" id="${idPrefix}-${o.id}" data-q29="${esc(o.id)}" data-testid="${testid}-${esc(o.id)}" ${selected.includes(o.id) ? 'checked' : ''}> ${esc(o.label)}</label>`).join('')}</fieldset>`;
}

// 目录里每个地点只有一个动作、一件道具（answer-combos 只有三组合），所以「道具」永远是单选项：
// 给一个只有一项的下拉点开是空的，看起来像没加载出来。单选项改成一句固定说明，propId 仍随 hidden input 提交。
// 单幕与多幕共用这一份渲染（id 可选：单幕提交读 #answer-prop，多幕按 data-f 取值）。
function propFieldHtml(list, currentId, { id = '', testid = '' } = {}) {
  const def = list.find((x) => x[0] === currentId)?.[1] || list[0]?.[1] || '';
  const attrs = `${id ? ` id="${id}"` : ''}${testid ? ` data-testid="${testid}"` : ''}`;
  if (list.length <= 1) {
    return `<label>道具</label><input type="hidden" data-f="propId"${attrs} value="${esc(list[0]?.[0] || currentId)}"><p class="muted" data-prop-fixed style="margin:0">${esc(def)}<span class="hint"> 这个地点固定用这一件</span></p>`;
  }
  return `<label>道具</label><select data-f="propId"${attrs}>${list.map(([v, t]) => `<option value="${v}" ${currentId === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
}

export async function answerToGameView(main, { draftId } = {}) {
  const { ensureSession } = await import('./core.js');
  await ensureSession();
  const cat = await catalog();
  if (!cat.capabilities?.answerToGameEnabled) {
    main.innerHTML = `<div class="wrap app"><div class="notice error" role="alert">新的“答案变游戏”流程还没有开启。</div><p><a href="${href('/create')}" data-link>返回制作入口</a></p></div>`;
    return;
  }
  let draft;
  if (draftId) draft = await api('GET', `/drafts/${draftId}`);
  else {
    const remembered = sessionStorage.getItem('gift:answer-draft');
    if (remembered) { try { draft = await api('GET', `/drafts/${remembered}`); } catch { draft = null; } }
    if (!draft || draft.flowVersion !== FLOW) {
      draft = await api('POST', '/drafts', { plan: 'free', flowVersion: FLOW });
      track('capture_start', { contentKind: FLOW });
    }
    sessionStorage.setItem('gift:answer-draft', draft.id);
    history.replaceState({}, '', href(`/create/answer-to-game/${draft.id}`));
  }
  if (draft.flowVersion !== FLOW) {
    main.innerHTML = `<div class="wrap app"><div class="notice error" role="alert">这份草稿不是“答案变游戏”流程。</div><p><a href="${href('/create')}" data-link>返回制作入口</a></p></div>`;
    return;
  }
  // 入口路由护栏：多幕草稿（facts > 1）必须进多幕编辑器，避免在单幕表单里把多幕数据当 fact 覆盖保存
  if (draft.facts?.length > 1) {
    history.replaceState({}, '', href(`/create/answer-to-game/multi/${draft.id}`));
    return answerMultiView(main, { draftId: draft.id });
  }
  renderForm(main, draft, cat);
}

function optionValue(answers, qid) {
  const a = (answers || []).find((x) => x.questionId === qid);
  if (!a || a.state !== 'answered') return '';
  if (typeof a.value === 'string') return a.value;
  if (Array.isArray(a.value) && a.value.length === 1) return a.value[0];
  return '';
}
function optionValues(answers, qid) {
  const a = (answers || []).find((x) => x.questionId === qid);
  if (!a || a.state !== 'answered') return [];
  const raw = Array.isArray(a.value) ? a.value : a.value != null ? [a.value] : [];
  return raw.map((v) => (typeof v === 'string' ? v : v && typeof v === 'object' ? String(v.optionId ?? '') : '')).filter(Boolean);
}
function questionSelect(qb, qid, current) {
  const q = qb.questions.find((x) => x.id === qid);
  if (!q) return '';
  return `<div class="field" data-testid="answer-field-${qid}"><label for="answer-${qid}">${esc(q.text)}</label>
    <select id="answer-${qid}" data-answer="${qid}"><option value="">跳过</option>${q.options.map((o) => `<option value="${esc(o.id)}" ${current === o.id ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></div>`;
}

function validateMultiPhotoFile(f) {
  if (!f) return null;
  if (/heic|heif/i.test(f.type) || /\.(heic|heif)$/i.test(f.name)) {
    return '暂不支持 HEIC/HEIF 照片（服务器转换还没有经过手机实测）。请在相册里选择“兼容格式”或截图后上传 JPEG/PNG。其他内容都还在。';
  }
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) {
    return '只支持 JPEG、PNG、WebP 图片。';
  }
  if (f.size > 10 * 1024 * 1024) {
    return `这张图片有 ${(f.size / 1048576).toFixed(1)} MB，需要小于 10 MB。`;
  }
  return null;
}
function paintCount(inputEl, countEl, max) {
  if (!inputEl || !countEl) return;
  const n = cp(inputEl.value);
  countEl.textContent = `${n}/${max}`;
  countEl.style.color = n > max ? 'var(--error)' : '';
}
function bindCount(inputEl, countEl, max) {
  if (!inputEl || !countEl) return;
  const fn = () => paintCount(inputEl, countEl, max);
  fn();
  inputEl.addEventListener('input', fn);
  return fn;
}

function renderForm(main, draft, cat) {
  const combos = combosFromCatalog(cat);
  const f = draft.fact || {};
  const scene = f.sceneId || 'campus_entry';
  const action = f.actionId || (combos.actions[scene] || combos.actions.campus_entry)[0][0];
  const prop = f.propId || (combos.props[scene] || combos.props.campus_entry)[0][0];
  const actor = f.actorRole || 'sender';
  const target = f.targetRole || 'recipient';
  // 名字留空就用默认名（服务端按 propId 回填）；只有真的写过别的名字才预填，不让用户以为「必须先发现预填值能改」
  const propDefault = (combos.props[scene] || []).find((x) => x[0] === prop)?.[1] || (combos.props[scene] || [])[0]?.[1] || '';
  const propNamed = f.propLabel && f.propLabel !== propDefault ? f.propLabel : '';
  const acceptedRain = (f.acceptedFallbacks || []).some((x) => x.code === 'ATMOSPHERE_UNSUPPORTED' && x.choice === 'default_lighting');
  const answers = draft.answers || [];
  const q29Sel = optionValues(answers, 'Q29');
  const legacyReveal = f.revealAt === 'on_enter';
  main.innerHTML = `<div class="wrap app" style="max-width:880px">
    <span class="chip">答案变游戏</span>
    <h1>先确认<em>这件真事</em></h1>
    <p class="muted">下面的地点、动作、方向、道具都由你明确选择。系统不会从原话里猜人物关系，也不会把雨自动变成伞。</p>
    <div class="notice" role="note"><b>只写你们之间真的发生过的小事。</b>在最终确认发布之前，这份礼物只有你自己能看见。</div>
    <div class="card" style="margin:20px 0">
      <h2 style="font-size:var(--fs-l)">两个人</h2>
      <div class="grid2">
        <div class="field"><label for="answer-recipient">对方的称呼 <span class="count" data-count="answer-recipient"></span></label><input id="answer-recipient" type="text" maxlength="20" placeholder="比如：小满" value="${esc(draft.names?.recipient || '')}" data-testid="answer-recipient"></div>
        <div class="field"><label for="answer-sender">你的称呼 <span class="count" data-count="answer-sender"></span></label><input id="answer-sender" type="text" maxlength="20" placeholder="比如：阿禾" value="${esc(draft.names?.sender || '')}" data-testid="answer-sender"></div>
      </div>
      <div class="field"><label for="answer-quote">当时的原话或具体动作 <span class="hint">1–500 字，原样保存</span> <span class="count" data-count="answer-quote"></span></label><textarea id="answer-quote" maxlength="500" placeholder="比如：那天在校门口，你把刚买的柠檬茶递到我手里。" data-testid="answer-quote">${esc(f.quote || '')}</textarea></div>
    </div>

    <div class="card" style="margin:20px 0">
      <h2 style="font-size:var(--fs-l)">事实：游戏里真的发生什么</h2>
      <div class="grid2">
        <div class="field"><label for="answer-scene">地点</label><select id="answer-scene" data-testid="answer-scene">${combos.scenes.map(([v, t]) => `<option value="${v}" ${scene === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div class="field"><label for="answer-action">动作</label><select id="answer-action" data-testid="answer-action">${(combos.actions[scene] || []).map(([v, t]) => `<option value="${v}" ${action === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div class="field"><label for="answer-actor">谁做这个动作</label><select id="answer-actor" data-testid="answer-actor">${['sender', 'recipient'].map((v) => `<option value="${v}" ${actor === v ? 'selected' : ''}>${ROLE_LABEL[v]}</option>`).join('')}</select></div>
        <div class="field"><label for="answer-target">动作交到谁手里</label><select id="answer-target" data-testid="answer-target">${['sender', 'recipient'].map((v) => `<option value="${v}" ${target === v ? 'selected' : ''}>${ROLE_LABEL[v]}</option>`).join('')}</select></div>
        <div class="field" id="answer-prop-field" data-prop-field>${propFieldHtml(combos.props[scene] || [], prop, { id: 'answer-prop', testid: 'answer-prop' })}</div>
        <div class="field"><label for="answer-prop-label">道具在游戏里的名字 <span class="hint">只改文字和相册标题；画面里固定是这个地点的道具</span> <span class="count" data-count="answer-prop-label"></span></label><input id="answer-prop-label" type="text" maxlength="12" placeholder="${esc(propDefault)}" value="${esc(propNamed)}" data-testid="answer-prop-label"></div>
        <div class="field"><label for="answer-reveal">原话什么时候出现</label><select id="answer-reveal" data-testid="answer-reveal">${revealOptions(f.revealAt || 'after_action')}</select></div>
      </div>
      ${legacyReveal ? `<div class="notice error" role="alert" data-testid="answer-reveal-legacy">${REVEAL_LEGACY_NOTICE}</div>` : ''}
      ${f.photoAssetId ? '<p class="muted" data-testid="answer-photo-keep">已关联 1 张回忆照片（本次只改文字会继续保留；如需更换照片请在多幕编辑页操作）。</p>' : ''}
      <label class="check" style="min-height:44px"><input type="checkbox" id="answer-approved" ${f.approvedForGift === true ? 'checked' : ''} data-testid="answer-approved"> 这件事真的发生过，我允许把它放进这份礼物</label>
      <div class="field" style="margin-top:14px"><label for="answer-closing">落款原话 <span class="hint">可选；留空则使用默认简短寄语</span> <span class="count" data-count="answer-closing"></span></label><textarea id="answer-closing" maxlength="500" placeholder="留空也可以：信纸上会放一句温和的默认寄语。" data-testid="answer-closing">${esc(f.closingText || '')}</textarea></div>
    </div>

    <div class="card" style="margin:20px 0">
      <h2 style="font-size:var(--fs-l)">四个偏好</h2>
      <p class="muted">偏好只改变框架、氛围、候选和结尾，不改上面的私人事实。</p>
      <div class="grid2">${QIDS.map((qid) => questionSelect(cat.questionBank, qid, optionValue(answers, qid))).join('')}</div>
      <label class="check" style="min-height:44px"><input type="checkbox" id="answer-rain-fallback" ${acceptedRain ? 'checked' : ''} data-testid="answer-rain-fallback"> 如果选中雨天但雨景未就绪，我接受改用默认光照；不要添加雨伞</label>
      ${questionMulti(cat.questionBank, 'Q29', q29Sel, { idPrefix: 'answer-q29', testid: 'answer-q29' })}
      <p class="muted">排除项机器不能自动识别，需要你逐项核对：生成计划后在核对页逐项勾选确认，确认前不能生成或发布。</p>
    </div>

    <div id="answer-form-err"></div>
    <div class="btn-row"><a class="btn" href="${href('/create')}" data-link>返回</a><button class="btn primary" type="button" id="answer-preview" data-testid="answer-resolve">生成并核对计划</button></div>
    <p class="muted">这一步只生成计划，不制作作品，也不会发布或发送。</p>
  </div>`;

  for (const [id, max] of [['answer-recipient', 20], ['answer-sender', 20], ['answer-quote', 500], ['answer-prop-label', 12], ['answer-closing', 500]]) {
    bindCount($(`#${id}`), $(`[data-count="${id}"]`), max);
  }

  let propDefaultNow = propDefault;
  const syncFacts = () => {
    const s = $('#answer-scene').value;
    const acts = combos.actions[s] || [];
    const props = combos.props[s] || [];
    $('#answer-action').innerHTML = acts.map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
    // 道具字段组跟着地点重画（单选项时是固定说明，多选项时是下拉）
    const propField = $('#answer-prop-field');
    if (propField) propField.innerHTML = propFieldHtml(props, props[0]?.[0] || '', { id: 'answer-prop', testid: 'answer-prop' });
    // 换地点只换默认名：用户自己写过的名字要留住，否则「柠檬茶」会被静默改成新地点的默认名
    const pEl = $('#answer-prop-label');
    const typed = pEl.value.trim();
    const keep = !!typed && typed !== propDefaultNow;
    const nextDefault = props[0]?.[1] || '';
    pEl.placeholder = nextDefault;
    if (!keep) pEl.value = '';
    propDefaultNow = nextDefault;
    paintCount(pEl, $('[data-count="answer-prop-label"]'), 12);
    if (keep) toast('地点换了，道具名先留着；不改就按新地点的默认名字。');
  };
  $('#answer-scene').addEventListener('change', syncFacts);

  $('#answer-preview').addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true; b.textContent = '正在核对…';
    const err = $('#answer-form-err'); err.innerHTML = '';
    try {
      const selected = {};
      for (const qid of QIDS) selected[qid] = $(`#answer-${qid}`).value;
      const sceneId = $('#answer-scene').value;
      const q29 = $$('#main [data-q29]').filter((el) => el.checked).map((el) => el.dataset.q29);
      // 四个偏好题全部可跳过（下拉选「跳过」即可）：只把真正选了的题放进 answers；跳过的题不放，由服务端按 OPTIONAL_QUESTION_SKIPPED 记录
      const answers = QIDS.filter((qid) => selected[qid]).map((qid) => ({ questionId: qid, value: selected[qid], state: 'answered', memoryId: 'm01' }));
      if (q29.length) answers.push({ questionId: 'Q29', value: q29, state: 'answered', memoryId: 'm01' });
      const acceptedFallbacks = selected.Q10 === 'q10.rainy' && $('#answer-rain-fallback').checked ? [{ memoryId: 'm01', code: 'ATMOSPHERE_UNSUPPORTED', choice: 'default_lighting' }] : [];
      const fact = { memoryId: 'm01', quote: $('#answer-quote').value, sceneId, actionId: $('#answer-action').value,
        actorRole: $('#answer-actor').value, targetRole: $('#answer-target').value, propId: $('#answer-prop').value,
        propLabel: $('#answer-prop-label').value, approvedForGift: $('#answer-approved').checked, revealAt: $('#answer-reveal').value,
        closingText: $('#answer-closing').value,
        // 只发文本也要带上已保存的照片引用，避免空 photoAssetId 覆盖清掉旧照片
        photoAssetId: f.photoAssetId || null, acceptedFallbacks };
      const d = await api('PATCH', `/drafts/${draft.id}`, {
        names: { sender: $('#answer-sender').value, recipient: $('#answer-recipient').value },
        answers, fact,
      }, { headers: { 'if-match': String(draft.revision) } });
      sessionStorage.setItem('gift:answer-draft', d.id);
      toast('草稿已保存，正在打开礼物核对页');
      go(`/create/answer-to-game/${d.id}/plan`);
    } catch (ex) {
      const fields = formatAnswerFieldErrors(ex.fieldErrors);
      err.innerHTML = `<div class="notice error" role="alert"><b>${esc(ex.message)}</b>${fields}</div>`;
      b.disabled = false; b.textContent = '生成并核对计划';
    }
  });
}

export async function answerMultiView(main, { draftId } = {}) {
  const { ensureSession } = await import('./core.js');
  await ensureSession();
  const cat = await catalog();
  if (!cat.capabilities?.answerToGameEnabled) {
    main.innerHTML = `<div class="wrap app"><div class="notice error" role="alert">新的“答案变游戏”流程还没有开启。</div></div>`;
    return;
  }
  let draft;
  if (draftId) draft = await api('GET', `/drafts/${draftId}`);
  else {
    const remembered = sessionStorage.getItem('gift:answer-multi-draft');
    if (remembered) { try { draft = await api('GET', `/drafts/${remembered}`); } catch { draft = null; } }
    if (!draft || draft.flowVersion !== FLOW) draft = await api('POST', '/drafts', { plan: 'free', flowVersion: FLOW });
    sessionStorage.setItem('gift:answer-multi-draft', draft.id);
    history.replaceState({}, '', href(`/create/answer-to-game/multi/${draft.id}`));
  }
  if (draft.flowVersion !== FLOW) {
    main.innerHTML = `<div class="wrap app"><div class="notice error" role="alert">这份草稿不是“答案变游戏”流程。</div><p><a href="${href('/create')}" data-link>返回制作入口</a></p></div>`;
    return;
  }
  // 单幕草稿（只有 fact、没有 facts）回单幕编辑器，避免多幕空表单把已有单幕事实整体覆盖
  if (!draft.facts?.length && draft.fact) {
    history.replaceState({}, '', href(`/create/answer-to-game/${draft.id}`));
    return answerToGameView(main, { draftId: draft.id });
  }
  const combos = combosFromCatalog(cat);
  let beats = draft.facts?.length >= 2
    ? draft.facts.map((b) => ({ ...b }))
    : draft.facts?.length === 1
      ? [{ ...draft.facts[0] }, { memoryId: 'm02' }]
      : [1, 2].map((i) => ({ memoryId: `m0${i}` }));
  // 照片按幕关联（facts[i].photoAssetId ↔ 该幕 memoryId）：未替换时逐幕保留引用，主动替换只改选中幕
  const photoByBeat = beats.map((b) => b.photoAssetId || null);
  // 点过「移除这张照片」的幕：提交时该幕仍无照片才带 removePhoto: true（期间换了新照片则只发新 id）
  const removePhotoSet = new Set();
  const photoSummaryText = () => {
    const active = photoByBeat.slice(0, beats.length);
    return active.some(Boolean)
      ? `已关联照片：${active.map((v, i) => (v ? `第 ${i + 1} 幕` : null)).filter(Boolean).join('、')}（重新选择图片并保存即可替换）。`
      : '还没有照片。';
  };
  const answers = draft.answers || [];
  const option = (qid) => optionValue(answers, qid);
  const q29Sel = optionValues(answers, 'Q29');
  const acceptedRain = beats.some((b) => (b.acceptedFallbacks || []).some((x) => x.code === 'ATMOSPHERE_UNSUPPORTED' && x.choice === 'default_lighting'));
  const initialClosing = beats[beats.length - 1]?.closingText || beats.find((x) => x.closingText)?.closingText || '';
  const beatCardHtml = (b, i) => {
    const sc = b.sceneId || 'campus_entry';
    const actList = combos.actions[sc] || combos.actions.campus_entry;
    const propList = combos.props[sc] || combos.props.campus_entry;
    const act = b.actionId || actList[0]?.[0] || '';
    const prp = b.propId || propList[0]?.[0] || '';
    const actor = b.actorRole || 'sender';
    const target = b.targetRole || 'recipient';
    const propDefault = propList.find((x) => x[0] === prp)?.[1] || propList[0]?.[1] || '';
    // 名字留空就用默认名（服务端按 propId 回填）；只有真的写过别的名字才预填，不让用户以为「必须先发现预填值能改」
    const propNamed = b.propLabel && b.propLabel !== propDefault ? b.propLabel : '';
    return `<div class="card beat-card" data-beat="${i}" data-prop-default="${esc(propDefault)}" style="margin:16px 0">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px"><h2 style="margin:0;font-size:var(--fs-l)">第 ${i + 1} 幕</h2>${i === 2 ? '<button type="button" class="btn small" id="multi-rm-beat" data-testid="multi-rm-beat">移除第 3 幕</button>' : ''}</div>
      <div class="field"><label>当时的原话或具体动作 <span class="hint">1–500 字，原样保存</span> <span class="count" data-bcount="quote"></span></label><textarea data-f="quote" maxlength="500" placeholder="比如：那天在校门口，你把刚买的柠檬茶递到我手里。">${esc(b.quote || '')}</textarea></div>
      <div class="grid2">
        <div class="field"><label>地点</label><select data-f="sceneId">${combos.scenes.map(([v, t]) => `<option value="${v}" ${sc === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div class="field"><label>动作</label><select data-f="actionId">${actList.map(([v, t]) => `<option value="${v}" ${act === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div class="field"><label>谁做这个动作</label><select data-f="actorRole">${['sender', 'recipient'].map((v) => `<option value="${v}" ${actor === v ? 'selected' : ''}>${ROLE_LABEL[v]}</option>`).join('')}</select></div>
        <div class="field"><label>动作交到谁手里</label><select data-f="targetRole">${['sender', 'recipient'].map((v) => `<option value="${v}" ${target === v ? 'selected' : ''}>${ROLE_LABEL[v]}</option>`).join('')}</select></div>
        <div class="field" data-prop-field>${propFieldHtml(propList, prp)}</div>
        <div class="field"><label>道具在游戏里的名字 <span class="hint">只改文字和相册标题；画面里固定是这个地点的道具</span> <span class="count" data-bcount="propLabel"></span></label><input type="text" data-f="propLabel" maxlength="12" placeholder="${esc(propDefault)}" value="${esc(propNamed)}"></div>
        <div class="field"><label>原话什么时候出现</label><select data-f="revealAt" data-testid="multi-reveal-${i}">${revealOptions(b.revealAt || 'after_action')}</select></div>
      </div>
      ${b.revealAt === 'on_enter' ? `<div class="notice error" role="alert" data-testid="multi-reveal-legacy-${i}">${REVEAL_LEGACY_NOTICE}</div>` : ''}
      ${photoByBeat[i] ? `<div data-photo-slot="${i}"><p class="muted" data-testid="multi-photo-keep-${i}">这一幕已放好 1 张回忆照片（不重新上传会继续保留）。</p><button type="button" class="btn small" data-testid="multi-photo-remove-${i}" data-photo-remove="${i}">移除这张照片</button></div>` : ''}
      <label class="check"><input type="checkbox" data-f="approved" ${b.approvedForGift ? 'checked' : ''}> 这一幕真的发生过，我允许把它放进这份礼物</label>
    </div>`;
  };
  main.innerHTML = `<div class="wrap app" style="max-width:1000px">
    <span class="chip">多幕定制</span><h1>把几件小事<em>按顺序放好</em></h1>
    <p class="muted">每幕独立保存当时的原话、动作、方向和道具（支持 2–3 幕${!draft.facts?.length || draft.facts.length <= 1 ? '；如果只有 1 幕，可点下方「返回单幕」' : ''}）。可选照片按幕关联，默认挂在最后一幕。</p>
    <div class="card"><h2>两个人</h2><div class="grid2">
      <div class="field"><label for="multi-recipient">对方的称呼 <span class="count" data-count="multi-recipient"></span></label><input id="multi-recipient" type="text" maxlength="20" placeholder="比如：小满" value="${esc(draft.names?.recipient || '')}"></div>
      <div class="field"><label for="multi-sender">你的称呼 <span class="count" data-count="multi-sender"></span></label><input id="multi-sender" type="text" maxlength="20" placeholder="比如：阿禾" value="${esc(draft.names?.sender || '')}"></div>
    </div></div>
    <div id="multi-beats"></div>
    <div class="btn-row" id="multi-add-row" style="margin:0 0 16px"><button type="button" class="btn small" id="multi-add-beat" data-testid="multi-add-beat">+ 再加第 3 幕</button><span class="muted">默认 2 幕即可生成；如果还有第 3 件小事，可以再加一幕。</span></div>
    <div class="card" style="margin:16px 0"><h2>四个偏好</h2>
      <p class="muted">偏好只改变框架、氛围、候选和结尾，不改上面的私人事实。</p>
      <div class="grid2">${QIDS.map((qid) => questionSelect(cat.questionBank, qid, option(qid))).join('')}</div>
      <label class="check"><input type="checkbox" id="multi-rain-fallback" ${acceptedRain ? 'checked' : ''}> 如果选中雨天但雨景未就绪，我接受改用默认光照；不要添加雨伞</label>
      ${questionMulti(cat.questionBank, 'Q29', q29Sel, { idPrefix: 'multi-q29', testid: 'multi-q29' })}
      <p class="muted">排除项机器不能自动识别，需要你逐项核对：生成计划后在核对页逐项勾选确认，确认前不能生成或发布。</p>
    </div>
    <div class="card" style="margin:16px 0">
      <h2 style="font-size:var(--fs-l)">回忆照片与结尾落款</h2>
      <div class="field"><label>回忆照片 <span class="hint">可选，JPEG / PNG / WebP，小于 10 MB，默认挂最后一幕</span></label>
        <div class="btn-row" style="margin:6px 0 0;gap:12px"><label class="btn small file-btn">选择图片<input type="file" accept="image/jpeg,image/png,image/webp" id="multi-photo" data-testid="multi-photo"></label><span class="muted" id="multi-photo-name">未选择新图片</span></div>
        <div id="multi-photo-err" role="alert"></div>
      </div>
      <div class="field"><label for="multi-photo-beat">照片挂到第几幕</label>
        <select id="multi-photo-beat" data-testid="multi-photo-beat"></select>
        <p class="muted" data-testid="multi-photo-summary" id="multi-photo-summary" style="margin-top:6px">${photoSummaryText()}</p>
      </div>
      <div class="field" style="margin-bottom:0"><label for="multi-closing">落款原话 <span class="hint">可选；留空则使用默认简短寄语</span> <span class="count" data-count="multi-closing"></span></label><textarea id="multi-closing" maxlength="500" placeholder="留空也可以：信纸上会放一句温和的默认寄语。" data-testid="multi-closing">${esc(initialClosing)}</textarea></div>
    </div>
    <div id="multi-err"></div>
    <div class="btn-row">${!draft.facts?.length || draft.facts.length <= 1 ? `<a class="btn" href="${href(`/create/answer-to-game/${draft.id}`)}" data-link data-testid="multi-to-single">返回单幕</a>` : `<a class="btn" href="${href('/create')}" data-link data-testid="multi-to-create">返回制作入口</a>`}<button class="btn primary" type="button" id="multi-submit" data-testid="multi-submit">生成并核对计划</button></div>
    <p class="muted">这一步只生成计划，不制作作品，也不会发布或发送。</p>
  </div>`;

  for (const [id, max] of [['multi-recipient', 20], ['multi-sender', 20], ['multi-closing', 500]]) {
    bindCount($(`#${id}`), $(`[data-count="${id}"]`), max);
  }

  const snapshotBeatsFromDom = () => {
    const cards = $$('#multi-beats [data-beat]');
    if (!cards.length) return;
    beats = cards.map((card, i) => {
      const get = (k) => card.querySelector(`[data-f=${k}]`)?.value ?? '';
      return {
        memoryId: `m0${i + 1}`,
        quote: get('quote'),
        sceneId: get('sceneId'),
        actionId: get('actionId'),
        actorRole: get('actorRole'),
        targetRole: get('targetRole'),
        propId: get('propId'),
        propLabel: get('propLabel'),
        revealAt: get('revealAt'),
        approvedForGift: !!card.querySelector('[data-f=approved]')?.checked,
      };
    });
  };
  let photoBeatManuallyChosen = false;
  const syncPhotoBeatSelect = () => {
    const sel = $('#multi-photo-beat');
    if (!sel) return;
    const prev = Number(sel.value);
    const chosen = photoBeatManuallyChosen && Number.isInteger(prev) && prev >= 0 && prev < beats.length ? prev : beats.length - 1;
    sel.innerHTML = beats.map((_, j) => `<option value="${j}" ${j === chosen ? 'selected' : ''}>第 ${j + 1} 幕</option>`).join('');
    const sum = $('#multi-photo-summary');
    if (sum) sum.textContent = photoSummaryText();
  };
  $('#multi-photo-beat')?.addEventListener('change', () => { photoBeatManuallyChosen = true; });
  $('#multi-photo')?.addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    const lbl = $('#multi-photo-name');
    const photoErrEl = $('#multi-photo-err');
    const errEl = $('#multi-err');
    if (lbl) lbl.textContent = f ? `已选择：${f.name}` : '未选择新图片';
    const fileErr = validateMultiPhotoFile(f);
    if (photoErrEl) photoErrEl.innerHTML = fileErr ? `<div class="notice error" style="margin-top:10px">${esc(fileErr)}</div>` : '';
    if (!fileErr && errEl) errEl.innerHTML = '';
  });

  const renderBeats = () => {
    $('#multi-beats').innerHTML = beats.map((b, i) => beatCardHtml(b, i)).join('');
    $('#multi-add-row').hidden = beats.length >= 3;
    syncPhotoBeatSelect();
    $$('#multi-beats [data-beat]').forEach((card) => {
      const qEl = card.querySelector('[data-f=quote]');
      const qCnt = card.querySelector('[data-bcount=quote]');
      const pEl = card.querySelector('[data-f=propLabel]');
      const pCnt = card.querySelector('[data-bcount=propLabel]');
      bindCount(qEl, qCnt, 500);
      bindCount(pEl, pCnt, 12);
      const scene = card.querySelector('[data-f=sceneId]');
      scene.addEventListener('change', () => {
        const s = scene.value;
        const acts = combos.actions[s] || [];
        const props = combos.props[s] || [];
        card.querySelector('[data-f=actionId]').innerHTML = acts.map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
        // 道具字段组跟着地点重画（单选项时是固定说明，多选项时是下拉）
        const propField = card.querySelector('[data-prop-field]');
        if (propField) propField.innerHTML = propFieldHtml(props, props[0]?.[0] || '');
        // 换地点只换默认名：用户自己写过的名字要留住，否则「柠檬茶」会被静默改成新地点的默认名
        const prevDefault = card.dataset.propDefault || '';
        const typed = pEl.value.trim();
        const keep = !!typed && typed !== prevDefault;
        const nextDefault = props[0]?.[1] || '';
        pEl.placeholder = nextDefault;
        if (!keep) pEl.value = '';
        card.dataset.propDefault = nextDefault;
        paintCount(pEl, pCnt, 12);
        if (keep) toast('地点换了，道具名先留着；不改就按新地点的默认名字。');
      });
    });
    $$('#multi-beats [data-photo-remove]').forEach((btn) => btn.addEventListener('click', () => {
      const i = Number(btn.dataset.photoRemove);
      photoByBeat[i] = null;
      removePhotoSet.add(i);
      const slot = $(`[data-photo-slot="${i}"]`);
      if (slot) slot.innerHTML = '<p class="muted">已标记移除这张照片（保存后生效；这期间重新上传会给这一幕换上新照片）。</p>';
      const sum = $('#multi-photo-summary');
      if (sum) sum.textContent = photoSummaryText();
    }));
    $('#multi-rm-beat')?.addEventListener('click', () => {
      snapshotBeatsFromDom();
      if (beats.length <= 2) return;
      beats.pop();
      photoByBeat.length = beats.length;
      removePhotoSet.delete(2);
      renderBeats();
    });
  };
  $('#multi-add-beat')?.addEventListener('click', () => {
    snapshotBeatsFromDom();
    if (beats.length >= 3) return;
    beats.push({ memoryId: `m0${beats.length + 1}` });
    photoByBeat[beats.length - 1] = null;
    renderBeats();
  });
  renderBeats();

  $('#multi-submit').addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true; b.textContent = '正在核对…';
    const err = $('#multi-err'); err.innerHTML = '';
    const photoErrEl = $('#multi-photo-err'); if (photoErrEl) photoErrEl.innerHTML = '';
    const cards = $$('#multi-beats [data-beat]');
    try {
      const file = $('#multi-photo')?.files?.[0];
      const fileErr = validateMultiPhotoFile(file);
      if (fileErr) {
        if (photoErrEl) photoErrEl.innerHTML = `<div class="notice error" style="margin-top:10px">${esc(fileErr)}</div>`;
        err.innerHTML = `<div class="notice error" role="alert">${esc(fileErr)}</div>`;
        b.disabled = false; b.textContent = '生成并核对计划';
        return;
      }
      const selected = {}; for (const qid of QIDS) selected[qid] = $(`#answer-${qid}`).value;
      const rainFallback = selected.Q10 === 'q10.rainy' && $('#multi-rain-fallback').checked;
      // 落款原话是作者自己的话：填了就放进最后一幕的 closingText，没填就留空字符串（默认简短寄语由服务端处理）
      const closingVal = $('#multi-closing').value;
      // 四个偏好题全部可跳过（下拉选「跳过」即可）：只把真正选了的题放进 answers；跳过的题不放
      const answers = QIDS.filter((qid) => selected[qid]).map((qid) => ({ questionId: qid, value: selected[qid], state: 'answered', memoryId: 'm01' }));
      const q29 = $$('#main [data-q29]').filter((el) => el.checked).map((el) => el.dataset.q29);
      if (q29.length) answers.push({ questionId: 'Q29', value: q29, state: 'answered', memoryId: 'm01' });
      const namesPayload = { sender: $('#multi-sender').value, recipient: $('#multi-recipient').value };
      const buildFacts = ({ unbindAllPhotos = false } = {}) => cards.map((card, i) => {
        const get = (k) => card.querySelector(`[data-f=${k}]`).value;
        const pid = unbindAllPhotos ? null : (photoByBeat[i] || null);
        const rm = unbindAllPhotos ? true : (!pid && removePhotoSet.has(i));
        return {
          memoryId: `m0${i + 1}`, quote: get('quote'), sceneId: get('sceneId'), actionId: get('actionId'),
          actorRole: get('actorRole'), targetRole: get('targetRole'), propId: get('propId'), propLabel: get('propLabel'),
          approvedForGift: card.querySelector('[data-f=approved]').checked, revealAt: get('revealAt'),
          closingText: i === cards.length - 1 ? closingVal : '',
          photoAssetId: pid,
          ...(rm ? { removePhoto: true } : {}),
          acceptedFallbacks: rainFallback ? [{ memoryId: `m0${i + 1}`, code: 'ATMOSPHERE_UNSUPPORTED', choice: 'default_lighting' }] : [],
        };
      });
      const serverBoundIds = (draft.facts || []).map((x) => x?.photoAssetId).filter(Boolean);
      const liveMemAssetIds = (draft.assets || []).filter((a) => a.purpose === 'memory_photo' && a.state !== 'rejected').map((a) => a.id);
      const oldPhotoIds = [...new Set([...serverBoundIds, ...liveMemAssetIds])];

      if (file) {
        // 免费短篇同时只能有 1 张回忆照片：上传新图前先解绑草稿已关联的旧照片，再释放未冻结进快照的旧资产额度
        if (serverBoundIds.length > 0 || removePhotoSet.size > 0) {
          draft = await api('PATCH', `/drafts/${draft.id}`, {
            names: namesPayload, answers, facts: buildFacts({ unbindAllPhotos: true }),
          }, { headers: { 'if-match': String(draft.revision) } });
          for (let k = 0; k < photoByBeat.length; k++) photoByBeat[k] = null;
          removePhotoSet.clear();
        }
        for (const oldId of oldPhotoIds) {
          try { await api('DELETE', `/assets/${oldId}`); } catch { /* 已被历史快照冻结时返回 422，解绑后已不占当前额度 */ }
        }
        const start = await api('POST', '/assets/uploads', { draftId: draft.id, purpose: 'memory_photo', mime: file.type, bytes: file.size });
        const buf = await file.arrayBuffer();
        const put = await fetch(start.uploadTarget.url, { method: 'PUT', body: buf, headers: { ...start.uploadTarget.headers, 'x-csrf-token': csrfToken() }, credentials: 'same-origin' });
        if (!put.ok) throw new ApiFail(put.status, { message: '照片上传失败' });
        const sumHex = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((x) => x.toString(16).padStart(2, '0')).join('');
        const done = await api('POST', `/assets/${start.assetId}/complete`, { checksum: sumHex });
        const idx = Math.min(Math.max(Number($('#multi-photo-beat')?.value ?? cards.length - 1), 0), cards.length - 1);
        for (let k = 0; k < photoByBeat.length; k++) photoByBeat[k] = k === idx ? done.id : null;
        removePhotoSet.delete(idx);
        const sum = $('#multi-photo-summary'); if (sum) sum.textContent = photoSummaryText();
      }

      const d = await api('PATCH', `/drafts/${draft.id}`, { names: namesPayload, answers, facts: buildFacts() }, { headers: { 'if-match': String(draft.revision) } });
      draft = d;
      if (!file && oldPhotoIds.length > 0) {
        const stillBound = new Set((d.facts || []).map((x) => x?.photoAssetId).filter(Boolean));
        for (const oldId of oldPhotoIds) {
          if (!stillBound.has(oldId)) {
            try { await api('DELETE', `/assets/${oldId}`); } catch { /* 已被快照引用时忽略 */ }
          }
        }
      }
      toast('草稿已保存，正在打开礼物核对页');
      go(`/create/answer-to-game/${d.id}/plan`);
    } catch (ex) {
      const fields = formatAnswerFieldErrors(ex.fieldErrors, cards);
      err.innerHTML = `<div class="notice error" role="alert"><b>${esc(ex.message)}</b>${fields}</div>`;
      b.disabled = false; b.textContent = '生成并核对计划';
    }
  });
}

export async function answerPlanView(main, { draftId }) {
  const [draft, result, cat] = await Promise.all([api('GET', `/drafts/${draftId}`), api('GET', `/drafts/${draftId}/answer-plan`), catalog()]);
  if (draft.flowVersion !== FLOW) throw new ApiFail(422, { message: '这份草稿不是答案变游戏流程' });
  // the same draft may already have produced a gift: generating again is a NEW VERSION of that
  // gift (revision), not a second gift — the works page then shows the new candidate to publish.
  let mine = null;
  try {
    const gl = await api('GET', '/gifts');
    mine = (gl.items || []).filter((x) => x.draftId === draft.id && x.accessState === 'active')
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0] ?? null;
  } catch { /* fall back to first-generation flow */ }
  const reviseMode = !!(mine && mine.currentVersionId);
  const pendingFirst = !!(mine && !mine.currentVersionId);
  const p = result.plan;
  const beats = p.beats || [];
  const roleName = (role) => role === 'sender' ? `${p.names.sender || '我'}（我）` : role === 'recipient' ? `${p.names.recipient || '对方'}（对方）` : '未选择';
  const blockers = result.blockers || [];
  const effects = result.answerEffects || [];
  const checks = result.authorChecks || [];
  // every required check must be ticked one by one before confirm/publish; the machine cannot verify them
  const ticked = new Set(checks.filter((c) => c.confirmed).map((c) => c.checkId));
  const otherBlockers = blockers.filter((b) => b.code !== 'AUTHOR_CHECK_REQUIRED');
  const checksInitiallyDone = checks.every((c) => ticked.has(c.checkId));
  const initialPlanReady = otherBlockers.length === 0 && (result.status === 'READY_TO_CONFIRM' || checksInitiallyDone);
  // 「返回修改」按草稿结构路由：多幕草稿进多幕编辑器，单幕进单幕编辑器
  const editHref = draft.facts?.length > 1 ? href(`/create/answer-to-game/multi/${draft.id}`) : href(`/create/answer-to-game/${draft.id}`);
  const multiBeats = beats.length > 1;
  const combos = combosFromCatalog(cat);
  const showDebug = new URLSearchParams(location.search).get('debug') === '1';
  const endingPreview = p.ending?.closingText?.trim() || p.ending?.systemText?.trim() || '你说的这件小事，我一直记着。（默认寄语，可返回填写你自己的话）';
  main.innerHTML = `<div class="wrap app" style="max-width:920px">
    <h1>游戏打算<em>这样呈现</em></h1>
    <div class="card" data-testid="answer-plan-summary"><b data-testid="answer-plan-status">${result.confirmed ? '内容已确认，可以制作' : initialPlanReady ? '请核对礼物里的内容' : '还有内容需要确认'}</b>
      ${showDebug ? `<p class="muted" style="margin-top:8px">计划哈希 <code class="answer-plan-hash" data-testid="answer-plan-hash">${esc(result.planHash)}</code> · 模板 ${esc(p.templateVersion)} · 编译器 ${esc(p.compilerVersion)}</p>` : ''}
      ${result.needsReconfirm ? `<div class="notice error" role="alert" style="margin-top:10px" data-testid="answer-plan-needs-reconfirm">内容已变化，请重新核对并确认。</div>` : ''}
    </div>

    ${otherBlockers.length ? `<div class="notice error" role="alert" data-testid="answer-plan-blockers"><b>请返回修改以下内容</b><ul>${otherBlockers.map((x) => `<li>${esc(x.message)}${x.alternatives?.length ? `（可选：${x.alternatives.map((a) => esc(a.label || a.value || a.propId)).join('、')}）` : ''}</li>`).join('')}</ul></div>` : ''}

    ${checks.length ? `<section class="card" data-testid="answer-checks" style="margin:20px 0"><h2 style="font-size:var(--fs-l)">排除项逐项核对</h2>
      <p class="notice" data-testid="answer-checks-note">这些排除项机器不能自动识别，需要你逐项核对：请确认作品的原话、照片和署名里都没有出现下面每一项，再逐项勾选。勾选全部之后才能确认和发布。</p>
      ${checks.map((c) => `<label class="check" style="min-height:44px"><input type="checkbox" data-check="${esc(c.checkId)}" data-testid="answer-check-${esc(c.checkId)}" ${ticked.has(c.checkId) ? 'checked disabled' : ''}> <span>「${esc(c.label)}」 <span class="muted">${esc(c.capabilityReason || '机器不能自动识别，需要你逐项核对。')}</span> <span class="badge ${ticked.has(c.checkId) ? 'ok' : 'warn'}" data-testid="answer-check-state-${esc(c.checkId)}">${ticked.has(c.checkId) ? '已确认' : '待你确认'}</span></span></label>`).join('')}
    </section>` : ''}

    <div class="grid2" style="margin:20px 0">
      <section class="card" data-testid="answer-plan-facts"><h2 style="font-size:var(--fs-l)">你的回忆</h2>
        ${beats.map((b, i) => `<div class="card" style="margin:10px 0" data-testid="answer-plan-beat-${i}"><b>第 ${i + 1} 幕</b>
          <p><span class="badge">原话</span> “${esc(b.quote)}”</p>
          <p>${esc(roleName(b.actorRole))} → ${esc(roleName(b.targetRole))}</p>
          <p>回忆地点 <b>${esc(b.sceneLabel || '未选择')}</b> · 动作 <b>${esc(combos.actions[b.sceneId]?.find(([id]) => id === b.actionId)?.[1] || '未选择')}</b></p>
          <p>道具 <b>${esc(b.propLabel || '未选择')}</b> · <b>${esc(REVEAL_LABEL[b.revealAt] || REVEAL_LABEL.after_action)}</b></p>
          ${b.photoAssetId ? '<p><span class="badge ok">有照片</span></p>' : ''}
        </div>`).join('')}
      </section>
      <section class="card" data-testid="answer-plan-system"><h2 style="font-size:var(--fs-l)">礼物预览</h2>
        <p>开场：<b>${esc(p.presentation.openingFrameLabel || '平常的一天')}</b></p>
        <p data-testid="answer-plan-layout">成品布景：<b>${esc(p.presentation.sharedLayoutLabel || '默认布景')}</b>${multiBeats ? '（各幕共用）' : ''}</p>
        ${multiBeats ? '<p class="muted" data-testid="answer-plan-prop-note">每一幕的道具各自放在路上的一处，按顺序走过去就能用；道具名只改文字和相册标题，画面里仍是这个地点的道具。</p>' : ''}
        <p>光照：<b>${esc(p.presentation.lightingLabel || '默认')}</b></p>
        <p>结尾信：</p><p style="white-space:pre-wrap">${esc(endingPreview)}</p>
      </section>
    </div>

    ${showDebug ? `<section class="card" data-testid="answer-plan-effects"><h2 style="font-size:var(--fs-l)">每个回答去了哪里</h2>
      <div class="answer-effect-list">
        <div class="answer-effect-row answer-effect-head" aria-hidden="true"><span>题目</span><span>状态</span><span>选项</span><span>落点</span><span>原因</span></div>
        ${effects.map((x) => `<div class="answer-effect-row" data-testid="answer-effect-${esc(x.questionId)}"><b>${esc(x.questionId)}</b><span>${esc(STATUS_LABEL[x.status] || x.status)}</span><span>${esc(x.optionIds.join('、') || '—')}</span><span class="answer-effect-target">${esc(x.target)}${x.scope ? `<br><span class="muted">生效范围：${esc(x.scope)}</span>` : ''}</span><span class="answer-effect-reason">${esc(x.reasonCode)}${x.capabilityReason ? `<br><span class="muted">${esc(x.capabilityReason)}</span>` : ''}</span></div>`).join('')}
      </div>
    </section>` : ''}

    <div id="answer-confirm-err"></div>
    <div class="card" style="margin:20px 0"><label class="check" style="min-height:44px"><input type="checkbox" id="answer-ack" data-testid="answer-ack" ${result.confirmed ? 'checked' : ''}> 我已逐项核对：原话、方向、地点、动作、道具、结尾和替代项</label>
      <div class="btn-row"><a class="btn" href="${editHref}" data-link data-testid="answer-edit">返回修改</a><button class="btn${result.confirmed || pendingFirst ? '' : ' primary'}" type="button" id="answer-confirm" data-testid="answer-confirm" disabled>${result.confirmed ? '已确认' : result.needsReconfirm ? '重新核对并确认' : '确认这份计划'}</button><button class="btn${result.confirmed || pendingFirst ? ' primary' : ''}" type="button" id="answer-generate" data-testid="answer-generate" disabled>${reviseMode ? '生成新版本候选' : pendingFirst ? '回到作品页发布候选' : '生成候选作品'}</button></div>
      <div id="answer-generate-err"></div>
      ${otherBlockers.length ? `<div class="notice error" role="alert" data-testid="answer-generate-blocked">计划里还有 ${otherBlockers.length} 项要处理，处理并重新确认后才能生成。</div>`
        : checks.length && !checksInitiallyDone && !result.confirmed ? '<p class="muted" id="answer-checks-pending" style="margin-top:8px">请先在上方「排除项逐项核对」中勾选确认每一项。</p>' : ''}
      ${pendingFirst ? '<p class="muted">你已经做了一份，可以先去试玩。</p>'
        : reviseMode ? '<p class="muted">新版做好后可以先试玩，再决定是否发布。</p>' : ''}
    </div>
  </div>`;

  const ack = $('#answer-ack'); const btn = $('#answer-confirm'); const gen = $('#answer-generate');
  const confirmLabel = result.needsReconfirm ? '重新核对并确认' : '确认这份计划';
  // Q29 逐项勾选是确认前提：勾选状态实时决定按钮，确认请求必须带 confirmedCheckIds（否则过不了 AUTHOR_CHECK_REQUIRED 门）
  const checkInputs = $$('#main [data-check]');
  const checkedIds = () => checkInputs.filter((el) => el.checked).map((el) => el.dataset.check);
  const allChecked = () => checkInputs.every((el) => el.checked);
  const isPlanReady = () => otherBlockers.length === 0 && (result.status === 'READY_TO_CONFIRM' || allChecked());
  // 「回到作品页发布候选」是导航、不是生成：它指向已经冻结快照做出来的候选，发布门禁在服务端按快照判，
  // 与当前计划是否 READY 无关。所以待发布时即使计划被阻塞也保持可点，避免制造新的死胡同。
  const syncBtn = () => {
    const ready = isPlanReady();
    btn.disabled = !ack.checked || result.confirmed || !ready;
    gen.disabled = pendingFirst ? false : (!ready || !result.confirmed || !ack.checked);
    const genPrimary = !!result.confirmed || pendingFirst;
    btn.classList.toggle('primary', !genPrimary);
    gen.classList.toggle('primary', genPrimary);
    const pendingEl = $('#answer-checks-pending');
    if (pendingEl) pendingEl.hidden = allChecked() || result.confirmed;
    if (!result.confirmed) {
      const stEl = $('[data-testid="answer-plan-status"]');
      if (stEl) stEl.textContent = ready ? '请核对礼物里的内容' : '还有内容需要确认';
    }
  };
  ack.addEventListener('change', syncBtn);
  for (const el of checkInputs) el.addEventListener('change', syncBtn);
  syncBtn();
  btn.addEventListener('click', async () => {
    btn.disabled = true; btn.textContent = '正在确认…';
    $('#answer-confirm-err').innerHTML = '';
    try {
      const r = await api('POST', `/drafts/${draft.id}/confirm`, { revision: draft.revision, planHash: result.planHash, confirmedCheckIds: checkedIds(), exclusionAcknowledged: true, acknowledged: true });
      result.confirmed = true; result.needsReconfirm = false; result.snapshotId = r.snapshotId;
      for (const el of checkInputs) el.disabled = true;
      $$('#main [data-testid^="answer-check-state-"]').forEach((b) => { b.className = 'badge ok'; b.textContent = '已确认'; });
      $('[data-testid="answer-generate-blocked"]')?.remove();
      $('#answer-checks-pending')?.remove();
      $('[data-testid="answer-plan-needs-reconfirm"]')?.remove();
      $('[data-testid="answer-plan-status"]').textContent = '内容已确认，可以制作';
      btn.textContent = '已确认';
      syncBtn();
    } catch (ex) {
      $('#answer-confirm-err').innerHTML = `<div class="notice error" role="alert">${esc(ex.message)}</div>`;
      btn.disabled = false; btn.textContent = confirmLabel;
    }
  });
  gen.addEventListener('click', async () => {
    if (pendingFirst) { go(`/works/${mine.id}`); return; }
    gen.disabled = true; gen.textContent = '正在排队…';
    $('#answer-generate-err').innerHTML = '';
    try {
      let snapshotId = result.snapshotId;
      if (!snapshotId) snapshotId = (await api('POST', `/drafts/${draft.id}/confirm`, { revision: draft.revision, planHash: result.planHash, confirmedCheckIds: checkedIds(), exclusionAcknowledged: true, acknowledged: true })).snapshotId;
      let r;
      if (reviseMode) {
        r = await api('POST', `/gifts/${mine.id}/revisions`, { draftSnapshotId: snapshotId, kind: 'text' }, { headers: { 'idempotency-key': `rev-${snapshotId}` } });
        toast('新版本候选已排队');
      } else {
        try {
          r = await api('POST', '/trials', { snapshotId }, { headers: { 'idempotency-key': `gen-${draft.id}-${draft.revision}` } });
        } catch (e) {
          if (e.code === 'CONFIRMATION_REQUIRED' && e.details?.needsReplaceConfirmation) {
            const ok = await confirmDialog('替换现在的免费作品？', '每位用户同时保留一份免费作品。新作品确认发布后，旧作品会停用，已经分享出去的链接也会打不开。生成失败的话旧作品不受影响。', '继续生成候选作品', '先不了');
            if (!ok) { gen.disabled = false; gen.textContent = '生成候选作品'; return; }
            r = await api('POST', '/trials', { snapshotId, confirmReplace: true }, { headers: { 'idempotency-key': uuid() } });
          } else throw e;
        }
        toast('候选作品已排队');
      }
      go(`/jobs/${r.jobId}`);
    } catch (ex) {
      const extra = ex.code === 'CONFIRMATION_REQUIRED' && ex.details?.activeJobId
        ? ` <a href="${href(`/jobs/${ex.details.activeJobId}`)}" data-link>查看正在制作的作品 →</a>`
        : '';
      $('#answer-generate-err').innerHTML = `<div class="notice error" role="alert">${esc(ex.message)}${extra}</div>`;
      gen.disabled = false; gen.textContent = reviseMode ? '生成新版本候选' : pendingFirst ? '回到作品页发布候选' : '生成候选作品';
    }
  });
}
