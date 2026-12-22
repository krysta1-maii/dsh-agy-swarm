import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { createUserMessage } from '@deepseek-ai/dsh-llm'

import { EVENT, LEAD, MONITOR, byName, line, note, openBoard, plan, retire } from './board.js'
import { waitWithSignal } from './abort.js'
import { boardIsLive } from './auto.js'
import { MemberScheduler } from './scheduler.js'
import { repositoryOf } from './seam.js'
import { canResume, pendingForMember, recoveryTicket } from './delivery.js'
import { DEFAULT_MAX_WORKERS_PER_ROUND, assertRouteAllowed, resolveAutoAssignment } from './config.js'

// DSH parses user messages for slash commands. Tag injected guidance as a
// plugin notice and strip the command so it cannot re-enter this plugin.
export const GUIDANCE_SOURCE = Object.freeze({ kind: 'agy-swarm', form: 'notice', summary: 'Swarm guidance' })
/**
 * 规则模板天生不带 acceptance/owns（见 config.js 的 normalizeWorker：schema 里没有这两个字段），
 * 所以按规则自动建出来的每一批，简报里都没有任何机器可检的东西。这不是错误——模板就是模板，
 * 它换来的是快速开局——但不能让它悄悄过去：把这件事写进协调者拿到的那段指引里，
 * 让它在需要真契约时用 swarm_manage revise 补，而不是以为这批交付是可验收的。
 * 不写成帖子：那会移动板上帖号，打乱所有按编号引用的地方。
 */
export function noRepoAdvisory(scope, root) {
  try {
    const cwd = scope?.get?.('workingDirectory')?.get(root?.session)
    if (!cwd || repositoryOf(cwd)) return ''
    return ' You are working in ' + cwd + ', which is not a git repository. If this round will create or '
      + 'modify files, run git init and make the first commit now, before the workers write anything — '
      + 'otherwise nothing they produce can be reviewed, rolled back, or committed, and the round cannot finish '
      + 'without explaining why it needed no version control.'
  } catch { return '' }
}

export function bareNotice(workers) {
  const bare = workers.filter(worker =>
    !(Array.isArray(worker.acceptance) && worker.acceptance.length)
    && !(Array.isArray(worker.owns) && worker.owns.length))
  if (!bare.length) return ''
  return ` These briefs came from role templates and carry no acceptance checks and no file ownership (${bare.map(worker => '@' + worker.name).join(', ')}), so nothing in them is machine-checkable. Starting is fine; when the round needs a real contract, revise them with swarm_manage before the work counts.`
}

/**
 * 规则命中后的候选名单文本（自动建队改「先提案」用）。
 *
 * 规则只会做关键词匹配，看不出「这是个问句」「这件事一个人更快」。真机实测（kimi 那个
 * session 的 22 个板）38 人次派工里 23 人次没有任何产出，最典型的是「你没提交git和发
 * confluence 吗？」派出了整套 5 人 max effort 团队。所以规则现在只提供名单，派不派由
 * 协调者在同一回合里决定——它看得到完整上下文。
 */
export function proposalText(assignment, defaultRoute) {
  const rules = assignment.rules.map(rule => rule.name).join(', ')
  const inherited = defaultRoute?.provider && defaultRoute?.model
    ? `${defaultRoute.provider}/${defaultRoute.model}`
    : 'the coordinator model'
  const roster = assignment.workers.map((worker, index) => {
    const route = worker.route ? `${worker.route.provider}/${worker.route.model}` : `${inherited} (inherited)`
    const label = worker.displayName ? ` (${worker.displayName})` : ''
    return `${index + 1}. @${worker.name}${label} · ${route}\n   ${worker.brief}`
  })
  return `Staffing rule "${rules}" matched. This round was NOT staffed automatically — decide in this turn.\n`
    + `Candidate roster (${assignment.workers.length}); briefs come from role templates and carry no owns/acceptance:\n`
    + roster.join('\n')
    + '\nAssign them with swarm_assign (add owns and acceptance, adjust the briefs) only when the work really needs '
    + 'parallel members with separately deliverable artifacts. For a question, a status update, or work that is faster '
    + 'on your own, do not staff anyone — just finish it.'
}

export function guidance(objective, instruction) {
  const goal = String(objective ?? '').replace(/^\s*\/(?:swarm|鲸群)(?=\s|$)[ \t]*/i, '').trim()
  return `Swarm objective: ${goal}\n${instruction} The board is the shared record; do not re-run /swarm as a command.\n`
}

const blocks = text => [{ type: 'text', text }]

/**
 * 合并汇报的防抖窗口：最后一份报告之后安静这么久就冲刷。
 *
 * 只靠「整波空闲」这个状态判断在真机上会失手——最后一个 worker 落定时投递读到的
 * 投影里它可能还是 working，于是继续等，最后只能靠 quietMs 保底（实测延迟 30 秒）。
 * 防抖不依赖那个瞬间，5 秒内没有新报告就投。
 */
export const DELIVERY_BATCH_DEBOUNCE_MS = 5_000
const isChild = member => member.role === 'worker' || member.role === 'verifier'
const sameRoute = (a, b) => a && b && a.provider === b.provider && a.model === b.model
const sameEffort = (a, b) => (a?.reasoningEffort ?? undefined) === (b?.reasoningEffort ?? undefined)

/** Describe the route an omitted explicit selection uses in the current DSH settings. */
function omittedRouteText(root, selection) {
  const configured = selection?.defaultRoute?.()
  if (configured) {
    const route = `${configured.provider}/${configured.model}`
    return { english: `use the DSH default child model (${route})`, chinese: `使用 DSH 默认子代理模型 ${route}` }
  }
  const current = root.model.current()
  const inherited = current?.provider && current?.model ? `${current.provider}/${current.model}` : ''
  return {
    english: `inherit the coordinator model${inherited ? ` (${inherited})` : ''}`,
    chinese: `继承协调者模型${inherited ? ` ${inherited}` : ''}`,
  }
}

