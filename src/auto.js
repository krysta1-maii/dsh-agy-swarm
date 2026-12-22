/**
 * Automatic swarm start for Sessions that enabled "swarm on every message".
 *
 * The trigger is DSH's `user/message` record: it is appended when the turn
 * claims queued input, so the text is exactly what the user submitted. Starting
 * reuses `SwarmRuntime.startConfigured`, which keeps `/swarm <task>`, rule
 * matching, route validation and the coordinator guidance on one path.
 */

import { LIMITS } from './config.js'

/**
 * A round is "live" while a child Session is actually running or the board saw
 * activity within this window. The coordinator's own state cannot be used: it
 * flips to `working` for every turn of the host conversation.
 */
export const LIVE_WINDOW_MS = 120_000

/**
 * Decide whether an existing board still owns the conversation.
 *
 * 0.7.2 及之前只判断 `phase === 'active'`：一轮没有收尾（协调者忘了 swarm_finish、
 * 会话被压缩、用户直接关掉）就会把后面每一条消息都挡掉——「鲸群模式开着却再也没建队」。
 * 现在只有真正还在跑的一轮才拦：有非协调者成员处于 working，或最近 LIVE_WINDOW_MS 内
 * 还有动态。停摆的一轮直接让位给新一轮。
 */
export function boardIsLive(board, now = Date.now(), quietMs = 0, pending = false) {
  if (!board || board.phase !== 'active') return false
  // 还有投递/激活在途（例如正在等并发名额）→ 这一轮没停摆。
  if (pending) return true
  const members = Array.isArray(board.members) ? board.members : []
  if (members.some(member => member.role !== 'coordinator' && member.state === 'working')) return true
  const posts = Array.isArray(board.posts) ? board.posts : []
  const at = Date.parse(posts.at(-1)?.at ?? '')
  const window = Math.max(LIVE_WINDOW_MS, Number(quietMs) || 0)
  return Number.isFinite(at) && now - at < window
}

/** The manual command prefix; an auto start must never consume its own guidance. */
const MANUAL_PREFIX = '/swarm'

/**
 * 一句话确认/跟进（「继续」「对」「重启了」「我发了」）。
 *
 * 这不是新任务：已经有板时再开一轮，只会多一次开板 + 引导 + 规划。真机上 22 个板里有
 * 15 个是这么来的，而且一个 worker 都没派。整句匹配（允许尾部标点），不做前缀匹配——
 * 「对账单做一下」这种是任务，不能被误判。
 */
const CONFIRM_EXACT = new RegExp('^(' + [
  '继续', '接着', '往下', '往下走', '对', '对的', '是的', '好', '好的', '行', '可以', '嗯',
  '收到', '知道了', '明白', '谢谢', '重启', '重启了', '我重启了', '已经重启', '重新启动',
  '我发了', '已发', '发了', '做', '发', '报告先落盘', '保留原设计就行', '不用动了',
].join('|') + ')[。！!，,、\\s]*$')
const CONFIRM_MAX = 16

export function looksLikeConfirmation(objective) {
  const text = String(objective == null ? '' : objective).trim()
  if (!text || text.length > CONFIRM_MAX) return false
  return CONFIRM_EXACT.test(text)
}

/**
 * Model-visible text of one recorded user message.
 * @param data - `user/message` event payload.
 * @returns the trimmed text, or '' when the message is not a direct human prompt.
 */
export function objectiveOf(data) {
  if (data?.source?.kind !== 'user') return ''
  const content = Array.isArray(data.content) ? data.content : []
  const parts = []
  for (const block of content) {
    if (block?.type === 'text' && typeof block.text === 'string') parts.push(block.text)
  }
  return parts.join('\n').trim()
}

/**
 * Decide whether a recorded message should open a swarm, and open it once.
 *
 * A Session whose selection is on and has no active board starts a board from
 * the message text. Concurrent messages for the same coordinator share one
 * in-flight start; the board itself is the durable "already started" guard, so
 * a restart or a second message never opens a duplicate.
 */
export class SwarmAutoStart {
  constructor({ rt, mode, config }) {
    this.rt = rt
    this.mode = mode
    this.config = config
    this.starts = new Map()
    this.failed = new WeakMap()
  }

  /**
   * Observe one committed `user/message` event.
   * @param agent - live Agent owning the Session that grew.
   * @param data - the event payload.
   * @returns fulfillment after the attempted start; never rejects.
   */
  maybeStart(agent, data) {
    if (!agent || this.rt.closed) return
    if (this.rt.ctx.agents.get(agent.id) !== agent) return
    if (agent.session?.header?.origin === 'subagent') return
    const objective = objectiveOf(data)
    if (!objective) return
    this.failed.delete(agent)
    if (!this.mode.enabled(agent.session) || objective.startsWith(MANUAL_PREFIX)) return
    // 已经有板时，一句话确认不再新开一轮（见 looksLikeConfirmation）。
    if (looksLikeConfirmation(objective) && this.rt.board(agent)) return
    // 停摆的上一轮不再拦截：否则模式开着也永远不会建队。
    if (boardIsLive(this.rt.board(agent), Date.now(), this.rt.quietMs, this.rt.busy(agent))) return
    if (objective.length > LIMITS.objective) {
      this.rt.ctx.logger.warn('agy-swarm auto start: the message exceeds the ' + LIMITS.objective + '-character objective limit')
      return
    }
    try {
      if (this.rt.ctx.subagents.rootOf(agent) !== agent) return
    } catch {
      return
    }
    const existing = this.starts.get(agent)
    if (existing) return existing.observed
    const controller = new AbortController()
    const previousId = this.rt.board(agent)?.id
    // Register before returning from session/event. Writes must wait until the append is over.
    const promise = Promise.resolve().then(() => {
      controller.signal.throwIfAborted()
      return this.rt.startConfigured(agent, objective, [], this.config(), controller.signal, 'prompt', () => this.mode.enabled(agent.session))
    })
    const observed = promise.catch(error => {
      if (!controller.signal.aborted && !this.rt.closed) {
        this.failed.set(agent, { boardId: previousId, error })
        this.rt.ctx.logger.warn('agy-swarm auto start: ' + String(error?.message ?? error).slice(0, 400))
        // A failure that only reaches the log looks like a plugin with no team. Put it on the board
        // so the user and the agent can both see why, and what to do instead.
        try { this.rt.noteAutoFailure?.(agent, objective, error) } catch { /* the log line above stands */ }
      }
    }).finally(() => {
      if (this.starts.get(agent)?.controller === controller) this.starts.delete(agent)
    })
    this.starts.set(agent, { controller, promise, observed, previousId })
    return observed
  }

  waitForStart(agent) {
    const active = this.starts.get(agent)
    if (active) return active.promise
    const failed = this.failed.get(agent)
    if (failed && this.rt.board(agent)?.id === failed.boardId) return Promise.reject(failed.error)
  }

  cancel(agent) {
    const slot = this.starts.get(agent)
    if (slot) {
      this.starts.delete(agent)
      slot.controller.abort()
      this.failed.set(agent, { boardId: slot.previousId, error: slot.controller.signal.reason })
    }
  }

  dispose() {
    for (const agent of this.starts.keys()) this.cancel(agent)
  }

}
