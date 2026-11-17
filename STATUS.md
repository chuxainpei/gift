# STATUS · 我记忆里的可爱的你 · R04（2026-11-07 02:41 CST）

Legend: **PASS** = ran here with real input (sandbox Chromium, 127.0.0.1) · **UNVERIFIED** = not executed in the target environment · **NOT DONE** = not built this round.
Environment: sandbox aarch64, Node v22.23.3, Chromium headless (`. engine/env.sh`), dev server `sh work/dev-server.sh` (DATA_DIR=/tmp/gift-data). Mobile = Chromium 390×844 touch emulation (+WeChat UA for the recipient) — **not real devices**.
**DEPLOYED 2026-11-07 02:45 CST** (user ordered): production runs `gift-site-20261107-4fd0c4366a` (Cloud Assistant InvokeId `t-use72bk4t1x6sqo`, exit 0; previous release + gift.db backed up). Public smoke 9/10 — binding returns 500 because MAILER=smtp fails (pre-existing). MAILER/env untouched.

## Release (built, uploaded, not installed)

| | |
|---|---|
| Version | `20261107-4fd0c4366a` → `deploy/out/gift-site-20261107-4fd0c4366a.tgz` (42 MB, bundled Node 22.23.4 linux-x64) |
| sha256 | `934b01fde63163c28a1a1ec2c9ba31cd94ebba8044dd43d6137642e81981efc9` (download-back via POST re-hashed: identical) |
| Download | `https://temp.sh/yFqlZ/gift-site-20261107-4fd0c4366a.tgz` (temp.sh: `curl -X POST`; temp.sh links expire after a few days) |
| Bootstrap | `https://temp.sh/cwoRH/gift-r04-install.sh` sha256 `dce331a621fb97f76cf1e1936462b69ee4aeb2be046d2b7d189ebbf520a7c1e5` (local copy `deploy/out/gift-r04-install.sh`) |
| Contents | template bundles **pls-gift-1.0.0** (old gifts keep their player) + **pls-gift-1.1.0** (gift mode) · contract `gift-contract/1.1.0` (R04 fields additive, see CHANGES) · DB schema **v2 unchanged** (no migration) · new `deploy/rollback.sh` |
| Source fingerprint | sha256 over apps/ packages/ workers/ engine/bundle engine game src+tools, deploy scripts, tests = `43ec60b97d6ba2ae9e4759163f39c2d5084fad9fc9953d8ee61d87acf5f7764c` |

Install (root, Aliyun Cloud Assistant; single spaces only):
```
curl -fsSL -X POST https://temp.sh/cwoRH/gift-r04-install.sh -o /tmp/g.sh && echo dce331a621fb97f76cf1e1936462b69ee4aeb2be046d2b7d189ebbf520a7c1e5 /tmp/g.sh | sha256sum -c && bash /tmp/g.sh
```
Direct form (same as previous deploys, POST for temp.sh):
```
curl -fsSL -X POST https://temp.sh/yFqlZ/gift-site-20261107-4fd0c4366a.tgz -o /tmp/gift.tgz && echo 934b01fde63163c28a1a1ec2c9ba31cd94ebba8044dd43d6137642e81981efc9 /tmp/gift.tgz | sha256sum -c && rm -rf /tmp/gift-rel && mkdir -p /tmp/gift-rel && tar xzf /tmp/gift.tgz -C /tmp/gift-rel && bash /tmp/gift-rel/install.sh
```
install.sh keeps `/opt/gift-site/data` (gift.db, payqr, gifts), keeps every existing value in `gift-site.env` (only appends missing non-secret keys), backs up gift.db (`VACUUM INTO backups/gift-db-<ts>.db`) and the previous release before switching, keeps the old release dir under `releases/`.
Rollback:
```
bash /opt/gift-site/current/deploy/rollback.sh 20261105-9310a3fe47
```
(equivalent manual: `ln -sfn /opt/gift-site/releases/20261105-9310a3fe47 /opt/gift-site/current && systemctl restart gift-site`; optional `--restore-db /opt/gift-site/backups/gift-db-<ts>.db`).
**Rollback limit (tested, `evidence/r04/release/rollback-compat.json`):** the old release reads the R04 database fine (drafts with storyPlan, R04 gifts, ops) — but it has a single player bundle (pls-gift-1.0.0), so gifts generated under R04 (pls-gift-1.1.0, gift mode) would open in the old player after a rollback; their give/walk actions are not supported there. Gifts made before R04 are unaffected either way.