/**
 * Board text for an automatic staffing failure.
 *
 * The notice has to be actionable on its own: it names the refused route, the default child route
 * available without explicit selection, and the DSH Host setting that authorizes other models.
 */
function autoFailureText(root, error, selection) {
  const fallback = omittedRouteText(root, selection)
  const reason = String(error?.message ?? error).replace(/\s+/g, ' ').trim().slice(0, 300)
  return `自动建队失败，本轮没有开班。原因：${reason}\n解法一（无需显式路由）：不传 route 重新派活，成员会${fallback.chinese}。\n解法二（要用更多模型）：先调 list_subagent_models 查 DSH 已授权的子代理模型；要在更多模型上开班，去 DSH 设置「允许 Agent 为子智能体选择模型」勾选，然后再发一次。`
}

/**
 * The one failure worth turning into a board notice: the session has no authorized child model
 * route. Catalog misses and blocked models stay log-only — they are configuration, and the
 * existing behaviour of leaving no board behind is what tests and users already expect.
 */
function isStaffingDiagnosable(error) {
  const message = String(error?.message ?? error)
  return /no authorized DSH child model route/i.test(message)
}
const faultText = error => String(error?.message ?? error).slice(0, 400)

export class SwarmRuntime {
  constructor(ctx, projection, quietMs, appendRecord, getConfig = () => ({})) {
    this.ctx = ctx
    this.projection = projection
    this.quietMs = quietMs
    this.appendRecord = appendRecord
    this.getConfig = getConfig
    this.scheduler = new MemberScheduler(job => this.drain(job))
    this.timers = new Map()
    // 合并汇报的保底冲刷定时器（按 boardId）。见 deliver / deferCoordinatorDelivery。
    this.batchTimers = new Map()
    // 测试可以把它调小；默认 5 秒防抖。
    this.batchDebounceMs = DELIVERY_BATCH_DEBOUNCE_MS
    this.epochs = new Map()
    this.lifetime = new AbortController()
    // 自动建队那一轮的说明：不再发一条 user 消息插队，而是作为系统提示的一部分交给协调者。
    this.roundNotes = new Map()
    this.closed = false
  }

  board(root) { return this.projection.stateOf(root.session).board }

  // rootOf verifies exact live Agent identity. A separately opened child has no tree authority.
  locate(agent) {
    if (!agent || this.closed) return
    const root = agent.session.header.origin === 'subagent'
      ? this.ctx.agents.get(agent.session.header.parentSession) : agent
    if (!root || this.ctx.agents.get(root.id) !== root) return
    const board = this.board(root)
    const member = board?.members.find(m => m.id === agent.id)
    if (!member) return
    try { if (this.ctx.subagents.rootOf(agent) !== root) return }
    catch (error) { if (error.code === 'UNAUTHORIZED') return; throw error }
    return { root, board, member }
  }

  require(agent, roles) {
    const found = this.locate(agent)
    if (!found || found.board.phase !== 'active' || found.member.state === 'killed'
      || (roles && !roles.includes(found.member.role))) throw new Error('This action is unavailable to this swarm member.')
    return found
  }

  current(root, id) {
    if (this.closed || this.ctx.agents.get(root.id) !== root) return
    const board = this.board(root)
    if (board?.id === id && board.phase === 'active') return board
  }

  policy() {
    return this.getConfig() ?? {}
  }

  /** Validate the whole batch before its first board write or child activation. */
  validateAssignments(board, delta, config = this.policy()) {
    if (!delta.add?.length) return
    const max = config.maxWorkersPerRound ?? DEFAULT_MAX_WORKERS_PER_ROUND
    const retained = board.members.filter(member => member.role === 'worker' && member.state !== 'killed').length
    const added = delta.add.filter(member => member.role === 'worker').length
    const total = retained + added
    if (total > max) {
      throw new Error(`Too many workers: ${total} (maxWorkersPerRound ${max}). Finish or retire workers first.`)
    }
    for (const member of delta.add) assertRouteAllowed(member.route, config.blockedModels ?? [])
  }

  // The read, validation and append happen in one JS turn. Await only after commit.
  change(root, id, delta) {
    const board = this.current(root, id)
    if (!board) throw new Error('The swarm changed or closed. Read the board again.')
    const update = [...(delta.update ?? [])]
    for (const m of board.members) {
      if (m.state === 'paused' && delta.posts?.some(p =>
        ['post', 'report', 'review'].includes(p.kind) && p.to.includes(m.name))) {
        update.unshift({ id: m.id, state: 'waiting', fault: '' })
      }
    }
    this.appendRecord(root.session, EVENT, { version: 1, rootId: root.id, boardId: id, ...delta, update })
    return this.board(root)
  }

  open(root, objective, prepare) {
    if (this.closed || this.ctx.agents.get(root.id) !== root) throw new Error('The coordinator session was closed. Reopen it and retry.')
    if (this.ctx.subagents.rootOf(root) !== root) throw new Error('Start a swarm in its coordinator conversation.')
    const active = this.board(root)
    if (active?.phase === 'active') {
      // 只有真正还在跑的一轮才拦；停摆的一轮（无子会话在跑、超过静默窗口）让位给新一轮。
      if (boardIsLive(active, Date.now(), this.quietMs, this.busy(root))) {
        throw new Error('A swarm is active. Use /swarm post or continue in this conversation.')
      }
    }
    if (!this.ctx.subagents.getProvider('spawn')) throw new Error('The profile needs the DSH in-process spawn provider.')
    const board = openBoard(root, objective)
    prepare?.(board)
    this.appendRecord(root.session, EVENT, { version: 1, rootId: root.id, boardId: board.id, open: board })
    if (active) this.roundNotes.delete(active.id)
    if (active?.phase === 'active') this.ctx.logger.warn('agy-swarm: replaced idle active board ' + active.id)
    return board
  }

