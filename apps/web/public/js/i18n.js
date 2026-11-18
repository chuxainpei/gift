// 多语言：zh（默认，无前缀）· en（/en 路径前缀）
//
// 设计取舍：
// · 不做运行时替换 DOM 文本，而是让视图自己调用 t()，避免中英文长度差导致的布局抖动；
// · 语言写进 URL（/gift/en/…），可分享、可被搜索引擎分别收录，与 oingift 的 /zh/ /en/ 同构；
// · 词典是纯常量，允许含 <em> 等内联标签（内容由本项目自己维护，不含用户输入）。

const BASE = (document.querySelector('meta[name=gift-base]')?.content ?? '').replace(/\/$/, '');
export const LOCALES = ['zh', 'en'];
export const LOCALE_LABEL = { zh: '中文', en: 'EN' };

/** 去掉语言前缀，交给路由器匹配 */
export function stripLocale(sub) {
  return sub.replace(/^\/en(?=\/|$)/, '') || '/';
}

/** 给站内路径加语言前缀：只处理实际具备双语词典的落地页与条款/样例路由，纯中文创作与管理流程保持无前缀 */
const PAGE_ROUTES = [/^\/$/, /^\/pricing\/?$/, /^\/faq\/?$/, /^\/terms\/?$/, /^\/privacy\/?$/, /^\/refund\/?$/, /^\/sample\/?$/];
export function isBilingualPath(pathname = location.pathname) {
  let sub = stripLocale(pathname.slice(BASE.length) || '/');
  if (!sub.startsWith('/')) sub = '/' + sub;
  return PAGE_ROUTES.some((re) => re.test(sub));
}

/** 路径里 /en 前缀 → 当前语言（仅双语路由启用英文壳，避免纯中文流程页出现半英半中） */
export function detectLocale(pathname = location.pathname) {
  if (!isBilingualPath(pathname)) return 'zh';
  const sub = pathname.slice(BASE.length) || '/';
  return /^\/en(\/|$)/.test(sub) ? 'en' : 'zh';
}

let current = detectLocale();
export const locale = () => current;
export const isEn = () => current === 'en';

export function localePath(p) {
  const path = p.startsWith('/') ? p : `/${p}`;
  if (current !== 'en') return path;
  if (!PAGE_ROUTES.some((re) => re.test(path))) return path;
  return path === '/' ? '/en' : `/en${path}`;
}

/** 切换语言并停留在同一页面 */
export function switchTo(next) {
  if (!LOCALES.includes(next) || next === current || !isBilingualPath()) return null;
  const sub = stripLocale(location.pathname.slice(BASE.length) || '/');
  const search = location.search || '';
  const hash = location.hash || '';
  const target = next === 'zh' ? `${BASE}${sub}` : `${BASE}${sub === '/' ? '/en' : `/en${sub}`}`;
  return `${target}${search}${hash}`;
}

export function applyLocale(next) {
  current = LOCALES.includes(next) ? next : 'zh';
  document.documentElement.lang = current === 'en' ? 'en' : 'zh-CN';
  return current;
}

/** 取词典值：字符串、数组或对象都原样返回，由视图决定怎么渲染 */
export function t(key) {
  const dict = DICT[current] ?? DICT.zh;
  const v = key.split('.').reduce((o, k) => (o == null ? o : o[k]), dict);
  if (v == null) {
    const fb = key.split('.').reduce((o, k) => (o == null ? o : o[k]), DICT.zh);
    return fb ?? key;
  }
  return v;
}

/** 替换 {name} 这类占位符 */
export const fill = (s, vars = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));

// ------------------------------------------------------------------ 词典