## Test results (this round, all re-run 2026-11-07 02:20–02:41 CST unless noted)

| Suite | Result | Evidence |
|---|---|---|
| Unit `node --test tests/unit/*.test.mjs` (compiler, plan 12, slug, smtp, payments) | **45/45** | console (re-run 02:3x) |
| API acceptance `tests/api/api-suite.mjs` (incl. real kill + restart) | **51/51** | `evidence/r04/api/result.json` |
| UI states / breakpoints `tests/e2e/ui-states.mjs` | **38/38** | `evidence/r04/ui-states/` |
| Web flow (rewritten for 写一句→确认动作→看成品→留一句话→准备送出; desktop author A + WeChat-UA recipient + phone author B) | **58/58** | `evidence/r04/web-flow/` (22 shots, result.json, run.log) |
| R04 continuous walk-through `tests/e2e/r04-flow.mjs` (390×844) | **38/38** | `evidence/r04/flow/` (20 shots incl. `01-home-390x844.png`) |
| 12 inputs through one pipeline (plan + compile + engine validator; not played in a browser) | **12/12** (previous agent, 02:01) | `evidence/r04/inputs-12.{md,json}` |
| Release smoke (extracted tarball, NODE_ENV=production; + both bundles, rollback.sh, R04 plan gift READY) | **25/25** | `evidence/r04/release/release-smoke.json` |
| Rollback compatibility old 9310a3fe47 ↔ new on an R04-written DB copy | **12/12** (with the limit above) | `evidence/r04/release/rollback-compat.json` |
| Secret scan of the tarball incl. nested Node archive | **clean** (9 pattern hits only inside the byte-identical official nodejs.org archive) | `evidence/r04/release/secret-scan.json` |
| payments-suite / payment-ui | not re-run this round (code untouched since 11-05: 63/63, 19/19) | `evidence/h4/` |

## R04 product state
- H1 give (cookie): plays end to end; video `evidence/r04/h1/h1-real-run-give.mp4` (+ `full-run-give.mp4`), shots `evidence/r04/h1/0{1..6}-*-390x844.png`.
- H2 walk: `evidence/r04/h2/`; plan field `storyPlan` → `buildPlan()` (gift-plan/1, planHash); 3 recipes give_item / walk_together / keepsake_card.
- H3 home + author flow + share package + held revisions until “换成这一版”.
- H4: **NOT DONE** — contract doc (openapi) not yet updated for storyPlan/resolvedPlan/pendingVersionId; no mini-program dev-identity channel; capacity (20 authors / 20 bursts / 50 opens) untested; funnel/cost report not produced.
- Real devices (C10) and mini-program (C09): WorkBuddy's, unverified.

---

# Previous round

# STATUS · 我记忆里的可爱的你 · web + shared API（2026-11-05，第二轮：子域名 · 邮件 · 二维码转账）

Legend: **DONE** = really works, verified with real input in this sandbox · **MOCK PASS** = passes only with a labelled stand-in · **NOT RUN / UNTESTED** = built but not executed in the target environment · **BLOCKED** = needs something only the owner can provide · **CLOSED** = deliberately shown as “准备中”, never simulated.

Test environment: sandbox aarch64, Node v22.23.3, Chromium 153 headless (`. engine/env.sh`), servers on 127.0.0.1. **Not deployed** in this round (instruction: produce a release only). Production still runs the previous release `gift-site-20261105-13038b3e2c-r2`.

## New release (this round)

