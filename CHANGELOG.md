# 更新记录

## 0.6.2 — 2026-12-10

**修 Reuse 入口在 NAS 上扫不到账号（os.homedir() 不等于配置目录）**

NAS 容器里 HOME=/config/home，但 magpie 的配置在 /config/magpie。
configDirOf() 只按 homedir/.config/magpie 拼路径，于是 8 个已有
qwenwork 账号一个都扫不到 —— 本机有 8 条 Reuse 入口，NAS 上 0 条。

改成按候选目录逐个探测「谁有 plugin-auth.json 就是谁」：
MAGPIE_CONFIG_DIR → MAGPIE_HOME → ~/.config/magpie → /config/magpie
→ $XDG_CONFIG_HOME/magpie → %APPDATA%\magpie → %LOCALAPPDATA%\magpie。

NAS 实测：改前 0 条，改后 8 条（小张 / 刘曦 / 华华的世界 / niubige /
阿瑞巴蒂 / 余仙林 / giao / 小钟）。

check.mjs 48 通过 0 失败。
## 0.6.1 — 2026-12-10

**国际版 `gpt-6.1-sol` 显示名改成 `gpt-6.1-sol`**

厂商在 chat-modes 目录里给这个模型写的 display_name 是「旗舰 / Flagship」——
那是**档位营销名**，不是模型名。用户在列表里看到「旗舰」，不知道自己在选哪个模型。

`src/intl-maas.mjs` 加了 `DISPLAY_OVERRIDES`：

```js
const DISPLAY_OVERRIDES = Object.freeze({ "gpt-6.1-sol": "gpt-6.1-sol" })
```

**只覆盖这一个。** 别的（「标准」「高级」）是厂商对 qwork 档位的自有语义，
对应什么模型由它们的目录决定，不替它改 —— 改了反而和官方客户端对不上。

实测 12 条目录的显示名：

```
qwen3.8-flash      → 标准              （厂商原文，不动）
glm-5.3            → 高级              （厂商原文，不动）
gpt-6.1-sol        → gpt-6.1-sol      ← 改的就是这个
qwen4-max          → Qwen4-Max
qwen3.8-max        → Qwen3.8-Max
minimax-m4         → MiniMax-M4
deepseek-flash     → DeepSeek-V4.1-Flash
glm-5.3-flash      → GLM-5.3-Flash
kimi-k3.1-pro      → Kimi-K3.1-Pro
minimax-m3.1-flash → MiniMax-M3.1-Flash
```

`check.mjs` 48 通过 0 失败。

## 0.6.0 — 2026-12-10

**国内版 / 国际版风控对齐：一条规则，两个站点都吃满**

这一版只做对齐，不加功能。目标是把两边拉到同一水平线，没有一边比另一边裸。

### 1. 客户端 UA 覆盖到每一个出口

之前只有部分出口带 UA，`campaignCall`、`fetchUsage`、`dedicatedProbe` 三处还硬编码
`User-Agent: "Qoder"` —— QwenWork 的客户端不叫 Qoder，报这个名字等于自己说是别的产品。

现在 UA 收进 `cosyHeaders()` 这一层，所有走 COSY 的出口（目录、额度、队列、lingma）
自动带上；三处硬编码全部改成 `qoderwork/<site.app.version>`。

实测：9 个出站 `fetch` 调用点，**0 处**缺 UA，**0 处**残留 `"Qoder"`。

### 2. 版本按站点分开报

```
qwenwork       app: 2.4.4 / 2.4.4-26120201   （本机 QwenWorkCN）
qwenwork-intl  app: 2.1.0 / 2.1.0-26120204   （本机 QwenWork）
```

以前共用一个常量，国内版一直在报国际版的版本号。版本号是所有 `X-QwenWork-*` 的值，
报一个客户端没发过的版本，本身就是异常信号。

### 3. 补齐 `X-QwenWork-App-Mode`

客户端的 `getQwenWorkClientHeaders()` 最后一项是这个，之前漏了。现在 CN 侧 9 个头、
INTL MaaS 侧 11 个头，两边都有它。

### 4. 节奏 + 冷却统一到 `src/paced-fetch.mjs`

之前只有国际版 MaaS 通道有节奏器，国内版和网关档裸奔。现在两个供应商的 `loader`
都挂同一个包装：