  /**
   * Surface an automatic staffing failure on the board instead of only in the host log.
   *
   * A failure that only reaches `logger.warn` renders as "swarm is on, but the board has no team",
   * which reads like a broken plugin; the agent then retries `swarm_assign` with an explicit route
   * and hits the authorization error. A terminal board carrying one notice post reuses the normal
   * rendering path, is visible to `swarm_board`, and never blocks the next round: `boardIsLive`
   * only treats an active, recent board as live.
   */
  noteAutoFailure(root, objective, error) {
    try {
      if (this.closed || this.ctx.agents.get(root.id) !== root) return
      // Only model/authorization problems deserve a board notice. A cancelled, disposed or
      // round-changed preflight is a race, not something the user must act on — writing there
      // would leave a stray board behind every interrupted start.
      if (!isStaffingDiagnosable(error)) return
      const current = this.board(root)
      if (current?.phase === 'active') return
      const text = autoFailureText(root, error, this.ctx.get?.('subagentModelSelection'))
      if (current?.phase === 'stopped' && current.posts.some(post => post.kind === 'notice' && post.text === text)) return
      const base = openBoard(root, objective)
      const board = { ...base, phase: 'stopped',
        posts: [...base.posts, { no: base.posts.length + 1, at: new Date().toISOString(),
          from: 'system', to: [], kind: 'notice', text }] }
      this.appendRecord(root.session, EVENT, { version: 1, rootId: root.id, boardId: board.id, open: board })
    } catch (failure) {
      // Never let the diagnosis replace the original failure.
      this.ctx.logger.warn('agy-swarm: could not record the auto start failure: ' + faultText(failure))
    }
  }

  /**
   * @param delivery - `followup` queues a coordinator user message (a command needs it: its text
   *   never reaches the model); `prompt` keeps the whole hand-off out of the transcript and puts the
   *   instruction in the system prompt instead (an automatic round must not inject a fake user turn).
   */
  start(root, objective, attachments, delivery = 'followup') {
    assertRouteAllowed(root.model.current(), this.policy().blockedModels ?? [])
    const board = this.open(root, objective)
    try {
      if (delivery === 'prompt') {
        this.roundNotes.set(board.id, 'No staffing rule matched the original request.')
      } else {
        root.followup(createUserMessage({ source: GUIDANCE_SOURCE,
          content: [...attachments, ...blocks(guidance(objective, 'Coordinate this objective using swarm_assign.'))] }))
      }
    } catch (error) {
      this.change(root, board.id, { phase: 'stopped', posts: [note('system', [], 'notice', 'Coordinator input was rejected.')] })
      throw error
    }
    this.monitor(root, board.id)
    return { board: this.board(root), mode: 'followup' }
  }

