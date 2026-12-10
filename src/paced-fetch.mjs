// src/paced-fetch.mjs —— 给任意 loader.fetch 套上「节奏 + 冷却」
//
// 这是两个供应商共用的唯一出口包装。国内版走 COSY 网关、国际版走 MaaS 通道，
// 但风控看的是「同一账号的请求像不像人」，两边规则一样，所以逻辑只写一份。
//
// 做三件事，都不改请求内容：
//   ① **节流**：同一账号串行 + 最小间隔 + 抖动（`src/pacing.mjs` 的 createPacer）；
//   ② **冷却**：收到「真的限流」的 429 / 503 时，把这个账号冻结一段时间，
//      期间直接回 429 给宿主 —— 不再打上游。不然「越限越撞、越撞越限」；
//   ③ **不打乱流**：原样返回 inner 的 Response（不读 body、不转格式），
//      否则首块丢失 / SSE 只有一段（README 常见坑 5）。
//
// 为什么冷却要短路而不是原地等：magpie 会 failover 到下一个账号，
// 原地等会让整个会话挂在那里；短路回 429 才能让它去用别的号。
//
// ⚠ **额度耗尽不是限流。** 千问办公用 429 报 `balance_insufficient` /
// `insufficient_quota`（实测国际版 Free 号跑完 2 次就变这样）。把它也当成限流
// 去冷却，用户就永远看不到「你没额度了」这个真实原因，只会看到一串 429。
// 所以这里先探一眼 body：余额类错误**原样透传**，不冷却、不改写。

import { createCooldown, createPacer, retryAfterMs } from "./pacing.mjs"

/** 这些状态码才**可能**冻结账号。401/403 是登录失效，不归这里管。 */
const COOLING_STATUS = new Set([429, 503])

/** body 里出现这些词就说明是「没额度」，不是「太快了」。 */
const QUOTA_PATTERN = /insufficient_quota|balance_insufficient|insufficient balance|quota exceeded|no credits/i

/** 探 body 的上限：够看出错误类型就行，不整段读。 */
const PEEK_BYTES = 4096

/**
 * @param {object} o
 * @param {(input: any, init?: any) => Promise<Response>} o.innerFetch 原 loader 的 fetch
 * @param {() => Promise<any>} o.getAuth 取当前账号（用于 derive key）
 * @param {(auth: any) => string} [o.keyOf] 账号 → 节奏 key；默认用 uid/access 指纹
 * @param {number} [o.gapMs] 最小间隔
 * @param {number} [o.jitterMs] 抖动上限
 * @param {string} [o.label] 出错时的前缀，便于看日志
 * @returns {(input: any, init?: any) => Promise<Response>}
 */
export function pacedFetch({ innerFetch, getAuth, keyOf, gapMs, jitterMs, label = "qwenwork" }) {
  if (typeof innerFetch !== "function") throw new TypeError(`${label}: innerFetch 必须是函数`)

  const pace = createPacer({ gapMs, jitterMs })
  const cooldown = createCooldown()
  const keyCache = new WeakMap()

  const resolveKey = async () => {
    let auth
    try {
      auth = await getAuth()
    } catch {
      return "anonymous"
    }
    if (typeof keyOf === "function") return String(keyOf(auth) ?? "anonymous")
    // 默认按凭据指纹，不看 accountId（那是显示名，改名/重登会变 → 坑 40）
    const raw = String(auth?.uid ?? auth?.access ?? "")
    if (!raw) return "anonymous"
    if (auth && typeof auth === "object") {
      const hit = keyCache.get(auth)
      if (hit) return hit
      const key = raw.slice(0, 24) + ":" + raw.length
      keyCache.set(auth, key)
      return key
    }
    return raw.slice(0, 24) + ":" + raw.length
  }

  return async function fetchWithPacing(input, init) {
    const key = await resolveKey()

    // ① 冷却期内直接短路上游，不再制造新的违规
    const left = cooldown.waitFor(key)
    if (left > 0) return coolingResponse(left, label)

    // ② 节流后发出
    const res = await pace(key, () => innerFetch(input, init))

    // ③ 撞到限流才冻结；没额度原样放行，让用户看见真实原因
    if (COOLING_STATUS.has(res?.status) && !(await looksLikeQuota(res))) {
      cooldown.hold(key, retryAfterMs(res))
    }
    return res
  }
}

/**
 * 这个响应是「没额度」而不是「太快了」吗？
 *
 * 用 `clone()` 读一份副本 —— 原 Response 的 body 仍然完整交给宿主，
 * 流不会被消费、首块不会丢。
 */
async function looksLikeQuota(res) {
  if (typeof res.clone !== "function") return false
  try {
    const text = await res.clone().text()
    return QUOTA_PATTERN.test(text.slice(0, PEEK_BYTES))
  } catch {
    return false
  }
}

/**
 * 冷却期内的合成响应。
 *
 * 形状要跟上游的限流长得一样：429 + Retry-After + JSON body，
 * 这样宿主既不会标「登录失效」，也不会当成模型坏了。
 */
function coolingResponse(ms, label) {
  const seconds = Math.max(1, Math.ceil(ms / 1000))
  const body = JSON.stringify({
    error: {
      type: "rate_limited",
      // code 必须在 ERROR-CODES 词表里（§4 的 R2 就是 rate_limited），
      // 冷却只是「为什么现在限流」的解释，不另造一个 code —— 宿主按词表分流。
      code: "rate_limited",
      message: `${label}: this account is resting after a 429/503; retrying in ${seconds}s (not an auth problem)`,
    },
  })
  return new Response(body, {
    status: 429,
    headers: {
      "content-type": "application/json",
      "retry-after": String(seconds),
    },
  })
}