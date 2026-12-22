import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import vm from 'node:vm'
import { avatarSvg, monitorAvatarSvg, userAvatarSvg } from '../lib/avatar.js'
import { normalizeConfig as hostNormalizeConfig } from '../src/config.js'
import { configurationOptions } from '../src/options.js'
import { openBoard } from '../src/board.js'

const clientUrl = new URL('../lib/client.js', import.meta.url)
// Locale namespace and RPC identity both follow SERVICE, never the scoped package name.
const NS = 'dsh-whale-pod'
const clientPath = fileURLToPath(clientUrl)
const source = readFileSync(clientUrl, 'utf8')
const startMarker = '// __AGY_PURE_START__'
const endMarker = '// __AGY_PURE_END__'
const start = source.indexOf(startMarker)
const end = source.indexOf(endMarker)
assert.ok(start >= 0 && end > start, 'pure-function extraction markers must exist')
const context = vm.createContext({ PACKAGE: '@tigaly/dsh-whale-pod', SERVICE: 'dsh-whale-pod', URL, crypto: globalThis.crypto })
vm.runInContext(`${source.slice(start + startMarker.length, end)}\nglobalThis.pureApi = {
  unwrapRemoteResult, descriptorsFor, argsCodec, isRoundWrite, createComposerDraftBook, briefVersion, createWorker, createRule, isPlainObject, stableJson,
  LIMITS, missingRouteField, normalizeConfig, cleanConfig, validateConfig, parseKeywords, utf8Length, moveItem,
  prepareOptions, buildRule, addTeamRule, findMatchingTeam, teamSelectionKey, commonWorkerRoute, updateRuleTaskTypes, withWorkerRole, uniqueAlias, withConfigurationMetadata,
  commandBoardId, boardStats, filterPosts, buildGraph, recordedVerdict, nextRoundAction,
  browserStorage, normalizeWhaleTab, whaleTabStorageKey, readWhaleTab, writeWhaleTab,
  WHALE_SIDE_TAB,
  writeConversationViewPreference,
  scrollTimelineToLatest, timelineFollowsLatest, timelineOuterScroller, timelineScroller, timelineScrollTarget,
  hexRadii, buildHoneycomb, buildMentionEdges, hexAvatarLayout,
  memberLabel, memberIdentity, memberTitle, collectDisplayNames, fillDisplayNames, withWorkerRole, objectiveTailOf,
  worklineFor, worklineTitleLines, boardStats, timelineTreeFacts, runningDockState, readSessionProjection,
  pendingForMember, memberBlockInfo, currentRecovery, recoveryTicket, indexHistory, currentPass, deliveryFacts, deliveryChain, deliverySummary, handoffItems,
}`, context, { filename: 'client-pure.js' })
const pure = context.pureApi

function validConfig() {
  return {
    autoAssign: true,
    quietMs: 30000,
    rules: [{
      id: 'frontend-rule', name: 'Frontend experience', enabled: true, match: 'all',
      keywords: ['UI', '前端'],
      workers: [{
        name: 'frontend', brief: 'Implement and verify the client UI.', provider: 'gateway',
        model: 'moma/kimi-k3.1-pro', reasoningEffort: 'max', group: 'design', cwd: 'D:\\pi',
      }],
    }],
  }
}

function boardFixture() {
  return {
    id: '12345678-1234-1234-1234-123456789abc', title: 'Build swarm UI', objective: 'Build and verify the UI', phase: 'active',
    members: [
      { id: 'm1', name: 'coordinator', role: 'coordinator', state: 'working', report: 0, verdict: null },
      { id: 'm2', name: 'monitor', role: 'monitor', state: 'waiting', report: 0, verdict: null },
      { id: 'm3', name: 'frontend', role: 'worker', state: 'waiting', report: 3, verdict: 'pending', reviewer: 'verifier-frontend' },
      { id: 'm4', name: 'verifier-frontend', role: 'verifier', state: 'working', report: 0, verdict: null },
      { id: 'm5', name: 'removed', role: 'worker', state: 'killed', report: 0, verdict: null },
    ],
    posts: [
      { no: 1, at: '2026-12-08T00:00:00Z', from: 'user', to: ['coordinator'], kind: 'goal', text: 'Build the UI' },
      { no: 2, at: '2026-12-08T00:00:01Z', from: 'coordinator', to: ['frontend'], kind: 'brief', text: 'Implement Frontend' },
      { no: 3, at: '2026-12-08T00:00:02Z', from: 'frontend', to: ['coordinator'], kind: 'report', text: 'UI delivered' },
      { no: 4, at: '2026-12-08T00:00:03Z', from: 'verifier-frontend', to: ['frontend'], kind: 'review', text: 'PASS: responsive UI' },
    ],
  }
}

test('shipped client parses as JavaScript', () => {
  const result = spawnSync(process.execPath, ['--check', clientPath], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr || result.stdout)
})

test('filter CSS shares one control height and removes legacy baseline compensation', () => {
  assert.doesNotMatch(source, /padding-bottom:9px/)
  assert.match(source, /\.agy-filterbar\{--agy-control-h:40px;align-items:center\}/)
  assert.match(source, /\.agy-filterbar \.agy-search>input,\.agy-filterbar \.agy-member-filter select,\.agy-filterbar \.agy-filter-icon\{box-sizing:border-box;height:var\(--agy-control-h\);min-height:var\(--agy-control-h\)\}/)
  assert.match(source, /\.agy-filterbar \.agy-filter-count\{display:inline-flex;align-items:center;height:var\(--agy-control-h\);min-height:var\(--agy-control-h\);margin-left:auto;padding:0\}/)
})

test('graph review legend is bilingual, business-colored and leaves waiting and graph hint unchanged', () => {
  assert.ok(source.includes("'graph.legend.review': `验收关系`"))
  assert.ok(source.includes("'graph.legend.review': `Review relationship`"))
  assert.ok(source.includes('.agy-graph-legend .review{color:var(--dsw-alias-state-business-primary)}'))
  assert.ok(source.includes("h(`span`, { className: `review` }, `---→ ${t(`graph.legend.review`)}`)"))
  assert.ok(source.includes("h(`span`, { className: `waiting` }, `---→ ${t(`graph.legend.waiting`)}`)"))
  assert.ok(source.includes('.agy-legend-line.is-waiting{border-top-style:dashed}'))
  assert.ok(source.includes("'graph.hint': `连线表示通信和验收关系；选择成员节点可筛选其通信。`"))
})

test('Remote descriptors match the Host endpoints and avoid Cordis lifecycle names', () => {
  const endpoints = ['config', 'saveConfig', 'options', 'models', 'modelInfo', 'start', 'post', 'tell', 'revise', 'removeMember', 'stop', 'setMode', 'recoverMember']
  assert.equal(endpoints.includes('remove'), false, 'remove is reserved by the Cordis Service lifecycle')
  const descriptors = pure.descriptorsFor('@tigaly/dsh-whale-pod', endpoints)
  assert.deepEqual(Array.from(descriptors, item => item.method), endpoints)
  for (const [index, descriptor] of descriptors.entries()) {
    assert.equal(descriptor.id, `@tigaly/dsh-whale-pod#dsh-whale-pod/${endpoints[index]}`)
    assert.equal(descriptor.service, 'dsh-whale-pod')
    assert.equal(descriptor.namespace, 'dsh-whale-pod')
    assert.equal(descriptor.invocation.kind, 'direct')
    assert.equal(descriptor.result.mode, 'src-json')
    assert.equal(descriptor.parameters.length, 1)
    const codecFactory = descriptor.parameters[0].codec
    assert.equal(codecFactory.mode, 'strict')
    const codec = codecFactory.create()
    assert.equal(Object.keys(codec.parse(undefined)).length, 0)
    const args = { sessionId: 'session-1', text: '@lead hello' }
    assert.equal(codec.parse(args), args)
    assert.throws(() => codec.parse(null), /Expected endpoint arguments object/)
    assert.throws(() => codec.parse([]), /Expected endpoint arguments object/)
  }
})

test('RemoteResult envelopes unwrap values and preserve readable failures', () => {
  assert.deepEqual(pure.unwrapRemoteResult({ ok: true, value: { config: validConfig() } }).config.quietMs, 30000)
  assert.deepEqual(pure.unwrapRemoteResult({ ok: true, value: { ok: true } }), { ok: true })
  assert.throws(() => pure.unwrapRemoteResult({ ok: false, error: { code: 'E_BUSY', message: 'Swarm is busy' } }), error => {
    assert.equal(error.message, 'Swarm is busy')
    assert.equal(error.code, 'E_BUSY')
    assert.equal(error.remote, true)
    return true
  })
  const bare = { board: boardFixture() }
  assert.equal(pure.unwrapRemoteResult(bare), bare)
})

test('configuration normalization, cleaning and optional worker fields', () => {
  const defaults = pure.normalizeConfig(null)
  assert.equal(defaults.autoAssign, true)
  assert.equal(defaults.quietMs, 30000)
  assert.deepEqual(Array.from(defaults.rules), [])
  const input = validConfig()
  input.rules[0].name = '  Frontend experience  '
  input.rules[0].keywords = [' UI ', 'ui', '前端', '']
  input.rules[0].workers[0].reasoningEffort = '  '
  input.rules[0].workers[0].cwd = ' D:\\pi '
  const clean = pure.cleanConfig(input)
  assert.equal(clean.rules[0].name, 'Frontend experience')
  assert.deepEqual(Array.from(clean.rules[0].keywords), ['UI', '前端'])
  assert.equal('reasoningEffort' in clean.rules[0].workers[0], false)
  assert.equal(clean.rules[0].workers[0].cwd, 'D:\\pi')
  assert.equal(pure.validateConfig(validConfig()).length, 0)
})

test('model blacklist and round limits survive client cleaning and Host normalization', () => {
  const defaults = pure.normalizeConfig(null)
  assert.deepEqual(Array.from(defaults.blockedModels), [])
  assert.equal(defaults.maxWorkersPerRound, 8)
  const config = validConfig()
  config.blockedModels = [' other/moma/kimi-k3.1-pro ', '', 'moma/moma/kimi-k3.1-pro']
  config.maxWorkersPerRound = 12
  const clean = pure.cleanConfig(config)
  assert.deepEqual(Array.from(clean.blockedModels), ['other/moma/kimi-k3.1-pro', 'moma/moma/kimi-k3.1-pro'])
  assert.equal(clean.maxWorkersPerRound, 12)
  assert.equal(pure.validateConfig(clean).length, 0, 'model ids may contain additional slashes')
  assert.equal(pure.validateConfig({ ...config, blockedModels: [''] }).length, 0)
  assert.equal(pure.validateConfig({ ...config, blockedModels: [...Array(64).fill('p/m'), ' '] }).length, 0)
  assert.equal(pure.validateConfig({ ...config, blockedModels: ['', 'broken'] }).find(issue => issue.code === 'blockedModel')?.value, 2)
  const host = hostNormalizeConfig(JSON.parse(JSON.stringify(clean)))
  assert.deepEqual(host.blockedModels, clean.blockedModels)
  assert.equal(host.maxWorkersPerRound, 12)
  for (const entry of ['missing-slash', '/model', 'provider/', ' / ']) {
    const invalid = { ...config, blockedModels: [entry] }
    assert.ok(pure.validateConfig(invalid).some(issue => issue.path === 'blockedModels' && issue.code === 'blockedModel'), entry)
  }
  for (const value of [0, 33, 1.5, '', Number.MAX_SAFE_INTEGER + 1]) {
    assert.ok(pure.validateConfig({ ...config, maxWorkersPerRound: value }).some(issue => issue.path === 'maxWorkersPerRound'))
  }
  assert.ok(pure.validateConfig({ ...config, blockedModels: Array.from({ length: 65 }, (_, i) => `p${i}/m`) }).some(issue => issue.path === 'blockedModels' && issue.code === 'tooMany'))
})

test('per-session tab memory validates values without any URL or deep-link layer', () => {
  const values = new Map()
  const storage = { getItem: key => values.has(key) ? values.get(key) : null, setItem: (key, value) => values.set(key, String(value)) }
  assert.equal(pure.whaleTabStorageKey('session-A'), 'agy-swarm:tab:session-A')
  assert.equal(pure.writeWhaleTab(storage, 'session-A', 'messages'), 'messages')
  assert.equal(pure.writeWhaleTab(storage, 'session-B', 'graph'), 'graph')
  assert.equal(pure.readWhaleTab(storage, 'session-A'), 'messages')
  assert.equal(pure.readWhaleTab(storage, 'session-B'), 'graph')
  assert.equal(pure.readWhaleTab(storage, 'missing'), 'overview')
  values.set('agy-swarm:tab:session-A', 'not-a-tab')
  assert.equal(pure.readWhaleTab(storage, 'session-A'), 'overview')
  values.set('agy-swarm:tab:session-A', 'members')
  assert.equal(pure.readWhaleTab(storage, 'session-A'), 'members', 'the remembered page wins over anything else')
  const throwing = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') } }
  assert.equal(pure.readWhaleTab(throwing, 'session-A'), 'overview')
  assert.equal(pure.writeWhaleTab(throwing, 'session-A', 'members'), 'members')
  // 深链已在 0.7.12 删除：纯函数层不再导出 URL 解析，避免残留 hash 在下次启动时劫持导航。
  assert.equal(pure.whaleDeepLink, undefined)
  assert.equal(pure.parseWhaleDeepLink, undefined)
  assert.equal(pure.initialWhaleTab, undefined)
})

// 右侧栏两段式契约：kind 是 openTab 的入口，id 同时是类型身份与正文插槽 key。
test('the right-sidebar tab identity is fixed and shared by the type and its body', () => {
  assert.deepEqual({ ...pure.WHALE_SIDE_TAB }, { id: 'dsh-agy-swarm', kind: 'agy-swarm', priority: 'extension' })
  assert.equal(Object.isFrozen(pure.WHALE_SIDE_TAB), true)
})

// 回退时唯一真正有效的持久化动作：写宿主自己的 View 偏好键，且不破坏已有的草稿字段。
test('the Host conversation View preference is seeded without dropping the saved draft', () => {
  const values = new Map([['dsh.conversation.session-A', JSON.stringify({ draft: 'keep me', view: 'chat' })]])
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
  assert.equal(pure.writeConversationViewPreference(storage, 'session-A'), true)
  const saved = JSON.parse(values.get('dsh.conversation.session-A'))
  assert.equal(saved.draft, 'keep me')
  assert.equal(saved.view, 'agy-swarm')
  assert.equal(pure.writeConversationViewPreference(null, 'session-A'), false)
  assert.equal(pure.writeConversationViewPreference(storage, ''), false)
})

test('clean client payloads are accepted by the actual Host config normalizer', () => {
  for (const value of [pure.normalizeConfig(), validConfig()]) {
    const cleaned = JSON.parse(JSON.stringify(pure.cleanConfig(value)))
    if (cleaned.rules.length) assert.equal('route' in cleaned.rules[0].workers[0], false)
    const normalized = hostNormalizeConfig(cleaned)
    assert.equal(normalized.rules.length, cleaned.rules.length)
    if (cleaned.rules.length) assert.equal(normalized.rules[0].workers[0].name, cleaned.rules[0].workers[0].name)
  }
})

test('Host task and role catalogs drive generated rules, custom keywords and deterministic aliases', () => {
  const raw = { ...configurationOptions(), providers: [{ id: 'test', name: 'Test provider' }] }
  const options = pure.prepareOptions(raw, 'zh')
  assert.equal(options.taskTypes.length, 8)
  assert.equal(options.roles.find(role => role.id === 'frontend').label, '前端工程师')
  assert.equal(pure.prepareOptions(raw, 'en').teamTemplates.find(template => template.id === 'fullstack').label, 'Full-stack team')
  const template = options.teamTemplates.find(item => item.id === 'fullstack')
  const route = { provider: 'test', model: 'fast', reasoningEffort: 'max' }
  const rule = pure.buildRule(['frontend', 'backend'], template, options, route)
  assert.deepEqual(Array.from(rule.taskTypes), ['frontend', 'backend'])
  assert.deepEqual(Array.from(rule.workers.map(worker => worker.name)), ['frontend', 'backend', 'tester', 'reviewer'])
  assert.ok(rule.keywords.includes('前端') && rule.keywords.includes('API'))
  assert.ok(rule.name.includes('前端') && rule.name.includes('后端') && rule.name.includes('前后端协同'))
  assert.ok(rule.workers.every(worker => worker.provider === 'test' && worker.model === 'fast' && worker.reasoningEffort === 'max'))
  assert.ok(rule.workers.every(worker => worker.brief && worker.role))
  const config = { autoAssign: true, quietMs: 30000, rules: [rule] }
  const repeated = pure.addTeamRule(config, ['backend', 'frontend'], template, options, { provider: 'test', model: 'another', reasoningEffort: '' })
  assert.equal(repeated.added, false)
  assert.equal(repeated.config, config)
  assert.equal(repeated.rule, rule)
  assert.equal(repeated.config.rules.length, 1, 'double click must not append another team')
  const doubleClick = pure.addTeamRule(repeated.config, ['frontend', 'backend'], template, options, route)
  assert.equal(doubleClick.added, false)
  assert.equal(doubleClick.config.rules.length, 1)
  const otherTemplate = options.teamTemplates.find(item => item.id === 'docs-research')
  const changed = pure.addTeamRule(config, ['frontend', 'backend'], otherTemplate, options, route)
  assert.equal(changed.added, true)
  assert.equal(changed.config.rules.length, 2, 'a different task/template selection may add a team')
  const changedTasks = pure.updateRuleTaskTypes({ ...rule, keywords: [...rule.keywords, 'my-custom-keyword'] }, ['testing'], options.taskTypes)
  assert.deepEqual(Array.from(changedTasks.taskTypes), ['testing'])
  assert.ok(changedTasks.keywords.includes('测试') && changedTasks.keywords.includes('my-custom-keyword'))
  assert.equal(changedTasks.keywords.includes('前端'), false)
  const duplicateRole = options.roles.find(role => role.id === 'reviewer')
  const added = pure.withWorkerRole(rule.workers[0], duplicateRole, [...rule.workers.map(worker => worker.name), `reviewer-2`], true)
  assert.equal(added.name, 'reviewer-3')
  assert.equal(added.role, 'reviewer')
  const custom = pure.withWorkerRole({ ...rule.workers[0], name: 'custom-agent', brief: 'My custom assignment' }, duplicateRole, ['custom-agent'])
  assert.equal(custom.name, 'custom-agent')
  assert.equal(custom.brief, 'My custom assignment')
  const empty = pure.withWorkerRole({ ...rule.workers[0], name: '', brief: '' }, duplicateRole, [])
  assert.equal(empty.name, 'reviewer')
  assert.equal(empty.brief, duplicateRole.brief)
  const mixedRoute = pure.commonWorkerRoute([rule.workers[0], { ...rule.workers[0], model: 'other' }])
  assert.equal(mixedRoute.mixed, true)
  assert.deepEqual(Object.values(mixedRoute.route), ['', '', ''])
  const sharedRoute = pure.commonWorkerRoute([rule.workers[0], rule.workers[1]])
  assert.equal(sharedRoute.mixed, false)
  assert.deepEqual(Object.values(sharedRoute.route), ['test', 'fast', 'max'])
  assert.equal(pure.uniqueAlias('!!!', []), 'worker')
  assert.throws(() => pure.prepareOptions({ taskTypes: [], roles: [], teamTemplates: [{ id: 'bad', roles: ['missing'] }] }), /validation\.malformed/)
})

test('legacy configuration metadata is inferred for display while clean saves preserve explicit choices', () => {
  const raw = { ...configurationOptions(), providers: [{ id: 'test', name: 'Test provider' }] }
  const options = pure.prepareOptions(raw, 'zh')
  const config = validConfig()
  delete config.rules[0].taskTypes
  delete config.rules[0].workers[0].role
  config.rules[0].keywords = ['UI', 'my-custom-keyword']
  const restored = pure.withConfigurationMetadata(config, options)
  assert.deepEqual(Array.from(restored.rules[0].taskTypes), ['frontend'])
  assert.equal(restored.rules[0].workers[0].role, 'frontend')
  assert.deepEqual(Array.from(restored.rules[0].keywords), ['UI', 'my-custom-keyword'])
  restored.rules[0].taskTypes = ['backend']
  restored.rules[0].workers[0].role = 'custom-role'
  const explicit = pure.withConfigurationMetadata(restored, options)
  assert.deepEqual(Array.from(explicit.rules[0].taskTypes), ['backend'])
  assert.equal(explicit.rules[0].workers[0].role, 'custom-role')
  const cleaned = pure.cleanConfig(explicit)
  const host = hostNormalizeConfig(JSON.parse(JSON.stringify(cleaned)))
  assert.deepEqual(host.rules[0].taskTypes, ['backend'])
  assert.equal(host.rules[0].workers[0].role, 'custom-role')
  assert.deepEqual(host.rules[0].keywords, ['UI', 'my-custom-keyword'])
})


test('configuration validation catches Host constraints with field paths', () => {
  for (const quietMs of [-1, 1.5, 3600001, Number.MAX_SAFE_INTEGER + 1, '']) {
    const config = validConfig(); config.quietMs = quietMs
    assert.ok(pure.validateConfig(config).some(issue => issue.path === 'quietMs' && issue.code === 'quietMs'))
  }
  for (const alias of ['Frontend', 'lead', 'verifier-test', 'bad_name', 'a'.repeat(33)]) {
    const config = validConfig(); config.rules[0].workers[0].name = alias
    assert.ok(pure.validateConfig(config).some(issue => issue.path === 'rules.0.workers.0.name' && issue.code === 'alias'), alias)
  }
  const duplicate = validConfig()
  duplicate.rules.push({ ...validConfig().rules[0], id: 'second', name: 'frontend experience' })
  const issues = pure.validateConfig(duplicate)
  assert.ok(issues.some(issue => issue.code === 'duplicateRule'))
  assert.ok(issues.some(issue => issue.code === 'duplicateWorkerGlobal'))
  const duplicateId = validConfig()
  duplicateId.rules.push({ ...validConfig().rules[0], name: 'Another rule', workers: [{ ...validConfig().rules[0].workers[0], name: 'another' }] })
  assert.ok(pure.validateConfig(duplicateId).some(issue => issue.code === 'duplicateRuleId' && issue.path === 'rules.1.id'))
  const collision = validConfig()
  collision.rules[0].workers[0].group = 'frontend'
  assert.ok(pure.validateConfig(collision).some(issue => issue.code === 'groupCollision'))
  const missing = validConfig(); missing.rules[0].keywords = []
  assert.ok(pure.validateConfig(missing).some(issue => issue.code === 'keywords'))
})

