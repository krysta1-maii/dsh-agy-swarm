import assert from 'node:assert/strict'
import test from 'node:test'
import { byName, projection } from '../src/board.js'
import { SwarmRuntime } from '../src/runtime.js'

function routeFixture(t) {
  const coordinatorRoute = { provider: 'test', model: 'base', reasoningEffort: 'max' }
  const session = { header: { id: 'root' } }
  const root = { id: 'root', session, status: 'idle', model: { current: () => coordinatorRoute },
    steer() {}, followup() {} }
  const starts = [], resolvedRoutes = []
  let seq = 0
  let state = projection.init(session.header, 0)
  state = projection.apply(state, { seq: seq++, type: 'subagent/model-selection-policy', data: {
    allowedModels: [{ provider: 'test', model: 'base' }, { provider: 'test', model: 'fast' }],
  } })
  const ctx = {
    agents: { list: () => [root], get: id => id === 'root' ? root : undefined },
    sessions: { flush: async () => true },
    logger: { warn() {} },
    llm: {
      listModels: async provider => provider === 'test' ? [{ id: 'base' }, { id: 'fast' }] : [],
      async resolveCallConfig(route) { resolvedRoutes.push(structuredClone(route)); return route },
    },
    subagents: {
      rootOf: () => root,
      getProvider: () => ({}),
      resolveMaxDepth: () => 1,
      async startActivation(spec) {
        starts.push({ label: spec.label, agentOptions: spec.agentOptions })
        return { childId: spec.childId, result: Promise.resolve({ stopReason: 'completed' }), dispose: async () => {} }
      },
      async sendMessage() { return 'accepted' },
      interrupt() {},
    },
  }
  const append = (_, type, data) => {
    state = projection.apply(state, { seq: seq++, type, ignorable: true, data: structuredClone(data) })
  }
  const rt = new SwarmRuntime(ctx, { stateOf: () => state }, 60_000, append)
  t.after(() => rt.dispose())
  return { rt, root, starts, resolvedRoutes, coordinatorRoute }
}

test('an automatic start validates explicit routes but only proposes the roster', async t => {
  const f = routeFixture(t)
  const overrideRoute = { provider: 'test', model: 'fast', reasoningEffort: 'low' }
  const result = await f.rt.startConfigured(f.root, 'Fix API', [], { rules: [
    { id: 'routing', name: 'Routing', keywords: ['api'], workers: [
      { name: 'override', brief: 'Use the explicit route', ...overrideRoute },
      { name: 'inherited', brief: 'Inherit the coordinator route', provider: '', model: '' },
    ] },
  ] }, new AbortController().signal, 'prompt')

  assert.equal(result.mode, 'propose')
  // 显式路由仍在开板前校验（授权/可用性），但不会因此激活任何人。
  assert.deepEqual(f.resolvedRoutes, [overrideRoute])
  assert.deepEqual(f.starts, [], 'a proposal must not activate anyone')
  assert.equal(result.board.members.some(member => member.name === 'override'), false)
  // 名单里要能看到显式路由与「继承协调者模型」两种情况，协调者才好照抄。
  const proposal = result.board.posts.find(post => post.from === 'coordinator' && post.kind === 'post')
  assert.match(proposal.text, /@override/)
  assert.match(proposal.text, /test\/fast/)
  assert.match(proposal.text, /\(inherited\)/)
})

test('the manual followup path still staffs and activates members directly', async t => {
  const f = routeFixture(t)
  const overrideRoute = { provider: 'test', model: 'fast', reasoningEffort: 'low' }
  const result = await f.rt.startConfigured(f.root, 'Fix API', [], { rules: [
    { id: 'routing', name: 'Routing', keywords: ['api'], workers: [
      { name: 'override', brief: 'Use the explicit route', ...overrideRoute },
      { name: 'inherited', brief: 'Inherit the coordinator route', provider: '', model: '' },
    ] },
  ] })
  assert.equal(result.mode, 'auto')
  assert.deepEqual(byName(result.board, 'override').route, overrideRoute)
  assert.deepEqual(byName(result.board, 'inherited').route, f.coordinatorRoute)
  assert.deepEqual(byName(result.board, 'verifier').route, f.coordinatorRoute)
  assert.deepEqual(f.starts.map(start => start.label), ['@override', '@inherited'])
})