  /** Start from live Remote configuration, falling back to the legacy coordinator flow. */
  async startConfigured(root, objective, attachments, config, signal = new AbortController().signal, delivery = 'followup',
    canStart = () => true) {
    signal = AbortSignal.any([signal, this.lifetime.signal])
    signal.throwIfAborted()
    if (!canStart()) throw new Error('Automatic staffing has been turned off.')
    const previous = this.board(root)
    const initialPolicy = this.policy()
    // 自动建队（delivery === 'prompt'，来自 SwarmAutoStart）把问句降级为 followup：
    // 关键词看不出「这是个问句」，协调者看得出。显式 /swarm 不走这条降级。
    const assignment = resolveAutoAssignment(config, objective, { downgradeQuestions: delivery === 'prompt' })
    // Both automatic and coordinator-only followup paths inherit the root route.
    assertRouteAllowed(root.model.current(), assignment.config.blockedModels ?? [])
    if (assignment.mode === 'followup') return this.start(root, objective, attachments, delivery)
    const routes = new Map(assignment.workers.filter(worker => worker.route).map(worker => {
      const route = worker.route
      return [JSON.stringify([route.provider, route.model, route.reasoningEffort]), route]
    }))
    // Reject unauthorized or unavailable configured routes before creating a board.
    await Promise.all([...routes.values()].map(route => this.validateRoute(root, route, signal)))
    const defaultSelection = await this.resolveDefaultRoute(root, signal)
    signal.throwIfAborted()
    if (!canStart()) throw new Error('Automatic staffing has been turned off.')
    const active = this.board(root)
    if (active?.id !== previous?.id || active?.phase !== previous?.phase)
      throw new Error('The round changed while preparing the team. Read the board again.')
    const policy = this.policy()
    if (initialPolicy.rules !== policy.rules || initialPolicy.autoAssign !== policy.autoAssign) {
      const latest = resolveAutoAssignment(policy, objective)
      if (assignment.mode !== latest.mode || !isDeepStrictEqual(assignment.rules, latest.rules))
        throw new Error('The matching team configuration changed while preparing this round. Retry with the current settings.')
    }
    assertRouteAllowed(root.model.current(), policy.blockedModels ?? [])
    for (const route of routes.values()) this.assertRouteAuthorized(root, route)
    // open checks round ownership once and invokes prepare synchronously before its first append.
    // 自动建队（delivery === 'prompt'）只提案、不建成员：规则只会匹配关键词，看不出
    // 「这是个问句」「一个人更快」。预检流程（路由校验、取消、容量、换轮）保持不变，
    // 只有最后「落成员」这一步换成了「落一份候选名单」。
    const proposing = delivery === 'prompt'
    let delta
    const board = this.open(root, objective, candidate => {
      delta = proposing
        ? { posts: [note(LEAD, [], 'post', proposalText(assignment, defaultSelection.route))] }
        : plan(candidate, { workers: assignment.workers }, defaultSelection.route, defaultSelection.origin)
      if (proposing) return
      // A caller can supply a narrower initial policy. A live edit supersedes it.
      if (initialPolicy.maxWorkersPerRound === policy.maxWorkersPerRound &&
        initialPolicy.blockedModels === policy.blockedModels) this.validateAssignments(candidate, delta, assignment.config)
      this.validateAssignments(candidate, delta, policy)
    })
    try {
      // The explicit followup below is the coordinator's copy of the goal (and attachments).
      delta.update = [...(delta.update ?? []), { id: root.id, cursor: board.posts.at(-1)?.no ?? 0 }]
      await this.publish(root, board.id, delta)
      // Turning off automatic mode only cancels unpublished candidates. The committed team owns its round.
      if (delivery !== 'prompt') signal.throwIfAborted()
      // 投递等待期间用户可能已经停止/换轮：这时不能再往协调者补旧任务提示（v0.7.8 评审 P1）。
      if (!this.current(root, board.id)) throw new Error('The round changed or closed before staffing completed.')
      // 自动建队不再 root.followup 一条 user 消息（那会排在用户消息后面「插队」）。
      // 需要的上下文改用系统提示片段下发，见 tools.js 的 coordinator 策略。
      const names = assignment.rules.map(rule => rule.name).join(', ')
      const note = proposing
        ? proposalText(assignment, defaultSelection.route) + noRepoAdvisory(this.ctx, root)
        : `This round was staffed automatically by rules: ${names}. Initial assignments were published with their briefs; `
          + 'do not create duplicate assignments. Use swarm_board to check the current roster and work.'
          + bareNotice(assignment.workers)
          + noRepoAdvisory(this.ctx, root)
      if (delivery === 'prompt') this.roundNotes.set(board.id, note)
      else {
        // 最后一个 await 之后策略可能已经变了：给协调者排「下一次模型工作」之前必须再走同一条准入闸门。
        // 只看 current(board) 不够——轮次没换，不代表协调者的模型仍然允许（v0.7.11 评审 B）。
        const member = this.board(root)?.members.find(item => item.id === root.id)
        let refused
        try { if (member) this.assertMemberRouteAllowed(root, member) } catch (error) { refused = error }
        if (refused) {
          // 保留可见状态：协调者暂停并留一条 notice，而不是悄悄塞进一条注定被模型侧拒绝的 followup。
          if (member) this.pause(root, board.id, member, faultText(refused))
        } else root.followup(createUserMessage({ source: GUIDANCE_SOURCE, content: [...attachments, ...blocks(guidance(objective, note))] }))
      }
    } catch (error) {
      const current = this.current(root, board.id)
      if (current) this.close(root, current, { phase: 'stopped',
        posts: [note('system', [], 'notice', 'Automatic swarm startup failed: ' + faultText(error))] })
      throw error
    }
    this.monitor(root, board.id)
    return { board: this.board(root), mode: proposing ? 'propose' : 'auto' }
  }

  assertRouteAuthorized(root, route) {
    assertRouteAllowed(route, this.policy().blockedModels ?? [])
    // Current DSH keeps this policy in the Host setting and samples it for every
    // delegation. Its legacy Session event is log-only and may be absent or stale.
    // Keep the projection only as a compatibility fallback for older DSH releases.
    const selection = this.ctx.get?.('subagentModelSelection')
    const allowed = selection
      ? selection.allowedRoutes()
      : this.projection.stateOf(root.session).allowedRoutes
    // The Host setting is the only authority. A route-less worker inherits the coordinator;
    // anything else must appear in the list, for human commands too.
    if (allowed == null ? !sameRoute(root.model.current(), route) : !allowed.some(r => sameRoute(r, route))) {
      const fallback = omittedRouteText(root, selection)
      throw new Error(`This session has no authorized DSH child model route for ${route.provider}/${route.model}. Call list_subagent_models to see the routes DSH authorizes for child agents; to open workers on more models, check them in the DSH setting "允许 Agent 为子智能体选择模型", then reassign. Omitting route makes members ${fallback.english}.`)
    }
  }

  /** Resolve and preflight the Host default used by route-less workers and verifiers. */
  async resolveDefaultRoute(root, signal) {
    const configured = this.ctx.get?.('subagentModelSelection')?.defaultRoute?.()
    if (!configured) {
      const current = root.model.current()
      return { origin: 'inherited', route: current && { provider: current.provider, model: current.model,
        ...(current.reasoningEffort && { reasoningEffort: current.reasoningEffort }) } }
    }
    // A Host default replaces inheritance independently of the explicit-selection allowlist.
    // It is still a concrete child route, so plugin policy and adapter availability apply.
    assertRouteAllowed(configured, this.policy().blockedModels ?? [])
    await this.preflightRoute(root, configured, signal)
    signal.throwIfAborted()
    assertRouteAllowed(configured, this.policy().blockedModels ?? [])
    const latest = this.ctx.get?.('subagentModelSelection')?.defaultRoute?.()
    if (!sameRoute(latest, configured)) {
      throw new Error('The DSH default child model changed while preparing the team. Retry with the current settings.')
    }
    return { origin: 'default', route: configured }
  }

  async preflightRoute(root, route, signal) {
    const current = root.model.current()
    if (sameRoute(current, route) && sameEffort(current, route)) return
    const catalog = await waitWithSignal(signal, () => this.ctx.llm.listModels(route.provider))
    signal.throwIfAborted()
    if (!catalog.some(m => m.id === route.model)) throw new Error('Model is absent from the selected provider’s DSH model catalog.')
    await waitWithSignal(signal, () => this.ctx.llm.resolveCallConfig(route, signal))
  }