test('configuration validation enforces Host length, count and UTF-8 byte limits', () => {
  assert.equal(pure.utf8Length('a中🙂'), 8)
  const longFields = [
    ['rules.0.id', 64], ['rules.0.name', 80],
    ['rules.0.workers.0.brief', 10000], ['rules.0.workers.0.provider', 128],
    ['rules.0.workers.0.model', 256], ['rules.0.workers.0.reasoningEffort', 64],
    ['rules.0.workers.0.cwd', 1024], ['rules.0.workers.0.displayName', 24],
  ]
  for (const [path, limit] of longFields) {
    const config = validConfig()
    const parts = path.split('.')
    let target = config
    while (parts.length > 1) target = target[parts.shift()]
    target[parts[0]] = 'x'.repeat(limit + 1)
    assert.ok(pure.validateConfig(config).some(issue => issue.path === path && issue.code === 'tooLong' && issue.value === limit), path)
  }
  const longKeyword = validConfig(); longKeyword.rules[0].keywords = ['x'.repeat(121)]
  assert.ok(pure.validateConfig(longKeyword).some(issue => issue.path === 'rules.0.keywords.0' && issue.code === 'tooLong'))
  const keywords = validConfig(); keywords.rules[0].keywords = Array.from({ length: 33 }, (_, i) => `k${i}`)
  assert.ok(pure.validateConfig(keywords).some(issue => issue.path === 'rules.0.keywords' && issue.code === 'tooMany'))
  const makeRule = index => ({
    id: `rule-${index}`, name: `Rule ${index}`, enabled: true, match: 'any', keywords: [`key-${index}`],
    workers: [{ name: `worker-${index}`, brief: 'Work', provider: 'p', model: 'm' }],
  })
  const rules = validConfig(); rules.rules = Array.from({ length: 51 }, (_, i) => makeRule(i))
  assert.ok(pure.validateConfig(rules).some(issue => issue.path === 'rules' && issue.code === 'tooMany' && issue.value === 50))
  const workers = validConfig()
  workers.rules[0].workers = Array.from({ length: 33 }, (_, i) => ({ name: `worker-${i}`, brief: 'Work', provider: 'p', model: 'm' }))
  assert.ok(pure.validateConfig(workers).some(issue => issue.path === 'rules.0.workers' && issue.code === 'tooMany' && issue.value === 32))
  const total = validConfig()
  total.rules = Array.from({ length: 5 }, (_, rule) => ({
    ...makeRule(rule), workers: Array.from({ length: 32 }, (_, worker) => ({ name: `w-${rule}-${worker}`, brief: 'Work', provider: 'p', model: 'm' })),
  }))
  assert.ok(pure.validateConfig(total).some(issue => issue.code === 'tooManyWorkers' && issue.value === 128))
  const bytes = validConfig()
  bytes.rules[0].workers = Array.from({ length: 28 }, (_, i) => ({ name: `worker-${i}`, brief: '中'.repeat(9500), provider: 'p', model: 'm' }))
  assert.ok(pure.validateConfig(bytes).some(issue => issue.path === 'config' && issue.code === 'tooManyBytes' && issue.value === 262144))
})

test('keyword parsing supports Chinese punctuation, case folding and stable dedupe', () => {
  assert.deepEqual(Array.from(pure.parseKeywords(' Frontend, ui，前端\nUI;client,,CLIENT ')), ['Frontend', 'ui', '前端', 'UI;client', 'CLIENT'])
  assert.deepEqual(Array.from(pure.parseKeywords('A， a, b\r\nc')), ['A', 'b', 'c'])
})

test('rule reorder and command board id helpers are immutable and scoped', () => {
  const original = ['a', 'b', 'c']
  assert.deepEqual(Array.from(pure.moveItem(original, 0, 2)), ['b', 'c', 'a'])
  assert.deepEqual(original, ['a', 'b', 'c'])
  const copy = pure.moveItem(original, -1, 2)
  assert.notEqual(copy, original)
  assert.deepEqual(Array.from(copy), original)
  assert.equal(pure.commandBoardId('/swarm board 12345678-abcd @frontend\nreport'), null)
  assert.equal(pure.commandBoardId('  /swarm board nope'), null)
  assert.equal(pure.commandBoardId('/swarm implement this'), null)
  assert.equal(pure.commandBoardId('Swarm [12345678-abcd]\nold output'), '12345678-abcd')
  assert.equal(pure.commandBoardId('Whale Pod [12345678-abcd]\r\nfiltered output'), '12345678-abcd')
  assert.equal(pure.commandBoardId('Improve UI [active] · 2 posts\n@coordinator'), null)
})

test('board statistics and timeline filtering use live board data', () => {
  const board = boardFixture()
  assert.deepEqual({ ...pure.boardStats(board) }, { members: 4, workers: 1, working: 2, pending: 1, passed: 0, posts: 4 })
  assert.deepEqual(Array.from(pure.filterPosts(board, 'frontend'), post => post.no), [2, 3, 4])
  assert.deepEqual(Array.from(pure.filterPosts(board, '#3'), post => post.no), [3])
  assert.deepEqual(Array.from(pure.filterPosts(board, 'RESPONSIVE'), post => post.no), [4])
  assert.deepEqual(Array.from(pure.filterPosts(board, '', 'coordinator'), post => post.no), [1, 2, 3])
  assert.deepEqual(Array.from(pure.filterPosts(board, 'not-present'), post => post.no), [])
})

test('relationship graph contains real member nodes and aggregated directed edges', () => {
  const graph = pure.buildGraph(boardFixture())
  assert.equal(graph.nodes.length, 5)
  assert.equal(graph.nodes.filter(node => node.id === 'coordinator').length, 1)
  const review = graph.edges.find(edge => edge.from === 'frontend' && edge.to === 'verifier-frontend')
  assert.ok(review)
  assert.equal(review.kind, 'review')
  assert.ok(graph.edges.every(edge => edge.source && edge.target))
  assert.ok(graph.edges.some(edge => edge.from === 'verifier-frontend' && edge.to === 'frontend'))
  const empty = pure.buildGraph(null)
  assert.equal(empty.width, 960)
  assert.equal(empty.height, 420)
  assert.deepEqual(Array.from(empty.nodes), [])
  assert.deepEqual(Array.from(empty.edges), [])
})

// 全屏关系图按视口重建网格：viewBox 与传入盒子一致，节点（含标题区）不越界。
test('fullscreen honeycomb rebuilds its grid from the viewport box', () => {
  const model = pure.buildHoneycomb(boardFixture(), 4, { box: { width: 1600, height: 900 } })
  assert.equal(model.width, 1600)
  assert.equal(model.height, 900)
  assert.equal(model.filled, true)
  const nodes = [model.coordinator, ...model.tasks]
  assert.ok(nodes.length >= 2)
  for (const node of nodes) {
    assert.ok(node.x - node.rx >= 0 && node.x + node.rx <= model.width, `node ${node.id} overflows horizontally: ${node.x}±${node.rx}`)
    assert.ok(node.y - node.ry >= 0 && node.y + node.ry + node.labelHeight <= model.height, `node ${node.id} overflows vertically: ${node.y}±${node.ry}+${node.labelHeight}`)
    assert.equal(model.edges.find(edge => edge.id === node.id)?.path.includes('Q') || node.kind === 'coordinator', true)
  }
  const compact = pure.buildHoneycomb(boardFixture(), 4, { compact: true })
  assert.equal(compact.filled, false)
  assert.equal(compact.width, 360)
  const standard = pure.buildHoneycomb(boardFixture(), 4, {})
  assert.equal(standard.filled, false)
  assert.equal(standard.width, 1000)
})

// 关系图节点自 0.5.2 起是圆形（历史：此前用正六边形，用户认为它仍会「出格」；圆形只有一条判定）。
// 三种视图（标准 / 紧凑 / 全屏网格）的 rx 必须等于 ry，也就是外接盒是正方形。
test('all graph views use circular nodes', () => {
  const isCircle = (node) => Math.abs(node.rx - node.ry) < 1e-9
  const standard = pure.buildHoneycomb(boardFixture(), 4, {})
  const compact = pure.buildHoneycomb(boardFixture(), 4, { compact: true })
  const fullscreen = pure.buildHoneycomb(boardFixture(), 4, { box: { width: 1600, height: 900 } })
  for (const [name, model] of [['standard', standard], ['compact', compact], ['fullscreen', fullscreen]]) {
    for (const node of [model.coordinator, ...model.tasks]) {
      assert.ok(isCircle(node), `${name} node ${node.id} is not circular: rx=${node.rx} ry=${node.ry}`);
    }
  }
  // 半径入口必须返回同一个值给 rx 与 ry。
  assert.deepEqual(Object.keys(pure.hexRadii(93)).sort(), ['rx', 'ry'])
  assert.equal(pure.hexRadii(93).rx, 93)
  assert.equal(pure.hexRadii(93).ry, 93)
})

test('live verifiers get deterministic separate nodes, deduplicated review edges and mention routes', () => {
  const board = boardFixture()
  board.members.push(
    { id: 'v2', name: 'verifier-docs', displayName: '文档验收', role: 'verifier', state: 'waiting', brief: 'Verify docs', report: 0, verdict: null },
    { id: 'v3', name: 'verifier-gone', role: 'verifier', state: 'killed', brief: 'Retired', report: 0, verdict: null },
  )
  board.posts.push(
    { no: 5, at: '2026-12-08T00:00:04Z', from: 'coordinator', to: ['verifier-docs'], kind: 'brief', text: 'Verify docs' },
    { no: 6, at: '2026-12-08T00:00:05Z', from: 'verifier-docs', to: ['coordinator'], kind: 'review', text: 'Docs checked' },
    { no: 7, at: '2026-12-08T00:00:06Z', from: 'verifier-gone', to: ['frontend'], kind: 'review', text: 'Retired reviewers do not route' },
  )
  const layouts = [
    ['standard', {}],
    ['compact', { compact: true }],
    ['fullscreen', { box: { width: 1100, height: 720 } }],
  ]
  for (const [name, options] of layouts) {
    const model = pure.buildHoneycomb(board, board.posts.length, options)
    const nodes = [model.coordinator, ...model.tasks]
    const verifierNodes = model.tasks.filter(node => node.kind === 'verifier')
    assert.deepEqual(Array.from(verifierNodes, node => node.id), ['verifier-frontend', 'verifier-docs'], `${name}: every live verifier and no killed verifier`)
    assert.ok(verifierNodes.every(node => node.members.length === 1 && node.members[0].role === 'verifier'))
    for (const verifier of verifierNodes) {
      const structural = model.edges.filter(edge => edge.source === 'coordinator' && edge.target === verifier.id)
      assert.equal(structural.length, 1, `${name}: exactly one coordinator review edge for ${verifier.id}`)
      assert.equal(structural[0].kind, 'review')
    }
    const workerReview = model.edges.filter(edge => edge.source === 'frontend' && edge.target === 'verifier-frontend')
    assert.equal(workerReview.length, 1, `${name}: the reviewed worker connects to its own verifier once`)
    assert.equal(workerReview[0].kind, 'review')
    assert.equal(model.edges.some(edge => edge.source === 'frontend' && edge.target === 'verifier-docs'), false)
    for (const node of nodes) {
      assert.ok(node.x - node.rx >= 0 && node.x + node.rx <= model.width, `${name}: ${node.id} horizontal bounds`)
      assert.ok(node.y - node.ry >= 0 && node.y + node.ry + node.labelHeight <= model.height, `${name}: ${node.id} circle and label fit the canvas`)
    }
    for (let a = 0; a < nodes.length; a += 1) for (let b = a + 1; b < nodes.length; b += 1) {
      const first = nodes[a], second = nodes[b]
      const distance = Math.hypot(first.x - second.x, first.y - second.y)
      assert.ok(distance >= first.rx + second.rx - 1e-9, `${name}: circles ${first.id} and ${second.id} intersect (${distance} < ${first.rx + second.rx})`)
    }
    const positions = Array.from(nodes, node => [node.id, node.x, node.y, node.rx, node.ry])
    const rebuilt = pure.buildHoneycomb(board, board.posts.length, options)
    assert.deepEqual(Array.from([rebuilt.coordinator, ...rebuilt.tasks], node => [node.id, node.x, node.y, node.rx, node.ry]), positions, `${name}: layout is deterministic`)
  }
  const model = pure.buildHoneycomb(board, board.posts.length, {})
  const mentions = pure.buildMentionEdges(board, model, board.posts.length)
  assert.ok(mentions.some(edge => edge.id === 'verifier-frontend\0frontend'), 'a verifier can be the mention source')
  assert.ok(mentions.some(edge => edge.id === 'coordinator\0verifier-docs'), 'a verifier can be the mention target')
  assert.ok(mentions.some(edge => edge.id === 'verifier-docs\0coordinator'), 'the second verifier also sends from its own node')
  assert.ok(mentions.every(edge => !edge.id.startsWith('verifier-gone\0')), 'killed verifiers never enter the mention map')
})

test('mention edges keep the first absolute post number and full post order during replay', () => {
  const board = boardFixture()
  board.posts.push(
    { no: 5, at: '2026-12-08T00:00:04Z', from: 'coordinator', to: ['frontend'], kind: 'post', text: 'One more question' },
    { no: 6, at: '2026-12-08T00:00:05Z', from: 'frontend', to: ['monitor'], kind: 'post', text: 'Status update' },
    { no: 7, at: '2026-12-08T00:00:06Z', from: 'coordinator', to: ['frontend', 'monitor'], kind: 'post', text: 'Shared next step' },
    { no: 8, at: '2026-12-08T00:00:07Z', from: 'user', to: ['frontend'], kind: 'post', text: 'No member source node' },
  )
  const model = pure.buildHoneycomb(board, board.posts.length, {})
  const mentions = pure.buildMentionEdges(board, model, board.posts.length)
  const coordinatorToFrontend = mentions.find(edge => edge.source === 'coordinator' && edge.target === 'frontend')
  assert.deepEqual(Array.from(coordinatorToFrontend.postNos), [2, 5, 7])
  assert.equal(coordinatorToFrontend.postBadge.no, 2, 'the badge is absolute post #2, not a renumbered step #1')
  assert.equal(coordinatorToFrontend.postBadge.count, 3)
  assert.deepEqual(Array.from(mentions.find(edge => edge.source === 'coordinator' && edge.target === 'monitor').postNos), [7])
  const replay = pure.buildMentionEdges(board, model, 5)
  assert.deepEqual(Array.from(replay.find(edge => edge.source === 'coordinator' && edge.target === 'frontend').postNos), [2, 5])
  assert.equal(replay.some(edge => edge.source === 'frontend' && edge.target === 'monitor'), false, 'future interactions do not leak into replay')
  assert.deepEqual(Array.from(pure.buildMentionEdges(board, model, 1)), [], 'the user goal has no member source node')
  const invalid = pure.buildMentionEdges({ ...board, posts: [{ ...board.posts[1], no: 0 }] }, model, 1)[0]
  assert.equal(invalid.postBadge, null, 'invalid or deleted post numbers never fabricate a badge')
})

test('collaboration edges use their actual brief, review and monitor posts', () => {
  const board = boardFixture()
  board.posts[3].text = '@frontend #3 [pass] responsive UI'
  board.members.push(
    { id: 'm6', name: 'empty', role: 'worker', state: 'waiting', report: 0, verdict: null, reviewer: 'verifier-frontend' },
    { id: 'm7', name: 'manual-verifier', role: 'verifier', state: 'waiting', brief: '', report: 0, verdict: null },
  )
  board.posts.push(
    { no: 5, at: '2026-12-08T00:00:04Z', from: 'coordinator', to: ['verifier-frontend'], kind: 'brief', text: 'Verify frontend delivery' },
    { no: 6, at: '2026-12-08T00:00:05Z', from: 'monitor', to: ['coordinator'], kind: 'monitor', text: 'Quiet members' },
    { no: 7, at: '2026-12-08T00:00:06Z', from: 'coordinator', to: ['frontend'], kind: 'post', text: 'Revised assignment. Submit a new report.\nTighten keyboard checks.' },
  )
  const model = pure.buildHoneycomb(board, board.posts.length, {})
  const workline = model.edges.find(edge => edge.source === 'coordinator' && edge.target === 'frontend')
  assert.equal(workline.postBadge.no, 2)
  assert.deepEqual(Array.from(workline.postNos), [2, 7], 'the first brief is shown and revisions remain in the full title order')
  assert.equal(model.edges.find(edge => edge.id === 'review:frontend->verifier-frontend').postBadge.no, 4)
  const coordinatorToVerifier = model.edges.find(edge => edge.source === 'coordinator' && edge.target === 'verifier-frontend')
  assert.equal(coordinatorToVerifier.postBadge.no, 5, 'coordinator → verifier uses the verifier brief')
  assert.notEqual(coordinatorToVerifier.postBadge.no, 4, 'the verifier → worker review never backs the opposite structural direction')
  assert.deepEqual(Array.from(coordinatorToVerifier.postNos), [5])
  assert.equal(model.edges.find(edge => edge.source === 'coordinator' && edge.target === 'manual-verifier').postBadge, null,
    'a manually added verifier without a brief never falls back to a review post')
  assert.equal(model.edges.find(edge => edge.target === 'monitor').postBadge.no, 6)
  assert.equal(model.edges.find(edge => edge.source === 'coordinator' && edge.target === 'empty').postBadge, null, 'a structural edge without a fact post has no badge')
  const replay = pure.buildHoneycomb(board, 2, {})
  assert.equal(replay.edges.find(edge => edge.source === 'coordinator' && edge.target === 'frontend').postBadge.no, 2)
  assert.equal(replay.edges.find(edge => edge.target === 'monitor').postBadge, null, 'future monitor posts stay outside the replay window')
  assert.equal(replay.edges.some(edge => edge.kind === 'review'), false, 'future reviewers and reviews stay outside the replay window')
})

test('every post badge is the exact curve midpoint and reverse mention badges are separated', () => {
  const board = boardFixture()
  const model = pure.buildHoneycomb(board, board.posts.length, {})
  const midpoint = curve => curve.type === 'cubic' ? {
    x: (curve.x1 + 3 * curve.c1x + 3 * curve.c2x + curve.x2) / 8,
    y: (curve.y1 + 3 * curve.c1y + 3 * curve.c2y + curve.y2) / 8,
  } : {
    x: (curve.x1 + 2 * curve.cx + curve.x2) / 4,
    y: (curve.y1 + 2 * curve.cy + curve.y2) / 4,
  }
  const badged = [...model.edges, ...model.mentionEdges].filter(edge => edge.postBadge)
  assert.ok(badged.length > 0)
  const boxOf = edge => {
    const width = Math.max(34, 16 + String(`#${edge.postBadge.no}`).length * 8)
    return { left: edge.postBadge.x - width / 2, right: edge.postBadge.x + width / 2,
      top: edge.postBadge.y - 13, bottom: edge.postBadge.y + 13 }
  }
  // 徽标要么落在自己的曲线上，要么通过引导线锚在曲线上（密集图才允许离开曲线）。
  const curvePointAt = (curve, t) => curve.type === 'cubic' ? {
    x: (1 - t) ** 3 * curve.x1 + 3 * (1 - t) ** 2 * t * curve.c1x + 3 * (1 - t) * t ** 2 * curve.c2x + t ** 3 * curve.x2,
    y: (1 - t) ** 3 * curve.y1 + 3 * (1 - t) ** 2 * t * curve.c1y + 3 * (1 - t) * t ** 2 * curve.c2y + t ** 3 * curve.y2,
  } : {
    x: (1 - t) ** 2 * curve.x1 + 2 * (1 - t) * t * curve.cx + t ** 2 * curve.x2,
    y: (1 - t) ** 2 * curve.y1 + 2 * (1 - t) * t * curve.cy + t ** 2 * curve.y2,
  }
  const distanceToCurve = (curve, x, y) => {
    let best = Infinity
    for (let step = 0; step <= 400; step += 1) {
      const point = curvePointAt(curve, step / 400)
      best = Math.min(best, Math.hypot(point.x - x, point.y - y))
    }
    return best
  }
  for (const edge of badged) {
    if (edge.postBadge.leader) {
      assert.ok(Math.abs(edge.postBadge.leader.x2 - edge.postBadge.x) < 1e-9
        && Math.abs(edge.postBadge.leader.y2 - edge.postBadge.y) < 1e-9, `${edge.id} leader must end at the badge`)
      assert.ok(distanceToCurve(edge.curve, edge.postBadge.leader.x1, edge.postBadge.leader.y1) < 12,
        `${edge.id} leader anchor is not on its curve`)
    } else {
      assert.ok(distanceToCurve(edge.curve, edge.postBadge.x, edge.postBadge.y) < 12,
        `${edge.id} badge is neither on its curve nor anchored by a leader`)
    }
    const width = Math.max(34, 16 + String(`#${edge.postBadge.no}`).length * 8)
    const box = { left: edge.postBadge.x - width / 2, right: edge.postBadge.x + width / 2,
      top: edge.postBadge.y - 13, bottom: edge.postBadge.y + 13 }
    for (const node of [model.coordinator, ...model.tasks]) {
      const intersects = box.left < node.x + node.rx && box.right > node.x - node.rx
        && box.top < node.y + node.ry + node.labelHeight && box.bottom > node.y - node.ry
      assert.equal(intersects, false, `${edge.id} badge avoids conservative circle/label bounds for ${node.id}`)
    }
  }
  // 徽标之间也必须互不相交：旧版本只验「徽标 vs 节点」，于是反向边在全屏下叠成 34x6px。
  // 两种模式不会同屏，所以按模式分别折叠检查（协作图与提及图各自一套障碍集）。
  for (const side of [model.edges, model.mentionEdges]) {
    const shown = side.filter(edge => edge.postBadge)
    for (let first = 0; first < shown.length; first += 1) for (let second = first + 1; second < shown.length; second += 1) {
      const a = boxOf(shown[first]); const b = boxOf(shown[second])
      const overlap = Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0
        && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0
      assert.equal(overlap, false, `${shown[first].id} and ${shown[second].id} badges overlap`)
    }
  }
  const forward = model.mentionEdges.find(edge => edge.source === 'coordinator' && edge.target === 'frontend')
  const reverse = model.mentionEdges.find(edge => edge.source === 'frontend' && edge.target === 'coordinator')
  assert.ok(Math.hypot(forward.postBadge.x - reverse.postBadge.x, forward.postBadge.y - reverse.postBadge.y) >= 26,
    'reverse arcs place their midpoint badges on opposite sides')
})