| | |
|---|---|
| Tarball | `deploy/out/gift-site-20261105-9310a3fe47.tgz` (41 MB, bundled Node 22.23.4 linux-x64) |
| sha256 | `eccb54d741f45138c52b36b68606a36f273c3e3cda70336208e3cbe8507b713d` |
| Contract | `gift-contract/1.1.0` (additive over 1.0.0) · DB schema v2 (migration adds `quotes`, `orders`, `order_log`, `slugs`, `gifts.paid_order_id`, `gifts.unpaid_expires_at`; the previous release still runs on a v2 database, so rollback stays possible) |
| Release smoke | `evidence/deploy/release-smoke.json` **19/19** (extracted tree, NODE_ENV=production) |

## Test results (this round)

api-suite, web-flow and ui-states ran mid-round; the edits after them only touched order-page labels, the alias URL display and a mail-test hint, which payments-suite, payment-ui, unit and release smoke re-covered after the last edit.


| Suite | Result | Evidence |
|---|---|---|
| Unit (`node --test tests/unit/*.test.mjs`): compiler 12 · slug rules/host parsing 8 · SMTP client vs local fake SMTP + mail-test CLI 9 · payment helpers 4 | **33/33** | `evidence/h4/unit-tests.tap` |
| Payments / slugs / host routing / SMTP end-to-end (`tests/api/payments-suite.mjs`, starts a dev server and a NODE_ENV=production server) | **63/63** | `evidence/h4/payments/result.json`, `run.log` |
| Real browser payment flow + paid addresses (`tests/e2e/payment-ui.mjs`, Chromium; subdomain via host-resolver mapping) | **19/19** | `evidence/h4/payment-ui/` (15 screenshots) |
| Existing API acceptance (`tests/api/api-suite.mjs`, incl. real process kill + restart) | **51/51** (re-run this round) | `evidence/h1/api/result.json` |
| Existing web flow (two gifts, play to the end, share, unauthorized) | **35/35** (re-run this round) | `evidence/h1/web-flow/result.json` |
| Existing UI states / breakpoints | **38/38** (re-run this round) | `evidence/h1/ui-states/result.json` |
| Release smoke | **19/19** | `evidence/deploy/release-smoke.json` |

## Summary by milestone

| Milestone | Result | Evidence |
|---|---|---|
| H0 baseline reproduction | **PASS** | `evidence/h0/` |
| H1 site + free flow end-to-end | **PASS** | `evidence/h1/*` |
| H2 capture breadth | **PARTIAL** — 30-question branching + TXT/MD/paste DONE; campus/daily routes NOT DONE (准备中) | web-flow B, ui-states |
| H3 production robustness | **PASS** | `evidence/h1/api/result.json` |
| H4 payments | **DONE in sandbox as manual QR transfer** (no payment API exists; human confirmation only). Real money flow **UNTESTED**; **BLOCKED** on price + real QR images | `evidence/h4/` |
| H4 paid subdomains | **DONE in sandbox** (host routing + `/gift/s/<slug>/` alias). `*.gift.pkusi.com` **BLOCKED** on wildcard DNS + TLS (external) | `evidence/h4/payments` H01–H07, `payment-ui` 13a/13b |
| H4 photo-character AI · four-scene full gift | **CLOSED** (labelled, not sold: `full_gift` product disabled, listed under “不包含”) | `payments` P01/P04/P15 |
| Mail (Google Workspace SMTP) | **DONE against a local TLS fake SMTP + reached real smtp.gmail.com up to AUTH**; real delivery **BLOCKED** on the app password | `smtp.test`, `payments` M01–M06 |
| H5 WorkBuddy handoff | **DONE** (1.1.0) | `../deliverables/web/workbuddy-handoff-gift-contract-1.1.0.zip` |

## DONE this round (verified)