  async validateRoute(root, route, signal) {
    if (!route) return
    this.assertRouteAuthorized(root, route)
    await this.preflightRoute(root, route, signal)
    // Policy may have changed while the provider catalog or call config was in flight.
    this.assertRouteAuthorized(root, route)
  }

  /** A member is blocked when either its projected or its distinct live route is blocked. */
  assertMemberRouteAllowed(root, member) {
    const liveRoute = member.started ? this.ctx.agents.get(member.id)?.model?.current?.() : undefined
    const effectiveRoute = member.route ?? liveRoute ?? root.model.current()
    assertRouteAllowed(effectiveRoute, this.policy().blockedModels ?? [])
    // Explicit selections remain subject to the live Host list on every activation and
    // follow-up. Default and inherited routes are not explicit selections. Legacy boards
    // have no origin marker: a route different from the coordinator fails closed as explicit.
    const origin = member.routeOrigin ?? (member.route && !sameRoute(member.route, root.model.current())
      ? 'explicit' : 'inherited')
    if (isChild(member) && origin === 'explicit' && member.route) {
      this.assertRouteAuthorized(root, member.route)
    }
    if (liveRoute && !sameRoute(liveRoute, effectiveRoute)) {
      assertRouteAllowed(liveRoute, this.policy().blockedModels ?? [])
      if (isChild(member)) this.assertRouteAuthorized(root, liveRoute)
    }
  }

  /** The sole Host prompt sink for both Web and slash-command direct messages. */
  async promptMember(root, member, text, signal) {
    this.assertNotSwitching(root, this.board(root), member)
    this.assertMemberRouteAllowed(root, member)
    return this.ctx.subagents.prompt({ requestId: randomUUID(), childSessionId: member.id,
      delivery: 'steer', content: [{ type: 'text', text }] }, signal)
  }

  assertNotSwitching(root, board, member) {
    if (this.scheduler.selecting(root, board.id, member.id))
      throw new Error('Wait for the current model change to finish.')
  }

  pending(board, member) {
    return member?.state === 'paused' ? [] : pendingForMember(board, member)
  }

  async publish(root, id, delta) {
    const board = this.current(root, id)
    if (board) this.validateAssignments(board, delta)
    this.change(root, id, delta)
    await this.deliver(root, id)
  }

  /**
   * 合并汇报：一波 worker 全部空闲时，把这一波的报告一次性交给协调者。
   *
   * 协调者每被唤醒一次就是一次带完整上下文的重推理，9 个 worker 报 9 次就是 9 次。
   * 这里只推迟「协调者读报告」这一件事，成员之间的派活/评审照常立刻投递。
   */
  deferCoordinatorDelivery(board) {
    const coordinator = board.members.find(member => member.role === 'coordinator')
    if (!coordinator) return false
    const queued = this.pending(board, coordinator)
    if (!queued.length) return false
    // 只合并「子成员发来的」内容。人类消息、暂停/阻塞通知一律立即投递。
    const fromChild = name => board.members.some(member => member.name === name && isChild(member))
    if (!queued.every(post => fromChild(post.from))) return false
    // 这一波还没跑完：等最后一个 worker 落定（或保底定时器到点）再一起投。
    return board.members.some(member => isChild(member) && member.state === 'working')
  }

  clearBatchFlush(id) {
    const entry = this.batchTimers.get(id)
    if (!entry) return
    clearTimeout(entry.debounce)
    clearTimeout(entry.cap)
    this.batchTimers.delete(id)
  }

  /**
   * 冲刷调度：防抖 + 保底，两者取先到。
   *
   * - 防抖 batchDebounceMs（默认 5 秒）：每来一份报告就重置。安静下来就投，
   *   不依赖「整波空闲」那个会失手的状态判断。
   * - 保底 quietMs（默认 30 秒，从第一份报告起算、**不**重置）：报告持续到来时
   *   不能无限推迟；没有它，一个卡住的 worker 会让其余报告永远滞留，而 monitor
   *   也因为有 worker 在跑而不报警，整轮就停住。
   */
  scheduleBatchFlush(root, id) {
    const flush = () => {
      this.clearBatchFlush(id)
      if (!this.current(root, id)) return
      this.background(this.deliver(root, id, true))
    }
    const existing = this.batchTimers.get(id)
    if (existing) {
      clearTimeout(existing.debounce)
      existing.debounce = setTimeout(flush, this.batchDebounceMs)
      existing.debounce.unref?.()
      return
    }
    const debounce = setTimeout(flush, this.batchDebounceMs)
    const cap = setTimeout(flush, this.quietMs)
    debounce.unref?.()
    cap.unref?.()
    this.batchTimers.set(id, { debounce, cap })
  }

  async deliver(root, id, force = false) {
    const board = this.current(root, id)
    if (!board) return
    const deferred = !force && this.deferCoordinatorDelivery(board)
    const jobs = board.members
      .filter(member => this.pending(board, member).length > 0)
      // 被推迟的只有协调者那一份：成员的派活与评审必须立刻到。
      .filter(member => !(deferred && member.role === 'coordinator'))
      .map(member => this.scheduler.deliver(root, id, member.id))
    await Promise.all(jobs)
    if (deferred) this.scheduleBatchFlush(root, id)
    else this.clearBatchFlush(id)
    this.monitor(root, id)
  }