- 同账号串行 + 300ms 间隔 + 0~200ms 抖动（`src/pacing.mjs` 的 `createPacer`）；
- 429 / 503 时按 `Retry-After` 冻结该账号，期间本地回 429，不再打上游；
- 原样返回 inner 的 Response —— 不读 body、不转格式，流式与 `tool_calls` 帧不受影响。

**关键取舍：额度耗尽不算限流。** 千问办公用 429 报 `balance_insufficient` /
`insufficient_quota`。把它当限流去冷却，用户就永远看不到「你没额度了」这个真实原因。
所以 `looksLikeQuota()` 先 `clone()` 探一眼 body，余额类错误**原样透传、不冷却**。

实测三条：

```
额度耗尽（insufficient_quota）→ 上游被调 3/3 次，body 原文透传，不冷却
真限流（rate_limited）      → 上游被调 1/3 次，本地回 429 + retry-after: 7
流式响应                    → content-type / tool_calls / [DONE] 全部完好
```

### 5. 删掉重复实现

`src/intl-maas.mjs` 里那份 `createPacer` 删了（与 `src/pacing.mjs` 重复）。
两处各排各的队，风控照样数得出来。

`check.mjs` 48 通过 0 失败；`check-ua.mjs` 0 违规。

## 0.5.5 — 2026-12-10

**国内版 / 国际版各报自己的客户端版本（之前两个都报 2.1.0）**

0.5.2 把 `QWENWORK_APP` 从猜的 `1.2.1` 改成 `2.1.0` —— 那是**国际版**客户端的版本。
但 CN 客户端装的是 **2.4.4-26120201**，两个站共用这一个常量，等于国内版一直在报错版本号。
版本号是所有 `X-QwenWork-*` 头和 UA 的值，报一个客户端从没发过的版本，本身就是异常信号。

改法：站点配置各带自己的 `app`，`qwenworkClientHeaders(site)` / `cosyHeaders` 都读它。

```
qwenwork      app: { version: "2.4.4", release: "2.4.4-26120201" }   // 本机 QwenWorkCN
qwenwork-intl app: { version: "2.1.0", release: "2.1.0-26120204" }   // 本机 QwenWork
```

实测（`qwenworkClientHeaders(site)` 的真实输出）：

```
CN   UA: qoderwork/2.4.4  Version: 2.4.4  Release: 2.4.4-26120201  Build: 26120201
INTL UA: qoderwork/2.1.0  Version: 2.1.0  Release: 2.1.0-26120204  Build: 26120204
```

`clientHeaders` 调用点从 `site.clientHeaders?.()` 改成 `site.clientHeaders?.(site)`（两处：
`apiJson` 与 usage 读取）；`cosyHeaders` 的 UA 兜底也从共用常量改成 `site.app`。
`src/intl-maas.mjs` 的 `CLIENT` 本来就是 2.1.0，跟国际版一致，不动。

`check.mjs` 48 通过 0 失败；`check-ua.mjs` 0 违规。

## 0.5.4 — 2026-12-10

**第二条登录方式改为「领 28 元首月会员（作者赠送）」**

链接换成新人礼活动页：
`https://qwenwork.cn/campaign/new-user-gift?utm_campaign=newcomer28&utm_source=rentuibang&utm_content=28newcomer913`

标签从「注册领 28 元首月会员（邀请链接）」改成「领 28 元首月会员（作者赠送）」—— 短一点，
也不会让人以为要重新注册。

说明文案三句，只写能兑现的：

1. 插件作者送你一个月 28 元会员，打开页面领取（限时名额）；
2. 继续用满 5 天可解锁更多积分，每天保持登录并把任务跑一遍，额度以活动页规则为准；
3. 领完回来用「Sign in with QwenWork」或「Reuse QwenWork」把账号加进 magpie。

**没有编具体积分数** —— 规则由活动页给，这里写死一个数字就是骗用户。

主登录的 `instructions` 也从「带邀请码」换成一行福利提示（`giftHint()`）：
不打断登录流程，只在同一屏提一句去哪儿领。

旧的 6 个 `/campaign/referral/invite/<code>` 邀请码保留在 `REFERRAL_CODES`，
`referralInvite()` / `chainedLoginUrl()` 也还在，作为备用渠道不删。

`check.mjs` 48 通过 0 失败；`check-ua.mjs` 0 违规。

## 0.5.3 — 2026-12-10

