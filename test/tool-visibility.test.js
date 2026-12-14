import assert from 'node:assert/strict'
import test from 'node:test'
import { registerSwarmTools } from '../src/tools.js'

function toolHarness(channel) {
  const root = { id: 'root', session: { header: {} }, model: { current: () => undefined } }
  const worker = { id: 'worker', session: { header: { origin: 'subagent' } } }
  const agents = new Map([[root.id, root], [worker.id, worker]])
  const entries = new Map()
  let active = false, enabled = false, include, section, pending, guard, worktreeTool = false, workerFields = {}
  const board = { id: 'round', phase: 'active', title: 'Test', objective: 'Test', posts: [], members: [] }
  const located = agent => active ? { root, board, member: { role: agent === root ? 'coordinator' : 'worker', state: 'waiting',
    ...(agent === worker ? workerFields : {}) } } : undefined
  const ctx = {
    agents, tools: {
      guard(callback) { guard = callback },
      get(name) { return name === 'enter_worktree' && worktreeTool ? {} : undefined },
      register(tool, { when }) { entries.set(tool.name, { tool, when }) },
    },
    systemPrompt: { section(contribution) { section = contribution }, getSectionOrder() { return 10 } },
  }
  if (channel === 'alpha') ctx.tools.include = registry => { include = registry }
  const rt = { locate: located, roundNote: () => '', current: (_, id) => active && board.id === id ? board : undefined,
    async validateRoute() {}, async resolveDefaultRoute() { return { origin: 'inherited' } }, validateAssignments() {}, async publish() {},
    require(agent, roles) {
      const found = located(agent)
      if (!found || !roles.includes(found.member.role)) throw Error('Role unavailable')
      return found
    } }
  registerSwarmTools(ctx, rt, { mode: { enabled: () => enabled }, auto: { waitForStart: agent => agent === root && pending } })
  return { root, worker, board, activate: () => { active = true }, enable: () => { enabled = true },
    waiting: promise => { pending = promise }, prompt: agent => section.text({ agent }),
    setWorktreeTool: value => { worktreeTool = value }, isolateWorker: () => { workerFields = { isolated: true, checkout: null } },
    guard: (name, agent) => guard?.({ name, agent }),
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

test('isolated assignment without cwd explains session cwd recovery when the worktree tool exists', async () => {
  const f = toolHarness('rc')
  f.enable()
  f.activate()
  f.setWorktreeTool(true)
  const result = await f.tool('swarm_assign', f.root).execute({
    workers: [{ name: 'isolated', brief: 'Test isolated assignment.', isolated: true }],
  }, { agent: f.root, signal: new AbortController().signal })
  assert.match(result, /Isolated worktrees are based on the session cwd/)
  assert.match(result, /reassign with cwd=<checkout path>/)
})

test('isolated assignment without the worktree tool keeps the existing error', async () => {
  const f = toolHarness('rc')
  f.enable()
  f.activate()
  await assert.rejects(f.tool('swarm_assign', f.root).execute({
    workers: [{ name: 'isolated', brief: 'Test isolated assignment.', isolated: true }],
  }, { agent: f.root, signal: new AbortController().signal }), {
    message: 'Enable DSH’s worktree bundle or assign an existing isolated checkout with cwd.',
  })
})

test('isolated checkout guard explains the session cwd cause and recovery', () => {
  const f = toolHarness('rc')
  f.activate()
  f.isolateWorker()
  const message = f.guard('swarm_report', f.worker)
  assert.match(message, /Isolated worktrees are based on the session cwd/)
  assert.match(message, /report this to @coordinator and request reassignment with cwd=<checkout path>/)
})