  async recoverMember(root, board, member, expected) {
    this.assertNotSwitching(root, board, member)
    const pending = pendingForMember(board, member)
    if (!isDeepStrictEqual(expected, recoveryTicket(member, pending))) {
      throw new Error('Delivery changed. Check the current assignment and retry if needed.')
    }
    if (!canResume(board, member, pending) || this.ctx.agents.get(member.id)?.status === 'running') {
      throw new Error('Only a paused member or a waiting member with queued work can resume.')
    }
    this.assertMemberRouteAllowed(root, member)
    let through = pending.at(-1)?.no
    if (!through) {
      // A failed model turn may already have accepted every original message.
      // Only this case needs a new wake-up. Its single target is explicit.
      through = board.posts.length + 1
      const resume = note('user', [member.name], 'post',
        `@${member.name} Resume your existing assignment. Read the current brief and any outstanding review on the board before continuing.`)
      this.change(root, board.id, { posts: [resume] })
    } else if (member.state === 'paused') {
      this.change(root, board.id, { update: [{ id: member.id, state: 'waiting', fault: '' }] })
    }

    await this.scheduler.deliver(root, board.id, member.id, true)
    const current = this.current(root, board.id)?.members.find(item => item.id === member.id)
    if (!current || current.state === 'killed') throw new Error('The member or round changed during recovery.')
    this.monitor(root, board.id)
    let status = 'queued'
    if (current.cursor >= through) status = 'accepted'
    else if (current.state === 'paused') status = 'paused'
    return { boardId: board.id, memberId: member.id, status, through, cursor: current.cursor,
      ...(status === 'paused' && { fault: current.fault }) }
  }

  async drain({ root, boardId, memberId, controller }) {
    const signal = controller.signal
    for (;;) {
      let board = this.current(root, boardId)
      if (!board || signal.aborted) return
      let m = board.members.find(m => m.id === memberId)
      let pending = this.pending(board, m)
      if (!pending.length) return
      try {
        // Flush the public outbox before handing an assignment to another Session.
        await waitWithSignal(signal, () => this.ctx.sessions.flush(root.session))
        board = this.current(root, boardId)
        const current = board?.members.find(item => item.id === m.id)
        // A running turn owns its current model and outbox. Do not interrupt it or advance its cursor;
        // onEnd will make it waiting and schedule the next delivery through the policy gate below.
        if (signal.aborted || !current || ['killed', 'paused', 'working'].includes(current.state)) return
        // Use one post-flush snapshot for pending work, branching, policy checks and activation options.
        // If another path already consumed the outbox, refreshing pending prevents a duplicate delivery.
        m = current
        pending = this.pending(board, m)
        if (!pending.length) return
        const text = pending.map(line).join('\n\n')
        if (m.role === 'coordinator') {
          // The coordinator wakes the same way a child does: one policy gate before "start the next
          // model work". Without it a blocked coordinator still receives a steer (v0.7.11 评审 B).
          this.assertMemberRouteAllowed(root, m)
          root.steer(createUserMessage({ source: { kind: 'agy-swarm', form: 'notice', summary: 'Swarm board' }, content: blocks(text) }))
        } else {
          // Native selection and the board projection can be briefly out of sync; either one may block.
          this.assertMemberRouteAllowed(root, m)
          if (m.started) {
            await this.ctx.subagents.sendMessage(root, m.id, blocks(text), { signal })
          } else {
            const version = m.role === 'worker' && m.briefNo
              ? '\nUse swarm_report with brief: ' + m.briefNo + ' for this assignment. If revised, complete and cite the new brief instead.' : ''
            // 首条消息里简报本来就会出现两次：上面这段 `Your public brief` 一次，下面 `Shared board`
            // 里那条公开简报帖又一次。512 字符的简报就是白付一遍上下文，而子代理每次开工都要付。
            // 只有当简报正文确实已经在将送达的文本里时才省略，其余情况保持原样（byte-identical）。
            const briefBlock = String(text).includes(m.brief) ? '' : ` Your public brief:\n${m.brief}`
            const prompt = `Swarm objective:\n${board.objective}\n\nYou are @${m.name} (${m.role}).${briefBlock}${version}\n\nShared board:\n${text}`
            const activation = await this.ctx.subagents.startActivation({
              provider: 'spawn', parent: root, childId: m.id, name: this.hostName(m), label: '@' + m.name,
              prompt: blocks(prompt), delivery: 'caller', signal,
              maxDepth: this.ctx.subagents.resolveMaxDepth(),
              ...(m.route && { agentOptions: m.route }), ...(m.cwd && { cwd: m.cwd }),
            })
            // Lifecycle events cover cold resumes too. Always observe the receipt's rejection.
            activation.result.catch(e => this.ctx.logger.warn('Swarm child settlement: ' + faultText(e)))
            if (signal.aborted || !this.current(root, boardId)) { await activation.dispose(); return }
          }
        }
        if (!signal.aborted && this.current(root, boardId)) {
          this.change(root, boardId, { update: [{ id: m.id, started: true, cursor: pending.at(-1).no, deliveryHold: null }] })
        }
      } catch (error) {
        if (signal.aborted || !this.current(root, boardId)) return
        // A new end edge frees capacity. Keep the public assignment in the outbox until then.
        if (['ACTIVATION_LIMIT_REACHED', 'ACTIVATION_CLOSING'].includes(error.code)) {
          const deliveryHold = error.code === 'ACTIVATION_LIMIT_REACHED' ? 'capacity' : 'closing'
          const latest = this.current(root, boardId).members.find(item => item.id === memberId)
          if (latest?.state === 'waiting' && latest.deliveryHold !== deliveryHold) {
            this.change(root, boardId, { update: [{ id: memberId, deliveryHold }] })
          }
          return
        }
        if (!m.started && ['DUPLICATE_CHILD', 'DUPLICATE_AGENT_NAME'].includes(error.code)) {
          // A crash may separate native catalog admission from our cursor commit.
          try {
            const catalogId = await this.ctx.subagents.resolveName(root, this.hostName(m), signal)
            if (signal.aborted || !this.current(root, boardId)) return
            if (catalogId === m.id) {
              this.change(root, boardId, { update: [{ id: m.id, started: true }] })
              continue
            }
          } catch (lookupError) {
            if (!signal.aborted) this.pause(root, boardId, m, faultText(lookupError))
            return
          }
        }
        this.pause(root, boardId, m, faultText(error))
        return
      }
    }
  }