const DICT = {
  zh: {
    brand: '我记忆里的可爱的你',
    lang: { switchTo: 'English', label: '语言' },
    nav: { skip: '跳到正文', includes: '包含什么', how: '怎么做一份', gallery: '游戏长什么样', pricing: '价格', faq: '常见问题', works: '我的作品', terms: '服务条款', privacy: '隐私政策', refund: '退款政策', cta: '开始做一份', home: '首页' },
    hero: {
      chip: '一件只送一个人的 2D 像素游戏',
      title: '把记得的小事，<em>做成礼物。</em>',
      lead: '你写下的原话会被原样保留在游戏里：主角是谁、场景在哪里、那件东西是什么，都由你决定。对方打开一个链接就能玩——不用注册，不用安装。',
      priceLine: '免费短篇 ¥0 当场生成 · 2–3 分钟走完一段回忆',
      cta1: '开始做一份',
      cta2: '先玩一个样例',
      worksLink: '做过草稿或作品？去我的作品查看 →',
    },
    inc: {
      chip: '包含什么', title: '游戏里<em>会有什么</em>',
      items: [
        { h: '专属角色', p: '从模板人物里挑一个最像对方的：发型、衣着、走路的样子在游戏里都是真的。照片生成角色还在做，现在不会给你一张假的预览。' },
        { h: '留给对方的信', p: '开场有引入回忆的便条，终点有你留给对方的结尾信。信可以亲自写，也可以留空使用一句克制的默认寄语，绝不替你编造经历。' },
        { h: '回忆相册', p: '你确认过的那段回忆会收进游戏相册，随时可以翻看。所有原话和照片只留在这一份作品里。' },
        { h: '一条自己的路', p: '场景跟着你写的地点走：写图书馆就站在图书馆的长桌边，写操场就从跑道边走到终点线。' },
      ],
    },
    how: {
      chip: '怎么做一份', title: '三步做<em>出一份礼物</em>',
      steps: [
        { name: '第一步', h: '写下那件小事', p: '回答几个问题，或者直接贴上你已经写好的文字。系统只按空行分段，不会读懂并改写你的话。' },
        { name: '第二步', h: '挑场景和人物', p: '确认这段回忆真的发生过，再选一个最像对方的角色。确认之前不会生成任何东西。' },
        { name: '第三步', h: '生成并送出去', p: '作品默认只有你能看到。绑定邮箱后可以设一个口令，把链接和口令告诉对方就行。' },
      ],
      side: { name: '一句话直入', h: '三个入口是同一份草稿', p: '回答几个问题、从照片开始、或者放入已有文字——进入的是同一份草稿，随时可以切换，写下的内容不会丢。' },
      cta: '开始做一份',
    },
    gal: {
      chip: '游戏长这样', title: '都是<em>真的画面</em>',
      items: [
        { h: '图书馆', p: '你写下的地点决定你站在哪张桌子边，而不是被塞进一张通用布景。' },
        { h: '公园长椅', p: '免费短篇的终点：走到长椅旁，读到你写下的那句原话。' },
        { h: '操场', p: '只因为那句话里写了操场：你要真的从跑道边走到终点线。' },
        { h: '原话重现', p: '走近那件纪念物，就会弹出你亲手写下的原话——一字不改地留在场景里。' },
      ],
    },
    when: {
      chip: '什么时候送', title: '任何<em>特别的日子</em>',
      card: { name: '生日与纪念日', h: '对方打开的时候，那天还没过完', p: '不用寄包裹，也不用担心相隔多远。把链接和口令发过去，对方什么时候打开都还留着。' },
    },
    cmp: {
      name: '对比', title: '和普通礼物比，差在哪',
      themTitle: '普通礼物',
      oursTitle: '这份像素礼物',
      them: ['和别人的一模一样，很快被忘掉', '只能体验一次', '印着谁的名字都一样', '没有故事'],
      ours: ['只有你们知道的那件小事，是独一无二的', '保存期内随时可以重玩，也能下载副本留存', '主角、称呼、你写的原话，都是你们的', '装着你们自己的故事'],
    },
    price: {
      chip: '方案与说明', title: '免费短篇<em>当场可做</em>',
      free: {
        badge: '现在可用',
        h: '免费完整短篇', amount: '¥0',
        note: '每人每天 {n} 次免费生成（以页面显示的剩余次数为准），编辑草稿不消耗次数，生成失败不扣次数。',
        p: '两个称呼 + 一段你确认过的真实细节就能当场生成，完整走到结尾信。',
        list: ['按回忆地点匹配图书馆、操场或公园布景', '两位手选模板人物', '最多 1 张回忆照片（无照片时配像素插画）', '默认只有你能看到，支持口令分享', '生成后保存 30 天，可下载副本留存'],
        cta: '开始做一份',
      },
      paid: {
        badge: '准备中 · 暂不收款', h: '完整礼物', amount: '¥139', unit: '计划定价',
        p: '四场景路线与照片生成角色尚在制作验证中，目前暂不开放购买，也不会预先收款。',
        list: ['校园 / 日常两条四场景路线（制作中）', '照片生成的主角与定制 NPC（制作中）', '独立地址，保存 365 天', '可下载的游戏文件副本', '一次付清，无订阅、无重复扣款'],
        cta: '先做免费短篇',
      },
      sample: {
        h: '免费短篇里的样例', amount: '2–3', unit: '分钟',
        p: '走完一整段真实生成的短篇：图书馆靠窗长桌，把书边留着的那块饼干收好。',
        list: ['由真实生产线生成', '不是录屏，可以真的操作', '人物、地点、回忆都是虚构的'],
        cta: '玩样例',
      },
      npc: {
        h: '额外角色（NPC）',
        h2: '价格里已含 2 个定制 NPC',
        p: '价格里已经包含 2 个由授权照片制作的定制 NPC。每多 1 个 {unit}。最终总价在付款前当场显示。',
        label: '额外 NPC 数量', included: '已含 2 个', each: '每多 1 个 +¥39', total: '当前总价',
      },
      regions: {
        h: '各地价格', p: '我们按你所在的国家显示价格。下表为当地结算金额，最终金额以结账页为准。',
        cols: ['地区', '游戏', '额外 NPC'],
        rows: [
          ['中国大陆', '¥139', '¥39'], ['美国', '$29.90', '$5'], ['欧元区', '€24.9', '€5'],
          ['日本', '¥2,990', '¥790'], ['韩国', '₩29,990', '₩6,900'], ['巴西', 'R$99.9', 'R$29'],
          ['印度尼西亚', 'Rp344.990', 'Rp89.990'], ['其他地区', '$24.9', '$5'],
        ],
      },
      note: '现阶段在线收款尚未开启：页面上是计划定价，实际下单前会再次确认金额，不会先行扣款。',
      openNote: '在线收款通道未开启时，按钮会带你去做免费短篇，不会产生任何费用。',
    },
    about: {
      chip: '这是什么', title: '一份<em>能走进去的礼物</em>',
      p: '比起会枯萎的鲜花或又一件数码小玩意，你送出的是一个可以走进去的小世界：你写的原话变成了场景里的一件东西，你挑的人变成了主角，你们之间那些只有你们知道的小事，变成了一段能从头走到尾的路线。',
      p2: '你不需要会写故事——写下那些你记得的细节，剩下的交给生成器。收礼的人打开链接就能玩，不需要游戏主机，也不需要注册。',
    },
    log: {
      name: '制作记录', title: '我们改了什么',
      items: [
        { name: '版本 03', tag: '场景跟着回忆走', h: '写图书馆就站在图书馆的桌边', p: '不再所有回忆都塞进同一张长椅布景。' },
        { name: '版本 02', tag: '支持直接读信', h: '赶时间也能先读到结尾的信', p: '收礼封面提供「直接读信」，读完随时还能走进场景。' },
        { name: '版本 01', tag: '一句话直入', h: '不用答完题才能开始', p: '先写一句，剩下的可以随时补。' },
      ],
    },
    press: {
      chip: '试玩反馈', title: '玩过的人<em>怎么说</em>',
      items: [
        { quote: '“图书馆那一下，看到书边留着那块饼干的时候我真的愣了一下。”', name: '试玩 · 小满' },
        { quote: '“结尾信那段我读了三遍。有些话当面说不出来。”', name: '试玩 · 阿禾' },
        { quote: '“两个人挤一块屏幕比想象的更好笑，也更好哭。”', name: '试玩 · 林一' },
      ],
    },
    faq: {
      chip: '常见问题', title: '你可能<em>想问的</em>',
      intro: '开始之前大家问得最多的问题：游戏里有什么、多少钱、要做多久、怎么送出去。',
      items: [
        { q: '这是什么？', a: '把你们之间真实发生过的小事做成一款小小的 2D 像素游戏，用来当礼物送给对方。你写下的原话会原样出现在游戏里，走到最后可以读到你留下的信。' },
        { q: '游戏里包含哪些内容？', a: '目前开放的免费短篇包含：两位手选模板人物、按回忆地点匹配的像素场景、游戏内回忆相册、结尾信、口令保护的私人链接，以及一份可下载留存的游戏文件副本。四场景完整礼物仍在准备中。' },
        { q: '一份定制游戏礼物多少钱？', a: '目前开放的「免费短篇」为 ¥0，确认内容后当场生成。每人每天 {n} 次免费生成（以页面显示的剩余次数为准），编辑草稿不消耗次数，生成失败不扣次数。规划中的四场景「完整礼物」计划定价为 ¥139（一次付清、无订阅），目前尚在制作中，暂不开放收款。' },
        { q: '制作需要多长时间？', a: '免费短篇在确认内容后当场生成，通常几十秒即可完成。如果想在某一天送出，可以提前做好试玩一遍，到那天再把链接和口令发给对方。' },
        { q: '怎么开始做一份？', a: '直接点页面上的「开始做一份」即可：可以通过几个引导问题、上传一张照片或直接写下细节来整理回忆。生成试玩不需要注册；想开启口令分享给对方时再验证邮箱即可。' },
        { q: '应该发什么样的照片？', a: '光线自然、画面清晰的照片效果最好。支持 JPEG、PNG 或 WebP 格式，单张小于 10 MB（暂不支持苹果 HEIC 原图，可先在相册选择兼容格式或截图后上传）。没有照片也能做，相册会使用对应的像素插画。' },
        { q: '游戏能在哪些设备上运行？', a: '电脑、手机或平板的现代浏览器都能玩，微信里直接打开链接也可以（普通网页，无需安装小程序）。已下载的副本可以一直保存在本地。' },
        { q: '可以指定游戏里的角色吗？', a: '免费短篇可为收礼人和你自己各选一位模板像素角色。规划中的完整礼物将支持由本人明确授权的照片制作简化像素角色；我们不接受名人、公众人物、品牌或受版权保护的角色。' },
        { q: '会做换脸或深度伪造吗？', a: '不会。游戏内使用的是简化像素小人形象，不做换脸、深度伪造、照片级写实图像或语音模仿，上传的每一张照片里的人都必须明确知情同意。' },
        { q: '适合在什么场合送？', a: '生日、纪念日、毕业重逢，或者只是一个你们两个人都记得的普通日子。因为回忆原话和结尾信都由你亲自写，所以它能自然贴合不同场合。' },
        { q: '付费保存版怎么付款？', a: '若作品页开放了「付费保存版」（延长保存至 365 天并设置专属短地址），采用扫码转账并由人工核对金额与备注订单号，核对确认后自动生效；核对前不会改动你的作品。' },
        { q: '可以退款吗？', a: '免费短篇不收取任何费用；如果生成失败，不会扣掉当天的免费生成次数。若已购买付费保存版，可在订单页提交退款申请或发邮件联系我们，核对后原路退回。' },
        { q: '我的照片和文字会被怎么处理？', a: '只用于制作你这一份作品。我们不出售这些内容，也不会把你的信息用于广告。作品默认只有你能看到，可以随时停用或彻底删除。' },
        { q: '适合异地送礼吗？', a: '很适合。做好的游戏通过链接和口令送达，不需要寄包裹，对方在手机或电脑上打开就能走进去看。' },
        { q: '可以两个人一起玩吗？只适合情侣吗？', a: '游戏本身是单人操作的短篇，但很多人会坐在一起看对方走完全程，或在视频通话时共享屏幕。它也不只适合情侣——回忆和结尾信都由你写，送给好朋友或家人同样合适。' },
        { q: '需要懂电子游戏才能做吗？', a: '不需要。你只要写下记得的细节、选好人物，生成场景和打包都由系统完成。收礼人也不用懂游戏，跟着画面里的轻声提示走几步就能读完。' },
      ],
    },
    legal: {
      chip: '法律条款',
      updated: '最后更新：2026 年 11 月',
      footerNote: '以上内容为本站当前实际做法；如有变化会更新本页。',
      terms: {
        title: '服务<em>条款</em>',
        intro: '本站提供定制 2D 像素游戏礼物的制作与交付。下单即表示你同意以下条款。',
        blocks: [
          { h: '服务内容', p: ['你填写人物、文字与照片，系统据此生成一份私人游戏作品。作品供你个人赠送给特定的人使用，不提供公开传播、转售或商业用途。'] },
          { h: '你的内容与授权', p: ['你确认自己有权提交这些文字与照片，并已取得照片中每个人的明确同意。我们不接受名人、公众人物、品牌或受版权保护的角色。'] },
          { h: '禁止内容', p: ['不得提交违法违规、侵犯他人隐私或肖像权、仇恨、色情或冒充他人的内容。发现后我们会删除作品并可能拒绝继续提供服务。'] },
          { h: '方案与付款', p: ['免费短篇（¥0）确认内容后即可免费生成；若系统原因生成失败，不会扣掉当天的免费次数。四场景完整礼物目前仍在准备中，暂不开放购买或预先收款。', '当前唯一可购的「付费保存版」仅针对已生成完成的免费作品（延长保存至 365 天并解锁独立地址），为一次性费用、不含订阅。采用扫码转账并由人工核对金额与 6 位订单号，确认收款后立即生效；核对完成前不会改动你的作品。'] },
          { h: '交付', p: ['作品通过链接访问，可直接在浏览器里玩，并提供一份可下载的游戏文件副本。链接有效期以作品页显示为准；已下载的副本无法远程收回。'] },
          { h: '责任范围', p: ['因你提交的内容引起的纠纷由你承担。我们不对间接损失、预期收益或第三方平台的可用性负责；生成失败按《退款政策》处理。'] },
          { h: '变更与联系', p: ['条款可能随功能调整而更新，更新后继续使用视为接受新版本。有疑问请通过页脚邮箱 bran@pkusi.com 联系我们。'] },
        ],
      },
      privacy: {
        title: '隐私<em>政策</em>',
        intro: '这份政策说明我们收集什么、为什么收集、保存多久，以及你可以怎么处理。',
        blocks: [
          { h: '我们收集什么', p: ['绑定与交付用的邮箱；你主动填写的文字与人名；你上传的照片；以及游戏内的基本操作统计（用于排错和判断功能是否可用）。'] },
          { h: '用途', p: ['只用于制作并交付你这一份作品、发送必要的服务通知、以及排查故障。不做广告投放，不出售或出租你的数据。'] },
          { h: '保存期限', p: ['免费作品自生成完成起保存 30 天；付费作品自交付起保存 365 天。到期后链接只显示中性的「已过期」，你可以随时提前停用或删除。'] },
          { h: '谁能看到', p: ['作品默认只有你能看到。只有你主动开启口令分享、或把链接和口令发给别人，对方才能访问。我们不会替你给别人发消息。'] },
          { h: '第三方', p: ['邮件通过 SMTP 服务商发送；站点经由 Cloudflare 提供访问加速与安全防护，会处理必要的请求日志。除此之外不向第三方提供你的内容。'] },
          { h: '你的权利', p: ['你可以随时停用或删除作品；需要导出或彻底删除账号相关数据，请通过页脚邮箱 bran@pkusi.com 联系我们，我们会在核对身份后处理。'] },
        ],
      },
      refund: {
        title: '退款<em>政策</em>',
        intro: '本站区分免费的短篇生成与已生成作品的「付费保存版」升级，取消与退款规则如下。',
        blocks: [
          { h: '免费短篇（¥0）', p: ['免费短篇不收取任何费用。如果因系统原因生成失败，本次不会扣掉当天的免费生成次数，可以直接重试。四场景完整礼物暂未开放购买，不会预先收款。'] },
          { h: '确认收款前取消订单', p: ['购买「付费保存版」后，在运营人员确认收款之前，你可以随时在订单页点击「取消订单」关闭订单，不产生任何费用。'] },
          { h: '付费保存版退款', p: ['确认收款后如需退款（包括误购、重复转账或功能异常），可直接在订单页点击「申请退款」，或发邮件至 bran@pkusi.com 并附上 6 位订单号。', '运营人员核对后会通过原转账渠道（微信或支付宝）手动原路退回；退款完成后，该作品的独立地址将取消释放，保存期恢复为原免费作品的期限。'] },
        ],
      },
    },
    sample: {
      chip: '样例', title: '玩一个<em>虚构样例</em>',
      intro: '样例里的人物、地点和回忆都是虚构的，不是任何人的真实经历。点“开始”后才会加载游戏；声音只在游戏里点击按钮后才播放，可以在游戏菜单里关闭。',
      items: [
        { h: '虚构短篇 A', p: '用和你一样的免费流程、由真实生产线生成：图书馆靠窗长桌，把书边留着的那块饼干收好，2–3 分钟。', cta: '开始' },
        { h: '虚构短篇 B', p: '同一套流程、同一个模板，只因为那句原话写了操场：从跑道边走到格子终点线。', cta: '开始' },
        { h: '历史生日样品', p: '更早制作的 6 场景生日样品，用来展示引擎的完整能力；它不是现在的免费短篇。', cta: '开始' },
      ],
      back: '← 返回首页',
    },
    end: { chip: '那件只有你记得的小事，是什么？', title: '从<em>一句话</em>开始', cta1: '开始做一份', cta2: '先玩一个样例' },
    foot: { copyright: '© 2026 the u i remember', tagline: '一件只送一个人的礼物', taglinePrefix: '一件只送一个人的礼物 · ', contactLabel: '联系邮箱：', font: '字体 Geist Mono 与 Geist（OFL-1.1），中文回落到系统字体 · 页面中的人物、地名与回忆均为虚构示例' },
  },

  en: {
    brand: 'The You I Remember',
    lang: { switchTo: '中文', label: 'Language' },
    nav: { skip: 'Skip to content', includes: "What's inside", how: 'How it works', gallery: 'The game', pricing: 'Pricing', faq: 'FAQ', works: 'My gifts', terms: 'Terms', privacy: 'Privacy', refund: 'Refunds', cta: 'Make one', home: 'Home' },
    hero: {
      chip: 'A 2D pixel game made for one person',
      title: 'Turn a small memory <em>into a gift.</em>',
      lead: 'Your own words stay in the game exactly as written: who the hero is, where the scene is, what that one thing was. They open a link and play — no sign-up, no install.',
      priceLine: 'Free short $0, generated right away · a 2–3 minute walk through one memory',
      cta1: 'Make one',
      cta2: 'Play a sample',
      worksLink: 'Already started a draft or gift? Go to My gifts →',
    },
    inc: {
      chip: "What's inside", title: 'What the game <em>contains</em>',
      items: [
        { h: 'Their character', p: 'Pick the template that looks most like them: hair, clothes and the way they walk are all real in the game. Photo-generated characters are still in progress, so we will not show you a fake preview.' },
        { h: 'A letter for them', p: 'An opening note leads into the memory, and your ending letter waits at the finish. Write it yourself or leave it blank for a quiet default line — we never invent experiences for you.' },
        { h: 'Memory album', p: 'The memory you confirmed is kept in the in-game album to revisit any time. Every word and photo stays inside this one gift.' },
        { h: 'A route of your own', p: 'The scene follows the place you wrote: write library and you stand at the library table; write track and you really walk from the lane to the finish line.' },
      ],
    },
    how: {
      chip: 'How it works', title: 'Three steps to <em>a gift</em>',
      steps: [
        { name: 'Step one', h: 'Write the small thing down', p: 'Answer a few questions, or paste what you already wrote. The system only splits paragraphs on blank lines and never rewrites your words.' },
        { name: 'Step two', h: 'Pick the scene and the hero', p: 'Confirm the memory really happened, then choose the character that looks most like them. Nothing is generated before you confirm.' },
        { name: 'Step three', h: 'Generate and send it', p: 'Your gift is private by default. After binding an email you can set a passphrase, then send the link and the passphrase to them.' },
      ],
      side: { name: 'One line to start', h: 'Three entrances, one draft', p: 'Answer questions, start from a photo, or drop in text you already have — all three lead into the same draft. Switch any time; nothing you wrote is lost.' },
      cta: 'Make one',
    },
    gal: {
      chip: 'The game', title: 'Real <em>screenshots</em>',
      items: [
        { h: 'Library', p: 'The place you wrote decides which table you stand at, instead of a generic set.' },
        { h: 'Park bench', p: 'Where the free short ends: walk to the bench and read the line you wrote.' },
        { h: 'Track', p: 'Only because that line mentioned a track: you really do walk from the lane to the finish line.' },
        { h: 'Your exact words', p: 'Step up to the keepsake and the line you wrote appears word for word in the scene.' },
      ],
    },
    when: {
      chip: 'When to send', title: 'Any <em>special day</em>',
      card: { name: 'Birthday', h: 'The day is still going when they open it', p: 'No parcel, no worrying about which city they are in. Send the link and the passphrase; it is still there whenever they open it.' },
    },
    cmp: {
      name: 'Compare', title: 'How it differs from a normal gift',
      themTitle: 'Typical gifts',
      oursTitle: 'This pixel gift',
      them: ['The same as everyone else, forgotten fast', 'A one-time experience', "Someone else's name would fit just as well", 'No story'],
      ours: ['The one small thing only you two know', 'Replayable during retention, with a downloadable copy to keep', 'The hero, the names, your own words', 'It carries your story'],
    },
    price: {
      chip: 'Pricing', title: 'Free short, <em>ready now</em>',
      free: {
        badge: 'Available now',
        h: 'Free complete short', amount: '$0',
        note: '{n} free builds per person per day (the remaining count is shown on the page). Editing a draft costs nothing, and a failed build is not counted.',
        p: 'Two names plus one real detail you confirmed is enough to generate it right away, all the way to the ending letter.',
        list: ['Scene matched to library, track, or park', 'Two hand-picked template characters', 'Up to 1 memory photo (or pixel illustration)', 'Private by default, shared with a passphrase', 'Kept for 30 days, downloadable copy included'],
        cta: 'Make one',
      },
      paid: {
        badge: 'In progress · Not charging', h: 'The full gift', amount: '¥139', unit: 'planned',
        p: 'Four-scene routes and photo-generated characters are still in progress and not open for purchase yet.',
        list: ['Two complete routes: campus / everyday', 'A photo-generated hero and up to two photo NPCs', 'Its own address, kept for 365 days', 'A downloadable copy of the game files', 'One payment, no subscription, no recurring charge'],
        cta: 'Start with the free short',
      },
      sample: {
        h: 'A sample from the free short', amount: '2–3', unit: 'minutes',
        p: 'Walk through a complete generated short: the library table by the window, keeping the biscuit left beside the book.',
        list: ['Made by the real production line', 'Not a recording — you can actually play it', 'People, places and memories are all fictional'],
        cta: 'Play the sample',
      },
      npc: {
        h: 'Extra characters (NPCs)',
        h2: 'Two custom NPCs are included',
        p: 'The price includes 2 custom NPCs made from authorised photos. Each additional NPC is {unit}. Your final total is shown before payment.',
        label: 'Extra NPCs', included: '2 included', each: '+¥39 each', total: 'Total now',
      },
      regions: {
        h: 'Prices by region', p: 'We show the price for your country. The amounts below are what you are charged locally; the checkout page is final.',
        cols: ['Region', 'Game', 'Extra NPC'],
        rows: [
          ['China', '¥139', '¥39'], ['United States', '$29.90', '$5'], ['Euro-using countries', '€24.9', '€5'],
          ['Japan', '¥2,990', '¥790'], ['South Korea', '₩29,990', '₩6,900'], ['Brazil', 'R$99.9', 'R$29'],
          ['Indonesia', 'Rp344.990', 'Rp89.990'], ['Other countries', '$24.9', '$5'],
        ],
      },
      note: 'Online payment is not open yet: these are planned prices. The amount is confirmed again before you order, and nothing is charged in advance.',
      openNote: 'While online checkout is closed, the button takes you to the free short — nothing is charged.',
    },
    about: {
      chip: 'What this is', title: 'A gift you can <em>walk into</em>',
      p: 'Instead of flowers that wilt or one more gadget, you give a small world you can step inside: the words you wrote become an object in the scene, the person you chose becomes the hero, and the things only you two know become a route you can walk from beginning to end.',
      p2: 'You do not need to be a writer — put down the details you remember and the generator does the rest. They open the link and play; no console and no sign-up.',
    },
    log: {
      name: 'Build log', title: 'What we changed',
      items: [
        { name: 'Version 03', tag: 'Scenes follow the memory', h: 'Write library, stand at the library table', p: 'Not every memory is forced into the same bench scene any more.' },
        { name: 'Version 02', tag: 'Read the letter right away', h: 'Short on time? Read the ending letter first', p: 'The gift cover lets them read the letter directly and step into the scene whenever they are ready.' },
        { name: 'Version 01', tag: 'One line to start', h: 'No need to finish the questions first', p: 'Write one sentence and fill in the rest whenever you like.' },
      ],
    },
    press: {
      chip: 'Player feedback', title: 'What players <em>said</em>',
      items: [
        { quote: '"The library moment — seeing that biscuit left beside the book, I actually froze."', name: 'Playtest · Xiaoman' },
        { quote: '"I read the ending letter three times. Some things are hard to say out loud."', name: 'Playtest · Ahe' },
        { quote: '"Two people on one screen was funnier than expected, and sadder."', name: 'Playtest · Linyi' },
      ],
    },
    faq: {
      chip: 'FAQ', title: 'What you might <em>want to ask</em>',
      intro: 'The questions people ask most before starting: what is inside, what it costs, how long it takes, and how it is delivered.',
      items: [
        { q: 'What is this?', a: 'A real small memory between the two of you turned into a 2D pixel game gift. Your exact words stay in the scene, ending with your letter.' },
        { q: 'What is included in the game?', a: 'The free short includes two template characters, a pixel scene matched to your memory, an in-game album, an ending letter, a passphrase-protected private link, and a downloadable copy.' },
        { q: 'How much does a custom game gift cost?', a: 'The free short is $0 and generated right away. {n} free builds per person per day (the remaining count is shown on the page). Editing a draft costs nothing, and a failed build is not counted. The four-scene full gift (planned at ¥139 one-time) is still in progress and not open for payment.' },
        { q: 'How long does it take?', a: 'The free short is generated right after you confirm, usually within a minute. Make it ahead of time and send the link and passphrase when the day comes.' },
        { q: 'How do I make one?', a: 'Start right on the site: use guided questions, upload a photo, or write a detail directly. No sign-up is needed to preview; bind an email when you are ready to share with a passphrase.' },
        { q: 'What kind of photo should I send?', a: 'A clear photo in natural light works best. JPEG, PNG or WebP under 10 MB are supported (HEIC is not supported yet — export as JPEG/PNG or take a screenshot first). No photo is fine too; the album uses a matching pixel illustration.' },
        { q: 'What devices does the game run on?', a: 'A modern browser on a computer, phone or tablet. It also opens directly inside WeChat (an ordinary web page, not a mini program). The downloaded copy is yours to keep.' },
        { q: 'Can I choose the characters?', a: 'In the free short, you pick a template pixel character for the recipient and for yourself. The planned full gift will support simplified pixel characters made from explicitly consented photos; we do not accept celebrities, public figures, brands or copyrighted characters.' },
        { q: 'Do you do face swaps or deepfakes?', a: 'No. The game uses simplified pixel sprites — never face swaps, deepfakes, photorealistic images or voice cloning, and every person in every photo you upload must have given explicit permission.' },
        { q: 'What occasions is it good for?', a: 'Birthdays, anniversaries, graduation reunions, or just an ordinary day the two of you remember. Because you write the memory and the ending letter yourself, it naturally fits different occasions.' },
        { q: 'How does payment work?', a: 'When the Paid Retention edition (365-day retention plus a memorable custom address) is open on the gift page, payment is made by QR transfer and verified manually against the amount and order reference before taking effect; nothing about your gift changes beforehand.' },
        { q: 'Can I get a refund?', a: 'The free short costs nothing, and a failed build does not use up your daily free limit. If you purchased the Paid Retention edition, you can request a refund on the order page or email us, and we will return it via the original transfer channel after verification.' },
        { q: 'What happens to my photos and text?', a: 'They are used only to make this one gift. We do not sell them and do not use your information for advertising. The gift is private by default and you can disable or delete it at any time.' },
        { q: 'Is it a good long-distance gift?', a: 'Yes — the finished game is delivered via link and passphrase with no shipping needed, so they can open it on a phone or computer wherever they are.' },
        { q: 'Can two people play it? Is it only for couples?', a: 'The game itself is a single-player short, though many people sit together to watch the other walk through it or share a screen on a call. It is not only for couples — since you write the memory and ending letter yourself, it works just as well for a close friend or family member.' },
        { q: 'Do I need to know about video games to order?', a: 'No. Just write down the detail you remember and pick the characters; building the scene and packaging are handled by the system. The recipient needs no gaming experience either — gentle prompts guide them step by step.' },
      ],
    },
    legal: {
      chip: 'Legal',
      updated: 'Last updated: November 2026',
      footerNote: 'This page describes what we actually do today; it is updated whenever that changes.',
      terms: {
        title: 'Terms of <em>service</em>',
        intro: 'This site makes and delivers custom 2D pixel game gifts. Placing an order means you accept these terms.',
        blocks: [
          { h: 'What we provide', p: ['You supply characters, words and photos; the system turns them into one private game. The result is for you to give to a specific person — not for public distribution, resale or commercial use.'] },
          { h: 'Your content and permission', p: ['You confirm you have the right to submit this text and these photos, and that every person shown has given explicit consent. We do not accept celebrities, public figures, brands or copyrighted characters.'] },
          { h: 'Prohibited content', p: ['No unlawful content, no intrusion on privacy or likeness rights, no hate, sexual content or impersonation. If we find it we remove the gift and may decline further service.'] },
          { h: 'Plans and payment', p: ['The Free Short ($0) is generated for free after you confirm your content; if a build fails due to a system issue, it does not count against your daily free limit. The four-scene Full Gift is still in progress and is not open for purchase or pre-payment.', 'Currently, the only paid option is the Paid Retention edition for an already generated free gift (extending retention to 365 days and unlocking a custom address), charged as a one-time fee with no subscription. Payment is made via QR transfer and verified manually against the amount and 6-character order reference; nothing about your gift changes before verification.'] },
          { h: 'Delivery', p: ['The gift is reached through a link and plays in a browser, and you also get a downloadable copy of the game files. How long the link stays valid is shown on the gift page; a downloaded copy cannot be recalled.'] },
          { h: 'Liability', p: ['You are responsible for disputes arising from the content you submit. We are not liable for indirect losses, expected income, or the availability of third-party platforms. Failed production is handled by the Refund Policy.'] },
          { h: 'Changes and contact', p: ['These terms may change as the product changes; continuing to use the site after an update means you accept the new version. Reach us at bran@pkusi.com in the footer.'] },
        ],
      },
      privacy: {
        title: 'Privacy <em>policy</em>',
        intro: 'This policy explains what we collect, why, how long we keep it, and what you can do about it.',
        blocks: [
          { h: 'What we collect', p: ['The email used for binding and delivery; the text and names you write; the photos you upload; and basic in-game interaction events used for debugging and to check that features work.'] },
          { h: 'How we use it', p: ['Only to produce and deliver this one gift, to send necessary service notices, and to diagnose faults. No advertising, and we do not sell or rent your data.'] },
          { h: 'How long we keep it', p: ['Free gifts are kept for 30 days after generation; paid gifts for 365 days from delivery. After that the link only shows a neutral “expired” notice. You can disable or delete a gift at any time before then.'] },
          { h: 'Who can see it', p: ['Gifts are private by default. Someone else can open one only if you turn on passphrase sharing, or send them the link and passphrase yourself. We never message your recipient for you.'] },
          { h: 'Third parties', p: ['Email is sent through an SMTP provider; the site is served through Cloudflare for delivery and protection, which processes the necessary request logs. Otherwise we do not hand your content to third parties.'] },
          { h: 'Your rights', p: ['You can disable or delete a gift at any time. To export or fully erase account data, contact us at bran@pkusi.com and we will act after verifying who you are.'] },
        ],
      },
      refund: {
        title: 'Refund <em>policy</em>',
        intro: 'We separate the free short generation from the optional Paid Retention upgrade for an already generated gift.',
        blocks: [
          { h: 'Free short ($0)', p: ['The free short costs nothing. If generation fails due to a system fault, your daily free limit is not used up and you can retry. The four-scene Full Gift is not open for purchase yet and takes no pre-payment.'] },
          { h: 'Cancelling before verification', p: ['For a Paid Retention order, you can cancel anytime on the order page before our team verifies the transfer, at no cost.'] },
          { h: 'Paid Retention refunds', p: ['After payment is verified, if you need a refund (including accidental orders, duplicate transfers, or unfixable defects), click “申请退款” directly on the order page or email bran@pkusi.com with your 6-character order reference.', 'Once verified, we return the payment manually via the original transfer channel (WeChat or Alipay). After the refund is completed, the custom address is released and the gift returns to its original free retention period.'] },
        ],
      },
    },
    sample: {
      chip: 'Sample', title: 'Play a <em>fictional sample</em>',
      intro: 'The people, places and memories in these samples are fictional — not anybody\u2019s real experience. The game only loads after you press start; sound plays only after you click a button inside the game and can be turned off in the game menu.',
      items: [
        { h: 'Sample A', p: 'Produced by the same free flow and the real production line: the library table by the window, keeping the biscuit left beside the book. 2–3 minutes.', cta: 'Start' },
        { h: 'Sample B', p: 'Same flow, same template — only because that one line mentioned a track: walk from the lane to the chequered finish line.', cta: 'Start' },
        { h: 'Earlier birthday sample', p: 'An older six-scene birthday sample that shows the full engine; it is not the current free short.', cta: 'Start' },
      ],
      back: '← Back to home',
    },
    end: { chip: 'What is the small thing only you remember?', title: 'Start with <em>one line</em>', cta1: 'Make one', cta2: 'Play a sample' },
    foot: { copyright: '© 2026 the u i remember', tagline: 'A gift made for one person', taglinePrefix: 'A gift made for one person · ', contactLabel: 'Contact: ', font: 'Type: Geist Mono and Geist (OFL-1.1), falling back to system fonts for Chinese · People, places and memories on this page are fictional examples' },
  },
};