**新增「注册领 28 元首月会员」入口：6 个邀请码轮播**

独立的一条登录方式（`label: 注册领 28 元首月会员（邀请链接）`），每次点开轮播一个邀请码：
`F526PL… → 6VQ37E… → LJJKGU… → IEORUT… → LF3ZPH… → SWCKNG…` 走完再从头。
不是纯随机，所以 6 个码都会被用到，不会有码一直饿着。

**为什么单独一条、而不是塞进主登录的 URL**（三条都是实测结论，写在 `src/referral.mjs` 顶部）：

1. 归因服务不认邀请码：`GET /attribution/query?attribution_id=F526PLH2…` →
   `404 ATTRIBUTION_NOT_FOUND`；而插件默认渠道 `xingdoukejidownload162` → `200 source_type: "fixed"`。
   两套是完全不同的机制（campaign 邀请 vs 渠道归因）。
2. `gateway.qwenwork.cn/users/sign-in` 只收固定 query 白名单：多加 `return_to` / `attribution_id`
   直接 `400 INVALID_LOGIN_REQUEST` / `reason: "not_allowed"`（带真实 challenge 也 400）。
3. `qwenwork.cn/signin?return_to=…` 对任何 return_to 都回同一个 42449 字节 SPA 壳，
   服务端不分流 —— 也就是说这条只能靠前端路由，未经真实浏览器验证，不做默认路径。

所以邀请码只进 `instructions`（用户看得见、点得开），不污染设备授权 URL。
`callback()` 明确回 `failed` + 文案「本入口不产出凭据，注册后用 Sign in / Reuse 添加账号」，
不假装成功、不写脏凭据。

`check.mjs` 48 通过 0 失败；`check-ua.mjs` 0 违规。

## 0.5.2 — 2026-12-10

**降风控：请求形态从「半个客户端」补成「完整客户端」**

三条都是从本机真实客户端安装包里读出来的（`D:\AI\QwenWorkCN\2.4.4-26120201` 与
`D:\AI\QwenWork\2.1.0-26120204` 的 `resources/app.asar`）。

**① 国际版 MaaS 聊天以前只带 UA + Accept**

`index.mjs` 的 MaaS 通道手写了 `User-Agent` 和 `Accept` 就发出去，而客户端的
`getQwenWorkClientHeaders()` 实际会带一整套：
`X-QwenWork-Version / Release-Version / Build / Platform / Arch / Channel / App-Mode`
再加 `X-Agent-Skills: qwenwork-router`。少七个头 = 「不像官方客户端」。
现在整组走 `maasClientHeaders()`，一处定义。

**② 版本串是猜的**

`CLIENT = { version: "1.2.1", release: "1.2.1-26092107" }` 与
`src/vendor/qoder.mjs` 的 `QWENWORK_APP` 都是 1.2.1，但本机装的是 **CN 2.4.4 / INTL 2.1.0**。
版本号是所有 `X-QwenWork-*` 头的值，报旧版本本身就是异常信号。两处一起改成 2.1.0 / 2.1.0-26120204。

**③ 国内版 cosyHeaders 完全不带 UA**

`chatHeaders()` → `cosyHeaders()` 返回的头里没有任何 `User-Agent`，请求发出时用的就是宿主
透传的 `magpie/<version>` —— 正是 README 坑 38 说的「第三方客户端」判定形态。
现在补成 `qoderwork/<客户端版本>`。

**④ 国际版 MaaS 通道加出站节奏器**

客户端是单进程「一问一答」，magpie 会并发派发（多 Agent、多模型同时打）。
新增 `createPacer({ minGapMs: 300, jitterMs: 200 })`：同凭据请求串行 + 300ms 间隔 + 0~200ms 抖动。
实测 5 连发被拉成 1.9 秒（原来 <100ms 全出去）。

**没动的部分**：刷新链路本来就有单飞（`locked()`）和写回（`client.auth.set`），这部分已经是稳的。

`check.mjs` 48 通过 0 失败；`check-ua.mjs` 0 违规。

## 0.5.1 — 2026-11-21

**MaaS 请求显式带客户端 UA**

官方：客户端所有请求带 `qoderwork/<version>`；WAF 对没有 UA 或脚本默认 UA（`python-urllib` 等）回 200 + HTML 挑战页，body 不是 JSON。
我们：签发、目录、聊天三处都显式带同一个客户端 UA，不再依赖宿主 `fetch` 的默认值。
为什么更好：换宿主实现或换运行时都不会退化成 HTML 页；与仓库既有的 UA 规矩（`check-ua.mjs`）一致，零额外成本。