| Item | How it was verified | Evidence |
|---|---|---|
| **Slug rules**: 3–30 `[a-z0-9-]`, no leading/trailing/double hyphen, no all-digit / `xn--`, reserved list (www, api, admin, gift, mail, static, ops, pay, login, wechat, alipay, pkusi, hark, support …), minimal profanity/impersonation substring blocklist, normalised to lower case | unit + API (422 `SLUG_INVALID` with reason) | `slug.test`, payments S02 |
| Slug only after a **confirmed** paid order; one slug per gift (changing releases the old one); unique (409 `SLUG_TAKEN`); released on gift delete and on refund | API | payments S01, S03–S06, R02 |
| **Host routing**: `Host: <slug>.gift.pkusi.com` → `/` serves the SPA locked on that gift's neutral cover; player + private files only for that gift (two-way slug↔giftId check); only cover/unlock/manifest/resources/catalog/session/events API reachable; author/ops/session-creating API and all other pages 404; unknown slug 404 | API with real Host headers (node:http) + Chromium on `http://xiaoman-ui.gift.pkusi.com` (host-resolver → local server): unlock, game loads | payments H01–H06, payment-ui 13a/13b |
| **Path alias** `https://pkusi.com/gift/s/<slug>/` (needs no DNS/TLS work): 301 to trailing slash, same cover/passphrase rules, unknown → neutral 404; old `/gift/g/<id>` still works | API + Chromium (WeChat UA, 390×844) plays after unlock | payments H07, payment-ui 12a/12b |
| **Host-safe cookies**: recipient cookie `gr_<id>` host-only (no `Domain=`), `Path=/gift/`, HttpOnly; a cookie from one slug host does not open the gift on another; the author cookie `gs_sid` is ignored on slug hosts | API + browser cookie jar | payments H05/H06, payment-ui |
| **SMTP client** (`apps/api/src/smtp.mjs`, dependency-free): implicit TLS (465) and STARTTLS (587, refuses to send credentials without TLS), AUTH PLAIN / LOGIN, RFC 2047 UTF-8 subject + From name (≤75-char words, never splits a character), text + html multipart, dot-stuffing, header-injection safe, overall timeout, untrusted certificate refused, password never in errors/logs | local TLS fake SMTP server (self-signed CA) | `smtp.test` 9/9, payments M02/M06 |
| Production mail path end-to-end: NODE_ENV=production + MAILER=smtp → OTP mail delivered through the client, binding works; “待核对转账” notice to `ADMIN_NOTIFY_EMAIL`; “付款已确认” mail to the buyer | payments suite production server → fake SMTP | payments M01–M05 |
| `node apps/api/src/mail-test.mjs <to>` reads the env file and prints only `OK:` / `FAILED:` (exit 0/1/2), never the password | unit (spawned CLI, right and wrong password) | `smtp.test` |
| **Real Gmail reachability**: from the sandbox, `smtp.gmail.com:465` TLS + EHLO + AUTH PLAIN reached; a dummy password got `534 5.7.9` (expected for a non-app password) | manual run 2026-11-05 03:2x CST | — |
| `deploy/set-smtp.sh`: password from stdin / file / hidden prompt (never argv), strips the spaces Google shows, refuses shell-unsafe characters, rewrites only `MAILER`/`SMTP_*` lines, keeps every other value (ADMIN_TOKEN, price …), writes atomically `0640 root:giftsite`, idempotent, restarts the service and prints `health mailer`; optional `--test-to` | run against scratch env files (incl. sourcing the result with bash) | — |
| **Manual QR-transfer payments**: server quote (client price ignored, 15-min TTL) → order with a 6-char reference (alphabet without 0/O/1/I/L) and exact amount → page shows QR + amount + “备注写订单号” + manual-confirmation notice → 「我已付款」 → `PENDING_REVIEW` → operator confirms/rejects | API + Chromium | payments P05–P15, payment-ui |
| Expiry: unpaid order → `EXPIRED` after 30 min (`ORDER_UNPAID_TTL_SEC`); claimed but unreviewed → `EXPIRED` after 72 h (`ORDER_REVIEW_TTL_SEC`) and the operator can still confirm; expired quote → `QUOTE_EXPIRED` | API with short TTLs | payments P05, P08, P13, P14 |
| Idempotency / races: same Idempotency-Key → same order; same quote → same order; one open order per gift (`PAYMENT_PENDING`); repeated 「我已付款」 idempotent; **concurrent double confirm → exactly one transition** (`alreadyConfirmed` on repeats, also by reference) | API | payments P06, P09, P14 |
| **Never auto-confirmed**: forged `/payments/:channel/notify` (always 403), forged client “paid” fields, fault headers, wrong admin token — order never becomes PAID, in development and **NODE_ENV=production**; code audit: exactly one statement sets `payment_status='PAID'`, inside the ADMIN_TOKEN route | API + static check | payments P10, P17, M03 |
| Unauthorized admin: missing/wrong token → 403 on list, confirm, QR upload; ops page refuses a wrong token; confirm dialog requires typing the order reference | API + Chromium | payments P02, M03, payment-ui |
| PAID unlocks only what is built: paid address, retention = 365 days from confirmation, no longer counts as “the one active free gift” (a new free short never replaces it; the worker also refuses to replace a paid gift). Four-scene route and photo characters stay closed and are listed under “不包含” | API | payments P15, P01/P04 |
| Refund/cancel by operator: buyer refund request → `REFUND_PENDING`; operator “标记已退款” → `REFUNDED` with the note that money is returned outside the system; entitlements end (slug released, retention back to the free period); idempotent; buyer can cancel an unpaid order; operator can cancel/reject non-paid orders | API | payments R01, R02, P16 |
| QR images: `DATA_DIR/payqr/{wechat,alipay}.{png,jpg}` by file drop (picked up without restart) or admin upload (PNG/JPEG magic check, ≤2 MB); served only to the order owner while payable, `private, no-store`; with none present payment stays `CAPABILITY_UNAVAILABLE` (unchanged default) | API + Chromium | payments P01, P03, P07, P18 |
| install.sh keeps existing env values (appends only missing non-secret keys + commented hints), never prints secrets; wildcard nginx block written **only** with `GIFT_WILDCARD=1` and existing cert/key, with `nginx -t` rollback | bash -n + key-append logic run against a scratch env file; wildcard part NOT RUN (no nginx here) | release smoke |

