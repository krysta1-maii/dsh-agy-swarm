import assert from 'node:assert/strict'
import test from 'node:test'
import { SwarmAutoStart } from '../src/auto.js'
import { command } from '../index.js'
import { byName, message, note, plan, projection, retire } from '../src/board.js'
import { normalizeConfig } from '../src/config.js'
import { SwarmRuntime } from '../src/runtime.js'
import { registerSwarmTools, switchModel } from '../src/tools.js'

function fixture(t, start, quietMs = 60_000, manual = true, config = {}) {
  const session = { header: { id: 'root' } }
  const coordinatorInbox = [], sent = [], starts = [], interrupts = [], resolvedRoutes = []
  const root = { id: 'root', session, status: 'idle', model: { current: () => ({ provider: 'test', model: 'base' }) },
    steer: msg => coordinatorInbox.push(msg), followup: msg => coordinatorInbox.push(msg) }
  let seq = 0
  let state = projection.init(session.header, 0)
  state = projection.apply(state, { seq: seq++, type: 'subagent/model-selection-policy', data: {
    allowedModels: [{ provider: 'test', model: 'base' }, { provider: 'test', model: 'fast' }, { provider: 'test', model: 'missing' }],
  } })
  const ctx = {
    agents: { list: () => [root], get: id => id === 'root' ? root : undefined },
    sessions: { flush: async () => true }, logger: { warn: () => {} },
    llm: { listModels: async provider => provider === 'test' ? [{ id: 'base' }, { id: 'fast' }] : [],
      async resolveCallConfig(route) { resolvedRoutes.push(route); return route } },
    subagents: { rootOf: () => root, getProvider: () => ({}), resolveMaxDepth: () => 1,
      async startActivation(spec) {
        starts.push(spec)
        await start?.(spec, starts)
        return { childId: spec.childId, result: Promise.resolve({ stopReason: 'completed' }), dispose: async () => {} }
      },
      async sendMessage(_, id, content) { sent.push({ id, text: content[0].text }); return 'accepted' },
      interrupt(id) { interrupts.push(id) },
    },
  }
  const write = (_, type, data) => {
    state = projection.apply(state, { seq: seq++, type, ignorable: true, data: structuredClone(data) })
  }
  let currentConfig = normalizeConfig(config)
  const rt = new SwarmRuntime(ctx, { stateOf: () => state }, quietMs, write, () => currentConfig)
  if (manual) rt.start(root, 'Compare two independent files', [])
  t.after(() => rt.dispose())
  const read = () => rt.board(root)
  const publish = delta => rt.publish(root, read().id, delta)
  const setConfig = next => { currentConfig = normalizeConfig(next); rt.quietMs = currentConfig.quietMs }
  return { rt, root, ctx, read, publish, starts, sent, interrupts, coordinatorInbox, resolvedRoutes,
    getConfig: () => currentConfig, setConfig }
}
const two = { workers: [{ name: 'left', brief: 'Read left.md' }, { name: 'right', brief: 'Read right.md' }] }
const blockedMessage = key => `Model ${key} is blocked for this Whale Pod. Remove it from blockedModels or pick another model.`

test('distinct children enter admission together, and mentions resume the original id', { timeout: 5000 }, async t => {
  const both = Promise.withResolvers()
  const release = Promise.withResolvers()
  const f = fixture(t, async (_spec, starts) => { if (starts.length === 2) both.resolve(); await release.promise })
  const started = f.publish(plan(f.read(), two))
  await both.promise
  assert.equal(f.read().posts.filter(p => p.kind === 'brief').length, 3)
  assert.ok(f.starts.every(s => s.delivery === 'caller' && s.provider === 'spawn'))
  assert.equal(f.starts.some(s => s.label === '@verifier'), false)
  release.resolve()
  await started
  const left = byName(f.read(), 'left')
  await f.publish(message(f.read(), 'user', '@left verify line 2'))
  assert.deepEqual(f.sent.map(item => item.id), [left.id])
  assert.equal(f.starts.length, 2)
  await f.rt.deliver(f.root, f.read().id)
  assert.equal(f.sent.length, 1)
})

test('capacity pressure leaves work queued and the next end edge admits it', { timeout: 5000 }, async t => {
  let room = false
  const resumed = Promise.withResolvers()
  const f = fixture(t, async spec => {
    if (spec.label !== '@right') return
    if (!room) throw Object.assign(new Error('full'), { code: 'ACTIVATION_LIMIT_REACHED' })
    resumed.resolve()
  })
  await f.publish(plan(f.read(), two))
  assert.equal(byName(f.read(), 'right').started, false)
  assert.equal(f.rt.busy(f.root), true, 'the durable outbox still owns the round after capacity is refused')
  room = true
  const parent = { id: 'native-sibling' }
  const lookup = f.ctx.agents.get
  f.ctx.agents.get = id => id === parent.id ? parent : lookup(id)
  f.rt.onEnd({ parentSessionId: parent.id, id: 'nested-child', runId: 'r1', stopReason: 'completed' })
  await resumed.promise
  await f.rt.deliver(f.root, f.read().id)
  assert.equal(byName(f.read(), 'right').started, true)
})

test('model failure pauses once; a fresh directed post wakes that member', async t => {
  const f = fixture(t)
  await f.publish(plan(f.read(), two))
  const left = byName(f.read(), 'left')
  f.rt.onEnd({ parentSessionId: f.root.id, id: left.id, runId: 'r1', stopReason: 'error' })
  await f.rt.deliver(f.root, f.read().id)
  assert.equal(byName(f.read(), 'left').state, 'paused')
  assert.equal(f.sent.length, 0)
  await f.publish(message(f.read(), 'user', '@left quota restored, continue'))
  assert.equal(f.sent.length, 1)
  assert.equal(f.sent[0].id, left.id)
})

test('switchModel rejects a blocked identical route before the fast path or host selection', async t => {
  const f = fixture(t)
  await f.publish(plan(f.read(), two))
  f.setConfig({ blockedModels: ['test/base'] })
  let selections = 0
  f.ctx.subagents.selectModel = async () => { selections++ }
  await assert.rejects(switchModel(f.rt, f.root, f.read(), 'left', { provider: 'test', model: 'base' },
    new AbortController().signal, false), { message: blockedMessage('test/base') })
  assert.equal(selections, 0)
  assert.equal(f.read().members.find(member => member.name === 'left').route, undefined)
})

test('switchModel rechecks a policy changed during asynchronous validation, with an allowed control', async t => {
  for (const block of [true, false]) {
    const f = fixture(t)
    await f.publish(plan(f.read(), { workers: [{ name: 'left', brief: 'Switch after validation',
      route: { provider: 'test', model: 'base' } }] }))
    let selections = 0
    f.ctx.subagents.selectModel = async () => { selections++ }
    const entered = Promise.withResolvers(), release = Promise.withResolvers()
    f.ctx.llm.resolveCallConfig = async route => {
      entered.resolve()
      await release.promise
      return route
    }
    const operation = switchModel(f.rt, f.root, f.read(), 'left', { provider: 'test', model: 'fast' },
      new AbortController().signal, false)
    await entered.promise
    if (block) f.setConfig({ blockedModels: ['test/fast'] })
    release.resolve()
    if (block) {
      await assert.rejects(operation, { message: blockedMessage('test/fast') })
      assert.equal(selections, 0)
      assert.equal(byName(f.read(), 'left').route.model, 'base')
    } else {
      await operation
      assert.equal(selections, 1)
      assert.equal(byName(f.read(), 'left').route.model, 'fast')
    }
  }
})

test('the /swarm tell command shares the member route gate and preserves allowed direct messages', async t => {
  for (const block of [true, false]) {
    const f = fixture(t)
    await f.publish(plan(f.read(), { workers: [{ name: 'left', brief: 'Receive a direct message',
      route: { provider: 'test', model: 'base' } }] }))
    let prompts = 0
    f.ctx.subagents.prompt = async () => { prompts++; return { messageId: 'm-1' } }
    const member = byName(f.read(), 'left')
    if (block) {
      f.rt.change(f.root, f.read().id, { update: [{ id: member.id, route: { provider: 'test', model: 'fast' } }] })
      f.setConfig({ blockedModels: ['test/fast'] })
    }
    const cursor = byName(f.read(), 'left').cursor
    const result = await command(f.rt, f.getConfig, { agent: f.root, rawInput: 'tell @left continue',
      signal: new AbortController().signal })
    if (block) {
      assert.deepEqual(result, { kind: 'error', text: blockedMessage('test/fast') })
      assert.equal(prompts, 0)
      assert.equal(byName(f.read(), 'left').state, 'waiting')
      assert.equal(byName(f.read(), 'left').cursor, cursor)
    } else {
      assert.equal(result.kind, 'success')
      assert.equal(prompts, 1)
    }
  }
})