- 新增 `maasUserAgent()`，`maasClientHeaders()` 与聊天请求统一使用
- 新增 1 条回归测试：每个打 MaaS 的请求都带客户端 UA

## 0.5.0 — 2026-11-21

**国际版放出 9 个被聚合掉的真实模型（逆向桌面客户端）**

官方：网关只认 `qwork-advanted/auto/ultimate` 三个逻辑档，客户端却在 `chat-modes` 里列 11 个真实模型；把那些 key 直发网关一律 400 `model_not_found`。
我们：照客户端的两套执行策略分开走 —— `harness=qoder-cli` 的仍走网关，`harness=oc` 的先用 `POST /api/desktop-sessions` 换 2 小时 MaaS 凭据，再拿响应里的 `base_url` + `access_token` 调 `/v1/chat/completions`。
为什么更好：模型从 3 个变成 12 个，`DeepSeek-V4.1-Flash`、`GLM-5.3`、`Kimi-K3.1-Pro` 等直接可选；没有新增任何弹窗或额外操作。

- 新增 `src/intl-maas.mjs`：签发、按账号缓存（提前 10 分钟续期）、目录读取、模型元数据
- `index.mjs`：国际版 `provider.models` 合并 oc 模型；`auth.loader` 按模型键改写请求到 MaaS，`qwork-*` 与其它请求原样走网关
- 换凭据失败自动回退原通道，不阻塞登录与聊天
- 新增 7 条单测（签发校验、缓存续期、目录过滤、harness 判定、元数据、路由判定）

## 0.4.8 — 2026-11-21

**把签到结果提示统一成人话**

- 未登录：「未登录，无法检查会员福利」，不再出现“首次桌面会员任务”这类内部叫法
- 已开通：「已开通个人基础版，本次跳过重复领取」
- 不符合资格：「此前已在桌面端发起过任务或已领过本活动会员，每账号仅限一次」
- 待确认：「官方案例已提交，官方尚未确认；稍后自动复查，暂不记为已领取」
- 成功 / 处理中：`已发放：个人基础版 1 个月`、`官方处理中：…，稍后自动复查`，套餐名用中文而不是 `basic`
- 出错：「签到未完成：<原因>」，不再一律写成“失败”

## 0.4.7 — 2026-11-21

**把“不符合活动资格”的原因说清楚**

- 官方规则：此前在桌面端发起过任务（含已领过本活动会员）的账号不可再参与，一次性活动
- 之前只显示“当前账号不符合本次首次桌面活动资格”，容易让使用者以为插件坏了
- 现在明确提示“此前已激活或已领取过，无法重复领取”，并保留 `ineligible` 结论不冒充失败

## 0.4.6 — 2026-11-21

**活动接口改用与聊天相同的客户端身份（风控一致性）**

- 之前活动请求自造了一套身份：UA `QwenWork/2.1.0`、写死 build、平台/架构写死 win32/x64、且没有 `X-Request-Id`
- 现在直接复用 vendor 的 `qwenworkClientHeaders`：UA `qoderwork/<版本>`、每次请求独立 `X-Request-Id`、平台/架构取真实运行环境
- 同一账号在网关眼里不再同时出现两种客户端；只额外补 `Accept`、`Authorization` 与活动接口需要的 `X-QwenWork-App-Mode`
- 新增回归锁：活动头与聊天头逐字段一致，且 `X-Request-Id` 每次不同

## 0.4.5 — 2026-11-21

**修复新账号签到时官方案例包 302**

- 官方案例包下载改为手动跟随 302：宿主 fetch 不跟随重定向时，之前会直接报“官方案例包 HTTP 302”
- 跳转到 OSS 等其它源时去掉 Authorization，只让 OSS 用自己的短签名验权
- 案例地址签名只有 60 秒有效，失败后重新读取 materials 拿新签名重试一次
- 明确重定向上限 3 跳、无可用 Location 时报可读错误
- 新增 302 跟随与跨源去 Authorization 的回归测试

## 0.4.4 — 2026-11-21

**修正国际版积分与“免费”标签语义**