## DONE earlier (still verified this round by the re-run suites)

| Item | How it was verified | Evidence |
|---|---|---|
| Website with real imagery (hero, before/after, route card, share cover, character previews all rendered from the real game/asset pipeline) | Chromium screenshots 320–1440 px, no horizontal overflow, mobile targets ≥ 44 px | `evidence/h1/ui-states/bp-*.png`, `apps/web/public/img/` (made by `tests/e2e/marketing-shots.mjs`, `apps/web/tools/make_images.py`) |
| 3 input entries (questions / photo / text) on one draft, switchable without loss | web-flow A switches tabs, reloads, keeps names/card/entry (C04) | `web-flow/06-A-capture-questions.png`, check “after reload the same draft…” |
| Playable labelled samples (/sample): fictional free-short produced by the same pipeline + labelled historical birthday sample; audio only after a click; load-failure retry | web-flow A + ui-states | `web-flow/02..04-A-sample*.png`, `ui-states/state-sample-failed.png` |
| Free / paid boundary (free complete; full gift “准备中，暂不开放购买”, no price) | ui-states checks | `bp-1440_.png`, `state-upgrade-closed.png`, `state-checkout-closed.png` |
| Flow: anonymous draft → quick questions → memory cards (confirm) → template characters → review/confirm → job → private gift page | Real clicks/typing in Chromium, 2 gifts | `web-flow/05..13-A-*.png`, `21..28-B-*.png` |
| Two clearly different free gifts played to the full ending | A: 小满/阿禾, questions entry, no photo, library→park, desktop keyboard, 14/14 engine checks, **video**; B: 小夏/林一, text entry + uploaded photo (EXIF-rotated, cropped), different templates, 390×844 touch, 12/12 | `web-flow/A-play-desktop/` (+ `playthrough.mp4`), `web-flow/B-play-mobile/` |
| Refresh-resume | engine resume run on gift A: scene, position ±2 px, steps/items restored, continues | `web-flow/A-play-resume/result.json` 16/16 |
| Recipient: passphrase share on /g/:giftId, no account, WeChat UA 390×844, wrong password neutral, plays to the end | web-flow A recipient section | `17-R-cover-390.png`, `18-R-wrong-password.png`, `R-play-mobile/` 12/12 |
| Unauthorized access blocked (no cookie, other author, other recipient, by resource id, after stop-share / password change / disable / replace / delete) | web-flow + api-suite (C12, C13) | web-flow checks “unauthorized: …”, api C12/C13 |
| Compiler S01+S04, deterministic, braces escaped, original text verbatim, labelled system text/illustration | unit tests + engine validator + playthroughs | `evidence/h1/unit-tests.tap`, api C07 |
| Persistence behind a repository interface | `apps/api/src/repo/sqlite.mjs` (node:sqlite, WAL, migrations); all API code uses the repo methods | api-suite, restart test |
| Server-side quota: 2/day (Asia/Shanghai), one running job, 1 active free gift, confirmed atomic replacement (old disabled + share closed only when new is READY), Retry-After | api-suite C08/quota | `api/result.json` |
| Idempotency (same key → same job; key reuse with other params → 409) | api-suite C08 | — |
| Failure recovery: injected stage failure → FAILED(stage, retryable) → retry same job → READY, quota not consumed; UI retry path | api-suite C10 + ui-states | `ui-states/state-job-failed.png`, `state-job-recovered.png` |
| Worker crash mid-stage → server killed → restart → expired lease recovered → READY (attempt 2) | api-suite C10 (real process kill) | `api/result.json` |
| Revisions / versions / restore / delete; failed revision keeps the old version playable | api-suite C15/C13 | — |
| Uploads: purpose first, JPEG/PNG/WebP ≤10 MB, magic bytes, HEIC refused (also disguised), EXIF orientation applied + metadata stripped, free = 1 memory photo | api-suite C06 + web-flow B | `23-B-photo-ready.png` |
| Concurrent edits → 409 with side-by-side comparison; offline edits → “本地待同步” then synced | api C05, ui-states | `state-conflict-dialog.png`, `state-offline-pending.png` |
| No photo AI, no text AI (costs.aiCalls = 0; compiler is rule-based) | api C02 check, code | — |
| Release tarball self-contained (prebuilt web, engine bundle, worker tools, pure-JS ajv deps, Node 22.23.4 linux-x64), runs in production mode from the extracted tree, produces a gift without a browser | `tests/release/release-smoke.mjs` | `evidence/deploy/release-smoke.json` |
| nginx include insertion: only the pkusi.com 443 (and content-serving 80) block, idempotent | sample config test | `evidence/deploy/nginx-include-*.{json,conf}` |