test('worker capacity rejects the complete assignment before any board write or activation', async t => {
  const f = fixture(t, undefined, 60_000, true, { maxWorkersPerRound: 1 })
  const before = f.read()
  await assert.rejects(f.publish(plan(before, two)), {
    message: 'Too many workers: 2 (maxWorkersPerRound 1). Finish or retire workers first.',
  })
  assert.equal(f.read().posts.length, before.posts.length)
  assert.equal(f.read().members.length, before.members.length)
  assert.equal(f.starts.length, 0)
})

test('an externally recorded blocked route is refused when an unstarted member activates', async t => {
  const f = fixture(t)
  const delta = plan(f.read(), { workers: [{ name: 'external', brief: 'Use the recorded preference',
    route: { provider: 'test', model: 'fast' } }] })
  // model/selection may record a preference; activation is the mandatory policy boundary.
  f.rt.change(f.root, f.read().id, delta)
  f.setConfig({ blockedModels: ['test/fast'] })
  await f.rt.deliver(f.root, f.read().id)
  const member = byName(f.read(), 'external')
  assert.equal(member.started, false)
  assert.equal(member.state, 'paused')
  assert.equal(member.fault, blockedMessage('test/fast'))
  assert.equal(f.starts.length, 0)
})

test('post-flush activation uses the same fresh route snapshot that passed the policy gate', async t => {
  for (const [from, to] of [['fast', 'base'], ['base', 'fast']]) {
    const f = fixture(t)
    const delta = plan(f.read(), { workers: [{ name: 'raced', brief: 'Use the fresh route',
      route: { provider: 'test', model: from } }] })
    f.rt.change(f.root, f.read().id, delta)
    const entered = Promise.withResolvers(), release = Promise.withResolvers()
    f.ctx.sessions.flush = async () => { entered.resolve(); await release.promise; return true }
    const delivery = f.rt.deliver(f.root, f.read().id)
    await entered.promise
    f.setConfig({ blockedModels: ['test/fast'] })
    const member = byName(f.read(), 'raced')
    f.rt.change(f.root, f.read().id, { update: [{ id: member.id, route: { provider: 'test', model: to } }] })
    release.resolve()
    await delivery
    const current = byName(f.read(), 'raced')
    if (to === 'fast') {
      assert.equal(f.starts.length, 0)
      assert.equal(current.started, false)
      assert.equal(current.state, 'paused')
      assert.equal(current.fault, blockedMessage('test/fast'))
    } else {
      assert.equal(f.starts.length, 1)
      assert.equal(f.starts[0].agentOptions.model, 'base', 'activation must not use the stale blocked route')
      assert.equal(current.started, true)
      assert.equal(current.state, 'waiting')
    }
  }
})

test('a member started and consumed during flush is neither activated nor delivered twice', async t => {
  const f = fixture(t)
  const delta = plan(f.read(), { workers: [{ name: 'raced', brief: 'Another path consumes this',
    route: { provider: 'test', model: 'base' } }] })
  f.rt.change(f.root, f.read().id, delta)
  const entered = Promise.withResolvers(), release = Promise.withResolvers()
  f.ctx.sessions.flush = async () => { entered.resolve(); await release.promise; return true }
  const delivery = f.rt.deliver(f.root, f.read().id)
  await entered.promise
  const member = byName(f.read(), 'raced')
  f.rt.change(f.root, f.read().id, { update: [{ id: member.id, started: true,
    cursor: f.read().posts.at(-1).no }] })
  release.resolve()
  await delivery
  assert.equal(f.starts.length, 0)
  assert.equal(f.sent.length, 0)
  assert.equal(byName(f.read(), 'raced').started, true)
})

test('activation checks the effective inherited coordinator route without blocking normal inheritance', async t => {
  const blocked = fixture(t)
  const blockedDelta = plan(blocked.read(), { workers: [{ name: 'inherited', brief: 'Inherit the current route' }] }, null)
  blocked.rt.change(blocked.root, blocked.read().id, blockedDelta)
  blocked.root.model.current = () => ({ provider: 'test', model: 'fast' })
  blocked.setConfig({ blockedModels: ['test/fast'] })
  await blocked.rt.deliver(blocked.root, blocked.read().id)
  const refused = byName(blocked.read(), 'inherited')
  assert.equal(refused.started, false)
  assert.equal(refused.state, 'paused')
  assert.equal(refused.fault, blockedMessage('test/fast'))
  assert.equal(blocked.starts.length, 0)

  const allowed = fixture(t)
  const allowedDelta = plan(allowed.read(), { workers: [{ name: 'inherited', brief: 'Inherit the current route' }] }, null)
  allowed.rt.change(allowed.root, allowed.read().id, allowedDelta)
  allowed.root.model.current = () => ({ provider: 'test', model: 'fast' })
  await allowed.rt.deliver(allowed.root, allowed.read().id)
  assert.equal(allowed.starts.length, 1)
  assert.equal(allowed.starts[0].label, '@inherited')
  assert.equal(allowed.starts[0].agentOptions, undefined, 'the control really uses Host route inheritance')
  assert.equal(byName(allowed.read(), 'inherited').started, true)
})

test('a started waiting member cannot resume on a blocked route, while an allowed route still resumes', async t => {
  const blocked = fixture(t)
  await blocked.publish(plan(blocked.read(), { workers: [{ name: 'left', brief: 'Continue safely',
    route: { provider: 'test', model: 'base' } }] }))
  const started = byName(blocked.read(), 'left')
  assert.equal(started.started, true)
  blocked.rt.change(blocked.root, blocked.read().id, { update: [{ id: started.id,
    route: { provider: 'test', model: 'fast' } }] })
  blocked.setConfig({ blockedModels: ['test/fast'] })
  const cursor = byName(blocked.read(), 'left').cursor
  await blocked.publish(message(blocked.read(), 'user', '@left continue'))
  const refused = byName(blocked.read(), 'left')
  assert.equal(blocked.sent.length, 0)
  assert.equal(blocked.starts.length, 1)
  assert.equal(refused.state, 'paused')
  assert.equal(refused.fault, blockedMessage('test/fast'))
  assert.equal(refused.cursor, cursor)

  const allowed = fixture(t)
  await allowed.publish(plan(allowed.read(), { workers: [{ name: 'left', brief: 'Continue safely',
    route: { provider: 'test', model: 'base' } }] }))
  const allowedStarted = byName(allowed.read(), 'left')
  allowed.rt.change(allowed.root, allowed.read().id, { update: [{ id: allowedStarted.id,
    route: { provider: 'test', model: 'fast' } }] })
  const allowedCursor = byName(allowed.read(), 'left').cursor
  await allowed.publish(message(allowed.read(), 'user', '@left continue'))
  assert.equal(allowed.sent.length, 1)
  assert.equal(allowed.sent[0].id, allowedStarted.id)
  assert.equal(byName(allowed.read(), 'left').state, 'waiting')
  assert.ok(byName(allowed.read(), 'left').cursor > allowedCursor)
})

test('a running turn is not interrupted, but its next blocked delivery is refused', async t => {
  const f = fixture(t)
  await f.publish(plan(f.read(), { workers: [{ name: 'left', brief: 'Keep the current turn intact',
    route: { provider: 'test', model: 'base' } }] }))
  const member = byName(f.read(), 'left')
  f.rt.onStart({ parentSessionId: f.root.id, id: member.id, runId: 'run-1' })
  f.rt.change(f.root, f.read().id, { update: [{ id: member.id, route: { provider: 'test', model: 'fast' } }] })
  f.setConfig({ blockedModels: ['test/fast'] })
  const cursor = byName(f.read(), 'left').cursor
  await f.rt.deliver(f.root, f.read().id)
  assert.equal(byName(f.read(), 'left').state, 'working')
  assert.equal(f.sent.length, 0)
  assert.equal(f.interrupts.length, 0)
  assert.equal(byName(f.read(), 'left').cursor, cursor)

  await f.publish(message(f.read(), 'user', '@left new work arrives'))
  assert.equal(f.sent.length, 0)
  assert.equal(f.interrupts.length, 0)
  assert.equal(byName(f.read(), 'left').state, 'working', 'working leaves the new post queued without applying policy yet')
  assert.equal(byName(f.read(), 'left').cursor, cursor)

  f.rt.onEnd({ parentSessionId: f.root.id, id: member.id, runId: 'run-1', stopReason: 'completed' })
  await f.rt.deliver(f.root, f.read().id)
  assert.equal(f.sent.length, 0)
  assert.equal(f.interrupts.length, 0)
  assert.equal(byName(f.read(), 'left').state, 'paused')
  assert.equal(byName(f.read(), 'left').cursor, cursor)
  assert.equal(byName(f.read(), 'left').fault, blockedMessage('test/fast'))
})

