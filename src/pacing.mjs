// src/pacing.mjs —— 出站节奏器（国内版与国际版共用）
//
// 为什么需要：厂商客户端是**单进程单会话**，请求天然「一问一答」；
// 而 magpie 会并发派发（多 Agent、多模型同时打同一个账号），瞬间并发在风控眼里
// 就是「不像人」。这里做三件事，都不改请求内容，只改时序：
//
//   ① **串行**：同一把 key（一个账号）同时只有一个请求在飞；
//   ② **最小间隔**：两次请求之间至少 gapMs；
//   ③ **抖动**：再加 0~jitterMs 的随机延迟 —— 固定间隔本身就是个机器指纹。
//
// 为什么按 key 分而不是全局：不同账号互相不该排队。全局串行会让「两个号各跑一个
// 任务」变成「一个号跑完另一个才开始」，白白慢一倍。

const DEFAULT_GAP_MS = 300
const DEFAULT_JITTER_MS = 200

/**
 * 建一个按 key 分组的节奏器。
 *
 * @param {{ gapMs?: number, jitterMs?: number }} [options]
 * @returns {<T>(key: string, fn: () => Promise<T> | T) => Promise<T>}
 */
export function createPacer({ gapMs = DEFAULT_GAP_MS, jitterMs = DEFAULT_JITTER_MS } = {}) {
  if (!Number.isFinite(gapMs) || gapMs < 0) throw new TypeError(`createPacer: gapMs 必须是非负数字`)
  if (!Number.isFinite(jitterMs) || jitterMs < 0) throw new TypeError(`createPacer: jitterMs 必须是非负数字`)

  /** key → { chain, lastAt } */
  const lanes = new Map()

  return function pace(key, fn) {
    if (typeof fn !== "function") throw new TypeError("pace: 第二个参数必须是函数")
    const laneKey = String(key ?? "")
    let lane = lanes.get(laneKey)
    if (!lane) {
      lane = { chain: Promise.resolve(), lastAt: 0 }
      lanes.set(laneKey, lane)
    }

    const run = lane.chain.then(async () => {
      const wait = lane.lastAt + gapMs - Date.now()
      const jitter = jitterMs > 0 ? Math.floor(Math.random() * jitterMs) : 0
      if (wait > 0) await new Promise((r) => setTimeout(r, wait))
      if (jitter > 0) await new Promise((r) => setTimeout(r, jitter))
      lane.lastAt = Date.now()
      return fn()
    })

    // 前一个失败不能卡住后面 —— 但失败也不该立刻放行下一个（那等于没间隔），
    // 所以链本身吞掉错误，lastAt 已经在上面写过了。
    lane.chain = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }
}

/**
 * 429 / 503 的冷却表：同一个账号被上游限流后，在 Retry-After 期间直接短路，
 * 不再打上游（否则每一次都算一次新的违规，越撞越死）。
 *
 * @param {{ now?: () => number }} [options]
 */
export function createCooldown({ now = Date.now } = {}) {
  /** uid → 解冻时间戳 */
  const until = new Map()

  return {
    /**
     * 还要等多久（毫秒）。0 表示可以打。
     * @param {string} key
     * @returns {number}
     */
    waitFor(key) {
      const t = until.get(String(key ?? ""))
      if (!t) return 0
      const left = t - now()
      if (left <= 0) {
        until.delete(String(key ?? ""))
        return 0
      }
      return left
    },
    /** @param {string} key @param {number} ms */
    hold(key, ms) {
      const k = String(key ?? "")
      const left = Math.max(0, Number(ms) || 0)
      if (left <= 0) return
      const target = now() + left
      // 只延长，不缩短：一个更短的 Retry-After 不该抹掉已知的长冷却
      if (target > (until.get(k) ?? 0)) until.set(k, target)
    },
    clear(key) {
      until.delete(String(key ?? ""))
    },
    get size() {
      return until.size
    },
  }
}

/**
 * 从响应里读 Retry-After（秒数或 HTTP-date），并夹到合理区间。
 *
 * @param {Response} response
 * @param {{ now?: () => number, fallbackMs?: number, maxMs?: number }} [options]
 * @returns {number} 毫秒；没有可读值时给 fallbackMs
 */
export function retryAfterMs(response, { now = Date.now, fallbackMs = 30_000, maxMs = 30 * 60_000 } = {}) {
  const raw = response?.headers?.get?.("retry-after")?.trim()
  let ms
  if (raw) {
    const n = Number(raw)
    if (Number.isFinite(n) && n >= 0) ms = n * 1000
    else {
      const at = Date.parse(raw)
      if (Number.isFinite(at)) ms = Math.max(0, at - now())
    }
  }
  const picked = Number.isFinite(ms) ? ms : fallbackMs
  return Math.min(Math.max(0, picked), maxMs)
}