  hostName(member) {
    // DSH's sibling catalog outlives a board. Keep aliases reusable on subsequent runs.
    return member.name.slice(0, 23) + '-' + member.id.slice(0, 8)
  }

  pause(root, id, member, reason) {
    const board = this.current(root, id)
    const latest = board?.members.find(m => m.id === member.id)
    if (!latest || ['paused', 'killed'].includes(latest.state)) return
    this.change(root, id, {
      update: [{ id: member.id, state: 'paused', fault: reason }],
      posts: [note('system', member.role === 'coordinator' ? [] : [LEAD], 'notice', `@${member.name} paused: ${reason}`)],
    })
    if (member.role !== 'coordinator') this.later(() => this.deliver(root, id))
  }

  background(promise) {
    promise.catch(e => { if (!this.closed) this.ctx.logger.warn('Swarm: ' + faultText(e)) })
  }

  // Native Session observers may run inside an append. DSH forbids reentrant writes.
  later(action) {
    this.background(Promise.resolve().then(() => this.closed ? undefined : action()))
  }

  onStart(info) {
    const root = this.ctx.agents.get(info.parentSessionId)
    const board = root && this.board(root)
    const member = board?.members.find(m => m.id === info.id)
    if (board?.phase !== 'active' || !member || member.state === 'killed') return
    this.epochs.set(info.id, { runId: info.runId, root })
    this.change(root, board.id, { update: [{ id: member.id, state: 'working', fault: '' }] })
  }

  onEnd(info) {
    const parent = this.ctx.agents.get(info.parentSessionId)
    if (!parent) return
    // DSH capacity is pooled per tree root. A nested native child can release a slot for our queue.
    let root
    try { root = this.ctx.subagents.rootOf(parent) }
    catch { return }
    const board = root && this.board(root)
    if (board?.phase !== 'active') return
    const m = board.members.find(m => m.id === info.id)
    const epoch = this.epochs.get(info.id)
    if (m && m.state !== 'killed' && (!epoch?.runId || epoch.runId === info.runId)) {
      this.epochs.delete(info.id)
      if (info.stopReason === 'completed') {
        this.change(root, board.id, { update: [{ id: m.id, state: 'waiting' }] })
      } else this.pause(root, board.id, m, info.stopReason)
    }
    // Retry parked requests only after DSH has finished releasing this residency.
    setImmediate(() => this.background(this.deliver(root, board.id)))
  }

  restore(agent) {
    if (this.closed || this.ctx.agents.get(agent.id) !== agent) return
    const parent = this.ctx.agents.get(agent.session.header.parentSession)
    const parentBoard = parent && this.board(parent)
    const m = parentBoard?.members.find(m => m.id === agent.id)
    if (parentBoard?.phase === 'active' && m && m.state !== 'killed') {
      if (m.pendingRoute) {
        const route = m.route ?? agent.model.current()
        // A pending route is an explicit selection, so the live Host list must still allow it —
        // a cold restore must not hand back a model revoked while this member was parked. The
        // plugin blocklist applies too, and either failure keeps the retry and pauses the member.
        try { this.assertMemberRouteAllowed(parent, m) }
        catch (error) {
          // Keep pendingRoute intact so a later policy change can safely retry; never select the refused model.
          this.pause(parent, parentBoard.id, m, faultText(error))
          return
        }
        const current = agent.model.current()
        if (!sameRoute(current, route) || !sameEffort(current, route)) agent.model.select(route)
        this.change(parent, parentBoard.id, { update: [{ id: m.id, pendingRoute: false }] })
      }
      if (!this.epochs.has(m.id)) this.epochs.set(m.id, { root: parent })
      if (m.isolated) this.recordCheckout(agent, parent, parentBoard, m)
    }
    const board = this.board(agent)
    if (board?.phase !== 'active') return
    const update = board.members.filter(m => m.state === 'working' && this.ctx.agents.get(m.id)?.status !== 'running')
      .map(m => ({ id: m.id, state: 'waiting' }))
    if (update.length) this.change(agent, board.id, { update })
    this.background(this.deliver(agent, board.id))
  }

  recordCheckout(agent, root, board, member) {
    const checkout = this.projection.stateOf(agent.session).checkout
    if (!checkout || member.state === 'killed' || member.checkout?.path === checkout.path) return
    this.change(root, board.id, { update: [{ id: member.id, checkout }],
      posts: [note(member.name, [], 'notice', 'Worktree ' + checkout.path + '\nBranch ' + checkout.branch)] })
  }

  monitor(root, id) {
    if (!this.current(root, id)) return
    const existing = this.timers.get(id)
    if (existing) clearTimeout(existing)
    this.timers.delete(id)
    if (root.status === 'running') return
    const timer = setTimeout(() => {
      this.timers.delete(id)
      const board = this.current(root, id)
      if (!board || root.status === 'running' || byName(board, LEAD).state === 'paused') return
      if (board.members.some(m => m.state === 'working') || this.busy(root)) return
      // 没有 worker 的 board（命令回退或等待协调者派工）没有「缺报告/缺评审」可言：
      // 提醒只会变成会话里的一条噪声消息（真机上就是这样冒出来的）。
      if (!board.members.some(m => m.role === 'worker' && m.state !== 'killed')) return
      // One alert per substantive change. Status transitions and monitor delivery cannot rearm it.
      const lastAlert = board.posts.findLastIndex(p => p.kind === 'monitor')
      if (!board.posts.slice(lastAlert + 1).some(p => p.from === 'user' || p.to.length || p.kind === 'notice')) return
      const text = 'All members are quiet while the swarm is open. Inspect the board, follow up on missing reports or reviews, or finish the verified work.'
      this.background(this.publish(root, id, { posts: [note(MONITOR, [LEAD], 'monitor', text)] }))
    }, this.quietMs)
    timer.unref?.()
    this.timers.set(id, timer)
  }