test('cold restore never selects a blocked pending route and leaves it retryable', async t => {
  const f = fixture(t, undefined, 60_000, false, { blockedModels: ['test/fast'] })
  const board = f.rt.open(f.root, 'Restore a pending route')
  const delta = plan(board, { workers: [{ name: 'cold', brief: 'Restore safely',
    route: { provider: 'test', model: 'base' } }] })
  f.rt.change(f.root, board.id, delta)
  const member = byName(f.read(), 'cold')
  f.rt.change(f.root, board.id, { update: [{ id: member.id, started: true, pendingRoute: true,
    route: { provider: 'test', model: 'fast' } }] })
  let selections = 0
  const child = { id: member.id, session: { header: { id: member.id, origin: 'subagent', parentSession: 'root' } },
    model: { current: () => ({ provider: 'test', model: 'base' }), select: () => { selections++ } } }
  const get = f.ctx.agents.get
  f.ctx.agents.get = id => id === child.id ? child : get(id)
  f.rt.restore(child)
  const restored = byName(f.read(), 'cold')
  assert.equal(selections, 0)
  assert.equal(restored.state, 'paused')
  assert.equal(restored.pendingRoute, true)
  assert.equal(restored.fault, blockedMessage('test/fast'))
  assert.equal(f.starts.length, 0)
})

test('cold restore never selects a route the Host revoked while the member was parked', async t => {
  const f = fixture(t, undefined, 60_000, false)
  // The Host now authorizes only the coordinator route; the parked selection is gone from it.
  f.ctx.get = name => name === 'subagentModelSelection' ? {
    allowedRoutes: () => [{ provider: 'test', model: 'base' }],
    defaultRoute: () => undefined,
  } : undefined
  const board = f.rt.open(f.root, 'Restore a revoked pending route')
  const delta = plan(board, { workers: [{ name: 'cold', brief: 'Restore safely', route: { provider: 'test', model: 'base' } }] })
  f.rt.change(f.root, board.id, delta)
  const member = byName(f.read(), 'cold')
  f.rt.change(f.root, board.id, { update: [{ id: member.id, started: true, pendingRoute: true,
    route: { provider: 'test', model: 'fast' }, routeOrigin: 'explicit' }] })
  let selections = 0
  const child = { id: member.id, session: { header: { id: member.id, origin: 'subagent', parentSession: 'root' } },
    model: { current: () => ({ provider: 'test', model: 'base' }), select: () => { selections++ } } }
  const get = f.ctx.agents.get
  f.ctx.agents.get = id => id === child.id ? child : get(id)
  f.rt.restore(child)
  const restored = byName(f.read(), 'cold')
  assert.equal(selections, 0, 'a revoked explicit route is never applied on cold restore')
  assert.equal(restored.state, 'paused')
  assert.equal(restored.pendingRoute, true, 'the retry survives so a later policy change can apply it')
  assert.match(restored.fault, /no authorized DSH child model route/)
  assert.equal(f.starts.length, 0)
})

test('a replacement verifier keeps the explicit origin so a revoked route stays refused', async t => {
  const f = fixture(t, undefined, 60_000, false)
  // Only an unrelated model is authorized now, while the retiring verifier explicitly selected
  // the route that also happens to be the coordinator's — the case where a missing origin marker
  // would otherwise be inferred as `inherited` and fail open.
  f.ctx.get = name => name === 'subagentModelSelection' ? {
    allowedRoutes: () => [{ provider: 'test', model: 'kimi' }],
    defaultRoute: () => undefined,
  } : undefined
  const board = f.rt.open(f.root, 'Retire an explicit verifier')
  f.rt.change(f.root, board.id, plan(board, { workers: [{ name: 'left', brief: 'Work' }] }))
  const coordinator = f.root.model.current()
  const verifier = byName(f.read(), 'verifier')
  f.rt.change(f.root, board.id, { update: [{ id: verifier.id, route: coordinator, routeOrigin: 'explicit' }] })
  f.rt.change(f.root, f.read().id, retire(f.read(), byName(f.read(), 'verifier')))
  const replacement = f.read().members.find(m => m.role === 'verifier' && m.state !== 'killed')
  assert.deepEqual(replacement.route, coordinator)
  assert.equal(replacement.routeOrigin, 'explicit', 'the replacement inherits the origin, not just the route')
  assert.throws(() => f.rt.assertMemberRouteAllowed(f.root, replacement), /no authorized DSH child model route/)
})

test('a quiet swarm receives one monitor alert until work changes', { timeout: 5000 }, async t => {
  const f = fixture(t, undefined, 15)
  await f.publish(plan(f.read(), two))
  const startsAfterPlan = f.starts.length
  const noticed = Promise.withResolvers()
  f.root.steer = () => noticed.resolve()
  f.rt.monitor(f.root, f.read().id)
  // The production timer is unref'ed. Keep this test alive until its observable wake.
  const deadline = setTimeout(() => noticed.reject(new Error('no monitor alert')), 2000)
  try { await noticed.promise } finally { clearTimeout(deadline) }
  await new Promise(resolve => setTimeout(resolve, 80))
  assert.equal(f.read().posts.filter(p => p.kind === 'monitor').length, 1)
  assert.equal(f.starts.length, startsAfterPlan, '提醒本身不启动任何子会话')
})

test('matching configuration preflights routes but only proposes the roster, never staffs it', async t => {
  const f = fixture(t, undefined, 60_000, false)
  const config = { autoAssign: true, rules: [
    { id: 'api', name: 'API', enabled: true, match: 'any', keywords: ['api'], workers: [
      { name: 'api-worker', brief: 'Fix API', provider: 'test', model: 'fast', reasoningEffort: 'max', group: 'devs', cwd: 'D:\\api' },
    ] },
    { id: 'docs', name: 'Docs', enabled: true, match: 'all', keywords: ['fix', 'docs'], workers: [
      { name: 'doc-worker', brief: 'Write docs', provider: 'test', model: 'base' },
    ] },
  ] }
  const attachment = { type: 'text', text: 'attached context' }
  const result = await f.rt.startConfigured(f.root, 'Fix API and write docs', [attachment], config, new AbortController().signal, 'prompt')
  assert.equal(result.mode, 'propose')
  // 提案模式不建成员：命中了规则也要由协调者这一回合决定派不派。
  assert.deepEqual(result.board.members.filter(m => m.role === 'worker').map(m => m.name), [])
  assert.deepEqual(result.board.members.map(m => m.role).sort(), ['coordinator', 'monitor'])
  // 配置里写死的显式路由仍然要在开板之前校验（预检流程没变）。
  assert.deepEqual(f.resolvedRoutes, [{ provider: 'test', model: 'fast', reasoningEffort: 'max' }])
  assert.deepEqual(f.starts, [], 'a proposal must not activate anyone')
  // 自动建队不再插一条 user 消息；说明改由系统提示下发（附件已随用户自己的消息在会话里）
  assert.equal(f.coordinatorInbox.length, 0)
  assert.match(f.rt.roundNote(f.root), /API, Docs/)
  assert.match(f.rt.roundNote(f.root), /NOT staffed automatically/)
  assert.match(f.rt.roundNote(f.root), /swarm_assign/)
  // 候选名单落在板上：名字、简报、路由都要看得见，协调者才能照抄或改。
  const proposal = f.read().posts.find(post => post.from === 'coordinator' && post.kind === 'post')
  assert.ok(proposal, 'the roster proposal must be on the board')
  assert.match(proposal.text, /@api-worker/)
  assert.match(proposal.text, /@doc-worker/)
  assert.match(proposal.text, /test\/fast/)
  assert.match(proposal.text, /Fix API/)
})

test('no match and autoAssign=false preserve the original coordinator followup', async t => {
  const unmatched = fixture(t, undefined, 60_000, false)
  const rules = [{ id: 'api', name: 'API', keywords: ['api'], workers: [
    { name: 'api-worker', brief: 'Fix API', provider: 'test', model: 'base' },
  ] }]
  const first = await unmatched.rt.startConfigured(unmatched.root, 'Write documentation', [], { autoAssign: true, rules })
  assert.equal(first.mode, 'followup')
  assert.equal(first.board.members.length, 2)
  assert.match(unmatched.coordinatorInbox[0].content[0].text, /using swarm_assign/)
  const disabled = fixture(t, undefined, 60_000, false)
  const second = await disabled.rt.startConfigured(disabled.root, 'Fix API', [], { autoAssign: false, rules })
  assert.equal(second.mode, 'followup')
  assert.equal(second.board.members.length, 2)
  assert.match(disabled.coordinatorInbox[0].content[0].text, /using swarm_assign/)
})

test('a configured reasoningEffort on the current model is validated before opening a board', async t => {
  const f = fixture(t, undefined, 60_000, false)
  const route = { provider: 'test', model: 'base', reasoningEffort: 'definitely-invalid' }
  let attempted
  f.ctx.llm.resolveCallConfig = async value => {
    attempted = structuredClone(value)
    throw new Error('Unsupported reasoning effort: definitely-invalid')
  }
  const config = { rules: [{ id: 'effort', name: 'Effort', keywords: ['api'], workers: [
    { name: 'api-worker', brief: 'Fix API', ...route },
  ] }] }
  await assert.rejects(f.rt.startConfigured(f.root, 'Fix API', [], config), /Unsupported reasoning effort/)
  assert.deepEqual(attempted, route)
  assert.equal(f.read(), null)
  assert.equal(f.coordinatorInbox.length, 0)
  assert.equal(f.starts.length, 0)
})