## MOCK PASS (labelled stand-ins)

| Item | Stand-in | Production behaviour |
|---|---|---|
| Email-code binding in development | `MAILER=dev` shows the code on the page with “开发模式” | forced off in production; production now uses the SMTP client (tested against a local fake SMTP only) |
| Mail server | local TLS fake SMTP (`tests/lib/fake-smtp.mjs`, self-signed CA) | real Google Workspace SMTP: reached up to AUTH, real delivery untested |
| Collection QR | a generated image stamped “TEST ONLY – NOT A REAL PAYMENT CODE” | owner's real WeChat Pay / Alipay merchant codes |
| Subdomain DNS | Chromium `--host-resolver-rules` mapping `*.gift.pkusi.com` to the local server; API tests send real `Host` headers | needs wildcard DNS + TLS |
| Fault injection (`x-dev-fault`) | only with `ALLOW_FAULT_INJECTION=1` outside production | ignored in production (release smoke + payments M03) |

## NOT RUN / UNTESTED

- Installing this release on the ECS (not deployed by instruction). install.sh new parts (env key append, payqr dir, wildcard block) were not executed as root with systemd/nginx.
- Real money: no real transfer was made; real WeChat/Alipay receipts were never matched against a reference code.
- Real Google SMTP delivery with the real app password (inbox placement, spam folder). pkusi.com has SPF `include:_spf.google.com` and a Google DKIM key; **no DMARC record** (optional, recommended).
- Real `*.gift.pkusi.com` over Cloudflare; WeChat in-app browser “识别图中二维码” on the order page; Safari/WebKit; real phones.
- Bundled Node x64 for this release (sandbox is arm64; the previous release proved the same runtime on the server).