// 3 人群（coordinator + alpha + beta）在 1100x850 全屏下是 #25 的真实反例：
// 未修复版本的 #4/#5 徽标重叠 34x6px。这里用纯函数复刻同一几何，确保拆掉修复就会红。
test('three-member fullscreen mentions keep reverse badges apart', () => {
  const stamp = hour => `2026-12-08T00:00:0${hour}Z`
  const board = {
    id: 'reverse-three', title: 'Reverse three', objective: 'Two workers talk both ways', phase: 'active',
    members: [
      { id: 'c1', name: 'coordinator', role: 'coordinator', state: 'working', brief: 'Lead', started: true, cursor: 1, report: 0, verdict: 'pending' },
      { id: 'a1', name: 'alpha', role: 'worker', state: 'waiting', brief: 'Alpha task', started: true, cursor: 0, report: 0, verdict: 'pending', reviewer: '' },
      { id: 'b1', name: 'beta', role: 'worker', state: 'waiting', brief: 'Beta task', started: true, cursor: 0, report: 0, verdict: 'pending', reviewer: '' },
    ],
    posts: [
      { no: 1, at: stamp(1), from: 'user', to: ['coordinator'], kind: 'goal', text: 'Goal' },
      { no: 2, at: stamp(2), from: 'coordinator', to: ['alpha'], kind: 'brief', text: 'Alpha brief' },
      { no: 3, at: stamp(3), from: 'coordinator', to: ['beta'], kind: 'brief', text: 'Beta brief' },
      { no: 4, at: stamp(4), from: 'alpha', to: ['beta'], kind: 'post', text: 'Alpha to beta' },
      { no: 5, at: stamp(5), from: 'beta', to: ['alpha'], kind: 'post', text: 'Beta to alpha' },
    ],
  }
  const model = pure.buildHoneycomb(board, board.posts.length, { box: { width: 1100, height: 850 } })
  const badged = model.mentionEdges.filter(edge => edge.postBadge)
  assert.deepEqual(Array.from(badged, edge => edge.postBadge.no).sort((a, b) => a - b), [2, 3, 4, 5])
  const boxOf = edge => {
    const width = Math.max(34, 16 + String(`#${edge.postBadge.no}`).length * 8)
    return { left: edge.postBadge.x - width / 2, right: edge.postBadge.x + width / 2,
      top: edge.postBadge.y - 13, bottom: edge.postBadge.y + 13 }
  }
  for (let first = 0; first < badged.length; first += 1) for (let second = first + 1; second < badged.length; second += 1) {
    const a = boxOf(badged[first]); const b = boxOf(badged[second])
    const overlap = Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0
      && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0
    assert.equal(overlap, false, `#${badged[first].postBadge.no} and #${badged[second].postBadge.no} badges overlap in fullscreen`)
  }
})

// 密集图守卫：8 名成员、几十条互发消息，全屏 1100x850。上一版在无零碰撞候选时
// 退回「最小重叠面积」，于是 72 条边里仍有 9 对徽标相撞（@reviewer-2 实测）。
// 这里要求：要么零碰撞，要么该边不显示徽标——绝不接受重叠。
test('dense fullscreen mentions never show overlapping badges', () => {
  const members = [{ id: 'c1', name: 'coordinator', role: 'coordinator', state: 'working', brief: 'Lead',
    started: true, cursor: 1, report: 0, verdict: 'pending' }]
  const names = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta']
  names.forEach((name, index) => members.push({ id: `w${index}`, name, role: 'worker', state: 'waiting',
    brief: `${name} task`, started: true, cursor: 0, report: 0, verdict: 'pending', reviewer: '' }))
  const posts = [{ no: 1, at: '2026-12-08T00:00:00Z', from: 'user', to: ['coordinator'], kind: 'goal', text: 'Goal' }]
  let no = 1
  for (const name of names) {
    no += 1
    posts.push({ no, at: `2026-12-08T00:0${no % 10}:00Z`, from: 'coordinator', to: [name], kind: 'brief', text: `${name} brief` })
  }
  const speakers = ['coordinator', ...names]
  // 每个有序对都发一条，保证徽标密度接近真实大团队（8 人 → 56 条有向边）。
  for (const from of speakers) for (const to of speakers) {
    if (from === to) continue
    no += 1
    posts.push({ no, at: `2026-12-08T00:1${no % 10}:00Z`, from, to: [to], kind: 'post', text: `Message ${no}` })
  }
  const board = { id: 'dense', title: 'Dense', objective: 'Dense mentions', phase: 'active', members, posts }
  const model = pure.buildHoneycomb(board, board.posts.length, { box: { width: 1100, height: 850 } })
  const edges = model.mentionEdges
  assert.ok(edges.length >= 40, `expected a dense graph, got ${edges.length} edges`)
  const badged = edges.filter(edge => edge.postBadge)
  assert.ok(badged.length >= 20, `expected many badges, got ${badged.length}`)
  assert.ok(badged.length >= edges.length * 0.75,
    `only ${badged.length}/${edges.length} badges stayed visible in dense fullscreen`)
  const boxOf = edge => {
    const width = Math.max(34, 16 + String(`#${edge.postBadge.no}`).length * 8)
    return { left: edge.postBadge.x - width / 2, right: edge.postBadge.x + width / 2,
      top: edge.postBadge.y - 13, bottom: edge.postBadge.y + 13 }
  }
  const overlaps = []
  for (let first = 0; first < badged.length; first += 1) for (let second = first + 1; second < badged.length; second += 1) {
    const a = boxOf(badged[first]); const b = boxOf(badged[second])
    if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0) {
      overlaps.push([`#${badged[first].postBadge.no}`, `#${badged[second].postBadge.no}`])
    }
  }
  assert.deepEqual(overlaps, [], 'dense badges must never overlap')
  for (const edge of badged) {
    const box = boxOf(edge)
    assert.ok(box.left >= 0 && box.right <= model.width && box.top >= 0 && box.bottom <= model.height,
      `#${edge.postBadge.no} badge left the canvas`)
  }
})

test('post badges stay bounded and collision-free from one worker to the staffing limit', () => {
  for (const count of [1, 2, 4, 8, 16, 32]) {
    const workers = Array.from({ length: count }, (_, index) => ({
      id: `w${index}`, name: `worker-${index + 1}`, role: 'worker', state: 'waiting', brief: `Task ${index + 1}`,
      report: 0, verdict: null, reviewer: '',
    }))
    const board = {
      id: 'badge-stress', title: 'Badge stress', objective: 'Badge stress', phase: 'active',
      members: [
        { id: 'c', name: 'coordinator', role: 'coordinator', state: 'working', brief: '', report: 0, verdict: null },
        { id: 'm', name: 'monitor', role: 'monitor', state: 'waiting', brief: '', report: 0, verdict: null }, ...workers,
      ],
      posts: [
        { no: 1, at: '2026-12-08T00:00:00Z', from: 'user', to: ['coordinator'], kind: 'goal', text: 'Goal' },
        ...workers.map((member, index) => ({ no: index + 2, at: '2026-12-08T00:00:01Z', from: 'coordinator', to: [member.name], kind: 'brief', text: member.brief })),
        { no: count + 2, at: '2026-12-08T00:00:02Z', from: 'monitor', to: ['coordinator'], kind: 'monitor', text: 'Quiet' },
      ],
    }
    for (const [name, options] of [['standard', {}], ['compact', { compact: true }], ['fullscreen', { box: { width: 800, height: 520 } }]]) {
      const model = pure.buildHoneycomb(board, board.posts.length, options)
      const nodes = [model.coordinator, ...model.tasks]
      for (const edge of [...model.edges, ...model.mentionEdges].filter(item => item.postBadge)) {
        const width = Math.max(34, 16 + String(`#${edge.postBadge.no}`).length * 8)
        const box = { left: edge.postBadge.x - width / 2, right: edge.postBadge.x + width / 2,
          top: edge.postBadge.y - 13, bottom: edge.postBadge.y + 13 }
        assert.ok(box.left >= 0 && box.right <= model.width && box.top >= 0 && box.bottom <= model.height,
          `${count}/${name}: ${edge.id} badge is outside the canvas`)
        for (const node of nodes) {
          const intersects = box.left < node.x + node.rx && box.right > node.x - node.rx
            && box.top < node.y + node.ry + node.labelHeight && box.bottom > node.y - node.ry
          assert.equal(intersects, false, `${count}/${name}: ${edge.id} badge collides with ${node.id}`)
        }
      }
    }
  }
})

// 圆形节点内的头像排版：单人 70%、双人并排、三人以上网格，且都严格在圆内并留 3px 边距。
test('circular node avatar layout keeps avatars separate and inside the circle', () => {
  // 与被测实现同源的判定：圆心距 + 头像半径 ≤ 节点半径 − 3（3px 是留给观感的呼吸边距）。
  const inside = (rx, ry, { x, y }, radius) => Math.hypot(x, y) + radius <= Math.min(rx, ry) - 3
  for (const ry of [93, 73, 98]) {
    const rx = ry
    const single = pure.hexAvatarLayout(rx, ry, 1)
    assert.equal(single.columns, 1)
    assert.ok(Math.abs(single.ratio - 0.7) <= 0.01, `single avatar ratio ${single.ratio} should stay 0.7`)
    const pair = pure.hexAvatarLayout(rx, ry, 2)
    assert.equal(pair.columns, 2)
    assert.equal(pair.rows, 1)
    // 圆形节点里并排两圆：2·(r) + gap ≤ 2·(R − 3)，实际落在短边的 0.46 左右。
    assert.ok(pair.ratio >= 0.45 && pair.ratio <= 0.55, `pair ratio ${pair.ratio} outside 0.45-0.55`)
    // 边距必须是「留白」而不是「刚好贴边」：每个头像离圆周至少 3px。
    for (const position of pair.positions) {
      const radius = pair.size / 2
      const margin = Math.min(rx, ry) - (Math.hypot(position.x, position.y) + radius)
      assert.ok(margin >= 3 - 0.51, `pair avatar margin ${margin.toFixed(2)}px is tighter than the 3px safety inset`)
    }
    for (const layout of [single, pair, pure.hexAvatarLayout(rx, ry, 3), pure.hexAvatarLayout(rx, ry, 4)]) {
      assert.ok(layout.ratio <= 0.8, `layout ratio ${layout.ratio} exceeds 0.8`)
      for (const position of layout.positions) assert.ok(inside(rx, ry, position, layout.size / 2), `avatar at ${JSON.stringify(position)} pokes out of ${rx}x${ry}`)
      for (let a = 0; a < layout.positions.length; a += 1) for (let b = a + 1; b < layout.positions.length; b += 1) {
        const first = layout.positions[a]; const second = layout.positions[b]
        assert.ok(Math.hypot(first.x - second.x, first.y - second.y) >= layout.size - 0.5, `avatars overlap at ${JSON.stringify([first, second])}`)
      }
    }
  }
  // 小节点：不越界 + 不重叠 + 尺寸仍可用。
  const small = { rx: 40, ry: 40 }
  const narrow = pure.hexAvatarLayout(small.rx, small.ry, 2)
  // 小节点（R=40）叠加 3px 留白后并排两圆只能更小；断言「尺寸可用 + 不越界 + 不重叠」。
  assert.ok(narrow.size > 8 && narrow.ratio >= 0.4, `narrow ratio ${narrow.ratio}`)
  for (const position of narrow.positions) assert.ok(inside(small.rx, small.ry, position, narrow.size / 2), 'narrow avatar pokes out')
  assert.ok(Math.hypot(narrow.positions[0].x - narrow.positions[1].x, narrow.positions[0].y - narrow.positions[1].y) >= narrow.size - 0.5)
})

test('module registers settings, session conversation tab and legacy slots without a DOM', () => {
  let client
  const sandbox = {
    window: { __ModuleLoader__: { load({ factory }) { client = factory(() => ({})) } } },
  }
  vm.runInNewContext(source, sandbox, { filename: clientPath })
  assert.deepEqual(Array.from(client.inject), ['slots', 'locale', 'remote'])
  const registrations = []
  const dictionaries = []
  const ctx = {
    effect(callback) { callback() },
    locale: { register(...args) { dictionaries.push(args) }, bind() { return key => key } },
    slots: {
      inject(name, register) { registrations.push({ injected: name, registration: register() }) },
      register(descriptor, component) { return { descriptor, component } },
    },
    remote: {},
    get() { return null },
  }
  client.apply(ctx)
  assert.equal(dictionaries.length, 1)
  assert.equal(dictionaries[0][0], NS)
  // 这个 ctx 没有右侧栏服务：按产品决定，整组「类型 + 正文 + 行/菜单入口」都不装。
  assert.equal(registrations.length, 8)
  const bySlot = new Map()
  for (const item of registrations) {
    const entries = bySlot.get(item.injected) ?? []
    entries.push(item.registration.descriptor)
    bySlot.set(item.injected, entries)
  }
  const only = name => bySlot.get(name)?.[0]
  assert.equal(bySlot.has('sidebar.right.pane.tab'), false, 'no pane body without the right sidebar')
  assert.equal(bySlot.has('sidebar.workspaces.session.row.action'), false, 'no row entry without the right sidebar')
  assert.equal(bySlot.has('sidebar.workspaces.session.menu.item'), false, 'no menu entry without the right sidebar')
  assert.equal(only('settings.section').id, 'agy-swarm')
  assert.equal(only('settings.section').order, 12)
  assert.equal(only('settings.section').label(), 'settings.tab')
  assert.equal(only('settings.section').locale, NS)
  assert.equal(only('settings.section.icon').id, 'agy-swarm')
  assert.equal(bySlot.has('settings.plugins.tab'), false)
  assert.equal(only('conversation.view').id, 'agy-swarm')
  assert.equal(only('conversation.view').order, 20)
  assert.equal(only('conversation.view').label(), 'tab')
  // 主区视图保留，右侧栏是新增的第二入口，不是替换。
  assert.equal(bySlot.get('conversation.view').length, 1)
  assert.equal(only('conversation.chat.commandview').key, 'swarm')
  assert.equal(only('conversation.session.header.actions.subagent.footer').id, 'agy-swarm-live')
  assert.equal(only('conversation.session.panel.section').id, 'agy-swarm-panel')
  assert.equal(only('conversation.session.panel.section').label(), 'tab', 'Alpha lists only sections with a title')
  // 不再注册 conversation.session.header.actions：该插槽的 owner props 是 {}，拿不到父级 inject 的
  // selectView，任何依赖它的「主区切换」都是死代码。
  assert.equal(bySlot.has('conversation.session.header.actions'), false)
  const modeSlot = only('conversation.input.model.options')
  assert.equal(modeSlot.id, 'agy-swarm-mode')
  assert.equal(modeSlot.locale, NS)
  // list slot 按 priority 再 order 排序；显式 order 保证我们的行恒定紧贴内置行、不随激活次序漂移。
  assert.equal(modeSlot.order, 10)
  assert.equal(typeof modeSlot.inject, 'function')
  assert.deepEqual(Object.keys(modeSlot.inject('session-1')), ['setAutoMode'])
  const dockSlot = only('conversation.input.dock')
  assert.equal(dockSlot.id, 'agy-swarm-running-dock')
  assert.equal(dockSlot.locale, NS)
  assert.equal(dockSlot.order, 20)
  assert.deepEqual(Object.keys(dockSlot.inject()), ['openWhale', 'resolveSessionId', 'getSessions'])
  assert.ok(registrations.every(item => typeof item.registration.component === 'function'))
})

// ---- 右侧栏入口：只用真实宿主 props 验收，不塞假 selectView --------------------------
// 宿主事实（app.asar 只读核对）：
//   · conversation.session.header.actions 的 owner props 是 {}；selectView 只在父级
//     conversation.session.header 的 inject 里（ui-conversation 的 registerSessionHeader），
//     到不了子 slot，所以任何靠它的「主区切换」都是死代码；
//   · sidebarRight.openTab → require() 要求 mounted 就是目标会话，且 actionsFor(sessionId) 已存在
//     （store 由 rightbar.session 的 store.create 时才 adopt），否则抛 no session surface is mounted；
//   · 主区 View 由宿主的 conversation store 的 view 决定，插件没有写它的 API。
function createSidebarHarness(options = {}) {
  let client
  const values = new Map(), calls = [], attempts = [], events = [], listeners = new Map(), cellsBy = new Map()
  let tabsCalls = 0
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)) }
  const host = { onScreen: options.onScreen, adopted: options.adoptAfter === undefined, failures: options.openTabFailures ?? 0 }
  const sidebarRight = options.sidebarRight === false ? null : {
    mounted: { getSnapshot: () => host.onScreen },
    openTab(kind) {
      attempts.push(kind)
      // 宿主两段前置：mounted 必须是目标会话，store 必须已被右栏席位 adopt。
      if (host.failures > 0) { host.failures -= 1; throw new Error('sidebarRight: no session surface is mounted') }
      if (!host.adopted) throw new Error('sidebarRight: no session surface is mounted')
      calls.push(['openTab', kind])
    },
  }
  const hooks = { cursor: 0, cells: [] }
  const React = {
    Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: { ...(props ?? {}), children: children.flat(Infinity) } }),
    useState(initial) {
      const index = hooks.cursor++
      if (!(index in hooks.cells)) hooks.cells[index] = typeof initial === 'function' ? initial() : initial
      return [hooks.cells[index], next => { hooks.cells[index] = typeof next === 'function' ? next(hooks.cells[index]) : next }]
    },
    useEffect(create) { hooks.cursor += 1; create() },
  }
  const target = {
    dispatchEvent(event) {
      events.push(event)
      for (const listener of listeners.get(event.type) ?? []) listener(event)
      return true
    },
    addEventListener(type, listener) { listeners.set(type, [...(listeners.get(type) ?? []), listener]) },
    removeEventListener(type, listener) { listeners.set(type, (listeners.get(type) ?? []).filter(item => item !== listener)) },
  }
  const sandbox = {
    URL, localStorage: storage, console, ...(options.document === undefined ? {} : { document: options.document }),
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options?.detail } },
    dispatchEvent: target.dispatchEvent, addEventListener: target.addEventListener, removeEventListener: target.removeEventListener,
    // 重试是「等右栏席位 adopt store」：默认同步定时器让回退用例变成确定性递归，
    // 冷会话用例用 realTimers 走真实的 40ms 轮询窗口。
    ...(options.realTimers ? { setTimeout, clearTimeout } : { setTimeout: callback => { callback(); return 0 }, clearTimeout() {} }),
    window: { __ModuleLoader__: { load({ factory }) { client = factory(() => React) } } },
  }
  vm.runInNewContext(source, sandbox, { filename: clientPath })
  const registrations = [], tabTypes = [], disposers = [], pendingInjects = []
  let servicesReady = options.lateServices !== true
  const serviceOf = name => {
    if (!servicesReady && (name === 'sidebarRight' || name === 'sidebarRightTabs')) return null
    if (name === 'uiWorkspace') return {
      openSession: id => {
        calls.push(['openSession', id])
        if (options.navigateOnOpen !== false) host.onScreen = id
        if (options.adoptAfter !== undefined && host.adoptTimer === undefined) {
          host.adoptTimer = setTimeout(() => { host.adopted = true }, options.adoptAfter)
        }
      },
    }
    if (name === 'sidebarRightTabs') {
      if (options.tabsAvailable === false) return null
      tabsCalls += 1
      if (options.tabsLate && tabsCalls === 1) return null
      return {
        register: definition => { tabTypes.push(definition); return () => {} },
        // 宿主注册表会同步读回（installSwarmSurfaces 用它做反向校验）。
        get: kind => tabTypes.find(definition => definition.kind === kind),
      }
    }
    if (name === 'sidebarRight') return sidebarRight
    return null
  }
  const ctx = {
    effect(callback) {
      const dispose = callback()
      if (typeof dispose === `function`) disposers.push(dispose)
      return dispose
    },
    // Cordis 的服务等待语义：依赖齐备时立即激活，否则等宿主把服务补上。
    inject(deps, callback) {
      const scope = {
        effect: create => ctx.effect(create),
        get: serviceOf,
        slots: ctx.slots,
        logger: ctx.logger,
      }
      if (deps.every(name => serviceOf(name) !== null && serviceOf(name) !== undefined)) callback(scope)
      else pendingInjects.push({ deps, callback, scope })
      return () => {}
    },
    locale: { register() {}, bind() { return key => key } },
    slots: {
      inject(name, register) {
        const entry = { name, ...register() }
        registrations.push(entry)
        return () => { const index = registrations.indexOf(entry); if (index >= 0) registrations.splice(index, 1) }
      },
      register(descriptor, component) { return { descriptor, component } },
    },
    remote: {},
    logger: { warn() {} },
    get: serviceOf,
  }
  client.apply(ctx)
  // 测试用：模拟宿主在 apply 之后才把右栏服务补上，并激活等待中的 ctx.inject。
  const activateServices = () => {
    servicesReady = true
    for (const pending of pendingInjects.splice(0)) {
      if (pending.deps.every(name => serviceOf(name) !== null && serviceOf(name) !== undefined)) pending.callback(pending.scope)
    }
  }
  const findAll = (node, predicate, found = []) => {
    if (node === null || node === undefined || typeof node !== 'object') return found
    if (Array.isArray(node)) { for (const child of node) findAll(child, predicate, found); return found }
    if (predicate(node)) found.push(node)
    findAll(node.props?.children, predicate, found)
    return found
  }
  const entry = (name, id) => registrations.find(item => item.name === name && item.descriptor.id === id)
  const isEntryButton = node => typeof node.props?.onClick === 'function' &&
    (node.props?.className === 'agy-sidebar-action' || node.props?.className === 'agy-sidebar-menu-item')
  // 与宿主一致：owner props 只有 sessionId（actions / menu 插槽不传别的），其余都来自 inject。
  const render = (registration, ownerProps = {}) => {
    hooks.cursor = 0
    const key = registration.descriptor.id
    hooks.cells = cellsBy.get(key) ?? []
    cellsBy.set(key, hooks.cells)
    const props = { ...ownerProps, ...registration.descriptor.inject() }
    return { props, tree: registration.component(props) }
  }
  const findButton = (registration, ownerProps = {}) => {
    const rendered = render(registration, ownerProps)
    const button = findAll(rendered.tree, isEntryButton)[0]
    assert.ok(button, 'the entry renders a clickable button')
    return { button, rendered }
  }
  const click = (registration, ownerProps = {}, extra = {}) => {
    const rendered = render(registration, { ...ownerProps, ...extra })
    const button = findAll(rendered.tree, isEntryButton)[0]
    assert.ok(button, 'the entry renders a clickable button')
    button.props.onClick()
    return rendered
  }
  return {
    calls, attempts, events, values, tabTypes, registrations, findAll, entry, render, findButton, click, activateServices,
    get openWhale() {
      const row = registrations.find(item => item.name === 'sidebar.workspaces.session.row.action')
      return row === undefined ? undefined : row.descriptor.inject().openWhale
    },
    disposeAll() { for (const dispose of disposers.splice(0)) dispose() },
    get paneBody() {
      const pane = registrations.find(item => item.name === 'sidebar.right.pane.tab')
      return pane === undefined ? undefined : pane.component
    },
  }
}