test('invalid configured routes and cancellation leave no active board behind', async t => {
  const f = fixture(t, undefined, 60_000, false)
  const config = { rules: [{ id: 'bad', name: 'Bad', keywords: ['api'], workers: [
    { name: 'api-worker', brief: 'Fix API', provider: 'test', model: 'missing' },
  ] }] }
  await assert.rejects(f.rt.startConfigured(f.root, 'Fix API', [], config), /absent from the selected provider/)
  assert.equal(f.read(), null)
  assert.equal(f.coordinatorInbox.length, 0)
  assert.equal(f.starts.length, 0)
  const current = { rules: [{ ...config.rules[0], workers: [{ ...config.rules[0].workers[0], model: 'base' }] }] }
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(f.rt.startConfigured(f.root, 'Fix API', [], current, controller.signal), { name: 'AbortError' })
  assert.equal(f.read(), null)
})

test('injected coordinator guidance never starts with a slash command', async () => {
  const { guidance } = await import('../src/runtime.js')
  for (const objective of ['修一下按钮', '/swarm 修一下按钮', '  /swarm   多空格  ', '/鲸群 中文前缀']) {
    const text = guidance(objective, 'Coordinate this objective using swarm_assign.')
    assert.ok(!/^\s*\//.test(text), `guidance starts with a slash command: ${text.slice(0, 40)}`)
    assert.ok(text.startsWith('Swarm objective: '), text.slice(0, 40))
    assert.ok(!text.includes('\n/swarm '))
  }
  // 前缀被剥掉，目标正文保留，避免/重复执行命令把用户自己的话吞掉
  assert.match(guidance('/swarm 修一下按钮', 'X'), /Swarm objective: 修一下按钮/)
  assert.match(guidance('/鲸群 多语言前缀', 'X'), /Swarm objective: 多语言前缀/)
})

test('injected coordinator copy is stamped as a plugin notice, not as user input', async () => {
  const { GUIDANCE_SOURCE } = await import('../src/runtime.js')
  assert.notEqual(GUIDANCE_SOURCE.kind, 'user', 'the Host parses user messages for slash commands')
  assert.deepEqual(Object.keys(GUIDANCE_SOURCE).sort(), ['form', 'kind', 'summary'])
})

const autoConfig = {
  autoAssign: true, quietMs: 60_000,
  rules: [{ id: 'rule-fix', name: '调试修复', enabled: true, match: 'any', keywords: ['fix'],
    workers: [{ name: 'left', brief: 'Read left.md', provider: 'test', model: 'base' }] }],
}

test('a blocked coordinator route rejects direct, followup and automatic starts before opening a board', async t => {
  const direct = fixture(t, undefined, 60_000, false, { blockedModels: ['test/base'] })
  assert.throws(() => direct.rt.start(direct.root, 'Direct start', []), { message: blockedMessage('test/base') })
  assert.equal(direct.read(), null)
  assert.equal(direct.coordinatorInbox.length, 0)

  const followup = fixture(t, undefined, 60_000, false)
  await assert.rejects(followup.rt.startConfigured(followup.root, 'No matching rule', [], {
    blockedModels: ['test/base'], rules: [],
  }), { message: blockedMessage('test/base') })
  assert.equal(followup.read(), null)
  assert.equal(followup.coordinatorInbox.length, 0)
  assert.equal(followup.starts.length, 0)

  const automatic = fixture(t, undefined, 60_000, false)
  await assert.rejects(automatic.rt.startConfigured(automatic.root, 'Fix API', [], {
    blockedModels: ['test/base'], rules: [{ id: 'auto', name: 'Auto', keywords: ['api'], workers: [
      { name: 'api-worker', brief: 'Inherit the root route', provider: '', model: '' },
    ] }],
  }), { message: blockedMessage('test/base') })
  assert.equal(automatic.read(), null)
  assert.equal(automatic.coordinatorInbox.length, 0)
  assert.equal(automatic.starts.length, 0)
})

test('automatic staffing enforces maxWorkersPerRound without starting a partial team or a failed board', async t => {
  const f = fixture(t, undefined, 60_000, false)
  await assert.rejects(f.rt.startConfigured(f.root, 'Fix API', [], {
    maxWorkersPerRound: 1,
    rules: [{ id: 'capacity', name: 'Capacity', keywords: ['api'], workers: [
      { name: 'left', brief: 'Read left.md', provider: 'test', model: 'base' },
      { name: 'right', brief: 'Read right.md', provider: 'test', model: 'base' },
    ] }],
  }), { message: 'Too many workers: 2 (maxWorkersPerRound 1). Finish or retire workers first.' })
  assert.equal(f.starts.length, 0)
  // v0.7.11 评审 F1：候选校验在提交之前完成，不能先写一块“新开又停止”的失败板。
  assert.equal(f.read(), null)
})

test('a rejected automatic start leaves the previous visible board untouched', async t => {
  const f = fixture(t)
  f.rt.close(f.root, f.read(), { phase: 'stopped', posts: [note('user', [], 'finish', 'previous round finished')] })
  const before = f.read()
  await assert.rejects(f.rt.startConfigured(f.root, 'Fix API', [], {
    maxWorkersPerRound: 1,
    rules: [{ id: 'capacity', name: 'Capacity', keywords: ['api'], workers: [
      { name: 'left', brief: 'Read left.md', provider: 'test', model: 'base' },
      { name: 'right', brief: 'Read right.md', provider: 'test', model: 'base' },
    ] }],
  }), /Too many workers/)
  assert.equal(f.read().id, before.id, '上一轮仍然可见')
  assert.equal(f.read().posts.length, before.posts.length)
  assert.equal(f.read().phase, 'stopped')
})

test('a live round still wins over a capacity error', async t => {
  const f = fixture(t)
  await assert.rejects(f.rt.startConfigured(f.root, 'Fix API', [], {
    maxWorkersPerRound: 1,
    rules: [{ id: 'capacity', name: 'Capacity', keywords: ['api'], workers: [
      { name: 'left', brief: 'Read left.md', provider: 'test', model: 'base' },
      { name: 'right', brief: 'Read right.md', provider: 'test', model: 'base' },
    ] }],
  }), /A swarm is active/)
})

test('cancellation and disposal during preflight make no board writes', async t => {
  for (const action of ['disable', 'dispose']) {
    const config = { maxWorkersPerRound: 8, rules: [{ id: 'api', name: 'API', keywords: ['api'],
      workers: two.workers.map(worker => ({ ...worker, provider: 'test', model: 'fast' })) }] }
    const f = fixture(t, undefined, 60_000, false, config)
    const gate = Promise.withResolvers(), entered = Promise.withResolvers()
    f.ctx.llm.listModels = async () => { entered.resolve(); await gate.promise; return [{ id: 'fast' }] }
    let enabled = true
    const auto = new SwarmAutoStart({ rt: f.rt, config: f.getConfig, mode: { enabled: () => enabled } })
    const observed = auto.maybeStart(f.root, { source: { kind: 'user' }, content: [{ type: 'text', text: 'fix api' }] })
    const toolWait = auto.waitForStart(f.root)
    await entered.promise
    if (action === 'disable') { enabled = false; auto.cancel(f.root); enabled = true }
    if (action === 'dispose') await f.rt.dispose()
    // Cancellation releases first-step tools even if the Host's catalog read has not returned.
    await assert.rejects(toolWait, { name: 'AbortError' })
    gate.resolve()
    await assert.rejects(toolWait)
    await observed
    assert.equal(f.read(), null, action)
    assert.equal(f.starts.length, 0, action)
  }
})

// 提案不建成员，所以「派工人数上限」和它无关：预检期间调低上限不再打断一次提案。
test('a lowered worker limit does not block a proposal because it creates no members', async t => {
  const config = { maxWorkersPerRound: 8, rules: [{ id: 'api', name: 'API', keywords: ['api'],
    workers: two.workers.map(worker => ({ ...worker, provider: 'test', model: 'fast' })) }] }
  const f = fixture(t, undefined, 60_000, false, config)
  const gate = Promise.withResolvers(), entered = Promise.withResolvers()
  f.ctx.llm.listModels = async () => { entered.resolve(); await gate.promise; return [{ id: 'fast' }] }
  const auto = new SwarmAutoStart({ rt: f.rt, config: f.getConfig, mode: { enabled: () => true } })
  const observed = auto.maybeStart(f.root, { source: { kind: 'user' }, content: [{ type: 'text', text: 'fix api' }] })
  const toolWait = auto.waitForStart(f.root)
  await entered.promise
  f.setConfig({ ...config, maxWorkersPerRound: 1 })
  gate.resolve()
  await toolWait
  await observed
  const board = f.read()
  assert.equal(board?.phase, 'active')
  assert.equal(board.members.filter(member => member.role === 'worker').length, 0)
})

test('explicit model choices respect a supplied allowlist even for the current route', async t => {
  const f = fixture(t, undefined, 60_000, false)
  const signal = new AbortController().signal
  const route = f.root.model.current()
  f.rt.projection = { stateOf: () => ({ allowedRoutes: [] }) }
  // Even the legacy fallback points to DSH's current discovery tool and settings page.
  await assert.rejects(f.rt.validateRoute(f.root, route, signal),
    /no authorized DSH child model route[\s\S]*list_subagent_models[\s\S]*允许 Agent 为子智能体选择模型[\s\S]*Omitting route[\s\S]*inherit the coordinator model/)
  f.rt.projection = { stateOf: () => ({ allowedRoutes: null }) }
  const changed = { ...route, reasoningEffort: 'low' }
  await f.rt.validateRoute(f.root, changed, signal)
  assert.deepEqual(f.resolvedRoutes, [changed])
})

test('the live Host model selection authorizes routes without a legacy Session policy event', async t => {
  const f = fixture(t, undefined, 60_000, false)
  const route = { provider: 'lingji', model: 'moma/kimi-k3.1-pro', reasoningEffort: 'max' }
  let allowed = [route]
  f.ctx.get = name => name === 'subagentModelSelection'
    ? { allowedRoutes: () => allowed } : undefined
  f.ctx.llm.listModels = async provider => provider === route.provider ? [{ id: route.model }] : []
  // Reproduce the current DSH layout: the Host setting is populated, while the
  // retired Session event never appeared in the projection.
  f.rt.projection = { stateOf: () => ({ allowedRoutes: null }) }
  await f.rt.validateRoute(f.root, route, new AbortController().signal)
  assert.deepEqual(f.resolvedRoutes, [route])

  // The next delegation must sample another non-empty Host list instead of caching the grant.
  allowed = [{ provider: 'lingji', model: 'moma/deepseek-latest-flash' }]
  await assert.rejects(f.rt.validateRoute(f.root, route, new AbortController().signal),
    /no authorized DSH child model route/)
})

test('the live Host model selection supersedes a stale legacy Session grant', async t => {
  const f = fixture(t, undefined, 60_000, false)
  const route = { provider: 'test', model: 'fast' }
  // The fixture's legacy projection allows test/fast. A current Host service
  // returning undefined means selection is disabled: only the parent route remains.
  f.ctx.get = name => name === 'subagentModelSelection'
    ? { allowedRoutes: () => undefined } : undefined
  await assert.rejects(f.rt.validateRoute(f.root, route, new AbortController().signal),
    /no authorized DSH child model route/)
  const inherited = { ...f.root.model.current(), reasoningEffort: 'low' }
  await f.rt.validateRoute(f.root, inherited, new AbortController().signal)
  assert.deepEqual(f.resolvedRoutes, [inherited])
})

test('invalid live Host model selection errors propagate without legacy fallback', async t => {
  const f = fixture(t, undefined, 60_000, false)
  const failure = Object.assign(new Error('enabled subagent model selection requires at least one allowed model'), {
    code: 'INVALID_MODEL_SELECTION_SETTINGS',
  })
  f.ctx.get = name => name === 'subagentModelSelection' ? {
    allowedRoutes() { throw failure },
    defaultRoute() { throw new Error('defaultRoute must not mask an authorization settings error') },
  } : undefined
  assert.throws(() => f.rt.assertRouteAuthorized(f.root, { provider: 'test', model: 'fast' }), error => error === failure)
})

test('the Host setting is the only grant and no human channel widens it', async t => {
  const f = fixture(t, undefined, 60_000, false)
  f.ctx.get = name => name === 'subagentModelSelection' ? {
    allowedRoutes: () => undefined,
    defaultRoute: () => undefined,
  } : undefined
  await assert.rejects(f.rt.validateRoute(f.root, { provider: 'test', model: 'fast' },
    new AbortController().signal), /no authorized DSH child model route/)
  const inherited = { ...f.root.model.current(), reasoningEffort: 'low' }
  await f.rt.validateRoute(f.root, inherited, new AbortController().signal)
  assert.deepEqual(f.resolvedRoutes, [inherited])

  // Legacy DSH without the Host service falls back to the recorded Session list. The list still
  // authorizes its own routes, and nothing else does — a human command cannot widen it.
  const legacy = fixture(t, undefined, 60_000, false)
  legacy.rt.projection = { stateOf: () => ({ allowedRoutes: null }) }
  await assert.rejects(legacy.rt.validateRoute(legacy.root, { provider: 'test', model: 'fast' },
    new AbortController().signal), /no authorized DSH child model route/)
  const listed = fixture(t, undefined, 60_000, false)
  listed.rt.projection = { stateOf: () => ({ allowedRoutes: [{ provider: 'test', model: 'fast' }] }) }
  await listed.rt.validateRoute(listed.root, { provider: 'test', model: 'fast' }, new AbortController().signal)
  assert.deepEqual(listed.resolvedRoutes, [{ provider: 'test', model: 'fast' }])
})

test('an omitted route names the DSH default child model when one is configured', t => {
  const f = fixture(t, undefined, 60_000, false)
  const fallback = { provider: 'test', model: 'fast' }
  f.ctx.get = name => name === 'subagentModelSelection' ? {
    allowedRoutes: () => [],
    defaultRoute: () => fallback,
  } : undefined
  let failure
  try { f.rt.assertRouteAuthorized(f.root, f.root.model.current()) } catch (error) { failure = error }
  assert.ok(failure)
  assert.match(failure.message, /Omitting route makes members use the DSH default child model \(test\/fast\)/)
  assert.doesNotMatch(failure.message, /inherit the coordinator model/)
  assert.match(failure.message, /list_subagent_models/)
  assert.match(failure.message, /DSH setting/)
  assert.doesNotMatch(failure.message, /\/swarm model/)

  f.rt.noteAutoFailure(f.root, 'Use the configured default', failure)
  const notice = f.read().posts.find(post => post.kind === 'notice')
  assert.match(notice.text, /使用 DSH 默认子代理模型 test\/fast/)
  assert.doesNotMatch(notice.text, /继承协调者模型/)
  assert.match(notice.text, /list_subagent_models/)
  assert.match(notice.text, /允许 Agent 为子智能体选择模型/)
  assert.doesNotMatch(notice.text, /\/swarm model/)
})

test('automatic staffing preflights and activates route-less members on the Host default', async t => {
  const f = fixture(t, undefined, 60_000, false)
  const fallback = { provider: 'test', model: 'fast' }
  f.ctx.get = name => name === 'subagentModelSelection' ? {
    allowedRoutes() { throw new Error('a Host default must not be checked as an explicit selection') },
    defaultRoute: () => fallback,
  } : undefined
  const result = await f.rt.startConfigured(f.root, 'Fix API using the default', [], {
    rules: [{ id: 'default', name: 'Default', keywords: ['fix'], workers: [
      { name: 'defaulted', brief: 'Use the Host default', provider: '', model: '' },
    ] }],
  })
  assert.deepEqual(byName(result.board, 'defaulted').route, fallback)
  assert.deepEqual(byName(result.board, 'verifier').route, fallback)
  assert.equal(byName(result.board, 'defaulted').routeOrigin, 'default')
  assert.equal(byName(result.board, 'verifier').routeOrigin, 'default')
  assert.deepEqual(f.starts.find(start => start.label === '@defaulted')?.agentOptions, fallback)
  assert.deepEqual(f.resolvedRoutes, [fallback])
  await f.publish(message(f.read(), 'user', '@defaulted continue on the configured default'))
  assert.equal(f.sent.length, 1, 'a Host default is not rechecked as an explicit selection')
})

test('manual swarm_assign activates route-less members on the same Host default', async t => {
  const f = fixture(t)
  const fallback = { provider: 'test', model: 'fast' }
  f.ctx.get = name => name === 'subagentModelSelection' ? {
    allowedRoutes() { throw new Error('a Host default must not be checked as an explicit selection') },
    defaultRoute: () => fallback,
  } : undefined
  const tools = new Map()
  f.ctx.tools = {
    register(tool, options) { tools.set(tool.name, { tool, options }) },
    guard() {}, get() { return undefined },
  }
  f.ctx.systemPrompt = { section() {}, getSectionOrder() { return 0 } }
  registerSwarmTools(f.ctx, f.rt, { mode: { enabled: () => true } })
  const assignment = tools.get('swarm_assign').tool
  await assignment.execute({ workers: [{ name: 'defaulted', brief: 'Use the Host default' }] },
    { agent: f.root, signal: new AbortController().signal })
  assert.deepEqual(byName(f.read(), 'defaulted').route, fallback)
  assert.deepEqual(byName(f.read(), 'verifier').route, fallback)
  assert.equal(byName(f.read(), 'defaulted').routeOrigin, 'default')
  assert.equal(byName(f.read(), 'verifier').routeOrigin, 'default')
  assert.deepEqual(f.starts.find(start => start.label === '@defaulted')?.agentOptions, fallback)
  assert.deepEqual(f.resolvedRoutes, [fallback])
})

test('revoking an explicit route blocks a persisted unstarted member without advancing its cursor', async t => {
  const f = fixture(t)
  const selected = { provider: 'test', model: 'fast', reasoningEffort: 'max' }
  const parent = { provider: 'test', model: 'base' }
  let allowed = [selected, parent]
  f.ctx.get = name => name === 'subagentModelSelection' ? {
    allowedRoutes: () => allowed,
    defaultRoute: () => undefined,
  } : undefined
  const delta = plan(f.read(), { workers: [{ name: 'revoked', brief: 'Persist before revocation', route: selected }] })
  f.rt.change(f.root, f.read().id, delta)
  const member = byName(f.read(), 'revoked')
  assert.equal(member.routeOrigin, 'explicit')
  assert.equal(member.cursor, 0)
  allowed = [parent]
  await f.rt.deliver(f.root, f.read().id)
  const revoked = byName(f.read(), 'revoked')
  assert.equal(f.starts.length, 0)
  assert.equal(revoked.state, 'paused')
  assert.equal(revoked.cursor, 0)
  assert.match(revoked.fault, /no authorized DSH child model route/)
})

test('revoking an explicit route blocks follow-up delivery without advancing a started member', async t => {
  const f = fixture(t)
  const selected = { provider: 'test', model: 'fast', reasoningEffort: 'max' }
  const parent = { provider: 'test', model: 'base' }
  let allowed = [selected, parent]
  f.ctx.get = name => name === 'subagentModelSelection' ? {
    allowedRoutes: () => allowed,
    defaultRoute: () => undefined,
  } : undefined
  await f.rt.validateRoute(f.root, selected, new AbortController().signal)
  await f.publish(plan(f.read(), { workers: [{ name: 'revoked', brief: 'Start before revocation', route: selected }] }))
  const started = byName(f.read(), 'revoked')
  assert.equal(started.started, true)
  assert.equal(started.routeOrigin, 'explicit')
  assert.equal(f.starts.length, 1)
  const cursor = started.cursor
  allowed = [parent]
  await f.publish(message(f.read(), 'user', '@revoked do not deliver after revocation'))
  const revoked = byName(f.read(), 'revoked')
  assert.equal(f.sent.length, 0)
  assert.equal(revoked.state, 'paused')
  assert.equal(revoked.cursor, cursor)
  assert.match(revoked.fault, /no authorized DSH child model route/)
})

// 合并汇报：协调者每被唤醒一次就是一次带完整上下文的重推理，9 个 worker 报 9 次就是 9 次。
test('合并汇报：一波 worker 全部空闲后才把整批报告交给协调者', async t => {
  const f = fixture(t)
  const boardId = f.read().id
  await f.publish(plan(f.read(), two))
  const left = byName(f.read(), 'left'), right = byName(f.read(), 'right')
  await f.publish({ update: [{ id: left.id, state: 'working' }, { id: right.id, state: 'working' }] })
  const before = f.coordinatorInbox.length
  // left 先报，right 还在跑 → 协调者不该被唤醒。
  await f.publish({ posts: [note('left', ['coordinator'], 'report', '[done] left finished')] })
  assert.equal(f.coordinatorInbox.length, before, 'the coordinator must not wake while the wave is still running')
  // right 也报，仍未落定 → 继续攒着。
  await f.publish({ posts: [note('right', ['coordinator'], 'report', '[done] right finished')] })
  assert.equal(f.coordinatorInbox.length, before, 'a second report still waits for the wave')
  // 两个都落定 → 一次唤醒，两条报告在同一次投递里。
  await f.publish({ update: [{ id: left.id, state: 'waiting' }, { id: right.id, state: 'waiting' }] })
  await f.rt.deliver(f.root, boardId)
  assert.equal(f.coordinatorInbox.length, before + 1, 'both reports must arrive in one wake-up')
  const text = JSON.stringify(f.coordinatorInbox.at(-1))
  assert.match(text, /left finished/)
  assert.match(text, /right finished/)
})

test('合并汇报：人类消息不会被攒住，立刻投递', async t => {
  const f = fixture(t)
  await f.publish(plan(f.read(), two))
  const left = byName(f.read(), 'left'), right = byName(f.read(), 'right')
  await f.publish({ update: [{ id: left.id, state: 'working' }, { id: right.id, state: 'working' }] })
  const before = f.coordinatorInbox.length
  await f.publish({ posts: [note('user', ['coordinator'], 'post', 'what is the status?')] })
  assert.equal(f.coordinatorInbox.length, before + 1, 'a human message must never wait for the wave')
})

// 只用「一波全空闲」当唯一触发条件有一个真实失败模式：一个 worker 卡在长任务里，
// 其余已完成的报告会全部滞留、协调者一直不被唤醒，而 monitor 也因为有 worker 在跑而不报警。
test('合并汇报：有 worker 卡住时保底定时器强制冲刷', async t => {
  const f = fixture(t, undefined, 40) // 40ms 保底
  f.rt.batchDebounceMs = 10_000 // 防抖拉长，确保这次冲的是保底
  await f.publish(plan(f.read(), two))
  const left = byName(f.read(), 'left'), right = byName(f.read(), 'right')
  await f.publish({ update: [{ id: left.id, state: 'working' }, { id: right.id, state: 'working' }] })
  const before = f.coordinatorInbox.length
  await f.publish({ posts: [note('left', ['coordinator'], 'report', '[done] left finished')] })
  assert.equal(f.coordinatorInbox.length, before, 'still deferred while a worker runs')
  await new Promise(resolve => setTimeout(resolve, 200))
  assert.equal(f.coordinatorInbox.length, before + 1, 'the safety timer must flush the stranded report')
})

// 真机实测：只靠「整波空闲」判断会失手（最后落定的 worker 在投递读到的投影里还是 working），
// 结果只能等 quietMs 保底，延迟 30 秒。防抖不依赖那个瞬间。
test('合并汇报：安静下来就冲刷，不等整波空闲', async t => {
  const f = fixture(t, undefined, 60_000) // 保底 60 秒，确保冲的不是它
  f.rt.batchDebounceMs = 30
  await f.publish(plan(f.read(), two))
  const left = byName(f.read(), 'left'), right = byName(f.read(), 'right')
  await f.publish({ update: [{ id: left.id, state: 'working' }, { id: right.id, state: 'working' }] })
  const before = f.coordinatorInbox.length
  await f.publish({ posts: [note('left', ['coordinator'], 'report', '[done] left finished')] })
  assert.equal(f.coordinatorInbox.length, before, 'not delivered synchronously')
  await new Promise(resolve => setTimeout(resolve, 150))
  assert.equal(f.coordinatorInbox.length, before + 1, 'the debounce must flush even though a worker still runs')
  // 另一个 worker 之后才报：这一批已经投过，它单独再投一次。
  await f.publish({ posts: [note('right', ['coordinator'], 'report', '[done] right finished')] })
  await new Promise(resolve => setTimeout(resolve, 150))
  assert.equal(f.coordinatorInbox.length, before + 2)
})

// 防抖必须会被新报告重置，否则「持续到来的报告」会被切成很多次投递。
test('合并汇报：新报告重置防抖窗口', async t => {
  const f = fixture(t, undefined, 60_000)
  f.rt.batchDebounceMs = 60
  await f.publish(plan(f.read(), two))
  const left = byName(f.read(), 'left'), right = byName(f.read(), 'right')
  await f.publish({ update: [{ id: left.id, state: 'working' }, { id: right.id, state: 'working' }] })
  const before = f.coordinatorInbox.length
  await f.publish({ posts: [note('left', ['coordinator'], 'report', '[done] left finished')] })
  await new Promise(resolve => setTimeout(resolve, 20))
  await f.publish({ posts: [note('right', ['coordinator'], 'report', '[done] right finished')] })
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(f.coordinatorInbox.length, before, 'the second report must push the window out')
  await new Promise(resolve => setTimeout(resolve, 120))
  assert.equal(f.coordinatorInbox.length, before + 1, 'one flush carries both reports')
  const text = JSON.stringify(f.coordinatorInbox.at(-1))
  assert.match(text, /left finished/)
  assert.match(text, /right finished/)
})

test('a caught-up member skips the post history; sparse post numbers retain unread deliveries', async t => {
  const f = fixture(t)
  const member = { name: 'left', role: 'worker', state: 'waiting', cursor: 100 }
  const board = { posts: [{ get no() { throw new Error('old post scanned') } }, { no: 100 }] }
  assert.deepEqual(f.rt.pending(board, member), [])
  const posts = [2, 9, 20].map(no => ({ no, kind: 'post', to: ['left'] }))
  assert.deepEqual(f.rt.pending({ posts }, { ...member, cursor: 8 }).map(p => p.no), [9, 20])
})

test('automatic solving proposes instead of staffing, and rides the system prompt', { timeout: 5000 }, async t => {
  const f = fixture(t, undefined, 60_000, false)
  const signal = new AbortController().signal
  const result = await f.rt.startConfigured(f.root, 'please fix the parser', [], autoConfig, signal, 'prompt')
  assert.equal(result.mode, 'propose')
  // 关键回归：不再有「Swarm objective: … Assignments were created automatically…」这条插队消息
  assert.deepEqual(f.coordinatorInbox, [])
  const board = f.read()
  assert.equal(board.phase, 'active')
  // 规则候选名单不再自动落成成员。
  assert.equal(board.members.some(member => member.name === 'left'), false)
  // 说明改成系统提示片段，且注明规则名与「先别派人」的决策要求
  const note = f.rt.roundNote(f.root)
  assert.match(note, /调试修复/)
  assert.match(note, /NOT staffed automatically/)
})

test('a finished round is replaced by the next message, a live one is not', { timeout: 5000 }, async t => {
  const f = fixture(t)
  const board = f.read()
  const realNow = Date.now
  try {
    // 这一轮还在跑（刚建队，有 goal 帖）→ 拒绝
    assert.throws(() => f.rt.open(f.root, 'another objective'), /A swarm is active/)
    // 十分钟后：没有子会话在跑 → 允许新一轮接管旧的 active board
    Date.now = () => realNow() + 10 * 60_000
    const next = f.rt.open(f.root, 'another objective')
    assert.notEqual(next.id, board.id)
    assert.equal(f.read().objective, 'another objective')
    assert.equal(f.read().phase, 'active')
  } finally { Date.now = realNow }
})

test('the manual command path still hands the objective over with a followup', { timeout: 5000 }, async t => {
  const f = fixture(t, undefined, 60_000, false)
  const result = await f.rt.startConfigured(f.root, 'please fix the parser', [], autoConfig, new AbortController().signal, 'followup')
  assert.equal(result.mode, 'auto')
  // 命令文本不会进入模型上下文（宿主把 /swarm … 交给了插件），所以必须显式交接
  assert.equal(f.coordinatorInbox.length, 1)
  assert.match(f.coordinatorInbox[0].content[0].text, /^Swarm objective: please fix the parser/)
  assert.doesNotMatch(f.coordinatorInbox[0].content[0].text, /^\s*\//)
})

test('coordinator guidance describes the live roster after a manually staffed automatic round', async t => {
  const f = fixture(t, undefined, 60_000, false)
  await f.rt.startConfigured(f.root, 'Unmatched task', [], { rules: [] }, new AbortController().signal, 'prompt')
  assert.match(f.rt.roundNote(f.root), /no retained workers/i)
  await f.publish(plan(f.read(), two))
  assert.match(f.rt.roundNote(f.root), /No staffing rule matched the original request/)
  assert.match(f.rt.roundNote(f.root), /2 retained worker/)
  assert.doesNotMatch(f.rt.roundNote(f.root), /no retained workers/i)
  await f.rt.remove(f.root, f.read(), 'left')
  assert.match(f.rt.roundNote(f.root), /1 retained worker/)
})

test('a board with no workers never nags the conversation', { timeout: 5000 }, async t => {
  // 没有 worker 的 board（命令回退 / 等待协调者派工）不该提醒：真机上这条提醒会作为
  // 一条 user 消息插进会话（用户看到「All members are quiet while the swarm is open…」）。
  const f = fixture(t, undefined, 15)
  let steers = 0
  f.root.steer = () => { steers += 1 }
  f.rt.monitor(f.root, f.read().id)
  await new Promise(resolve => setTimeout(resolve, 200))
  assert.equal(f.read().posts.filter(post => post.kind === 'monitor').length, 0)
  assert.equal(steers, 0)
})

test('a human board post mentioning @lead is handed to the coordinator asynchronously', { timeout: 5000 }, async t => {
  const f = fixture(t)
  await f.publish(plan(f.read(), two))
  const before = f.coordinatorInbox.length
  await f.publish(message(f.read(), 'user', '@lead the ranking numbers look stale, re-check 2026 Q2'))
  const post = f.read().posts.at(-1)
  assert.equal(post.from, 'user', '发言人是人类')
  assert.deepEqual(post.to, ['coordinator'])
  assert.equal(f.coordinatorInbox.length, before + 1, '协调者收到一次投递（异步，不插队）')
  assert.match(f.coordinatorInbox.at(-1).content[0].text, /ranking numbers look stale/)
  // 只唤醒被点名的人：两个 worker 不会因此被重新拉起
  assert.equal(f.sent.length, 0)
})

// v0.7.11 评审 B：协调者 working 期间公开帖停在 outbox，根会话转 idle 时没有任何路径重试。
test('a parked coordinator mention is delivered once when the root becomes idle', { timeout: 5000 }, async t => {
  const f = fixture(t)
  const baseline = f.coordinatorInbox.length
  f.rt.agentStatus(f.root, 'running')
  assert.equal(byName(f.read(), 'coordinator').state, 'working')
  await f.publish(message(f.read(), 'user', '@lead please pick up the queued report'))
  assert.equal(f.coordinatorInbox.length, baseline, 'running 期间不插队')
  const cursor = byName(f.read(), 'coordinator').cursor
  f.rt.agentStatus(f.root, 'idle')
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(f.coordinatorInbox.length, baseline + 1, '根转 idle 后补送一次')
  assert.ok(byName(f.read(), 'coordinator').cursor > cursor)
  // 再次 idle 不会重复投递（游标已经推进，没有待投递时不生成新的模型工作）
  f.rt.agentStatus(f.root, 'idle')
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(f.coordinatorInbox.length, baseline + 1)
})

test('a blocked coordinator is not woken by delivery and the policy state stays visible', { timeout: 5000 }, async t => {
  const f = fixture(t)
  const baseline = f.coordinatorInbox.length
  f.rt.agentStatus(f.root, 'running')
  await f.publish(message(f.read(), 'user', '@lead queued while working'))
  f.setConfig({ blockedModels: ['test/base'] })
  f.rt.agentStatus(f.root, 'idle')
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(f.coordinatorInbox.length, baseline, '被禁用的协调者不产生下一次模型工作')
  const lead = byName(f.read(), 'coordinator')
  assert.equal(lead.state, 'paused')
  assert.equal(lead.fault, blockedMessage('test/base'))
  assert.ok(f.read().posts.some(post => post.kind === 'notice' && /blocked/.test(post.text)))
  // 解除禁用后，一条新的点名帖恢复投递
  f.setConfig({})
  await f.publish(message(f.read(), 'user', '@lead policy cleared, continue'))
  assert.equal(f.coordinatorInbox.length, baseline + 1)
  assert.equal(byName(f.read(), 'coordinator').state, 'waiting')
})

// v0.7.11 评审 B：publish 等待期间策略变化，最后一个 await 之后不能再给协调者排下一次模型工作。
test('a policy change during the publish window stops the coordinator followup', { timeout: 5000 }, async t => {
  const f = fixture(t, undefined, 60_000, false)
  const entered = Promise.withResolvers(), release = Promise.withResolvers()
  f.ctx.sessions.flush = async () => { entered.resolve(); await release.promise; return true }
  const config = { rules: [{ id: 'api', name: 'API', keywords: ['api'], workers: [
    { name: 'left', brief: 'Read left.md', provider: 'test', model: 'base' },
  ] }] }
  const starting = f.rt.startConfigured(f.root, 'Fix API', [], config, new AbortController().signal, 'followup')
  await entered.promise
  f.setConfig({ blockedModels: ['test/base'] })
  release.resolve()
  const result = await starting
  assert.equal(result.mode, 'auto')
  assert.equal(f.coordinatorInbox.length, 0, '被禁的协调者不能被排入下一次模型工作')
  const lead = byName(f.read(), 'coordinator')
  assert.equal(lead.state, 'paused')
  assert.equal(lead.fault, blockedMessage('test/base'))
  assert.ok(f.read().posts.some(post => post.kind === 'notice' && /blocked/.test(post.text)),
    '拒绝要留下可见状态，而不是静默丢弃')
})

// v0.7.11 评审 P1：退掉使用禁用模型的验收员时，替补不能继承那条禁用路由。
test('a verifier with no saved route also checks the inherited root model before handing off', async t => {
  const f = fixture(t)
  await f.publish(plan(f.read(), two))
  assert.equal(byName(f.read(), 'verifier').route, undefined)
  f.setConfig({ blockedModels: ['test/base'] })
  const count = f.read().posts.length
  await assert.rejects(f.rt.remove(f.root, f.read(), 'verifier'), /inherit blocked model test\/base/)
  assert.equal(f.read().posts.length, count)
})

test('retiring a verifier on a blocked route keeps the assignment instead of copying the blocked route', async t => {
  const f = fixture(t)
  await f.publish(plan(f.read(), two, { provider: 'test', model: 'base' }))
  const verifier = byName(f.read(), 'verifier')
  assert.deepEqual(verifier.route, { provider: 'test', model: 'base' })
  f.setConfig({ blockedModels: ['test/base'] })
  const before = f.read()
  await assert.rejects(f.rt.remove(f.root, f.read(), 'verifier'), {
    message: 'Refusing to retire @verifier: the replacement verifier would inherit blocked model test/base. '
      + 'Switch @verifier to an allowed model first (swarm_manage model), then retire.',
  })
  assert.equal(byName(f.read(), 'verifier').state, 'waiting')
  assert.equal(f.read().members.length, before.members.length, '拒绝时不能写新指派')
  assert.equal(f.read().posts.length, before.posts.length)
  // 换到允许的模型后，退员恢复，替补继承新路由
  f.setConfig({})
  f.rt.change(f.root, f.read().id, { update: [{ id: verifier.id, route: { provider: 'test', model: 'fast' } }] })
  await f.rt.remove(f.root, f.read(), 'verifier')
  assert.equal(byName(f.read(), 'verifier').state, 'killed')
  const replacement = byName(f.read(), 'verifier-2')
  assert.equal(replacement.state, 'waiting')
  assert.deepEqual(replacement.route, { provider: 'test', model: 'fast' })
})

test('model selection serializes only its member and never overwrites a start edge', async t => {
  const f = fixture(t)
  await f.publish(plan(f.read(), two))
  const left = byName(f.read(), 'left')
  const entered = Promise.withResolvers(), release = Promise.withResolvers()
  let calls = 0
  f.ctx.subagents.selectModel = async () => { calls++; entered.resolve(); await release.promise }
  const change = () => switchModel(f.rt, f.root, f.read(), 'left', { provider: 'test', model: 'fast' },
    new AbortController().signal, false)
  const selection = change()
  await entered.promise
  await assert.rejects(change(), /current delivery or model change/)
  await assert.rejects(f.rt.promptMember(f.root, left, 'do not interrupt', new AbortController().signal), /model change/)
  const delivery = f.publish(message(f.read(), 'user', '@left @right Please continue'))
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(f.sent.map(item => item.id), [byName(f.read(), 'right').id])
  const info = { id: left.id, parentSessionId: f.root.id, runId: 'native' }
  f.rt.onStart(info)
  release.resolve()
  await Promise.all([selection, delivery])
  assert.equal(calls, 1)
  assert.equal(byName(f.read(), 'left').state, 'working')
  assert.equal(byName(f.read(), 'left').route.model, 'fast')
  assert.equal(f.sent.length, 1)
  f.rt.onEnd({ ...info, stopReason: 'completed' })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.sent.length, 2)
  assert.equal(f.sent[1].id, left.id)
  assert.match(f.sent[1].text, /Please continue/)
  assert.match(f.sent[1].text, /test\/fast/)
})

test('a rejected native model change releases public posts queued during the attempt', async t => {
  const f = fixture(t)
  await f.publish(plan(f.read(), two))
  const entered = Promise.withResolvers(), release = Promise.withResolvers()
  f.ctx.subagents.selectModel = async () => { entered.resolve(); await release.promise; throw new Error('native refusal') }
  const selection = switchModel(f.rt, f.root, f.read(), 'left', { provider: 'test', model: 'fast' },
    new AbortController().signal, false)
  await entered.promise
  const delivery = f.publish(message(f.read(), 'user', '@left queued alongside selection'))
  release.resolve()
  await assert.rejects(selection, /native refusal/)
  await delivery
  assert.equal(f.sent.length, 1)
  assert.match(f.sent[0].text, /queued alongside selection/)
  assert.equal(byName(f.read(), 'left').route, undefined)
  assert.equal(f.rt.busy(f.root), false)
})

test('a failed model change still releases an outbox already held by capacity', async t => {
  const f = fixture(t)
  await f.publish(plan(f.read(), two))
  const left = byName(f.read(), 'left')
  let full = true
  const send = f.ctx.subagents.sendMessage
  f.ctx.subagents.sendMessage = async (...args) => {
    if (full) throw Object.assign(new Error('full'), { code: 'ACTIVATION_LIMIT_REACHED' })
    return send(...args)
  }
  await f.publish(message(f.read(), 'user', '@left queued while capacity is full'))
  assert.equal(f.sent.length, 0, 'the held post stays in the durable outbox')
  assert.equal(byName(f.read(), 'left').deliveryHold, 'capacity')

  // Capacity recovers, but nothing else will trigger a delivery: the change must release it.
  full = false
  f.ctx.subagents.selectModel = async () => { throw new Error('native refusal') }
  await assert.rejects(switchModel(f.rt, f.root, f.read(), 'left', { provider: 'test', model: 'fast' },
    new AbortController().signal, false), /native refusal/)
  assert.equal(f.sent.length, 1, 'a failed selection still releases the queued post')
  assert.match(f.sent[0].text, /queued while capacity is full/)
  const current = byName(f.read(), 'left')
  assert.equal(current.deliveryHold ?? null, null)
  assert.ok(current.cursor > 0)
  assert.equal(f.rt.busy(f.root), false)
})

test('retirement aborts native selection and its late result cannot revive the member', async t => {
  const f = fixture(t)
  await f.publish(plan(f.read(), two))
  const entered = Promise.withResolvers(), release = Promise.withResolvers()
  f.ctx.subagents.selectModel = async (_, __, ___, signal) => { entered.resolve(signal); await release.promise }
  const selection = switchModel(f.rt, f.root, f.read(), 'left', { provider: 'test', model: 'fast' },
    new AbortController().signal, false)
  const signal = await entered.promise
  await f.rt.remove(f.root, f.read(), 'left')
  assert.equal(signal.aborted, true)
  release.resolve()
  await assert.rejects(selection, { name: 'AbortError' })
  assert.equal(byName(f.read(), 'left').state, 'killed')
  assert.equal(f.read().posts.some(post => post.text.includes('test/fast')), false)
})

test('a reopened coordinator with the same session id gets a fresh job while old work unwinds', async t => {
  const f = fixture(t)
  const entered = Promise.withResolvers(), release = Promise.withResolvers()
  f.ctx.sessions.flush = async () => { entered.resolve(); await release.promise }
  const original = f.publish(plan(f.read(), { workers: [two.workers[0]] }))
  await entered.promise
  f.rt.detach(f.root)
  const reopened = { ...f.root }
  f.ctx.agents.get = id => id === reopened.id ? reopened : undefined
  f.ctx.sessions.flush = async () => true
  f.rt.restore(reopened)
  release.resolve()
  await original
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.starts.length, 1)
  assert.equal(f.starts[0].parent, reopened)
  assert.equal(byName(f.read(), 'left').cursor, byName(f.read(), 'left').briefNo)
  assert.equal(f.rt.busy(reopened), false)
  assert.ok(f.rt.timers.has(f.read().id))
})

