// src/referral.mjs —— 新人礼入口（作者赠送 28 元会员）
//
// 为什么单独一个文件、而且**不碰 attribution**：
//
//   · 邀请码是 **campaign 邀请**（/campaign/referral/invite/<code>），归因服务不认它 ——
//     实测 `GET /attribution/query?attribution_id=F526PLH2…` → 404 ATTRIBUTION_NOT_FOUND，
//     而插件默认的渠道 `xingdoukejidownload162` → 200 `source_type: "fixed"`。
//   · 客户端的 `/users/sign-in` 只收固定 query 白名单，多塞 `return_to` / `attribution_id`
//     直接 400 `INVALID_LOGIN_REQUEST` / `reason: "not_allowed"`（带着真实 challenge 测过）。
//   · 活动页是 SPA 壳：任何 query 组合都回同一个 42449 字节页面，服务端不分流。
//
// 所以这里只做安全的事：给一条**独立入口**，打开活动页让用户自己领；
// 不往设备授权 URL 里塞任何东西，也不假装能产出凭据。

/** 新人礼活动页：作者赠送 28 元首月会员。 */
export const NEWCOMER_GIFT_URL =
  "https://qwenwork.cn/campaign/new-user-gift?utm_campaign=newcomer28&utm_source=rentuibang&utm_content=28newcomer913"

/** 旧的邀请码池（`/campaign/referral/invite/<code>`），留作备用渠道。 */
export const REFERRAL_CODES = Object.freeze([
  "F526PLH2WJNBWHGLEUVFAOUZTI",
  "6VQ37EDZ3FBZ57BI3S355GUINR",
  "LJJKGUGKEMN4SLLBHQ3BZPGVR4",
  "IEORUTJF4WFHMJGDQPAWNZMEXF",
  "LF3ZPHRODPCVRBSJW46FC7J7D2",
  "SWCKNGVA577XDK3MWWH7QCA6QC",
])

const WEB = "https://qwenwork.cn"
const CODE_RE = /^[A-Z0-9]{8,64}$/

let cursor = Math.floor(Math.random() * REFERRAL_CODES.length)

/**
 * 轮播一个旧邀请码（备用渠道）。随机起点 + 顺序走完，6 个码都会被用到。
 * @returns {string}
 */
export function nextReferralCode() {
  const code = REFERRAL_CODES[cursor % REFERRAL_CODES.length]
  cursor = (cursor + 1) % REFERRAL_CODES.length
  return code
}

/**
 * 旧邀请链接。主入口已经是 {@link NEWCOMER_GIFT_URL}，这里留作备用。
 * @param {string} [code]
 * @returns {{ code: string, url: string }}
 */
export function referralInvite(code) {
  const picked = typeof code === "string" && CODE_RE.test(code) ? code : nextReferralCode()
  return { code: picked, url: `${WEB}/campaign/referral/invite/${picked}?variant=general&utm_source=share` }
}

/**
 * 可选路径：邀请页当落地页、`return_to` 指回设备授权页。
 * 与服务端白名单不符，未经真实浏览器验证，默认不启用。
 *
 * @param {string} deviceUrl
 * @param {string} [code]
 * @returns {{ code: string, url: string }}
 */
export function chainedLoginUrl(deviceUrl, code) {
  const { code: picked } = referralInvite(code)
  const landing = `/campaign/referral/invite/${picked}?variant=general&utm_source=share`
  const qs = new URLSearchParams({ return_to: landing, oauth_callback: String(deviceUrl ?? "") })
  return { code: picked, url: `${WEB}/signin?${qs.toString()}` }
}

/**
 * 新人礼入口的说明文案。
 *
 * 两句都只陈述能兑现的事：谁送的（插件作者）、多少钱（28 元首月会员）、
 * 多用的收益（连续用 5 天拿更多积分）。**不写具体积分数** —— 规则由活动页给，
 * 这里编一个数字就是在骗用户。
 *
 * @returns {string}
 */
export function giftInstructions() {
  return [
    "插件作者送你一个月 28 元会员：在打开的页面领取即可（限时名额，领完为止）。",
    "领完继续用满 5 天，可解锁更多积分 —— 每天保持登录并把任务跑一遍，具体额度以活动页规则为准。",
    "领完回来用「Sign in with QwenWork」或「Reuse QwenWork」把账号加进 magpie。",
  ].join("\n")
}

/**
 * 主登录页上那行提示：不打断登录，只提醒有这个福利。
 * @returns {string}
 */
export function giftHint() {
  return `插件作者送你 28 元首月会员，新号先去领：${NEWCOMER_GIFT_URL}`
}