## BLOCKED (needs the owner)

| Item | What unblocks it |
|---|---|
| Paid checkout price | The spec pack defines **no price for this product** (¥139 is only a hypothesis for the not-built full gift). Set `PRICE_PAID_GIFT_FEN` (fen). Until then checkout stays closed. |
| Collection QR images | Upload in 运营台 or drop `wechat.png` / `alipay.jpg` into `/opt/gift-site/data/payqr/`. Use merchant (经营) codes; personal codes have commercial-use limits on both platforms. |
| Mail delivery | Google app password for `bran@pkusi.com` (2-Step Verification on; Workspace admin allows app passwords) → `deploy/set-smtp.sh`, then `mail-test.mjs`. |
| `https://<slug>.gift.pkusi.com/` | `*.gift.pkusi.com` DNS (currently NXDOMAIN) + edge TLS (Cloudflare free Universal SSL covers only `*.pkusi.com`, not `*.gift.pkusi.com` → Advanced Certificate Manager, or grey-cloud DNS + Let's Encrypt wildcard via DNS-01) + origin cert/key, then `GIFT_WILDCARD=1` install. Until then `/gift/s/<slug>/` is the paid address and the UI does not show subdomain links. |
| Deployment of this release | Upload the tarball to the server and run install.sh (RUN.md). |
| Photo-character AI, four-scene routes, WeChat login / web-view | unchanged from the previous round (provider + budget, route art + validation, AppID/AppSecret). |

## Known limitations / judgment calls
- Free short uses the first confirmed memory card; others stay in the draft for the full gift (stated on the review page).
- User writing “图书馆” still gets the park map (library is a full-gift scene); the original words keep “图书馆” and the style step says so.
- Hero h1 is 48 px instead of 52 px so the title does not orphan “你” at 1440 px.
- HEIC is refused rather than converted (no HEIF decoder on the server).
- Recipient/author sessions are cookie-based; the mini-program Bearer-token session is specified but not implemented (`/sessions/wechat` → CAPABILITY_UNAVAILABLE).

- Paid product is `paid_gift` (“付费保存版：独立地址 + 保存一年”) applied to an existing READY free gift — chosen because the spec's full gift (four scenes + photo characters) is not built; it is not sold.
- A refund restores the free retention date; if the gift had been revived from “replaced” at confirmation it stays active (edge case, not enforced back).
- Admin can confirm from UNPAID/EXPIRED/REJECTED/CANCELED as well (money can arrive late or after a mistaken reject); never from a deleted gift or a gift already paid by another order.
- `openapi.yaml` 1.0.0 had a YAML syntax error (`GiftVersion[]` unquoted); fixed in 1.1.0 (file now parses).

## 生产部署（2026-11-05 02:21 CST，Hark 执行）
- 首次安装 InvokeId t-use724cljzp0nwg 退出码 2：install.sh 在无备份时 `ls` glob 失败触发 pipefail。已修复（第 89–90 行加 `|| true`），重新打包 `deploy/out/gift-site-20261105-13038b3e2c-r2.tgz`，sha256 `9d595fe45d0c0c321202d14997f457de4c9ab061742e7eb34ab56a92e994faea`。
- 第二次安装 InvokeId t-use724d4l4we3nk，ExitCode 0，7 秒：Node 22.23.4 自带运行时（系统 Node 20 未动），gift-site.service active，nginx 仅向 pkusi.com server 块插入一行 include，nginx -t 通过。
- 公网验证（沙箱 → https://pkusi.com/gift/ 经 Cloudflare）：`evidence/prod/prod-smoke.json` 10/10 PASS，含服务器 x64 worker 真实生成 READY 免费礼物、作者可开、匿名 404、绑定/支付返回关闭。根站、/human/、/yuppie/ 仍 200。
- 未测：公网上的真实浏览器通关（沙箱 Chromium 无法走带认证代理）、真机/微信内置浏览器/Safari、真实 SMTP。
- WorkBuddy 交接 ZIP 与源码 ZIP 已由 Hark 生成于 `../deliverables/web/`（上一版 STATUS 提前标 DONE，现已属实）。