test('an unauthorized child model turns the failed auto start into a visible board notice', async t => {
  const f = fixture(t, undefined, 60_000, false)
  const error = new Error('This session has no authorized DSH child model route for test/fast. Reassign without route …')

  // A model/authorization failure must be visible: log-only failures look like a plugin with no team.
  f.rt.noteAutoFailure(f.root, 'Fix the flaky test', error)
  const board = f.read()
  assert.ok(board, 'the failure leaves a board behind')
  assert.equal(board.phase, 'stopped', 'a terminal board never blocks the next round')
  const notice = board.posts.find(post => post.kind === 'notice')
  assert.ok(notice, 'the board carries one system notice')
  assert.match(notice.text, /自动建队失败/)
  // Both ways out must be spelled out, the free one first.
  assert.match(notice.text, /不传 route/)
  assert.match(notice.text, /继承协调者模型/)
  assert.match(notice.text, /list_subagent_models/)
  assert.match(notice.text, /允许 Agent 为子智能体选择模型/)
  assert.doesNotMatch(notice.text, /\/swarm model/)

  // The same failure must not keep appending notices.
  const count = board.posts.filter(post => post.kind === 'notice').length
  f.rt.noteAutoFailure(f.root, 'Fix the flaky test', error)
  assert.equal(f.read().posts.filter(post => post.kind === 'notice').length, count, 'no duplicate notices')
})

