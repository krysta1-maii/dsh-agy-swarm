import assert from 'node:assert/strict'
import test from 'node:test'
import { registerSwarmTools } from '../src/tools.js'

function toolHarness(channel, { available = [], isolated = false, hasGet = true } = {}) {
  const root = { id: 'root', session: { header: {} } }
  const worker = { id: 'worker', session: { header: { origin: 'subagent' } } }
  const agents = new Map([[root.id, root], [worker.id, worker]])
  const entries = new Map()
  let active = false, enabled = false, include, section, pending, guardFn
  const board = { id: 'round', phase: 'active', title: 'Test', objective: 'Test', posts: [], members: [] }
  const located = agent => active ? { root, board, member: { role: agent === root ? 'coordinator' : 'worker', state: 'waiting', isolated, checkout: undefined } } : undefined
  const ctx = {
    agents, tools: { guard(fn) { guardFn = fn }, register(tool, { when }) { entries.set(tool.name, { tool, when }) },
      get(name) { return available.includes(name) ? { name } : undefined } },
    systemPrompt: { section(contribution) { section = contribution }, getSectionOrder() { return 10 } },
  }
  if (!hasGet) delete ctx.tools.get
  if (channel === 'alpha') ctx.tools.include = registry => { include = registry }
  const rt = { locate: located, roundNote: () => '', current: (_, id) => active && board.id === id ? board : undefined,
    require(agent, roles) {
      const found = located(agent)
      if (!found || !roles.includes(found.member.role)) throw Error('Role unavailable')
      return found
    } }
  registerSwarmTools(ctx, rt, { mode: { enabled: () => enabled }, auto: { waitForStart: agent => agent === root && pending } })
  return { root, worker, board, activate: () => { active = true }, enable: () => { enabled = true },
    waiting: promise => { pending = promise }, prompt: agent => section.text({ agent }),
    guard: name => guardFn?.({ agent: root, name }),
    tool: (name, agent) => include ? include.get(name, agent) : entries.get(name)?.when({ agent }) && entries.get(name).tool,
    catalog: () => include ? include.getAll().map(t => t.name) : [...entries.keys()],
  }
}

for (const channel of ['rc', 'alpha']) {
  test(channel + ' offers bootstrap tools only in enabled root sessions and dispatches to the committed round', async () => {
    const f = toolHarness(channel)
    assert.equal(f.catalog().length, 7)
    assert.ok(!f.tool('swarm_board', f.root))
    f.enable()
    assert.ok(f.tool('swarm_assign', f.root))
    assert.ok(!f.tool('swarm_finish', f.root))
    assert.ok(!f.tool('swarm_assign', f.worker))
    assert.match(f.prompt(f.root), /read swarm_board first/)
    let release
    f.waiting(new Promise(resolve => { release = resolve }))
    const request = f.tool('swarm_board', f.root).execute({}, { agent: f.root, signal: new AbortController().signal })
    f.activate()
    release({ board: f.board })
    assert.match(await request, /Test/)
    assert.ok(f.tool('swarm_report', f.worker))
    assert.ok(!f.tool('swarm_finish', f.worker))
    f.waiting(Promise.resolve({ board: { id: 'old' } }))
    await assert.rejects(f.tool('swarm_board', f.root).execute({}, { agent: f.root, signal: new AbortController().signal }), /round changed/)
  })
}

test('aborting one tool releases its own wait without cancelling shared automatic startup', async () => {
  const f = toolHarness('rc')
  f.enable()
  const pending = Promise.withResolvers()
  f.waiting(pending.promise)
  const first = new AbortController()
  const invoke = signal => f.tool('swarm_board', f.root).execute({}, { agent: f.root, signal })
  const cancelled = invoke(first.signal)
  const other = invoke(new AbortController().signal)
  first.abort()
  await assert.rejects(cancelled, { name: 'AbortError' })
  f.activate()
  pending.resolve({ board: f.board })
  assert.match(await other, /Test/)
})

test('isolated workers use whichever native worktree tool the host ships', () => {
  for (const [available, expected] of [
    [['enter_worktree'], 'enter_worktree'],
    [['create_worktree'], 'create_worktree'],
    [['enter_worktree', 'create_worktree'], 'enter_worktree'],
  ]) {
    const f = toolHarness('rc', { available, isolated: true })
    f.enable()
    f.activate()
    assert.match(f.prompt(f.worker), new RegExp(`First call ${expected} to create or enter your isolated checkout`))
    assert.equal(f.guard('swarm_report'), `Create or enter your assigned worktree with ${expected} first.`)
    assert.equal(f.guard(expected), undefined)
  }
})

test('isolated assignments are rejected with an actionable message when no worktree tool exists', async () => {
  const f = toolHarness('rc', { available: [] })
  f.enable()
  f.activate()
  await assert.rejects(
    f.tool('swarm_assign', f.root).execute({ workers: [{ name: 'w', brief: 'b', isolated: true, route: { provider: 'p', model: 'm' } }] },
      { agent: f.root, signal: new AbortController().signal }),
    /worktree bundle \(enter_worktree or create_worktree\)/)
})

test('isolated assignments reject hosts without ctx.tools.get with an actionable message', async () => {
  const f = toolHarness('rc', { hasGet: false })
  f.enable()
  f.activate()
  await assert.rejects(
    f.tool('swarm_assign', f.root).execute({ workers: [{ name: 'w', brief: 'b', isolated: true, route: { provider: 'p', model: 'm' } }] },
      { agent: f.root, signal: new AbortController().signal }),
    error => {
      assert.equal(error.name, 'Error')
      assert.match(error.message, /^Enable DSH’s worktree bundle \(enter_worktree or create_worktree\)/)
      return true
    })
})