test('session-row entries work with the real Host owner props and never rely on a parent selectView', () => {
  const harness = createSidebarHarness({ onScreen: 'session-A' })
  // 宿主把行入口渲染进会话行时只给 sessionId（conversation/actions 插槽同理是 {}），
  // 没有 selectView 可拿——入口仍然必须能打开右侧栏。
  const row = harness.entry('sidebar.workspaces.session.row.action', 'agy-swarm-overview')
  harness.click(row, { sessionId: 'session-A' })
  assert.equal(harness.values.get('agy-swarm:tab:session-A'), 'overview')
  assert.deepEqual(harness.calls, [['openTab', 'agy-swarm']])
  assert.equal(harness.events.at(-1).type, 'agy-swarm:tab')
  assert.deepEqual({ ...harness.events.at(-1).detail }, { sessionId: 'session-A', tab: 'overview' })
  // 菜单项同样是真实 owner props（只有 sessionId + useMenuOpenState 由宿主注入）。
  let dismissed = 0
  const menu = harness.entry('sidebar.workspaces.session.menu.item', 'agy-swarm-messages')
  harness.click(menu, { sessionId: 'session-A', useMenuOpenState: () => [true, () => { dismissed += 1 }] })
  assert.equal(dismissed, 1)
  assert.equal(harness.values.get('agy-swarm:tab:session-A'), 'messages')
  assert.deepEqual(harness.calls.at(-1), ['openTab', 'agy-swarm'])
  // 服务齐备时入口按原样注册：id/order/locale 不变，加上 conversation.input.dock 共 13 条。
  assert.equal(harness.registrations.length, 13)
  for (const name of ['sidebar.workspaces.session.row.action', 'sidebar.workspaces.session.menu.item']) {
    const entries = harness.registrations.filter(item => item.name === name)
    assert.deepEqual(entries.map(item => item.descriptor.id), ['agy-swarm-overview', 'agy-swarm-messages'])
    assert.deepEqual(entries.map(item => item.descriptor.order), [300, 310])
    assert.ok(entries.every(item => item.descriptor.locale === NS))
  }
  // 不再注册那个拿不到 selectView 的 header 桥接插槽。
  assert.equal(harness.registrations.some(item => item.name === 'conversation.session.header.actions'), false)
})

test('a later successful sidebar choice cancels an earlier scheduled retry', async () => {
  const h = createSidebarHarness({ onScreen: 'S', openTabFailures: 1, realTimers: true })
  const row = tab => h.entry('sidebar.workspaces.session.row.action', 'agy-swarm-' + tab)
  h.click(row('overview'), { sessionId: 'S' })
  h.click(row('messages'), { sessionId: 'S' })
  await new Promise(resolve => setTimeout(resolve, 90))
  assert.deepEqual(h.events.filter(e => e.type === 'agy-swarm:tab').map(e => e.detail.tab), ['messages'])
  assert.equal(h.attempts.length, 2)
})

test('a cold session waits for the right-sidebar store to be adopted before opening the tab', async () => {
  // mounted 已经是别的会话，且目标会话的 store 60ms 后才被右栏席位 adopt：
  // 这正是宿主 service.ts:390-393 + 854-863 抛 no session surface is mounted 的真实窗口。
  const harness = createSidebarHarness({ onScreen: 'other-session', adoptAfter: 60, realTimers: true })
  const row = harness.entry('sidebar.workspaces.session.row.action', 'agy-swarm-messages')
  const rendered = harness.render(row, { sessionId: 'cold-session' })
  harness.findAll(rendered.tree, node => typeof node.props?.onClick === 'function' && node.props?.className === 'agy-sidebar-action')[0].props.onClick()
  assert.equal(harness.values.get('agy-swarm:tab:cold-session'), 'messages', 'tab memory is written before any host call')
  assert.deepEqual(harness.calls, [['openSession', 'cold-session']], 'the same tick cannot open the tab')
  assert.ok(harness.attempts.length >= 1, 'it tried and was refused')
  await new Promise(resolve => setTimeout(resolve, 300))
  assert.deepEqual(harness.calls, [['openSession', 'cold-session'], ['openTab', 'agy-swarm']], 'it opened once the store was adopted')
  assert.equal(harness.events.some(event => event.type === 'agy-swarm:fallback'), false, 'no fallback hint after a successful open')
  assert.equal(harness.values.has('dsh.conversation.cold-session'), false, 'the successful path does not touch the main view')
})

test('a failed right-sidebar open reports and hints but never navigates back to an old session', () => {
  // 1) 服务在、openTab 持久失败：有界重试后放弃，只写偏好 + 广播失败 + 行内提示；一次导航都不发。
  const broken = createSidebarHarness({ onScreen: 'warm-session', openTabFailures: Number.MAX_SAFE_INTEGER })
  broken.click(broken.entry('sidebar.workspaces.session.row.action', 'agy-swarm-overview'), { sessionId: 'warm-session' })
  assert.ok(broken.attempts.length > 1, 'bounded retry before giving up')
  assert.deepEqual(broken.calls, [], 'no openTab success and, crucially, no extra openSession')
  assert.equal(JSON.parse(broken.values.get('dsh.conversation.warm-session')).view, 'agy-swarm', 'the next visit still gets the swarm view')
  const fallback = broken.events.find(event => event.type === 'agy-swarm:fallback')
  assert.ok(fallback, 'the failure is surfaced instead of being silent')
  assert.match(fallback.detail.reason, /no session surface is mounted/)
  const rerendered = broken.render(broken.entry('sidebar.workspaces.session.row.action', 'agy-swarm-overview'), { sessionId: 'warm-session' })
  const hint = broken.findAll(rerendered.tree, node => node.props?.className === 'agy-sidebar-hint')[0]
  assert.ok(hint, 'the row icon turns into a visible hint')
  assert.equal(hint.props.role, 'status')

  // 2) 冷会话切换被后来导航取代：只导航一次到用户点的会话，失败后不再把人拉回去。
  const superseded = createSidebarHarness({ onScreen: 'other-session', navigateOnOpen: false })
  superseded.click(superseded.entry('sidebar.workspaces.session.row.action', 'agy-swarm-overview'), { sessionId: 'cold-session' })
  assert.deepEqual(superseded.calls, [['openSession', 'cold-session']], 'exactly one navigation, no pull-back')
  assert.deepEqual(superseded.attempts, [], 'never opened in the wrong rail')
  assert.ok(superseded.events.some(event => event.type === 'agy-swarm:fallback'))
  assert.ok(superseded.events.every(event => event.type !== 'agy-swarm:tab'), 'a failed open does not claim the page switched')

  // 3) 菜单项同步失败：菜单不收，就地显示原因；成功时照常收起。
  const menuHarness = createSidebarHarness({ onScreen: 'session-A', openTabFailures: Number.MAX_SAFE_INTEGER })
  let menuClosed = 0
  const menuEntry = menuHarness.entry('sidebar.workspaces.session.menu.item', 'agy-swarm-overview')
  menuHarness.click(menuEntry, { sessionId: 'session-A', useMenuOpenState: () => [true, () => { menuClosed += 1 }] })
  assert.equal(menuClosed, 0, 'a failure keeps the menu open so the reason stays readable')
  const menuRerendered = menuHarness.render(menuEntry, { sessionId: 'session-A', useMenuOpenState: () => [true, () => { menuClosed += 1 }] })
  assert.ok(menuHarness.findAll(menuRerendered.tree, node => node.props?.className === 'agy-sidebar-menu-hint')[0])
  const menuOk = createSidebarHarness({ onScreen: 'session-A' })
  let closedOk = 0
  menuOk.click(menuOk.entry('sidebar.workspaces.session.menu.item', 'agy-swarm-messages'), { sessionId: 'session-A', useMenuOpenState: () => [true, () => { closedOk += 1 }] })
  assert.equal(closedOk, 1, 'a successful open dismisses the menu')
})

test('a delayed right-sidebar failure still surfaces in the open menu, and a delayed success closes it', async () => {
  // 冷会话：点击时只能返回 pending，菜单必须先留着；失败由 agy-swarm:fallback 事件补上可见原因。
  const failing = createSidebarHarness({ onScreen: 'session-A', openTabFailures: Number.MAX_SAFE_INTEGER, realTimers: true })
  let menuClosed = 0
  const menuEntry = failing.entry('sidebar.workspaces.session.menu.item', 'agy-swarm-overview')
  const rendered = failing.render(menuEntry, { sessionId: 'session-A', useMenuOpenState: () => [true, () => { menuClosed += 1 }] })
  const button = failing.findAll(rendered.tree, node => node.props?.className === 'agy-sidebar-menu-item')[0]
  button.props.onClick()
  assert.equal(menuClosed, 0, 'pending leaves the menu open')
  // 60 次 × 50ms 的实际间隔约 62ms（含调度开销），所以等待 4.5s 覆盖完整重试预算。
  await new Promise(resolve => setTimeout(resolve, 4500))
  assert.ok(failing.events.some(event => event.type === 'agy-swarm:fallback'), 'the delayed failure is surfaced: ' + JSON.stringify(failing.events.map(event => event.type)))
  const rerendered = failing.render(menuEntry, { sessionId: 'session-A', useMenuOpenState: () => [true, () => { menuClosed += 1 }] })
  assert.ok(failing.findAll(rerendered.tree, node => node.props?.className === 'agy-sidebar-menu-hint')[0], 'the open menu explains the delayed failure')
  assert.equal(menuClosed, 0, 'a delayed failure never closes the menu')
  assert.deepEqual(failing.calls, [], 'no navigation and no successful open')

  // 冷会话成功：pending → 开成功 → agy-swarm:tab 事件收菜单。
  const succeeding = createSidebarHarness({ onScreen: 'other-session', adoptAfter: 30, realTimers: true })
  let closedLater = 0
  const okEntry = succeeding.entry('sidebar.workspaces.session.menu.item', 'agy-swarm-messages')
  const okRendered = succeeding.render(okEntry, { sessionId: 'cold-session', useMenuOpenState: () => [true, () => { closedLater += 1 }] })
  succeeding.findAll(okRendered.tree, node => node.props?.className === 'agy-sidebar-menu-item')[0].props.onClick()
  assert.equal(closedLater, 0, 'pending leaves the menu open')
  await new Promise(resolve => setTimeout(resolve, 300))
  assert.ok(succeeding.events.some(event => event.type === 'agy-swarm:tab'), 'the deferred open broadcasts agy-swarm:tab')
  assert.equal(closedLater, 1, 'the deferred success closes the menu')
})

test('without the right-sidebar services the whole right-sidebar group stays unregistered', () => {
  // 产品决定：拿不到 sidebarRight/sidebarRightTabs 时，整组「类型 + 正文 + 行/菜单入口」都不装，
  // 宁可不出现按钮，也不要死按钮；服务之后才出现时由 ctx.inject 补装（见上一条用例）。
  for (const options of [{ sidebarRight: false }, { tabsAvailable: false }, { sidebarRight: false, tabsAvailable: false }]) {
    const harness = createSidebarHarness(options)
    const label = JSON.stringify(options)
    assert.equal(harness.registrations.some(item => item.name === 'sidebar.workspaces.session.row.action'), false, `no row entry: ${label}`)
    assert.equal(harness.registrations.some(item => item.name === 'sidebar.workspaces.session.menu.item'), false, `no menu entry: ${label}`)
    assert.equal(harness.registrations.some(item => item.name === 'sidebar.right.pane.tab'), false, `no pane body: ${label}`)
    assert.equal(harness.tabTypes.length, 0, `no tab type: ${label}`)
    // 主区视图与设置页照常注册：只有右侧栏那一组缺席。
    assert.ok(harness.registrations.some(item => item.name === 'conversation.view'), `main view stays: ${label}`)
  }
  // 两个服务都缺时：只剩 8 条与右侧栏无关的注册（含 conversation.input.dock）。
  assert.equal(createSidebarHarness({ sidebarRight: false, tabsAvailable: false }).registrations.length, 8)
})

test('services appearing after apply still install the type, the pane body and both entries exactly once', () => {
  // 真机 0.7.12 回归：插件装配顺序晚于右侧栏，一次性探测会让入口永久缺失。
  // 现在由 ctx.inject 等待服务；这里模拟「apply 时两个服务都不在，之后才提供」。
  const harness = createSidebarHarness({ lateServices: true, onScreen: 'session-A' })
  assert.equal(harness.tabTypes.length, 0, 'nothing is installed while the services are absent')
  assert.equal(harness.registrations.some(item => item.name === 'sidebar.workspaces.session.row.action'), false)
  harness.activateServices()
  const count = name => harness.registrations.filter(item => item.name === name).length
  assert.equal(harness.tabTypes.length, 1, 'the type is registered once the services appear')
  assert.equal(harness.tabTypes[0].id, 'dsh-agy-swarm')
  assert.equal(count('sidebar.right.pane.tab'), 1, 'the pane body is registered once')
  assert.equal(count('sidebar.workspaces.session.row.action'), 2, 'both row entries are registered')
  assert.equal(count('sidebar.workspaces.session.menu.item'), 2, 'both menu entries are registered')
  assert.deepEqual(harness.registrations.filter(item => item.name === 'sidebar.workspaces.session.row.action').map(item => item.descriptor.id),
    ['agy-swarm-overview', 'agy-swarm-messages'])
  // 入口真的能用：点击后打开右栏标签。
  harness.click(harness.entry('sidebar.workspaces.session.row.action', 'agy-swarm-overview'), { sessionId: 'session-A' })
  assert.deepEqual(harness.calls, [['openTab', 'agy-swarm']])
  // 只装一次：再次触发激活（模拟重复 inject）不能再注册第二份。
  harness.activateServices()
  assert.equal(harness.tabTypes.length, 1)
  assert.equal(count('sidebar.workspaces.session.row.action'), 2)
})

test('the plugin injects one stylesheet for its lifetime instead of one per session row', () => {
  const styleNodes = []
  const document = {
    createElement() {
      const tag = { attributes: {}, textContent: ``, setAttribute(name) { this.attributes[name] = `` }, getAttribute(name) { return name in this.attributes ? `` : null }, remove() { const index = styleNodes.indexOf(tag); if (index >= 0) styleNodes.splice(index, 1) } }
      return tag
    },
    querySelector(selector) { return selector === 'style[data-agy-swarm-css]' && styleNodes.length > 0 ? styleNodes[0] : null },
    head: { appendChild(tag) { styleNodes.push(tag) } },
  }
  const harness = createSidebarHarness({ onScreen: 'session-A', document })
  assert.equal(styleNodes.length, 1, 'exactly one style node for the whole plugin')
  assert.equal(styleNodes[0].id, 'agy-swarm-styles', 'the node carries the stable id')
  assert.equal(styleNodes[0].attributes['data-agy-swarm-css'], '', 'the node carries the dedupe marker')
  assert.ok(styleNodes[0].textContent.includes('.agy-session.is-side-panel'), 'the injected sheet carries the real CSS')
  const renderRows = count => {
    for (let index = 0; index < count; index += 1) {
      const id = index % 2 === 0 ? 'agy-swarm-overview' : 'agy-swarm-messages'
      const rendered = harness.render(harness.entry('sidebar.workspaces.session.row.action', id), { sessionId: `session-${index}` })
      assert.equal(harness.findAll(rendered.tree, node => node.type === 'style').length, 0, `row ${index} renders no <style> node`)
    }
  }
  renderRows(3)
  assert.equal(styleNodes.length, 1, 'K=3 rows still mount exactly one style node')
  renderRows(8)
  assert.equal(styleNodes.length, 1, 'K=8 rows still mount exactly one style node')
  // 幂等：同一文档上再跑一次 apply（热重载/第二个插件实例）不会插第二份。
  const again = createSidebarHarness({ onScreen: 'session-A', document })
  assert.equal(styleNodes.length, 1, 'a second apply on the same document reuses the existing sheet')
  // 生命周期：第一个实例卸载时移除它自己插入的那一份；第二个实例只是复用，卸载时不做多余移除。
  again.disposeAll()
  assert.equal(styleNodes.length, 1, 'a reusing instance does not own the sheet')
  harness.disposeAll()
  assert.equal(styleNodes.length, 0, 'unload removes the sheet')
})