- 国际版三个模型不再因 `price_factor=0` 全部显示绿色“免费”，避免 Free-first 路由把付费积分任务当免费任务派发
- `qwenwork-intl` 新增 `catalogPriceUnknown`：free 固定为 false，rate / rateWas 以 0 表示倍率未知，不猜 1X / 2X / 3X
- 国内版、Qoder 的免费判定与倍率显示保持不变
- 实测 Free 账号 700 积分来自 500 注册奖励与 200 每日登录奖励；同一代码题 Pro / Standard / Flagship 均有积分扣减
- 新增国际定价边界回归测试；公开仓库仍不包含测试或 CI

## 0.4.3 — 2026-11-21

**新增 QwenWork 国际版并补齐上游许可署名**

- 合并并整理 Gyl1219 的 PR #1：新增 `qwenwork-intl`，显示名“千问办公国际版 QwenWork Intl”
- 国际设备流使用独立 `deviceWeb / deviceClientId / deviceRedirect`，国内站点默认值保持不变
- 国际版不接国内固定渠道、账号复用或桌面会员活动，两个具名导出各自维护登录态
- 修正 LICENSE 实际署名为 `Johorion and contributors`，NOTICE 保留 PR 贡献者与上游来源
- 随附 `magpie-community/plugins` 和 CLIProxyAPI 的完整 MIT 许可文本
- 新增多 Provider、国际设备流、CN 默认值与许可证回归测试；公开仓库仍不含测试或 CI

## 0.4.2 — 2026-11-21

**恢复正常插件显示名**

- 显示名统一为“千问办公 QwenWork”
- 免费领个人基础版与500月度积分仅保留在 README 功能说明，不再塞进插件名称
- 同步供应商入口、注册信息、包元数据和交接文档

## 0.4.1 — 2026-11-21

**复用凭据新鲜度与旋转续期协调**

- 点击复用时重新读取原 provider 最新凭据，不使用发现账号时的旧快照
- 原凭据被移除或 UID 变化时返回 failed，不回退旧 Token
- 目标账号续期前优先采用同一 UID 的最新有效凭据
- 旋转 refresh token 后同步同一旧链上的 QwenWork 记录；独立刷新过的新链不被覆盖
- 新增最新凭据、失效回退与续期同步回归测试

## 0.4.0 — 2026-11-21

**精简账号入口，支持复用已有 QwenWork 登录**

- 显示名改为“千问办公免费领基础会员+500积分 QwenWork Free Basic”
- 移除全部插件选项、第三方收益平台登录、卡片、查询模块和奖励命令
- 渠道固定为所有者渠道，登录页不再要求填写渠道、短信验证码或额外 Token
- 新增本机已有 `qwenwork` 账号发现与 UID 去重，复用凭据时不重新打开浏览器
- 复用账号后由 Magpie 自动签到或每账号“立即签到”自动完成基础版领取
- 复用时写入掩码 `accountId`，避免卡片显示整段内部账号 ID
- 公开仓库只保留插件本体，不包含测试、CI 或本机凭据

## 0.3.1 — 2026-11-21

- `auth.checkin` 支持每日自动签到和每账号立即签到
- 基础版已开通时只读套餐并跳过，不重复 claim / ensure / replay
- `should_redirect=true` 时自动切换个人身份，processing 由宿主按 until 复查
- `****8051`、`****0632` 均已开通个人基础版并获得 500 月度积分

## 0.3.0 — 2026-11-20

- 默认活动改为官方案例校验与回放，不再要求模型 qualification probe
- 官方案例包 SHA256 变化时停止，不提交旧证据
- 真实回放 session / turn 均 HTTP 200，claim 最终返回 succeeded
- 首个账号回读个人基础版，领取过程未消耗模型 tokens

## 0.2.0 — 2026-11-20

- 接入首次桌面活动资格、任务状态和领取接口
- 修正活动请求 Content-Type 与失败限频
- 旧 SSE 内层 402 改按额度错误处理，不误标登录失效

## 0.1.0 — 2026-11-20

- 从 `magpie-plugin-scaffold` `v0.3.14` 生成，九个钩子齐全
- 复用 `@magpie-community/opencode-qoder-auth@0.2.71` 的设备授权、模型和续期协议
- 按官方两段式 `/users/sign-in → oauth_callback` 保留固定渠道
- 核验安装包同源性与 DingTalk 有效签名，并使用官方应用图标