test('an unrelated auto start failure stays log-only and leaves no board', async t => {
  const f = fixture(t, undefined, 60_000, false)
  f.rt.noteAutoFailure(f.root, 'Fix the flaky test', new Error('Model is absent from the selected provider’s DSH model catalog.'))
  assert.equal(f.read(), null, 'catalog and configuration failures keep the previous behaviour')
})

// 0.9.13：首条消息里简报正文原来出现两次——`Your public brief` 一次，`Shared board` 里的公开
// 简报帖又一次。512 字符的简报就是白付一遍上下文，而每个子代理每次开工都要付。Astra 的对照
// 分析把这个列为「纯浪费、零判断风险」的第一项。
test('首条消息不再重复简报正文：公开简报帖已在 Shared board 里就省略 Your public brief', async t => {
  const f = fixture(t)
  const brief = 'BR'.repeat(256)
  await f.publish(plan(f.read(), { workers: [{ name: 'left', brief }] }))
  const start = f.starts.find(item => item.label === '@left')
  assert.ok(start, 'the worker was activated')
  const text = start.prompt[0].text
  assert.equal(text.split(brief).length - 1, 1, 'brief 正文只出现一次')
  assert.doesNotMatch(text, /Your public brief/, '重复的那段前缀必须去掉')
    assert.ok(text.startsWith('Swarm objective:\n'), '首句仍是目标，实际开头：' + JSON.stringify(text.slice(0, 80)))
  assert.match(text, /You are @left \(worker\)\./)
  assert.match(text, /Shared board:/)
  assert.match(text, /Use swarm_report with brief: \d+/, 'brief 编号提示仍然保留')
})