test('zh/en dictionaries have parity and cover literal and dynamic UI keys', () => {
  let client
  const instrumented = source.replace('exports.apply = apply', 'exports.__testDictionaries = { zh, en }\nexports.apply = apply')
  const sandbox = { window: { __ModuleLoader__: { load({ factory }) { client = factory(() => ({})) } } } }
  vm.runInNewContext(instrumented, sandbox, { filename: clientPath })
  const { zh, en } = client.__testDictionaries
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  const literalKeys = [...source.matchAll(/\bt\(`([^`$]+)`/g)].map(match => match[1])
  const dynamicKeys = []
  const groups = {
    role: ['coordinator', 'worker', 'verifier', 'monitor'],
    member: ['waiting', 'working', 'paused', 'killed'],
    verdict: ['pending', 'changes', 'pass'],
    kind: ['goal', 'brief', 'post', 'report', 'review', 'monitor', 'notice', 'finish'],
    phase: ['active', 'complete', 'stopped'],
    stats: ['members', 'workers', 'working', 'pending', 'passed', 'posts'],
    'composer.placeholder': ['public', 'direct'],
    validation: ['required', 'quietMs', 'maxWorkersPerRound', 'blockedModel', 'duplicateRule', 'duplicateRuleId', 'alias', 'tooLong', 'tooMany',
      'tooManyWorkers', 'tooManyBytes', 'keywords', 'workers', 'duplicateWorker', 'duplicateWorkerGlobal', 'groupCollision', 'malformed'],
    'sidebar.open': ['overview', 'messages'],
    'timeline.tree.status': ['pending', 'active', 'paused', 'blocked', 'done', 'retired'],
  }
  for (const [prefix, values] of Object.entries(groups)) for (const value of values) dynamicKeys.push(`${prefix}.${value}`)
  for (const key of new Set([...literalKeys, ...dynamicKeys])) {
    assert.equal(typeof zh[key], 'string', `missing zh translation: ${key}`)
    assert.ok(zh[key].length > 0, `empty zh translation: ${key}`)
  }
})

function createSessionHarness(remote = async () => { throw new Error('unused') }, eventTarget = null, timers = { setTimeout, clearTimeout }, openSession = () => {}, openTimeline = () => {}, openSubagentTab) {
  const componentStart = source.indexOf('function createComponents(')
  const componentEnd = source.indexOf('\nfunction apply(', componentStart)
  assert.ok(componentStart >= 0 && componentEnd > componentStart)
  const snippet = source.slice(componentStart, componentEnd).replace(
    'return { SettingsPage, SessionPage, LivePanel, RunningSubagentsDock, CommandView, ModeRow, SidebarAction, SidebarMenuAction, TimelineOverview }',
    'return { SettingsPage, SessionPage, LivePanel, RunningSubagentsDock, CommandView, ModeRow, StartBoard, Composer, MemberCard, LegacyBoard, HoneycombNode, DiscussionAvatar, Avatar, Tabs, SidebarAction, SidebarMenuAction, TimelineOverview }',
  )
  let hooks = [], cursor = 0, pendingEffects = []
  const depsChanged = (a, b) => !a || !b || a.length !== b.length || a.some((value, index) => !Object.is(value, b[index]))
  const React = {
    useState(initial) {
      const index = cursor++
      if (!hooks[index]) hooks[index] = { value: typeof initial === 'function' ? initial() : initial }
      const cell = hooks[index]
      return [cell.value, next => { cell.value = typeof next === 'function' ? next(cell.value) : next }]
    },
    useRef(initial) { const index = cursor++; if (!hooks[index]) hooks[index] = { value: { current: initial } }; return hooks[index].value },
    useEffect(create, deps) {
      const index = cursor++, previous = hooks[index]
      if (!previous || depsChanged(previous.deps, deps)) pendingEffects.push({ index, create, deps })
    },
    useMemo(create, deps) {
      const index = cursor++, previous = hooks[index]
      if (!previous || depsChanged(previous.deps, deps)) hooks[index] = { deps, value: create() }
      return hooks[index].value
    },
    useCallback(callback, deps) { return React.useMemo(() => callback, deps) },
    useId() { const index = cursor++; if (!hooks[index]) hooks[index] = { value: 'test' }; return hooks[index].value },
    createElement: (type, props, ...children) => ({ type, props: { ...(props ?? {}), children: children.flat(Infinity) } }),
  }
  const events = []
  const factory = vm.runInNewContext(`(function(){${snippet}\nreturn createComponents})()`, { console, ...pure, avatarSvg, monitorAvatarSvg, userAvatarSvg,
    crypto: globalThis.crypto, ...timers, CustomEvent,
    ...(eventTarget && { addEventListener: eventTarget.addEventListener.bind(eventTarget),
      removeEventListener: eventTarget.removeEventListener.bind(eventTarget) }),
    dispatchEvent: event => { events.push(event); return eventTarget?.dispatchEvent(event) } })
  const components = factory(React, key => key, remote, openSession, openTimeline, openSubagentTab)
  const render = (component, props, reset = false) => {
    if (reset) { for (const hook of hooks) hook?.cleanup?.(); hooks = [] }
    cursor = 0; pendingEffects = []
    const tree = component(props)
    for (const effect of pendingEffects) {
      hooks[effect.index]?.cleanup?.()
      hooks[effect.index] = { deps: effect.deps, cleanup: effect.create() }
    }
    return tree
  }
  const findAll = (node, predicate, found = []) => {
    if (node === null || node === undefined || typeof node !== 'object') return found
    if (Array.isArray(node)) { for (const child of node) findAll(child, predicate, found); return found }
    if (predicate(node)) found.push(node)
    findAll(node.props?.children, predicate, found)
    return found
  }
  const textarea = tree => findAll(tree, node => node.type === 'textarea')[0]
  return { render, textarea, findAll, components, events }
}

test('Timeline summary sums raw done tuples only for visible leaf tasks', () => {
  const facts = pure.timelineTreeFacts({ tasks: [
    { id: 'root', parent: null, status: 'active' },
    { id: 'done', parent: 'root', status: 'done', done: [2, 2] },
    { id: 'pending', parent: 'root', status: 'active', done: [1, 4] },
    { id: 'group', parent: null, status: 'done' },
    { id: 'child', parent: 'group', status: 'done', done: [3, 3] },
    { id: 'retired', parent: null, status: 'retired', done: [10, 10] },
  ] })
  assert.equal(facts.done, 6)
  assert.equal(facts.total, 9)
  assert.equal(facts.tasks.length, 5)
  assert.deepEqual(Array.from(facts.children.get(null), task => task.id), ['root', 'group'])
  assert.ok(facts.parents.has('root') && facts.parents.has('group'))
  assert.equal(facts.parents.has('done'), false)
})

test('overview mounts the real Timeline projection only on overview and task buttons open its native page', () => {
  const board = boardFixture(), reads = [], opened = []
  const timeline = { activeTreeId: 'tree-live', trees: [
    { id: 'tree-old', title: 'Older tree', tasks: [{ id: 'old', parent: null, title: 'Old task', status: 'done', done: [1, 1] }] },
    { id: 'tree-live', title: 'Live tree', tasks: [
      { id: 'root', parent: null, title: 'Parent task', status: 'active', done: [0, 1] },
      { id: 'done', parent: 'root', title: 'Done child', status: 'done', done: [1, 1] },
      { id: 'next', parent: 'root', title: 'Next child', status: 'pending', done: [0, 1], note: 'Waiting for review' },
      { id: 'retired', parent: null, title: 'Retired task', status: 'retired', done: [0, 1] },
    ] },
  ] }
  const ui = createSessionHarness(async () => { throw new Error('unused') }, null, { setTimeout, clearTimeout }, () => {}, (...args) => opened.push(args))
  const useProjection = key => { reads.push(key); return key === 'agySwarm' ? board : timeline }
  let tree = ui.render(ui.components.SessionPage, { sessionId: 'session-A', useProjection }, true)
  const widget = ui.findAll(tree, node => node.type === ui.components.TimelineOverview)[0]
  assert.ok(widget, 'overview mounts the Timeline summary')
  assert.deepEqual(reads, ['agySwarm'], 'the child projection is not read by the parent render')
  ui.findAll(tree, node => node.props?.className === 'agy-session-toolbar')[0].props.children[0].props.onChange('graph')
  tree = ui.render(ui.components.SessionPage, { sessionId: 'session-A', useProjection })
  assert.equal(ui.findAll(tree, node => node.type === ui.components.TimelineOverview).length, 0, 'other tabs unmount the summary')
  assert.deepEqual(reads, ['agySwarm', 'agySwarm'], 'other tabs never request the Timeline projection')

  const summary = ui.render(ui.components.TimelineOverview, widget.props, true)
  assert.deepEqual(reads, ['agySwarm', 'agySwarm', 'timeline'])
  const section = ui.findAll(summary, node => node.props?.className === 'agy-overview-section agy-handoff agy-timeline-tree')[0]
  assert.equal(section.props['aria-label'], 'timeline.tree.title')
  assert.equal(ui.findAll(summary, node => node.type === 'button' && node.props.children?.includes?.('Older tree')).length, 0, 'the active tree wins')
  const nodes = ui.findAll(summary, node => node.type === 'button' && node.props['data-task-id'])
  assert.deepEqual(nodes.map(node => node.props['data-task-id']), ['root', 'done', 'next'])
  assert.ok(nodes.every(node => !node.props.disabled && typeof node.props.onClick === 'function'), 'native buttons are keyboard focusable and activatable')
  nodes.find(node => node.props['data-task-id'] === 'next').props.onClick()
  assert.deepEqual(opened, [['session-A', 'tree-live', 'next']])
  const facts = ui.findAll(summary, node => node.props?.className === 'agy-handoff-facts').map(node => node.props.children.join(''))
  assert.ok(facts.includes('timeline.tree.progress'), 'the tree exposes its localized leaf-progress summary')
  const summaryCard = ui.findAll(summary, node => node.props?.className === 'agy-timeline-tree-card')[0]
  const textOf = node => {
    if (node === null || node === undefined || typeof node === 'boolean') return ''
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(textOf).join('')
    return textOf(node.props?.children)
  }
  assert.ok(textOf(summaryCard).includes('1/2'), 'the summary uses only the raw leaf-unit ratio')
  assert.doesNotMatch(textOf(summaryCard), /%/, 'the summary never invents an overall weighted percentage')
  assert.equal(ui.findAll(summary, node => node.props?.className === 'agy-timeline-tree-open').length, 1,
    'the native Timeline action stays right-aligned in the section title')
  assert.equal(ui.findAll(summaryCard, node => node.props?.className === 'agy-timeline-tree-open').length, 0,
    'the summary card contains progress facts only')
  const taskRows = ui.findAll(summary, node => node.props?.className === 'agy-timeline-task')
  assert.equal(taskRows.length, 3)
  assert.ok(taskRows.every(node => node.props['data-status']), 'each flat row carries its semantic status color')
  const statusIcons = ui.findAll(summary, node => node.props?.className === 'agy-timeline-task-status')
  assert.equal(statusIcons.length, 3)
  assert.ok(statusIcons.every(node => node.props['aria-hidden'] === true), 'decorative status icons stay hidden from assistive technology')
  const percentages = ui.findAll(summary, node => node.props?.className === 'agy-timeline-task-percent').map(node => node.props.children.join(''))
  assert.deepEqual(percentages, ['0.00%', '100.00%', '0.00%'], 'each row formats only its own raw done tuple')
  const tracks = ui.findAll(summary, node => node.props?.className === 'agy-timeline-task-progress-track')
  assert.equal(tracks.length, 3)
  assert.ok(tracks.every(node => node.props.role === 'progressbar' && node.props['aria-valuemin'] === 0 && node.props['aria-valuemax'] === 100))
  assert.equal(ui.findAll(summary, node => node.props?.className === 'agy-timeline-task-note' && node.props.children.includes('Waiting for review')).length, 1,
    'the secondary line keeps the native task note beside its colored status')

  const empty = ui.render(ui.components.TimelineOverview, { useProjection: () => ({ trees: [] }), onOpen() {} }, true)
  assert.equal(ui.findAll(empty, node => node.type === 'p' && node.props.children.includes('timeline.tree.empty')).length, 1)
  assert.equal(ui.findAll(empty, node => node.type === 'p' && node.props.children.includes('timeline.tree.emptyHint')).length, 1)

  const deepTasks = Array.from({ length: 6 }, (_, index) => ({
    id: `deep-${index}`, parent: index === 0 ? null : `deep-${index - 1}`, title: `Deep ${index}`, status: 'pending', done: [0, 1],
  }))
  const deep = ui.render(ui.components.TimelineOverview, {
    useProjection: () => ({ activeTreeId: 'deep', trees: [{ id: 'deep', title: 'Deep tree', tasks: deepTasks }] }), onOpen() {},
  }, true)
  assert.equal(ui.findAll(deep, node => node.type === 'button' && node.props['data-task-id']).length, 4, 'deep indentation stays bounded in the narrow rail')
  assert.equal(ui.findAll(deep, node => node.props?.className === 'agy-timeline-tree-more').length, 1, 'the native Timeline link accounts for the remaining tasks')
})

test('Timeline absence gets a bounded confirmation frame and then an observable unavailable state', () => {
  const timers = new Map()
  const clock = {
    setTimeout(callback, ms) { const handle = { callback, ms }; timers.set(handle, handle); return handle },
    clearTimeout(handle) { timers.delete(handle) },
  }
  const ui = createSessionHarness(async () => { throw new Error('unused') }, null, clock)
  const props = { useProjection: () => undefined, onOpen() {} }
  let tree = ui.render(ui.components.TimelineOverview, props, true)
  assert.equal(ui.findAll(tree, node => node.props.children?.includes?.('timeline.tree.loading')).length, 1, 'the first frame is explicitly a confirmation state')
  assert.equal(ui.findAll(tree, node => node.props.children?.includes?.('timeline.tree.unavailable')).length, 0)
  const pending = [...timers.values()].find(timer => timer.ms === 250)
  assert.ok(pending, 'the absent projection has a short bounded confirmation window')
  timers.delete(pending); pending.callback()
  tree = ui.render(ui.components.TimelineOverview, props)
  assert.equal(ui.findAll(tree, node => node.props.children?.includes?.('timeline.tree.loading')).length, 0)
  assert.equal(ui.findAll(tree, node => node.props.children?.includes?.('timeline.tree.unavailable')).length, 1, 'continued absence becomes a visible unavailable state')
  assert.equal(ui.findAll(tree, node => node.props.children?.includes?.('timeline.tree.unavailableHint')).length, 1, 'the unavailable state explains how to enable Timeline')
  assert.equal(timers.size, 0, 'an unchanged absence does not re-arm a timer on every render')

  tree = ui.render(ui.components.TimelineOverview, { ...props, useProjection: () => ({ trees: [] }) })
  assert.equal(ui.findAll(tree, node => node.props.children?.includes?.('timeline.tree.empty')).length, 1, 'an available empty projection is distinct from an unavailable one')
  tree = ui.render(ui.components.TimelineOverview, props)
  assert.equal(ui.findAll(tree, node => node.props.children?.includes?.('timeline.tree.loading')).length, 1, 'a later absent generation gets a fresh confirmation frame')
})

test('the production Timeline opener calls the Host sidebar API without inventing a task deep link', () => {
  let client
  const marker = 'const { SettingsPage, SessionPage, LivePanel, RunningSubagentsDock, CommandView, ModeRow, SidebarAction, SidebarMenuAction } = createComponents(React, t, remoteCall, openSession, openTimeline, openSubagentTab)'
  assert.ok(source.includes(marker))
  const instrumented = source.replace(marker, `globalThis.__testOpenTimeline = openTimeline\n  ${marker}`)
  const calls = []
  const sandbox = { console, window: { __ModuleLoader__: { load({ factory }) { client = factory(() => ({})) } } } }
  vm.runInNewContext(instrumented, sandbox, { filename: clientPath })
  client.apply({
    effect() {}, inject() {},
    locale: { register() {}, bind() { return key => key } },
    slots: { inject() {} }, remote: {},
    get(name) {
      if (name === 'sidebarRight') return { openTabIn: (...args) => calls.push(args) }
      return null
    },
  })
  sandbox.__testOpenTimeline('session-A', 'tree-A', 'task-A')
  assert.deepEqual(calls, [['session-A', 'timeline']], 'the public Host navigation opens the native Timeline page')
  assert.throws(() => sandbox.__testOpenTimeline(''), /sidebarRight\.openTabIn is unavailable/)
})

test('removing a private recipient disables sending and keeps the draft away from public destinations', async () => {
  const { render, components, textarea, findAll } = createSessionHarness()
  const board = { id: 'round', members: [
    { id: 'lead-id', name: 'coordinator', role: 'coordinator', started: true },
    { id: 'ada-id', name: 'ada', role: 'worker', started: true },
    { id: 'bob-id', name: 'bob', role: 'worker', started: true },
  ] }
  let target = 'ada-id', mode = 'tell'
  const calls = [], draftBook = pure.createComposerDraftBook()
  const run = async (key, endpoint, args, success) => {
    calls.push({ endpoint, ...args })
    assert.equal(success({ ok: true, private: true, memberId: args.memberId, boardId: board.id }), 'composer.receipt.private')
    return { ok: true }
  }
  const show = () => render(components.Composer, { board, draftBook, target, mode, setTarget: id => { target = id }, setMode: value => { mode = value }, run })
  const send = tree => findAll(tree, node => node.props?.className === 'agy-composer-send')[0]
  textarea(show()).props.onChange({ target: { value: 'private draft' } })
  board.members[1].state = 'killed'
  let tree = show()
  assert.equal(target, 'ada-id')
  assert.equal(send(tree).props.disabled, true)
  await send(tree).props.onClick()
  assert.deepEqual(calls, [])
  assert.equal(textarea(tree).props.value, 'private draft')
  mode = 'public'
  assert.equal(textarea(show()).props.value, '')
  mode = 'tell'
  findAll(show(), node => node.type === 'select')[0].props.onChange({ target: { value: 'lead-id' } })
  assert.equal(textarea(show()).props.value, '', 'a coordinator message is public')
  const oldDraft = show()
  assert.ok(findAll(oldDraft, node => node.type === 'option' && node.props.value === 'ada-id').length)
  findAll(oldDraft, node => node.type === 'select')[0].props.onChange({ target: { value: 'ada-id' } })
  findAll(show(), node => node.type === 'select')[0].props.onChange({ target: { value: 'bob-id' } })
  tree = show()
  assert.equal(textarea(tree).props.value, 'private draft')
  await send(tree).props.onClick()
  assert.equal(calls.length, 1)
  assert.equal(calls[0].endpoint, 'tell')
  assert.equal(calls[0].memberId, 'bob-id')
  assert.equal(calls[0].visibility, 'private')
  assert.equal(calls[0].boardId, 'round')
})

test('an in-flight composer submits once, keeps later edits across tab remounts, and reuses the retry key', async () => {
  const { render, components, textarea, findAll } = createSessionHarness()
  const calls = [], draftBook = pure.createComposerDraftBook()
  let settle
  const run = (key, endpoint, args) => {
    calls.push({ endpoint, ...args })
    return new Promise(resolve => { settle = resolve })
  }
  const props = { board: { id: 'A', members: [] }, draftBook, mode: 'public', run }
  const show = (reset = false) => render(components.Composer, props, reset)
  const send = tree => findAll(tree, node => node.props?.className === 'agy-composer-send')[0].props.onClick()
  textarea(show()).props.onChange({ target: { value: 'one' } })
  let tree = show()
  const first = send(tree)
  await send(tree)
  assert.equal(calls.length, 1)
  textarea(tree).props.onChange({ target: { value: 'two' } })
  tree = show(true)
  assert.equal(textarea(tree).props.value, 'two')
  settle({ ok: true }); await first
  assert.equal(textarea(show()).props.value, 'two')
  const second = send(show())
  settle({ ok: false, message: 'retry' }); await second
  const third = send(show())
  settle({ ok: true }); await third
  assert.ok(calls[1].clientRequestId)
  assert.notEqual(calls[0].clientRequestId, calls[1].clientRequestId)
  assert.equal(calls[1].clientRequestId, calls[2].clientRequestId)
  assert.equal(textarea(show()).props.value, '')
})

test('two mounted panels keep separate drafts through sibling navigation, uncertain delivery and a round change', async () => {
  const bus = new EventTarget(), timers = new Map(), receipts = new Map(), calls = []
  const clock = {
    setTimeout(callback, ms) { const handle = {}; timers.set(handle, { callback, ms }); return handle },
    clearTimeout(handle) { timers.delete(handle) },
  }
  let board = boardFixture(), acceptLate, delayNext = true
  const remote = async (name, args) => {
    if (name === 'config') return { config: {} }
    assert.equal(name, 'post')
    calls.push(args)
    const receipt = { ok: true, boardId: args.boardId, post: receipts.size + 1, addressed: [] }
    if (!receipts.has(args.clientRequestId)) receipts.set(args.clientRequestId, receipt)
    if (delayNext) {
      delayNext = false
      return new Promise(resolve => { acceptLate = () => resolve(receipts.get(args.clientRequestId)) })
    }
    return receipts.get(args.clientRequestId)
  }
  const panel = sidePanel => {
    const page = createSessionHarness(remote, bus, clock)
    const editor = createSessionHarness()
    let mounted = false
    const tree = () => page.render(page.components.SessionPage, { sessionId: 'S', useProjection: () => board, sidePanel })
    const form = () => {
      const component = page.findAll(tree(), node => node.type === page.components.Composer)[0]
      if (!component) {
        editor.render(() => null, {}, true); mounted = false; return null
      }
      const view = editor.render(editor.components.Composer, component.props, !mounted)
      mounted = true
      return view
    }
    return {
      form,
      tab(value) { page.findAll(tree(), node => node.props?.className === 'agy-session-toolbar')[0].props.children[0].props.onChange(value) },
      type(value) { editor.textarea(form()).props.onChange({ target: { value } }) },
      read() { return editor.textarea(form()).props.value },
      submit() { return editor.findAll(form(), node => node.props?.className === 'agy-composer-send')[0].props.onClick() },
      error() { return editor.findAll(form(), node => node.props?.title === 'composer.error')[0]?.props.children.join('') },
    }
  }
  const main = panel(false), side = panel(true)
  main.form(); side.form()
  main.tab('messages')
  main.type('main draft'); side.type('side draft')
  side.tab('graph')
  assert.equal(main.form(), null); assert.equal(side.form(), null)
  side.tab('messages')
  assert.equal(main.read(), 'main draft'); assert.equal(side.read(), 'side draft')
  const pending = main.submit()
  const firstReply = acceptLate
  const timeout = [...timers.values()].find(timer => timer.ms === 30000)
  assert.ok(timeout)
  timeout.callback()
  await pending
  assert.match(main.error(), /composer.receipt.unknown/)
  assert.equal(main.read(), 'main draft')
  await main.submit()
  assert.equal(receipts.size, 1, 'the timed-out send and retry were admitted only once')
  assert.equal(calls[0].clientRequestId, calls[1].clientRequestId)
  firstReply()
  assert.equal(main.read(), '')
  assert.equal(side.read(), 'side draft')
  delayNext = true
  const oldSend = side.submit()
  board = { ...board, id: 'next-round' }
  side.form(); side.tab('messages'); side.type('next round draft')
  acceptLate(); await oldSend
  assert.equal(side.read(), 'next round draft', 'an old success cannot clear the next round')
})

test('command history retains the actual filtered result and subscribes to a live board only on request', () => {
  const ui = createSessionHarness()
  const board = boardFixture()
  const original = `Whale Pod [${board.id}]\nImprove UI [active] · 2 posts\n#2 @ada: historical`
  let current = board, reads = 0
  const props = { node: { outcome: { kind: 'success', text: original } }, useProjection() { reads++; return current } }
  const show = () => ui.render(ui.components.CommandView, props)
  let row = show()
  assert.equal(ui.findAll(row, n => n.type === 'pre')[0].props.children[0], original)
  assert.equal(reads, 0)
  ui.findAll(row, n => n.type === 'details')[0].props.onToggle({ currentTarget: { open: true } })
  row = show()
  const live = ui.findAll(row, n => n.type?.name === 'CommandLiveBoard')[0]
  assert.equal(live.type(live.props).props.board, board)
  current = { ...board, id: 'other', title: board.title }
  assert.equal(live.type(live.props).props.children[0], 'command.archived')
  assert.equal(ui.findAll(show(), n => n.type === 'pre')[0].props.children[0], original)
  props.node.outcome.text = `${board.title} [active] · 2 posts\noriginal`
  assert.equal(show().type, 'pre', 'a legacy title cannot identify its round')
})

test('a member editor submits the brief version it opened and keeps its changes on a conflict', async () => {
  const ui = createSessionHarness(), calls = []
  const board = boardFixture()
  let member = { ...board.members.find(m => m.role === 'worker'), brief: 'original', briefNo: 2 }
  const show = () => ui.render(ui.components.MemberCard, {
    member, board, names: {}, onRevise: async (...args) => { calls.push(args); return { ok: false } },
  })
  ui.findAll(show(), n => n.props?.icon === 'edit')[0].props.onClick()
  ui.textarea(show()).props.onChange({ target: { value: 'my unsaved change' } })
  member = { ...member, brief: 'other editor saved', briefNo: 5 }
  await ui.findAll(show(), n => n.props?.children?.includes('member.revise.save'))[0].props.onClick()
  assert.deepEqual(calls, [[member.name, 'my unsaved change', 2]])
  assert.equal(ui.textarea(show()).props.value, 'my unsaved change')
})

test('member directory and legacy grid share child-session opening and unavailable-state guards', () => {
  const opened = []
  const openSession = target => opened.push(target)
  // 使用真正的生产 openBoard：没有 sessionId，board.id 是随机 UUID，root ID 只在协调者 member.id。
  const board = openBoard({ id: 'root-session-id', model: { current: () => null } }, 'Verify production member navigation')
  assert.equal(Object.hasOwn(board, 'sessionId'), false)
  assert.notEqual(board.id, 'root-session-id')
  const child = (id, name, role, fields = {}) => ({ id, name, role, brief: `${name} brief`, started: true,
    state: 'waiting', cursor: 0, report: 0, verdict: 'pending', ...fields })
  board.members.push(
    child('worker-session-id', 'frontend', 'worker', { reviewer: 'verifier-frontend' }),
    child('verifier-session-id', 'verifier-frontend', 'verifier'),
    child('pending-id', 'pending-worker', 'worker', { started: false }),
    child('removed-id', 'removed', 'worker', { state: 'killed' }),
  )
  const session = createSessionHarness(async () => ({ config: {} }), null, { setTimeout, clearTimeout }, openSession)
  let tree = session.render(session.components.SessionPage, { sessionId: 'session-A', useProjection: () => board }, true)
  session.findAll(tree, node => Array.isArray(node.props?.items) && node.props.items.length === 4)[0].props.onChange('members')
  tree = session.render(session.components.SessionPage, { sessionId: 'session-A', useProjection: () => board })
  const directoryCards = session.findAll(tree, node => node.type === session.components.MemberCard)
  const directoryWorker = directoryCards.find(node => node.props.member.name === 'frontend')
  assert.equal(typeof directoryWorker.props.onOpenSession, 'function')
  const cardUi = createSessionHarness(async () => ({ config: {} }), null, { setTimeout, clearTimeout }, openSession)
  const avatarButton = (card, directory = card.props.directory) => {
    const rendered = cardUi.render(cardUi.components.MemberCard, { ...card.props, directory }, true)
    const avatar = cardUi.findAll(rendered, node => node.type === cardUi.components.DiscussionAvatar)[0]
    const expanded = avatar?.type(avatar.props)
    return expanded?.type === 'button' ? expanded : undefined
  }
  const workerButton = avatarButton(directoryWorker)
  assert.equal(workerButton.props['data-member-session'], 'frontend')
  assert.equal(workerButton.props['aria-disabled'], false)
  workerButton.props.onClick()
  assert.equal(opened.length, 1)
  assert.deepEqual({ ...opened[0] }, { parentSessionId: 'session-A', childSessionId: 'worker-session-id', mode: 'continuable' })

  const legacy = createSessionHarness(async () => ({ config: {} }), null, { setTimeout, clearTimeout }, openSession)
  let legacyTree = legacy.render(legacy.components.LegacyBoard, { board, names: {} }, true)
  legacy.findAll(legacyTree, node => Array.isArray(node.props?.items) && node.props.items.length === 3)[0].props.onChange('members')
  legacyTree = legacy.render(legacy.components.LegacyBoard, { board, names: {} })
  const legacyCards = legacy.findAll(legacyTree, node => node.type === legacy.components.MemberCard)
  for (const [name, childSessionId] of [
    ['frontend', 'worker-session-id'],
    ['verifier-frontend', 'verifier-session-id'],
  ]) {
    const expectedLength = opened.length + 1
    const card = legacyCards.find(node => node.props.member.name === name)
    assert.equal(card.props.directory, undefined)
    assert.equal(typeof card.props.onOpenSession, 'function')
    const button = avatarButton(card, false)
    assert.equal(button.props['data-member-session'], name)
    button.props.onClick()
    assert.equal(opened.length, expectedLength, 'one click opens exactly one child session')
    assert.deepEqual({ ...opened[expectedLength - 1] }, { parentSessionId: 'root-session-id', childSessionId, mode: 'continuable' })
    assert.notEqual(opened[expectedLength - 1].parentSessionId, board.id, 'the random board UUID is never a parent session fallback')
  }

  for (const name of ['coordinator', 'monitor']) {
    const card = directoryCards.find(node => node.props.member.name === name)
    assert.equal(avatarButton(card), undefined, `${name} keeps a static avatar`)
  }
  for (const name of ['pending-worker', 'removed']) {
    const card = directoryCards.find(node => node.props.member.name === name)
    const button = avatarButton(card)
    assert.equal(button.props['aria-disabled'], true)
    assert.equal(button.props['data-member-session'], undefined)
    button.props.onClick()
  }
  assert.equal(opened.length, 3, 'not-started and killed members never emit an open call')
})

test('verifier graph node shows its display name and state without a worker progress bar', () => {
  const board = boardFixture()
  const member = board.members.find(item => item.role === 'verifier')
  member.displayName = '独立验收'
  const model = pure.buildHoneycomb(board, board.posts.length, {})
  const node = model.tasks.find(item => item.kind === 'verifier')
  const selected = []
  const ui = createSessionHarness()
  const tree = ui.render(ui.components.HoneycombNode, { node, names: {}, onSelect: name => selected.push(name) }, true)
  const alias = ui.findAll(tree, item => item.props?.className === 'agy-hex-alias')[0]
  assert.equal(alias.props.children[0], '独立验收')
  const status = ui.findAll(tree, item => item.props?.className === 'agy-hex-progress-text')[0]
  assert.equal(status.props.children[0], 'member.working')
  assert.equal(ui.findAll(tree, item => item.props?.className === 'agy-hex-progress').length, 0)
  assert.equal(ui.findAll(tree, item => item.props?.className === 'agy-hex-reviewer').length, 0, 'a verifier does not review itself')
  const root = ui.findAll(tree, item => item.type === 'g')[0]
  root.props.onClick()
  root.props.onKeyDown({ key: 'Enter', preventDefault() {} })
  root.props.onKeyDown({ key: ' ', preventDefault() {} })
  assert.deepEqual(selected, ['verifier-frontend', 'verifier-frontend', 'verifier-frontend'])
})
test('a verifier node without a display name falls back to the role label, never a bare alias', () => {
  const board = boardFixture()
  const member = board.members.find(item => item.role === 'verifier')
  delete member.displayName
  const model = pure.buildHoneycomb(board, board.posts.length, {})
  const node = model.tasks.find(item => item.kind === 'verifier')
  const ui = createSessionHarness()
  const tree = ui.render(ui.components.HoneycombNode, { node, names: {}, onSelect: () => {} }, true)
  const alias = ui.findAll(tree, item => item.props?.className === 'agy-hex-alias')[0]
  assert.equal(alias.props.children[0], 'role.verifier', '旧板没有显示名时用角色名，和协调者/监控者一致')
  // 有显示名时仍优先显示显示名，不受回退影响。
  member.displayName = '文档验收'
  const named = pure.buildHoneycomb(board, board.posts.length, {})
  const namedTree = ui.render(ui.components.HoneycombNode, {
    node: named.tasks.find(item => item.kind === 'verifier'), names: {}, onSelect: () => {},
  }, true)
  assert.equal(ui.findAll(namedTree, item => item.props?.className === 'agy-hex-alias')[0].props.children[0], '文档验收')
})


// 人类用户不是模型角色：宿主没有暴露登录用户头像，插件也不该借用某个模型立绘。
test('structural avatars stay special and route-less members inherit the coordinator model SVG', () => {
  assert.ok(source.includes("if (name === \`user\`)"), 'the user avatar branch must exist')
  assert.ok(source.includes("'avatar.user': \`我（当前用户）\`") && source.includes("'avatar.user': \`You (current user)\`"),
    'both dictionaries must describe the neutral user avatar')
  assert.ok(source.includes('agy-avatar-user'), 'the neutral avatar has its own class')
  assert.ok(source.includes("'avatar.inherited': \`继承协调者模型（{model}）\`"))
  assert.ok(source.includes("'avatar.inherited': \`Inherits coordinator model ({model})\`"))
  // 协调者无模型时传 0 号兜底；模型匹配在 normalizeSeed 里优先于数字种子（0.8.10 的真实缺陷）。
  assert.ok(source.includes('const seed = coordinator ? 0 : name'), 'Avatar must pass the raw name so model mapping runs')
  assert.ok(source.includes('h(Avatar, { name: role?.label || worker.name, role: \`worker\`, small: true, model: worker.model })'),
    'settings worker rows preview the avatar of the selected model')
  assert.equal((source.match(/\.\.\.avatarModelProps\(/g) || []).length, 3,
    'graph nodes, discussion avatars and running dock must share the effective model resolver')
  assert.equal((source.match(/\.\.\.modelProps \}/g) || []).length, 2,
    'both discussion branches must pass the resolved model and inheritance marker')

  const coordinatorModel = 'moma/kimi-k3.1-pro'
  const member = { id: 'v2', name: 'verifier-2', role: 'verifier', state: 'working', started: true }
  const board = { members: [
    { id: 'root', name: 'coordinator', role: 'coordinator', route: { model: coordinatorModel } },
    member,
  ] }
  const ui = createSessionHarness()
  const discussion = ui.render(ui.components.DiscussionAvatar, { member, name: member.name, role: member.role, board }, true)
  const avatarNode = ui.findAll(discussion, node => node.type === ui.components.Avatar)[0]
  assert.ok(avatarNode, 'the real discussion component resolves an avatar')
  assert.equal(avatarNode.props.model, coordinatorModel)
  assert.equal(avatarNode.props.inherited, true)
  const inherited = ui.render(ui.components.Avatar, avatarNode.props, true)
  const expected = avatarSvg(member.name, { size: 32, model: coordinatorModel })
  const legacyNameHash = avatarSvg(member.name, { size: 32 })
  assert.equal(inherited.props.dangerouslySetInnerHTML.__html, expected,
    'route-less member SVG is byte-identical to the coordinator model character')
  assert.notEqual(expected, legacyNameHash, 'this regression assertion must reject the old name-hash avatar')
  assert.equal(inherited.props.title, '@verifier-2 · avatar.inherited')

  const explicitMember = { ...member, route: { model: 'moma/deepseek-latest-flash' } }
  const explicitDiscussion = ui.render(ui.components.DiscussionAvatar, {
    member: explicitMember, name: member.name, role: member.role, board,
  }, true)
  const explicitNode = ui.findAll(explicitDiscussion, node => node.type === ui.components.Avatar)[0]
  assert.equal(explicitNode.props.model, 'moma/deepseek-latest-flash', 'an explicit member route still wins')
  assert.equal(explicitNode.props.inherited, false)

  const monitor = ui.render(ui.components.Avatar, { name: 'monitor', role: 'monitor', model: coordinatorModel, inherited: true }, true)
  assert.equal(monitor.props.dangerouslySetInnerHTML.__html, monitorAvatarSvg(32))
  assert.equal(monitor.props.title, 'avatar.monitor')
  const user = ui.render(ui.components.Avatar, { name: 'user', role: 'user', model: coordinatorModel, inherited: true }, true)
  assert.equal(user.props.dangerouslySetInnerHTML.__html, userAvatarSvg(32))
  assert.equal(user.props.title, 'avatar.user')
  const coordinator = ui.render(ui.components.Avatar, { name: 'coordinator', role: 'coordinator', model: coordinatorModel, inherited: true }, true)
  const coordinatorHtml = coordinator.props.dangerouslySetInnerHTML.__html
  assert.equal(coordinatorHtml, avatarSvg('any-other-member', { model: coordinatorModel, size: 48 }),
    'a coordinator running kimi must render the kimi character')
  assert.notEqual(coordinatorHtml, avatarSvg(0, { size: 48 }),
    'regression: the coordinator used to be pinned to variant 0 (DeepSeek) whatever the session model was')
})

test('an open confirmation belongs to its round, and the first round after an empty projection sends its ID', async () => {
  const calls = []
  const { render, components, findAll } = createSessionHarness(async (method, args) => {
    if (method === 'config') return { config: {} }
    calls.push({ method, ...args }); return {}
  })
  let board = null
  const show = () => render(components.SessionPage, { sessionId: 'S', useProjection: () => board })
  const stop = tree => findAll(tree, node => node.props?.icon === 'stop')[0]
  const confirm = tree => findAll(tree, node => node.props?.label === 'session.stop.confirm')[0]
  show()
  board = boardFixture()
  let tree = show()
  stop(tree).props.onClick()
  const old = confirm(show())
  assert.ok(old)
  await old.props.onConfirm()
  assert.deepEqual(calls, [{ method: 'stop', sessionId: 'S', boardId: board.id }])
  stop(show()).props.onClick()
  const stale = confirm(show())
  board = { ...board, id: 'new-round' }
  tree = show()
  assert.equal(confirm(tree), undefined)
  await stale.props.onConfirm()
  assert.equal(calls.length, 1)
  stop(tree).props.onClick()
  await confirm(show()).props.onConfirm()
  assert.equal(calls[1].boardId, 'new-round')
})

test('session and board scopes remount and clear sensitive unsent drafts', async () => {
  const { render, textarea, findAll, components, events } = createSessionHarness()
  let sessionId = 'session-A'
  const startCalls = []
  const startRun = async (key, endpoint, args) => { startCalls.push({ sessionId, key, endpoint, args }); return { ok: true } }
  const startProps = () => ({ sessionId, run: startRun, busyKey: '', error: null })
  let tree = render(components.StartBoard, startProps(), true)
  textarea(tree).props.onChange({ target: { value: 'private draft for A' } })
  tree = render(components.StartBoard, startProps())
  assert.equal(textarea(tree).props.value, 'private draft for A')
  sessionId = 'session-B'
  tree = render(components.StartBoard, startProps())
  assert.equal(textarea(tree).props.value, '', 'start draft must clear on the first render for another session')
  sessionId = 'session-A'
  tree = render(components.StartBoard, startProps())
  assert.equal(textarea(tree).props.value, '', 'switching back must not resurrect a previous session draft')
  sessionId = 'session-B'
  tree = render(components.StartBoard, startProps())
  textarea(tree).props.onChange({ target: { value: 'objective for B' } })
  tree = render(components.StartBoard, startProps())
  await findAll(tree, node => node.props?.icon === `network` && typeof node.props?.onClick === `function`)[0].props.onClick()
  assert.equal(startCalls.length, 1)
  assert.equal(startCalls[0].sessionId, 'session-B')
  assert.equal(startCalls[0].args.objective, 'objective for B')

  let boardId = 'board-A'
  const postCalls = []
  const postRun = async (key, endpoint, args) => { postCalls.push({ boardId, key, endpoint, args }); return { ok: true } }
  let lastBoardId, draftBook
  const composerProps = () => {
    if (lastBoardId !== boardId) { lastBoardId = boardId; draftBook = pure.createComposerDraftBook() }
    return { board: { id: boardId, members: [] }, run: postRun, busyKey: '', mode: 'public', setMode() {}, target: '', setTarget() {}, focusSignal: 0, draftBook }
  }
  tree = render(components.Composer, composerProps(), true)
  textarea(tree).props.onChange({ target: { value: 'unsent private message for A' } })
  tree = render(components.Composer, composerProps())
  assert.equal(textarea(tree).props.value, 'unsent private message for A')
  boardId = 'board-B'
  tree = render(components.Composer, composerProps())
  assert.equal(textarea(tree).props.value, '', 'composer must clear on the first render for another board')
  boardId = 'board-A'
  tree = render(components.Composer, composerProps())
  assert.equal(textarea(tree).props.value, '', 'switching back must not resurrect a previous board draft')
  boardId = 'board-B'
  tree = render(components.Composer, composerProps())
  textarea(tree).props.onChange({ target: { value: 'message for B' } })
  tree = render(components.Composer, composerProps())
  await findAll(tree, node => node.props?.className === `agy-composer-send`)[0].props.onClick()
  assert.equal(postCalls.length, 1)
  assert.equal(postCalls[0].boardId, 'board-B')
  assert.equal(postCalls[0].args.text, 'message for B')

  let projected = null
  tree = render(components.SessionPage, { sessionId: 'session-A', useProjection: () => projected }, true)
  assert.equal(tree.type, components.StartBoard)
  assert.equal(tree.props.key, 'start-session-A')
  projected = boardFixture()
  tree = render(components.SessionPage, { sessionId: 'session-A', useProjection: () => projected })
  findAll(tree, node => node.props?.className === 'agy-session-toolbar')[0].props.children[0].props.onChange('messages')
  assert.deepEqual({ ...events.at(-1).detail }, { sessionId: 'session-A', tab: 'messages' }, 'a tab switch broadcasts agy-swarm:tab')
  // 右侧栏形态：同一棵 SessionPage 只加 is-side-panel，四页签与事件同步照旧。
  const sideTree = render(components.SessionPage, { sessionId: 'session-A', useProjection: () => projected, sidePanel: true }, true)
  assert.match(sideTree.props.className, /agy-session is-side-panel/)
  assert.equal(sideTree.props['data-shape'], 'side-panel')
  const sideTabs = findAll(sideTree, node => Array.isArray(node.props?.items) && node.props.items.length === 4)[0]
  assert.ok(sideTabs, 'the panel keeps all four sub-page tabs')
  assert.deepEqual(Array.from(sideTabs.props.items, item => item.id), ['overview', 'messages', 'members', 'graph'])
  sideTabs.props.onChange('graph')
  assert.deepEqual({ ...events.at(-1).detail }, { sessionId: 'session-A', tab: 'graph' })
  sideTabs.props.onChange('messages')
  tree = render(components.SessionPage, { sessionId: 'session-A', useProjection: () => projected })
  let composer = findAll(tree, node => node.type === components.Composer)[0]
  assert.equal(composer.props.key, `composer-session-A-${projected.id}`)
  assert.ok(findAll(tree, node => node.type === components.MemberCard).every(node => node.props.key.startsWith(`member-session-A-${projected.id}-`)))
  composer.props.setMode('tell'); composer.props.setTarget('frontend')
  tree = render(components.SessionPage, { sessionId: 'session-B', useProjection: () => projected })
  tree = render(components.SessionPage, { sessionId: 'session-B', useProjection: () => projected })
  findAll(tree, node => node.props?.className === 'agy-session-toolbar')[0].props.children[0].props.onChange('messages')
  tree = render(components.SessionPage, { sessionId: 'session-B', useProjection: () => projected })
  composer = findAll(tree, node => node.type === components.Composer)[0]
  assert.equal(composer.props.key, `composer-session-B-${projected.id}`)
  assert.equal(composer.props.mode, 'public')
  assert.equal(composer.props.target, '')
  assert.ok(findAll(tree, node => node.type === components.MemberCard).every(node => node.props.key.startsWith(`member-session-B-${projected.id}-`)))

  const opened = []
  const openWhale = (...args) => { opened.push(args); return 'side' }
  tree = render(components.SidebarAction, { sessionId: 'session-A', tab: 'overview', openWhale }, true)
  const rowAction = findAll(tree, node => node.props?.className === 'agy-sidebar-action')[0]
  assert.equal(rowAction.props['aria-label'], 'sidebar.open.overview')
  assert.equal(rowAction.props['data-agy-swarm-tab'], 'overview')
  rowAction.props.onClick()
  assert.deepEqual(opened[0], ['session-A', 'overview'])
  let dismissed = 0
  tree = render(components.SidebarMenuAction, { sessionId: 'session-A', tab: 'messages', openWhale,
    useMenuOpenState: () => [true, () => { dismissed += 1 }] }, true)
  const menuAction = findAll(tree, node => node.props?.className === 'agy-sidebar-menu-item')[0]
  assert.equal(menuAction.props.role, 'menuitem')
  assert.equal(menuAction.props['data-agy-swarm-tab'], 'messages')
  menuAction.props.onClick()
  assert.equal(dismissed, 1)
  assert.deepEqual(opened[1], ['session-A', 'messages'])
})

function createSettingsHarness(remoteCall) {
  const componentStart = source.indexOf('function createComponents(')
  const componentEnd = source.indexOf('\nfunction apply(', componentStart)
  const snippet = source.slice(componentStart, componentEnd).replace(
    'return { SettingsPage, SessionPage, LivePanel, RunningSubagentsDock, CommandView, ModeRow, SidebarAction, SidebarMenuAction, TimelineOverview }',
    'return { SettingsPage, SessionPage, LivePanel, RunningSubagentsDock, CommandView, ModeRow, TaskTypePicker, TemplatePicker, Field, RouteSelect }',
  )
  let hooks = [], cursor = 0, pendingEffects = [], tree, language = 'zh'
  const depsChanged = (a, b) => !a || !b || a.length !== b.length || a.some((value, index) => !Object.is(value, b[index]))
  const React = {
    useState(initial) {
      const index = cursor++
      if (!hooks[index]) hooks[index] = { value: typeof initial === 'function' ? initial() : initial }
      const cell = hooks[index]
      return [cell.value, next => { cell.value = typeof next === 'function' ? next(cell.value) : next }]
    },
    useRef(initial) { const index = cursor++; if (!hooks[index]) hooks[index] = { value: { current: initial } }; return hooks[index].value },
    useEffect(create, deps) {
      const index = cursor++, previous = hooks[index]
      if (!previous || depsChanged(previous.deps, deps)) pendingEffects.push({ index, create, deps })
    },
    useMemo(create, deps) {
      const index = cursor++, previous = hooks[index]
      if (!previous || depsChanged(previous.deps, deps)) hooks[index] = { deps, value: create() }
      return hooks[index].value
    },
    useCallback(callback, deps) { return React.useMemo(() => callback, deps) },
    useId() { const index = cursor++; return `test-${index}` },
    createElement: (type, props, ...children) => ({ type, props: { ...(props ?? {}), children: children.flat(Infinity) } }),
    cloneElement(element, props, ...children) {
      return { ...element, props: { ...element.props, ...props, ...(children.length ? { children: children.flat(Infinity) } : {}) } }
    },
  }
  const factory = vm.runInNewContext(`(function(){${snippet}\nreturn createComponents})()`, { console, ...pure })
  const components = factory(React, key => key === 'settings.locale' ? language : key, remoteCall)
  const findAll = (node, predicate, found = []) => {
    if (node === null || node === undefined || typeof node !== 'object') return found
    if (Array.isArray(node)) { for (const child of node) findAll(child, predicate, found); return found }
    if (predicate(node)) found.push(node)
    findAll(node.props?.children, predicate, found)
    return found
  }
  const text = node => {
    if (node === null || node === undefined || typeof node === 'boolean') return ''
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(text).join(' ')
    return text(node.props?.children)
  }
  const render = () => {
    cursor = 0; pendingEffects = []
    tree = components.SettingsPage({})
    for (const effect of pendingEffects) {
      hooks[effect.index]?.cleanup?.()
      hooks[effect.index] = { deps: effect.deps, cleanup: effect.create() }
    }
    return tree
  }
  const flush = async () => {
    for (let index = 0; index < 8; index += 1) await Promise.resolve()
    return render()
  }
  const unmount = () => {
    for (const hook of hooks) hook?.cleanup?.()
    hooks = []; cursor = 0; pendingEffects = []; tree = undefined
  }
  return {
    render, flush, findAll, text, unmount,
    renderControl(name, props) {
      hooks = []; cursor = 0; pendingEffects = []
      tree = components[name](props)
      return tree
    },
    get tree() { return tree },
    setLanguage(value) { language = value; return render() },
    autoSwitch() { return findAll(tree, node => node.props?.label === 'settings.autoAssign')[0] },
    button(label) { return findAll(tree, node => typeof node.props?.onClick === 'function' && text(node) === label)[0] },
    rules() { return findAll(tree, node => node.type?.name === 'RuleEditor') },
    component(name) { return findAll(tree, node => node.type?.name === name)[0] },
  }
}

test('settings team CTA is idempotent across repeated clicks and double clicks', async () => {
  const remote = async key => {
    if (key === 'config') return { config: { quietMs: 30000, autoAssign: false, rules: [] } }
    if (key === 'options') return configurationOptions()
    throw new Error(`unused ${key}`)
  }
  const ui = createSettingsHarness(remote)
  ui.render(); await ui.flush()
  ui.component('TaskTypePicker').props.onChange(['frontend'])
  ui.component('TemplatePicker').props.onChange('fullstack')
  ui.render()
  ui.component('RouteFields').props.onChange({ provider: 'test', model: 'fast', reasoningEffort: '' })
  ui.render()
  ui.button('settings.createRule').props.onClick()
  ui.render()
  assert.equal(ui.rules().length, 1)
  assert.equal(ui.rules()[0].props.rule.name, '前端 · 前后端协同')
  assert.ok(ui.button('settings.viewRule'), 'the primary CTA must locate the existing team')
  ui.button('settings.viewRule').props.onClick()
  ui.button('settings.viewRule').props.onClick()
  ui.render()
  assert.equal(ui.rules().length, 1, 'repeated and double clicks must not append duplicate rules')
  assert.ok(ui.text(ui.tree).includes('settings.teamExists'))
})

test('settings access controls save exact entries and keep Host validation errors in their section', async () => {
  let payload
  const message = 'Model other/moma/kimi-k3.1-pro is blocked for this Whale Pod. Remove it from blockedModels or pick another model.'
  const remote = async (key, args) => {
    if (key === 'config') return { config: { quietMs: 30000, autoAssign: true, rules: [], blockedModels: [], maxWorkersPerRound: 8 } }
    if (key === 'options') return configurationOptions()
    if (key === 'saveConfig') { payload = args.config; throw new Error(message) }
    throw new Error(`unused ${key}`)
  }
  const ui = createSettingsHarness(remote)
  ui.render(); await ui.flush()
  // 黑名单不再是 Field + textarea，而是 BlockedModelPicker 直接管理条目数组。
  const blocked = ui.findAll(ui.tree, node => node.type?.name === 'BlockedModelPicker')[0]
  blocked.props.onChange(['other/moma/kimi-k3.1-pro'])
  const maximum = ui.findAll(ui.tree, node => node.type?.name === 'Field' && node.props?.path === 'maxWorkersPerRound')[0].props.children[0]
  maximum.props.onChange({ target: { value: '12', valueAsNumber: 12 } })
  ui.render()
  await ui.button('action.save').props.onClick(); await ui.flush()
  assert.deepEqual(Array.from(payload.blockedModels), ['other/moma/kimi-k3.1-pro'])
  assert.equal(payload.maxWorkersPerRound, 12)
  const section = ui.findAll(ui.tree, node => node.props?.['aria-label'] === 'settings.access')[0]
  assert.ok(ui.text(section).includes(message), 'the raw Host error remains visible in the access section')
  ui.unmount()
})

test('language switching localizes options without reloading or overwriting a dirty draft', async () => {
  const calls = []
  const remote = async key => {
    calls.push(key)
    if (key === 'config') return { config: { quietMs: 30000, autoAssign: false, rules: [] } }
    if (key === 'options') return configurationOptions()
    throw new Error(`unused ${key}`)
  }
  const ui = createSettingsHarness(remote)
  ui.render(); await ui.flush()
  ui.autoSwitch().props.onChange(true)
  ui.component('TaskTypePicker').props.onChange(['frontend'])
  ui.render()
  assert.equal(ui.autoSwitch().props.checked, true)
  ui.setLanguage('en')
  assert.equal(ui.autoSwitch().props.checked, true, 'language switching must preserve the dirty autoAssign value')
  assert.deepEqual(Array.from(ui.component('TaskTypePicker').props.selected), ['frontend'])
  assert.equal(ui.component('TaskTypePicker').props.options.find(item => item.id === 'frontend').label, 'Frontend')
  assert.deepEqual(calls, ['config', 'options'], 'language switching must not issue another config/options request')
})

test('a delayed save updates baseline without replacing edits made while saving', async () => {
  let resolveSave, savedPayload, savedBaseline
  const remote = async (key, args) => {
    if (key === 'config') return { config: { quietMs: 30000, autoAssign: false, rules: [] } }
    if (key === 'options') return configurationOptions()
    if (key === 'saveConfig') {
      savedPayload = args.config
      savedBaseline = args.baseline
      return new Promise(resolve => { resolveSave = () => resolve({ config: { ...savedPayload, maxWorkersPerRound: 3 } }) })
    }
    throw new Error(`unused ${key}`)
  }
  const ui = createSettingsHarness(remote)
  ui.render(); await ui.flush()
  ui.autoSwitch().props.onChange(true)
  ui.render()
  const saving = ui.button('action.save').props.onClick()
  ui.render()
  assert.equal(savedPayload.autoAssign, true)
  assert.equal(savedBaseline.autoAssign, false)
  ui.autoSwitch().props.onChange(false)
  ui.render()
  resolveSave(); await saving; ui.render()
  assert.equal(ui.autoSwitch().props.checked, false, 'the save response must not overwrite the newer draft')
  assert.ok(ui.text(ui.tree).includes('state.savedNewer'))
  assert.ok(ui.text(ui.tree).includes('state.dirty'))
  const maxWorkers = ui.findAll(ui.tree, node => node.type?.name === 'Field' && node.props.path === 'maxWorkersPerRound')[0]
  assert.equal(maxWorkers.props.children[0].props.value, 3, 'a later local edit must not roll back an unrelated server merge')
})

test('settings navigation restores dirty drafts and async config cannot overwrite them', async () => {
  let servedAutoAssign = false
  const remote = async (key, args) => {
    if (key === 'config') return { config: { quietMs: 30000, autoAssign: servedAutoAssign, rules: [] } }
    if (key === 'options') return configurationOptions()
    if (key === 'saveConfig') {
      servedAutoAssign = args.config.autoAssign
      return { config: args.config }
    }
    throw new Error(`unused ${key}`)
  }
  const ui = createSettingsHarness(remote)
  ui.render(); await ui.flush()
  ui.autoSwitch().props.onChange(true)
  ui.render()
  ui.unmount()

  // Simulate another editor changing the Host while this section is closed.
  servedAutoAssign = true
  ui.render()
  assert.ok(ui.text(ui.tree).includes('state.restored'), 'the recovery notice is visible before asynchronous loading finishes')
  await ui.flush()
  assert.equal(ui.autoSwitch().props.checked, true, 'the latest dirty draft survives settings navigation')
  assert.ok(ui.text(ui.tree).includes('state.dirty'), 'the asynchronous config response must not replace the stored baseline')
  assert.ok(ui.text(ui.tree).includes('state.restored'))

  // Closing the whole settings shell and reopening uses the same module-level store.
  ui.unmount(); ui.render(); await ui.flush()
  assert.equal(ui.autoSwitch().props.checked, true)
  assert.ok(ui.text(ui.tree).includes('state.restored'))

  ui.button('action.reset').props.onClick(); ui.render()
  assert.equal(ui.autoSwitch().props.checked, false)
  // 干净态不渲染保存条：重置后 state.clean 文案与保存按钮都不该在树里。
  assert.ok(!ui.text(ui.tree).includes('state.clean'))
  assert.equal(ui.findAll(ui.tree, node => node.type?.name === 'Button' && ui.text(node) === 'action.save').length, 0)
  ui.unmount(); ui.render(); await ui.flush()
  assert.equal(ui.autoSwitch().props.checked, true, 'a confirmed reset clears the store, so the next open uses Host config')
  assert.ok(!ui.text(ui.tree).includes('state.restored'))

  ui.autoSwitch().props.onChange(false); ui.render()
  await ui.button('action.save').props.onClick(); ui.render()
  assert.ok(!ui.text(ui.tree).includes('state.clean'))
  assert.equal(ui.findAll(ui.tree, node => node.type?.name === 'Button' && ui.text(node) === 'action.save').length, 0)
  ui.unmount(); servedAutoAssign = true; ui.render(); await ui.flush()
  assert.equal(ui.autoSwitch().props.checked, true)
  assert.ok(!ui.text(ui.tree).includes('state.restored'), 'a fully successful save leaves no dirty draft to restore')
  ui.unmount()
})

test('choice cards support roving keyboard focus and template radio semantics', () => {
  const ui = createSettingsHarness(async () => { throw new Error('unused') })
  const options = pure.prepareOptions({ ...configurationOptions(), providers: [] }, 'zh')
  let taskChanges = 0, focused = -1
  let tree = ui.renderControl('TaskTypePicker', {
    options: options.taskTypes, selected: ['frontend'], labelledBy: 'tasks-heading',
    onChange: () => { taskChanges += 1 },
  })
  let buttons = ui.findAll(tree, node => node.type === 'button' && node.props?.className === 'agy-choice-card')
  assert.equal(buttons.length, options.taskTypes.length)
  assert.equal(buttons.filter(button => button.props.tabIndex === 0).length, 1)
  assert.equal(buttons[0].props['aria-pressed'], true)
  buttons.forEach((button, index) => button.props.ref({ focus() { focused = index } }))
  let prevented = false
  buttons[0].props.onKeyDown({ key: 'ArrowRight', preventDefault() { prevented = true } })
  assert.equal(focused, 1)
  assert.equal(prevented, true)
  assert.equal(taskChanges, 0, 'arrow navigation must not unexpectedly toggle a task')
  buttons[1].props.onKeyDown({ key: 'End', preventDefault() {} })
  assert.equal(focused, buttons.length - 1)
  buttons.at(-1).props.onKeyDown({ key: 'ArrowRight', preventDefault() {} })
  assert.equal(focused, 0, 'arrow navigation wraps within the choice group')

  let templateChanges = []
  tree = ui.renderControl('TemplatePicker', {
    options: options.teamTemplates, roles: options.roles, selected: options.teamTemplates[0].id,
    taskTypes: [], labelledBy: 'template-heading', onChange: value => { templateChanges.push(value) },
  })
  assert.ok(ui.findAll(tree, node => node.props?.role === 'radiogroup').length)
  buttons = ui.findAll(tree, node => node.type === 'button' && node.props?.role === 'radio')
  assert.equal(buttons.length, options.teamTemplates.length)
  assert.equal(buttons.filter(button => button.props.tabIndex === 0).length, 1)
  assert.equal(buttons[0].props['aria-checked'], true)
  assert.equal(buttons[1].props['aria-checked'], false)
  buttons.forEach((button, index) => button.props.ref({ focus() { focused = index } }))
  buttons[0].props.onKeyDown({ key: 'ArrowDown', preventDefault() {} })
  assert.deepEqual(templateChanges, [options.teamTemplates[1].id])
  assert.equal(focused, 1)
  buttons[1].props.onKeyDown({ key: 'Home', preventDefault() {} })
  assert.deepEqual(templateChanges, [options.teamTemplates[1].id, options.teamTemplates[0].id])
  assert.equal(focused, 0)
  ui.unmount()
})

test('form controls connect labels, hints and error messages to the actual input', () => {
  const ui = createSettingsHarness(async () => { throw new Error('unused') })
  let tree = ui.renderControl('Field', {
    label: 'Alias', hint: 'Lowercase only', error: 'Invalid alias',
    children: { type: 'input', props: { id: 'external-input', 'aria-describedby': 'external-hint' } },
  })
  const label = ui.findAll(tree, node => node.type === 'label')[0]
  const input = ui.findAll(tree, node => node.type === 'input')[0]
  let error = ui.findAll(tree, node => node.props?.className === 'agy-field-error')[0]
  assert.equal(label.props.htmlFor, 'external-input')
  assert.equal(input.props.id, 'external-input')
  assert.ok(input.props['aria-describedby'].split(' ').includes('external-hint'))
  assert.equal(input.props['aria-errormessage'], error.props.id)

  tree = ui.renderControl('RouteSelect', {
    label: 'Model', value: '', onChange() {}, error: 'Required', path: 'rules.0.workers.0.model', children: [],
  })
  const select = ui.findAll(tree, node => node.type === 'select')[0]
  error = ui.findAll(tree, node => node.props?.className === 'agy-field-error')[0]
  assert.equal(select.props['aria-invalid'], true)
  assert.equal(select.props['aria-errormessage'], error.props.id)
  assert.ok(select.props['aria-describedby'].split(' ').includes(error.props.id))
  ui.unmount()
})

test('settings CSS covers intrinsic grids, narrow rule and worker layouts, and visible focus', () => {
  const css = source.match(/const CSS = `([\s\S]*?)`/)?.[1] ?? ''
  assert.ok(css)
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/i, 'colors must come from DSH theme tokens')
  assert.match(css, /\.agy-swarm summary:focus-visible/)
  // 开关必须是 DSH 原生视觉规格：轨道 36×20 + 2px 内边距、999px 圆角、橡胶滑块 16px + 16px 位移。
  assert.match(css, /\.agy-switch\{[^}]*width:36px;height:20px;margin:0;padding:2px;border:0;border-radius:999px/)
  assert.match(css, /\.agy-switch\[aria-checked=true\]\{background:var\(--dsw-alias-brand-primary\)\}/)
  assert.match(css, /\.agy-switch-thumb\{[^}]*width:16px;height:16px;border-radius:50%/)
  assert.match(css, /\.agy-switch\[aria-checked=true\] \.agy-switch-thumb\{transform:translate\(16px\)\}/)
  // 行布局与内置 TeamModeToggle 一致：34px 行高、gap 16、13px 字号、20px 行高。
  assert.match(css, /\.agy-mode-row\{[^}]*gap:16px;min-height:34px;margin:0;padding:0 8px/)
  assert.match(css, /\.agy-mode-label\{display:inline-flex;align-items:center;gap:4px;min-width:0\}/)
  assert.match(css, /\.agy-mode-info\{[^}]*width:20px;height:20px[^}]*color:var\(--dsw-alias-label-caption\)/)
  assert.match(source, /'mode\.infoLabel': `关于鲸群协作`/)
  assert.match(css, /\.agy-choice-grid\{grid-template-columns:repeat\(auto-fit,minmax\(210px,1fr\)\)/)
  assert.match(css, /\.agy-choice-card\[aria-checked=true\]/)
  assert.match(css, /\.agy-rule-controls\{/)
  assert.match(css, /\.agy-worker-head\{display:grid;grid-template-columns:28px minmax\(0,1fr\)/)
  const mediaStart = source.indexOf('@media(max-width:680px)')
  const mediaEnd = source.indexOf('@media(', mediaStart + 1)
  const mobileCss = source.slice(mediaStart, mediaEnd)
  assert.match(mobileCss, /grid-template-areas:"avatar identity action" "role role role"/)
  assert.match(mobileCss, /\.agy-rule-controls\{width:100%;justify-content:space-between\}/)
  assert.match(mobileCss, /\.agy-generated-match\{flex-direction:column\}/)
  assert.match(mobileCss, /\.agy-savebar>\.agy-settings-actions\{display:grid/)
})

test('narrow settings routes use one column and pending saves expose aria-busy', async () => {
  const mediaStart = source.indexOf('@media(max-width:680px)')
  const mediaEnd = source.indexOf('@media(', mediaStart + 1)
  const mobileCss = source.slice(mediaStart, mediaEnd)
  assert.match(mobileCss, /\.agy-route-fields[^{}]*\{[^}]*grid-template-columns:1fr/)

  let resolveSave
  const remote = async (key, args) => {
    if (key === 'config') return { config: { quietMs: 30000, autoAssign: false, rules: [] } }
    if (key === 'options') return configurationOptions()
    if (key === 'saveConfig') return new Promise(resolve => { resolveSave = () => resolve({ config: args.config }) })
    throw new Error(`unused ${key}`)
  }
  const ui = createSettingsHarness(remote)
  ui.render(); await ui.flush()
  ui.autoSwitch().props.onChange(true); ui.render()
  const saving = ui.button('action.save').props.onClick(); ui.render()
  const busyButtons = ui.findAll(ui.tree, node => node.type?.name === 'Button' && node.props.busy === true)
  assert.ok(busyButtons.length > 0)
  for (const button of busyButtons) {
    assert.equal(ui.text(button), 'action.saving')
    assert.equal(button.type(button.props).props['aria-busy'], true)
  }
  resolveSave(); await saving; ui.render()
  // 保存成功后回到干净态，保存条整个被移除，所以不再有 action.save 按钮。
  // aria-busy 的「进行中」证据在上面 busyButtons 那一段；条被移除后没有 idle 按钮可查。
  const idleButtons = ui.findAll(ui.tree, node => node.type?.name === 'Button' && ui.text(node) === 'action.save')
  assert.equal(idleButtons.length, 0)
  ui.unmount()
})

test('Provider catalog degradation preserves legacy routes and permits unrelated saves and retry', async () => {
  const existing = validConfig()
  let available = false, savedPayload
  const remote = async (key, args) => {
    if (key === 'config') return { config: existing }
    if (key === 'options') return available ? { ...configurationOptions(), providers: [{ id: 'test', name: 'Test provider' }] } :
      { ...configurationOptions(), providers: [], providerError: 'catalog offline' }
    if (key === 'saveConfig') { savedPayload = args.config; return { config: args.config } }
    throw new Error(`unused ${key}`)
  }
  const ui = createSettingsHarness(remote)
  ui.render(); await ui.flush()
  assert.ok(ui.findAll(ui.tree, node => node.props?.title === 'catalog.providersError').length)
  assert.equal(ui.rules().length, 1)
  assert.equal(ui.rules()[0].props.rule.workers[0].provider, existing.rules[0].workers[0].provider)
  assert.equal(ui.rules()[0].props.rule.workers[0].model, existing.rules[0].workers[0].model)
  assert.equal(ui.rules()[0].props.rule.workers[0].reasoningEffort, existing.rules[0].workers[0].reasoningEffort)
  ui.autoSwitch().props.onChange(false)
  ui.render()
  await ui.button('action.save').props.onClick(); ui.render()
  assert.equal(savedPayload.autoAssign, false)
  assert.equal(savedPayload.rules[0].workers[0].provider, existing.rules[0].workers[0].provider)
  assert.equal(savedPayload.rules[0].workers[0].model, existing.rules[0].workers[0].model)
  assert.equal(savedPayload.rules[0].workers[0].reasoningEffort, existing.rules[0].workers[0].reasoningEffort)
  available = true
  const alert = ui.findAll(ui.tree, node => node.props?.title === 'catalog.providersError')[0]
  await alert.props.onRetry(); ui.render()
  assert.equal(ui.rules()[0].props.providers.length, 1)
  assert.equal(ui.findAll(ui.tree, node => node.props?.title === 'catalog.providersError').length, 0)
})

// 0.7.1：显示名解析收敛到 memberLabel / memberIdentity / memberTitle 三个纯函数，
// 会话页、成员卡、消息板和关系图共用同一套顺序（快照 → 实时配置 → @别名）。
test('display name resolution prefers the board snapshot, then live config, then the alias', () => {
  const live = { refactorer: '重构优化', docs: '文档发布' }
  assert.equal(pure.memberLabel({ name: 'refactorer', displayName: '重构' }, live), '重构', '快照优先')
  assert.equal(pure.memberLabel({ name: 'refactorer' }, live), '重构优化', '快照为空时用实时配置')
  assert.equal(pure.memberLabel({ name: 'refactorer', displayName: '   ' }, live), '重构优化', '空字符串视为未设置')
  assert.equal(pure.memberLabel({ name: 'ghost' }, live), '', '两边都没有就返回空')
  assert.equal(pure.memberTitle({ name: 'ghost' }, live), '@ghost')
  assert.equal(pure.memberIdentity({ name: 'refactorer' }, live), '@refactorer · 重构优化')
  assert.equal(pure.memberIdentity({ name: 'ghost' }, live), '@ghost')
  assert.equal(pure.memberIdentity({ name: 'docs', displayName: '文档' }, null), '@docs · 文档', '没有 names 也能工作')
  // 协议标识永远保留：显示名不会替换 @别名
  assert.ok(pure.memberIdentity({ name: 'refactorer' }, live).startsWith('@refactorer'))
})

test('live config display names flatten to alias → label and fill only blanks', () => {
  const config = { rules: [
    { id: 'r1', workers: [{ name: 'ui', displayName: '界面设计' }, { name: 'api' }] },
    { id: 'r2', workers: [{ name: 'qa', displayName: '独立验收' }, { name: 'ui', displayName: '重复不覆盖' }] },
  ] }
  assert.deepEqual({ ...pure.collectDisplayNames(config) }, { ui: '界面设计', qa: '独立验收' })
  assert.deepEqual({ ...pure.collectDisplayNames(null) }, {})

  const roles = [{ id: 'refactorer', label: '重构工程师' }, { id: 'docs', label: '文档工程师' }]
  const draft = { rules: [
    { id: 'r1', workers: [
      { name: 'refactorer', role: 'refactorer', displayName: '' },
      { name: 'docs', role: 'docs', displayName: '我的文档名' },
      { name: 'custom', role: 'ghost-role' },
      { name: 'blank', displayName: '  ' },
    ] },
  ] }
  const filled = pure.fillDisplayNames(draft, roles)
  assert.equal(filled.filled, 1, '只补空值 + 已知角色')
  assert.equal(filled.config.rules[0].workers[0].displayName, '重构工程师')
  assert.equal(filled.config.rules[0].workers[1].displayName, '我的文档名', '手填的名字不被覆盖')
  assert.equal('displayName' in filled.config.rules[0].workers[2], false)
  assert.equal(filled.config.rules[0].workers[3].displayName, '  ', '未知角色不动')
  // 幂等：补齐后再算一次没有可补的
  assert.equal(pure.fillDisplayNames(filled.config, roles).filled, 0)
})

test('new workers inherit the role label as display name and keep custom names on role change', () => {
  const role = { id: 'refactorer', alias: 'refactorer', label: '重构工程师', brief: 'Refactor safely.' }
  const created = pure.createWorker(role, { provider: 'gateway', model: 'm1' }, [])
  assert.equal(created.displayName, '重构工程师')
  assert.equal(created.name, 'refactorer')
  // 空名字 → 跟着角色走
  const switched = pure.withWorkerRole(created, { id: 'tester', alias: 'tester', label: '测试工程师', brief: 'Test.' }, [], false, '重构工程师')
  assert.equal(switched.displayName, '测试工程师')
  // 手填的名字 → 角色切换不覆盖
  const custom = pure.withWorkerRole({ ...created, displayName: '我的重构' }, { id: 'tester', alias: 'tester', label: '测试工程师', brief: 'Test.' }, [], false, '重构工程师')
  assert.equal(custom.displayName, '我的重构')
  // reset 语义：名字/简报跟着角色重置，显示名也回到角色名
  const reset = pure.withWorkerRole({ ...created, name: 'other', displayName: '我的重构' }, role, [], true, '重构工程师')
  assert.equal(reset.name, 'refactorer')
  assert.equal(reset.displayName, '重构工程师')
})

test('panel graph hugs its content: no dead band above the first row', () => {
  const make = (count) => {
    const board = boardFixture()
    const workers = Array.from({ length: count }, (_, index) => ({
      id: `w${index}`, name: `worker-${index}`, role: 'worker', brief: `Task ${index}`, reviewer: 'verifier',
      started: true, state: 'waiting', cursor: 0, report: 0, verdict: 'pending',
    }))
    return { ...board, members: [...board.members.filter(m => m.role !== 'worker'), ...workers] }
  }
  for (const count of [0, 1, 2, 3, 5, 8]) {
    const model = pure.buildHoneycomb(make(count), 4, {})
    const nodes = [model.coordinator, ...model.tasks]
    const top = Math.min(...nodes.map(node => node.y - node.ry))
    const bottom = Math.max(...nodes.map(node => node.y + node.ry + node.labelHeight))
    assert.ok(top >= 16 && top <= 40, `${count} 位执行者时顶部留白 ${top}px 越界（应在 16–40）`)
    assert.ok(model.height - bottom >= 8 && model.height - bottom <= 40, `${count} 位执行者时底部留白 ${model.height - bottom}px 越界`)
    // 协调者必须在工作线纵向中点，不能悬在整块内容上方
    const rows = model.tasks.filter(node => node.kind === 'task').map(node => node.y)
    if (rows.length) {
      assert.equal(Math.round(model.coordinator.y), Math.round((Math.min(...rows) + Math.max(...rows)) / 2), `${count} 位执行者时协调者未居中`)
    }
    for (const node of nodes) {
      assert.ok(node.x - node.rx >= 0 && node.x + node.rx <= model.width, `节点 ${node.id} 横向越界`)
    }
  }
  // 有监控者时也不能把整排工作线整体下推（历史 307px 顶部空白的直接原因）
  const board = make(5)
  const withMonitor = pure.buildHoneycomb(board, 4, {})
  const noMonitor = pure.buildHoneycomb({ ...board, members: board.members.filter(m => m.role !== 'monitor') }, 4, {})
  const firstTaskY = model => Math.min(...model.tasks.filter(node => node.kind === 'task').map(node => node.y))
  assert.ok(Math.abs(firstTaskY(withMonitor) - firstTaskY(noMonitor)) < 1e-9, '监控者不应改变工作线起始行')
})

// 0.7.1 真机反馈：概览显示 4/5 完成，关系图却显示 2/4·等待、已完成 0/5。
// 根因是「验收通过」的 review 帖 `to` 是协调者，而工作线判定只看收件人，于是永远匹配不到。
test('a pass review addressed to the coordinator still completes the workline', () => {
  const worker = { id: 'w1', name: 'tester', role: 'worker', brief: 'Test packages', state: 'waiting',
    started: true, cursor: 0, report: 3, verdict: 'pass', reviewer: 'verifier' }
  const posts = [
    { no: 1, at: '2026-12-10T00:00:00Z', from: 'coordinator', to: ['tester'], kind: 'brief', text: 'Test packages' },
    { no: 2, at: '2026-12-10T00:01:00Z', from: 'tester', to: ['verifier'], kind: 'report', text: '[done] tests are green' },
    // 通过时收件人是协调者，只有返工才发给执行者
    { no: 3, at: '2026-12-10T00:02:00Z', from: 'verifier', to: ['coordinator'], kind: 'review', text: '@tester #2 [pass] verified' },
  ]
  const live = pure.worklineFor(worker, posts)
  assert.equal(live.done, 4, '简报 + 报告 + 评审 + 通过 = 4/4')
  assert.equal(live.total, 4)
  assert.equal(live.passed, true)
  // 回放：只放到第 2 帖时必须停在 2/4，不能提前算通过
  const replayed = pure.worklineFor(worker, posts.slice(0, 2))
  assert.equal(replayed.done, 2)
  assert.equal(replayed.passed, false)
  // 返工帖（发给执行者）算「已评审」但不算通过
  const changes = pure.worklineFor(worker, [...posts.slice(0, 2),
    { no: 3, at: '2026-12-10T00:02:00Z', from: 'verifier', to: ['tester'], kind: 'review', text: '@tester #2 [changes] fix it' }])
  assert.equal(changes.done, 3)
  assert.equal(changes.passed, false)
})

test('a similarly named alias does not steal another worker review', () => {
  const worker = { id: 'w1', name: 'test', role: 'worker', brief: 'b', state: 'waiting', started: true, cursor: 0, report: 2, verdict: 'pending' }
  const posts = [
    { no: 1, at: '2026-12-10T00:00:00Z', from: 'coordinator', to: ['test'], kind: 'brief', text: 'b' },
    { no: 2, at: '2026-12-10T00:01:00Z', from: 'test', to: ['verifier'], kind: 'report', text: 'done' },
    { no: 3, at: '2026-12-10T00:02:00Z', from: 'verifier', to: ['coordinator'], kind: 'review', text: '@tester #2 [pass] wrong worker' },
  ]
  const line = pure.worklineFor(worker, posts)
  assert.equal(line.passed, false, '@tester 不能算到 @test 头上')
  assert.equal(line.done, 2)
})

test('panel graph completion matches the overview once pass reviews are counted', () => {
  const board = boardFixture()
  const workers = [['tester', 'pass'], ['reviewer', 'pass'], ['researcher', 'pending']].map(([name, verdict], index) => ({
    id: `w${index}`, name, role: 'worker', brief: `Task for ${name}`, reviewer: 'verifier',
    started: true, state: 'waiting', cursor: 0, report: verdict === 'pass' ? 4 + index : 0, verdict,
  }))
  const posts = [
    { no: 1, from: 'coordinator', to: ['tester'], kind: 'brief', text: 'Task for tester' },
    { no: 2, from: 'coordinator', to: ['reviewer'], kind: 'brief', text: 'Task for reviewer' },
    { no: 3, from: 'coordinator', to: ['researcher'], kind: 'brief', text: 'Task for researcher' },
    { no: 4, from: 'tester', to: ['verifier'], kind: 'report', text: 'done' },
    { no: 5, from: 'reviewer', to: ['verifier'], kind: 'report', text: 'done' },
    { no: 6, from: 'verifier', to: ['coordinator'], kind: 'review', text: '@tester #4 [pass] ok' },
    { no: 7, from: 'verifier', to: ['coordinator'], kind: 'review', text: '@reviewer #5 [pass] ok' },
  ]
  const model = { ...board, members: [...board.members.filter(m => m.role !== 'worker'), { id: 'v', name: 'verifier', role: 'verifier', state: 'waiting' }, ...workers], posts }
  const honeycomb = pure.buildHoneycomb(model, posts.length, {})
  const overviewPassed = workers.filter(worker => pure.worklineFor(worker, posts).passed).length
  assert.equal(overviewPassed, 2)
  assert.equal(honeycomb.coordinator.completed, overviewPassed, '协调者节点的已完成数必须等于概览统计')
  assert.equal(honeycomb.coordinator.total, 3)
  assert.equal(pure.boardStats(model).passed, overviewPassed, '字段口径与帖子口径也一致')
})

// 概览顶部曾经把同一段话印两遍：大标题（= objective 首行前 90 字）与下面那行「目标」正文。
test('the overview only shows the objective when it adds information beyond the title', () => {
  // 短目标：标题就是全文 → 不再重复印
  assert.equal(pure.objectiveTailOf('不急，我刚才用讨论板时有个想法', '不急，我刚才用讨论板时有个想法'), '')
  // 长目标：标题是前 90 字的截断 → 只补剩余的尾巴
  const long = '把最近半年没有提交或者已经失效的代码仓库删掉，先列出候选清单，逐个人工确认后再删除，'
  const title = long.slice(0, 40)
  assert.equal(pure.objectiveTailOf(title, long), `…${long.slice(40)}`)
  // 自定义标题（swarm_assign 的 title）：仍然完整显示目标
  assert.equal(pure.objectiveTailOf('我的标题', long), long)
  // 空值兜底
  assert.equal(pure.objectiveTailOf('', '只有目标'), '只有目标')
  assert.equal(pure.objectiveTailOf('只有标题', ''), '')
})

// v0.7.8 评审 P2：报告重交后，旧评审不能继续算「已通过」。
test('a review only counts for the report it reviewed', () => {
  const worker = { id: 'w1', name: 'tester', role: 'worker', brief: 'Test packages', state: 'waiting',
    started: true, cursor: 0, report: 6, verdict: 'pending', reviewer: 'verifier' }
  const posts = [
    { no: 1, at: '2026-12-10T00:00:00Z', from: 'coordinator', to: ['tester'], kind: 'brief', text: 'Test packages' },
    { no: 4, at: '2026-12-10T00:01:00Z', from: 'tester', to: ['verifier'], kind: 'report', text: 'first delivery' },
    { no: 5, at: '2026-12-10T00:02:00Z', from: 'verifier', to: ['coordinator'], kind: 'review', text: '@tester #4 [pass] ok' },
    { no: 6, at: '2026-12-10T00:03:00Z', from: 'tester', to: ['verifier'], kind: 'report', text: 'second delivery' },
  ]
  const stale = pure.worklineFor(worker, posts)
  assert.equal(stale.passed, false, '评审针对 #4，新报告 #6 不能沿用「已通过」')
  assert.equal(stale.done, 2, '只算简报 + 最新报告')
  // 新报告的新评审才算数
  const fresh = pure.worklineFor(worker, [...posts,
    { no: 7, at: '2026-12-10T00:04:00Z', from: 'verifier', to: ['coordinator'], kind: 'review', text: '@tester #6 [pass] ok' }])
  assert.equal(fresh.done, 4)
  assert.equal(fresh.passed, true)
  // 返工评审（发给执行者）对当前报告有效，但不算通过
  const changes = pure.worklineFor(worker, [...posts,
    { no: 7, at: '2026-12-10T00:04:00Z', from: 'verifier', to: ['tester'], kind: 'review', text: '@tester #6 [changes] fix it' }])
  assert.equal(changes.done, 3)
  assert.equal(changes.passed, false)
})

test('handoff exposes the exact pending range and only allows an eligible member to resume', () => {
  const worker = { id: 'worker-id', name: 'tester', role: 'worker', brief: 'Test packages', briefNo: 2,
    state: 'paused', started: false, cursor: 2, report: 0, verdict: 'pending', reviewer: 'verifier', fault: 'capacity' }
  const verifier = { id: 'verifier-id', name: 'verifier', role: 'verifier', brief: 'Verify', state: 'waiting', started: false, cursor: 0, report: 0, verdict: 'pending' }
  const board = {
    id: 'board-id', title: 'Test', objective: 'Test the UI', phase: 'active',
    members: [{ id: 'root', name: 'coordinator', role: 'coordinator', state: 'waiting', brief: '' }, worker, verifier],
    posts: [
      { no: 1, at: '2026-12-10T00:00:00Z', from: 'user', to: ['coordinator'], kind: 'goal', text: 'Test the UI' },
      { no: 2, at: '2026-12-10T00:01:00Z', from: 'coordinator', to: ['tester'], kind: 'brief', text: 'Test packages', fact: { type: 'brief', memberId: 'worker-id', brief: 'Test packages', reviewer: 'verifier' } },
      { no: 3, at: '2026-12-10T00:02:00Z', from: 'coordinator', to: ['tester'], kind: 'post', text: 'Continue when capacity is available.' },
      { no: 4, at: '2026-12-10T00:03:00Z', from: 'coordinator', to: ['verifier'], kind: 'brief', text: 'Verify independently', fact: { type: 'brief', memberId: 'verifier-id', brief: 'Verify independently' } },
    ],
  }
  assert.deepEqual(Array.from(pure.pendingForMember(board, worker).map(post => post.no)), [3])
  assert.deepEqual(Array.from(pure.pendingForMember(board, verifier)), [], 'a verifier brief alone does not activate before real work')
  const info = pure.memberBlockInfo(board, worker)
  assert.equal(info.reason, 'paused')
  assert.equal(info.canRecover, true)
  assert.equal(info.cursor, 2)
  assert.equal(info.briefNo, 2)
  assert.deepEqual({ ...info.ticket }, { cursor: 2, briefNo: 2, reportNo: 0, verdict: 'pending', through: 3 })
  const waiting = { ...worker, state: 'waiting' }
  const receipt = { status: 'queued', through: 3, expected: info.ticket }
  const progress = changed => pure.currentRecovery(receipt, changed, pure.memberBlockInfo(board, changed))
  assert.equal(progress(waiting).status, 'queued')
  assert.equal(progress({ ...waiting, cursor: 3 }).status, 'accepted')
  assert.equal(progress({ ...waiting, briefNo: 5 }), null)
  assert.equal(progress({ ...waiting, state: 'killed' }), null)
  assert.equal(progress({ ...waiting, cursor: 4 }), null)
  assert.equal(pure.memberBlockInfo(board, { ...worker, state: 'working' }).canRecover, false)
  assert.equal(pure.memberBlockInfo(board, { ...worker, state: 'waiting', deliveryHold: 'capacity' }).reason, 'capacity')
  const items = pure.handoffItems(board)
  assert.equal(items.length, 1)
  assert.equal(items[0].member.name, 'tester')
  assert.deepEqual(Array.from(items[0].pendingNos), [3])
  assert.equal(items[0].openBrief, 2)
  const chain = pure.deliveryChain(board, worker)
  assert.equal(chain.briefNo, 2)
  assert.equal(chain.brief.text, 'Test packages')
  assert.deepEqual(Array.from(chain.missing), ['report', 'review'])
  const summary = pure.deliverySummary(board, worker)
  assert.equal(summary, pure.deliverySummary(board, worker), 'copy and export use one stable payload')
  assert.match(summary, /Brief: #2/)
  assert.match(summary, /Missing evidence: report, review/)
  assert.doesNotMatch(summary, /undefined/)
})

test('delivery details and handoff share verified brief-report-review facts', () => {
  const worker = { id: 'worker-id', name: 'tester', role: 'worker', brief: 'Test packages', briefNo: 2,
    state: 'waiting', started: true, cursor: 4, report: 3, verdict: 'pass', reviewer: 'verifier' }
  const verifier = { id: 'verifier-id', name: 'verifier', role: 'verifier', brief: 'Verify', state: 'waiting', started: true, cursor: 4, report: 0, verdict: 'pending' }
  const posts = [
    { no: 1, at: '2026-12-10T00:00:00Z', from: 'user', to: ['coordinator'], kind: 'goal', text: 'Test the UI' },
    { no: 2, at: '2026-12-10T00:01:00Z', from: 'coordinator', to: ['tester'], kind: 'brief', text: 'Test packages', fact: { type: 'brief', memberId: 'worker-id', brief: 'Test packages', reviewer: 'verifier' } },
    { no: 3, at: '2026-12-10T00:02:00Z', from: 'tester', to: ['verifier'], kind: 'report', text: 'All tests pass', fact: { type: 'report', memberId: 'worker-id', briefNo: 2, reviewer: 'verifier' } },
    { no: 4, at: '2026-12-10T00:03:00Z', from: 'verifier', to: ['coordinator'], kind: 'review', text: '@tester #3 [pass] checked', fact: { type: 'review', memberId: 'worker-id', workerName: 'tester', reviewerId: 'verifier-id', briefNo: 2, reportNo: 3, verdict: 'pass', evidence: 'checked' } },
  ]
  const board = { id: 'board-id', title: 'Test', objective: 'Test the UI', phase: 'complete', members: [{ id: 'root', name: 'coordinator', role: 'coordinator', state: 'waiting', brief: '' }, worker, verifier], posts }
  const chain = pure.deliveryChain(board, worker)
  assert.equal(chain.brief.no, 2)
  assert.equal(chain.report.no, 3)
  assert.equal(chain.review.no, 4)
  assert.equal(chain.verdict, 'pass')
  assert.deepEqual(Array.from(chain.missing), [])
  assert.equal(pure.memberBlockInfo(board, worker).canRecover, false)
  assert.equal(pure.handoffItems(board).length, 0)
  const action = pure.nextRoundAction({ ...board, phase: 'active' }, [worker], pure.indexHistory(board))
  assert.equal(action.key, 'finish')
  assert.match(pure.deliverySummary(board, worker), /Verdict: pass/)
  assert.match(pure.deliverySummary(board, worker), /Reviewer: @verifier/)
})

test('fullscreen geometry keeps labels inside the canvas at the actual staffing limit', () => {
  for (const workers of [1, 2, 4, 8, 16, 32]) {
    const board = boardFixture()
    board.posts = []
    board.members = board.members.filter(item => ['coordinator', 'monitor'].includes(item.role))
    for (let i = 0; i < workers; i++) {
      const reviewer = 'verifier-' + Math.floor(i / 4)
      if (i % 4 === 0) board.members.push({ name: reviewer, role: 'verifier', state: 'waiting' })
      board.members.push({ name: 'test-' + i, role: 'worker', reviewer, state: 'waiting', verdict: 'pending' })
    }
    for (const [width, height] of [[380, 600], [800, 520], [1100, 720], [1600, 900]]) {
      const graph = pure.buildHoneycomb(board, null, { compact: width < 640, box: { width, height } })
      const nodes = [graph.coordinator, ...graph.tasks]
      assert.equal(nodes.length, board.members.length)
      for (const [index, node] of nodes.entries()) {
        assert.ok(node.x >= node.rx && node.x + node.rx <= graph.width)
        assert.ok(node.y >= node.ry && node.y + node.ry + node.labelHeight <= graph.height)
        for (const other of nodes.slice(index + 1)) {
          if (Math.abs(node.x - other.x) >= node.rx + other.rx) continue
          const upper = node.y < other.y ? node : other
          assert.ok(Math.abs(node.y - other.y) >= node.ry + other.ry + upper.labelHeight,
            workers + ' workers, ' + width + 'px: ' + node.id + ' overlaps ' + other.id)
        }
      }
    }
  }
})

test('handoff separates returned work from unsigned reports and includes every outstanding review', () => {
  const verifier = { id: 'v', name: 'verifier', role: 'verifier', state: 'waiting', started: true, cursor: 7 }
  const board = { phase: 'active', members: [verifier], posts: [] }
  for (const name of ['left', 'right', 'back']) {
    board.posts.push({ no: board.posts.length + 1, kind: 'brief', text: 'Check ' + name, from: 'coordinator', to: [name] })
    board.posts.push({ no: board.posts.length + 1, kind: 'report', from: name, to: ['verifier'], text: name + ' results' })
    board.members.push({ id: name, name, reviewer: 'verifier', role: 'worker', cursor: 7,
      report: board.posts.length, verdict: name === 'back' ? 'changes' : 'pending', state: 'waiting' })
  }
  board.posts.push({ no: 7, kind: 'review', from: 'verifier', to: ['back'], text: '@back #6 [changes] update tests' })
  const items = pure.handoffItems(board)
  assert.deepEqual(Array.from(items, item => item.member.name), ['verifier', 'back'])
  assert.deepEqual(Array.from(items[0].unsignedReports), [2, 4])
  assert.equal(items[1].openBrief, 5)
  assert.equal(items[1].unsignedReports.length, 0)
  assert.equal(pure.handoffItems({ ...board, phase: 'stopped' }).length, 0)
})

test('a signed delivery continues to identify the actual signer after reassignment', () => {
  const worker = { name: 'w', id: 'w', role: 'worker', report: 2, verdict: 'pass', reviewer: 'verifier-2' }
  const board = { members: [worker, { name: 'verifier', role: 'verifier', id: 'v', state: 'killed' }], posts: [
    { no: 1, from: 'coordinator', to: ['w'], kind: 'brief', text: 'Do it' },
    { no: 2, from: 'w', to: ['verifier'], kind: 'report', text: 'Done' },
    { no: 3, from: 'verifier', to: ['coordinator'], kind: 'review', text: '@w #2 [pass] reviewed' },
    { no: 4, from: 'coordinator', to: [], kind: 'notice', text: 'Retired @verifier',
      fact: { type: 'retire', memberId: 'v', workers: ['w'], nextReviewer: 'verifier-2' } },
  ] }
  assert.equal(pure.deliveryChain(board, worker).reviewer, 'verifier')
  assert.match(pure.deliverySummary(board, worker), /Reviewer: @verifier\n/)
})

test('an orphaned pending report remains visible as an evidence gap, not a new review', () => {
  const worker = { id: 'w', name: 'worker', role: 'worker', cursor: 6, reviewer: 'verifier',
    state: 'waiting', verdict: 'pending', briefNo: 1, brief: 'Test', report: 6 }
  const verifier = { id: 'v', name: 'verifier', role: 'verifier', cursor: 6, state: 'waiting' }
  const board = { phase: 'active', members: [worker, verifier], posts: [
    { no: 1, kind: 'brief', text: 'Test', from: 'coordinator', to: ['worker'] },
  ] }
  assert.equal(pure.deliveryChain(board, worker).verdict, 'unverified')
  assert.equal(pure.nextRoundAction(board, [worker], pure.indexHistory(board)).key, 'unverified')
  assert.equal(pure.memberBlockInfo(board, worker).reason, 'unverified')
  assert.equal(pure.memberBlockInfo(board, verifier).waiting.length, 0)
  const items = pure.handoffItems(board)
  assert.equal(items.length, 1)
  assert.equal(items[0].unverified, true)
  assert.equal(items[0].member, worker)
})

test('Host and settings agree on inheritance, partial routes and trimmed exact blacklist keys', () => {
  const config = validConfig()
  const worker = config.rules[0].workers[0]
  for (const [provider, model, reasoningEffort, blockedModels, code] of [
    ['', '', '', [], ''],
    ['gateway', '', '', [], 'required'],
    ['', 'fast', '', [], 'required'],
    ['', '', 'max', [], 'effortRequiresRoute'],
    ['gateway', 'org/fast', 'max', [' gateway / org/fast '], 'routeBlocked'],
    ['gateway', 'org/fast', 'max', [' gateway / org/Fast '], ''],
  ]) {
    Object.assign(worker, { provider, model, reasoningEffort })
    config.blockedModels = blockedModels
    const issues = pure.validateConfig(config)
    const clean = JSON.parse(JSON.stringify(pure.cleanConfig(config)))
    if (code) {
      assert.ok(issues.some(issue => issue.code === code))
      assert.throws(() => hostNormalizeConfig(clean))
    } else {
      assert.equal(issues.length, 0)
      const normalized = hostNormalizeConfig(clean)
      assert.deepEqual(normalized.blockedModels, clean.blockedModels)
      assert.equal(normalized.rules[0].workers[0].provider, provider)
    }
  }
})

test('settings can create, save and reopen an inherited team without a model catalog', async () => {
  let stored = hostNormalizeConfig(), saves = 0
  const remote = async (key, args) => {
    if (key === 'config') return { config: structuredClone(stored) }
    if (key === 'options') return configurationOptions()
    if (key === 'saveConfig') {
      saves++
      stored = hostNormalizeConfig(JSON.parse(JSON.stringify(args.config)))
      return { config: stored }
    }
    throw new Error('Unexpected catalog request ' + key)
  }
  const ui = createSettingsHarness(remote)
  ui.render(); await ui.flush()
  ui.component('TaskTypePicker').props.onChange(['frontend'])
  ui.component('TemplatePicker').props.onChange('fullstack')
  ui.render()
  assert.ok(!ui.button('settings.createRule').props.disabled)
  ui.button('settings.createRule').props.onClick()
  ui.render()
  await ui.button('action.save').props.onClick(); await ui.flush()
  assert.equal(saves, 1)
  assert.ok(stored.rules[0].workers.length)
  assert.ok(stored.rules[0].workers.every(worker => !worker.provider && !worker.model && !worker.reasoningEffort))
  const reopened = createSettingsHarness(remote)
  reopened.render(); await reopened.flush()
    assert.equal(reopened.rules().length, 1)
    assert.equal(reopened.rules()[0].props.rule.id, stored.rules[0].id)
  })

// 0.9.9：会话面板（conversation.session.panel.section）与子代理 footer 原来挂的是整块
// LegacyBoard（三页签 + 搜索 + 完整消息流），和「鲸群」视图、右栏标签重复且吃掉高度。
// 现在两处都只画一行状态条，点击开右栏标签；拿不到会话时退化成不可点的纯展示。
test('会话面板与子代理 footer 只画一行鲸群状态，点击开右栏标签', () => {
  const ui = createSessionHarness(async () => ({ config: {} }))
  const board = boardFixture()
  const opened = []
  const rendered = ui.render(ui.components.LivePanel, {
    useProjection: key => key === `agySwarm` ? board : undefined,
    sessionId: 'session-A',
    openWhale: (sessionId, tab) => { opened.push([sessionId, tab]); return 'side' },
  }, true)
  assert.equal(rendered.type, 'button', 'the strip is one clickable line, not a board')
  assert.match(rendered.props.className, /agy-strip/)
  assert.equal(rendered.props.disabled, false)
  assert.equal(rendered.props['data-phase'], 'active')
  // 整块讨论板不该再出现：页签栏（>=3 项）、筛选栏、消息流都没有
  assert.equal(ui.findAll(rendered, node => Array.isArray(node.props?.items) && node.props.items.length >= 3).length, 0)
  rendered.props.onClick()
  assert.deepEqual(opened, [['session-A', 'overview']])

  // footer 槽位可能不给 sessionId：用 resolveSessionId 兜底，仍然可点且指向屏幕上的会话
  const fallback = ui.render(ui.components.LivePanel, {
    useProjection: key => key === `agySwarm` ? board : undefined,
    openWhale: (sessionId, tab) => { opened.push([sessionId, tab]) },
    resolveSessionId: () => 'session-B',
  }, true)
  fallback.props.onClick()
  assert.deepEqual(opened[1], ['session-B', 'overview'])

  // 完全没有会话线索时不渲染死按钮
  const inert = ui.render(ui.components.LivePanel, {
    useProjection: key => key === `agySwarm` ? board : undefined,
  }, true)
  assert.equal(inert.props.disabled, true)
  assert.equal(ui.render(ui.components.LivePanel, { useProjection: () => undefined }, true), null,
    'no board means no placeholder at all')
})