/** 填充页面壳（顶栏/页脚）里的静态文案与语言切换器；每次 render 后调用 */
export function applyShell() {
  const bilingual = isBilingualPath();
  if (!bilingual && current !== 'zh') applyLocale('zh');
  for (const el of document.querySelectorAll('[data-i18n]')) {
    const v = t(el.dataset.i18n);
    if (typeof v === 'string') el.textContent = v;
  }
  for (const el of document.querySelectorAll('#topbar a[data-link], #foot a[data-link]')) {
    const raw = el.dataset.rawHref ?? (el.dataset.rawHref = el.getAttribute('href') || './');
    const hi = raw.indexOf('#');
    const rawPath = (hi >= 0 ? raw.slice(0, hi) : raw).replace(/^\.\//, '');
    const hash = hi >= 0 ? raw.slice(hi) : '';
    const cleanPath = !rawPath || rawPath === '/' ? '/' : (rawPath.startsWith('/') ? rawPath : `/${rawPath}`);
    const loc = localePath(cleanPath);
    el.setAttribute('href', `${BASE}${loc}${hash}`);
  }
  const topNav = document.querySelector('#topbar nav');
  if (topNav) topNav.setAttribute('aria-label', current === 'en' ? 'Primary navigation' : '主导航');
  const footNav = document.querySelector('#foot nav');
  if (footNav) footNav.setAttribute('aria-label', current === 'en' ? 'Footer navigation' : '页脚导航');
  const host = document.querySelector('[data-lang-switch]');
  if (!host) return;
  host.hidden = !bilingual;
  if (!bilingual) { host.innerHTML = ''; return; }
  host.innerHTML = LOCALES.map((l) => {
    const to = switchTo(l);
    const active = l === current;
    return to
      ? `<a href="${to}" data-lang="${l}" hreflang="${l === 'zh' ? 'zh-CN' : 'en'}"${active ? ' aria-current="true"' : ''}>${LOCALE_LABEL[l]}</a>`
      : `<span aria-current="true">${LOCALE_LABEL[l]}</span>`;
  }).join('');
}

export { DICT };
