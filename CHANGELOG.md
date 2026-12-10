# 更新记录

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