  agentStatus(agent, status) {
    if (this.ctx.agents.get(agent.id) !== agent) return
    if (agent.session.header.origin === 'subagent') {
      // Human steering can wake a still-resident child without a new start edge.
      if (status !== 'running') return
      const found = this.locate(agent)
      if (found?.board.phase === 'active' && !['working', 'killed'].includes(found.member.state))
        this.change(found.root, found.board.id, { update: [{ id: agent.id, state: 'working', fault: '' }] })
      return
    }
    const board = this.board(agent)
    if (board?.phase !== 'active') return
    const lead = byName(board, LEAD)
    const state = status === 'running' ? 'working' : 'waiting'
    if (!(lead.state === 'paused' && state === 'waiting') && lead.state !== state)
      this.change(agent, board.id, { update: [{ id: agent.id, state, fault: '' }] })
    this.monitor(agent, board.id)
    // 协调者从 working 回到 idle 时，公开帖可能还停在 outbox 里（投递在 working 期间直接返回，
    // 而根会话没有 subagent/end 事件来重试）。这里按板合并补一次投递：没有待投递时 deliver 直接返回，
    // 有的话只递送一次并把游标推进到收件箱接纳之后（v0.7.11 评审 B）。
    if (status !== 'running') this.later(() => this.deliver(agent, board.id))
  }

  cancelMember(root, id, member) {
    this.scheduler.cancel(root, id, member.id)
    this.epochs.delete(member.id)
    if (isChild(member)) this.ctx.subagents.interrupt(member.id, { kind: 'ancestor', agent: root })
  }

  async remove(root, board, name, options = {}) {
    const m = byName(board, name)
    const delta = retire(board, m, options)
    // retire() 让替补验收员继承原验收员的路由。若那条路由刚被黑名单禁用，替补一启动就会暂停，
    // 待审报告仍无签收人，连续退员只会继续复制同一个禁用路由（v0.7.11 评审 P1）。
    // 这时不能“先写新指派再解释”：保留原指派，让用户显式换到允许的模型后再退。
    for (const replacement of delta.add ?? []) {
      const route = replacement.route ?? root.model.current()
      try {
        assertRouteAllowed(route, this.policy().blockedModels ?? [])
      } catch (cause) {
        throw new Error(`Refusing to retire @${m.name}: the replacement verifier would inherit blocked model ${route.provider}/${route.model}. `
          + `Switch @${m.name} to an allowed model first (swarm_manage model), then retire.`, { cause })
      }
    }
    this.change(root, board.id, delta)
    this.cancelMember(root, board.id, m)
    await this.deliver(root, board.id)
  }

  /**
   * 这一轮还有投递/激活在途（可能正在等宿主的并发名额）。自动建队与 open()
   * 判断「是否停摆」时必须算上它，否则等待名额的简报会被新一轮顶掉（v0.7.8 评审 P2）。
   */
  busy(root) {
    const board = this.board(root)
    if (board?.phase !== 'active') return false
    if (this.scheduler.busy(root, board.id)) return true
    // Capacity refusals leave the persisted outbox untouched after the in-flight promise settles.
    return board.members.some(member => isChild(member) && this.pending(board, member).length > 0)
  }

  /** Coordinator-visible note for the current round ('' when none). */
  roundNote(root) {
    const board = root && this.board(root)
    if (board?.phase !== 'active') return ''
    const count = board.members.filter(member => member.role === 'worker' && member.state !== 'killed').length
    const roster = count ? `The current roster has ${count} retained ${count === 1 ? 'worker' : 'workers'}. Use swarm_board to check their assignments.`
      : 'There are no retained workers. Staff the board with swarm_assign: give each independent worker a self-contained brief.'
    return [this.roundNotes.get(board.id), roster].filter(Boolean).join(' ')
  }

  close(root, board, delta) {
    this.roundNotes.delete(board.id)
    const update = board.members.filter(m => m.state !== 'killed').map(m => ({ id: m.id,
      state: delta.phase === 'stopped' && isChild(m) ? 'killed' : 'waiting' }))
    this.change(root, board.id, { ...delta, update })
    clearTimeout(this.timers.get(board.id))
    this.timers.delete(board.id)
    for (const m of board.members) this.cancelMember(root, board.id, m)
  }

  detach(root) {
    if (this.closed) return
    this.scheduler.detach(root)
    for (const [id, epoch] of this.epochs) if (epoch.root === root) this.epochs.delete(id)
    const board = this.board(root)
    if (board && (!this.ctx.agents.get(root.id) || this.ctx.agents.get(root.id) === root)) {
      this.roundNotes.delete(board.id)
      clearTimeout(this.timers.get(board.id)); this.timers.delete(board.id)
    }
  }

  async dispose() {
    this.closed = true
    this.lifetime.abort()
    this.roundNotes.clear()
    for (const timer of this.timers.values()) clearTimeout(timer)
    this.timers.clear()
    for (const id of [...this.batchTimers.keys()]) this.clearBatchFlush(id)
    const settled = this.scheduler.dispose()
    for (const [id, { root }] of this.epochs) {
      if (this.ctx.agents.get(root.id) === root && this.ctx.agents.get(id))
        this.ctx.subagents.interrupt(id, { kind: 'ancestor', agent: root })
    }
    await settled
    this.epochs.clear()
  }
}
