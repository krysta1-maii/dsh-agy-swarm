import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LIVE_WINDOW_MS, boardIsLive, looksLikeConfirmation, objectiveOf } from '../src/auto.js'

const NOW = Date.parse('2026-12-10T12:00:00Z')
const board = (overrides = {}) => ({
  id: 'b1', phase: 'active',
  members: [
    { id: 'c', name: 'coordinator', role: 'coordinator', state: 'working' },
    { id: 'm', name: 'monitor', role: 'monitor', state: 'waiting' },
    { id: 'w', name: 'tester', role: 'worker', state: 'waiting', report: 0, verdict: 'pending' },
  ],
  posts: [{ no: 1, at: '2026-12-10T11:58:00Z', from: 'user', to: ['coordinator'], kind: 'goal', text: 'x' }],
  ...overrides,
})

test('a board is live only while a child runs or it saw activity recently', () => {
  // 协调者自己的 state 恒为 working（宿主每轮都把它标成跑动），不能当作这一轮还在进行
  assert.equal(boardIsLive(board({ posts: [{ no: 1, at: '2026-12-10T11:00:00Z' }] }), NOW), false)
  // 有 worker 在跑 → 还在进行
  assert.equal(boardIsLive(board({ members: [
    { id: 'c', name: 'coordinator', role: 'coordinator', state: 'working' },
    { id: 'w', name: 'tester', role: 'worker', state: 'working' },
  ], posts: [{ no: 1, at: '2026-12-10T11:00:00Z' }] }), NOW), true)
  // 最近窗口内有动态 → 还在进行
  const recent = board({ posts: [{ no: 1, at: new Date(NOW - 30_000).toISOString() }] })
  assert.equal(boardIsLive(recent, NOW), true)
  const old = board({ posts: [{ no: 1, at: new Date(NOW - LIVE_WINDOW_MS - 1).toISOString() }] })
  assert.equal(boardIsLive(old, NOW), false)
  // 非 active 的 board 一律不拦
  assert.equal(boardIsLive({ ...old, phase: 'complete' }, NOW), false)
  assert.equal(boardIsLive({ ...old, phase: 'stopped' }, NOW), false)
  assert.equal(boardIsLive(null, NOW), false)
  // 配置的 quietMs 更大时按它算
  assert.equal(boardIsLive(board({ posts: [{ no: 1, at: new Date(NOW - 100_000).toISOString() }] }), NOW, 600_000), true)
  // 没有帖子（刚建队）视为活动
  assert.equal(boardIsLive({ ...board({ posts: [] }) }, NOW), false)
})

test('objectiveOf only accepts direct human prompts', () => {
  assert.equal(objectiveOf({ source: { kind: 'user' }, content: [{ type: 'text', text: '  do it  ' }] }), 'do it')
  assert.equal(objectiveOf({ source: { kind: 'agy-swarm' }, content: [{ type: 'text', text: 'do it' }] }), '')
  assert.equal(objectiveOf({ source: { kind: 'user' }, content: [{ type: 'image' }] }), '')
  assert.equal(objectiveOf(undefined), '')
})

// 真机回归：22 个板里有 15 个是「继续」「重启了」「我发了」这类一句话开的，一个 worker 都没派。
test('一句话确认不再新开一轮，真正的短任务仍然开', () => {
  for (const text of ['继续', '对', '做', '发', '重启了', '我重启了', '已经重启', '我发了', '好的。', '知道了！']) {
    assert.equal(looksLikeConfirmation(text), true, `${text} must be treated as a confirmation`)
  }
  // 前缀相似的短任务不能被误判成确认。
  for (const text of ['对账单做一下', '修一下登录页', '发版到 npm', '继续做设置页']) {
    assert.equal(looksLikeConfirmation(text), false, `${text} is a task, not a confirmation`)
  }
  // 太长的句子即使以确认词开头也不算（16 字上限）。
  assert.equal(looksLikeConfirmation('继续把设置页里的保存条和黑名单选择器都收尾'), false)
  assert.equal(looksLikeConfirmation(''), false)
  assert.equal(looksLikeConfirmation(undefined), false)
})

// 0.9.34：规则模板的 worker 结构上就没有 acceptance/owns（config.js 的 normalizeWorker 没这两个字段），
// 所以自动建出来的每一批都不可机器验收。这句提示必须只在真的缺契约时出现——
// 否则要么噪声（每轮都说），要么沉默（协调者以为这批可验收）。
test('自动建队：简报缺验收项与归属时，给协调者的指引里必须点出来', async () => {
  const { bareNotice } = await import('../src/runtime.js')
  const bare = bareNotice([{ name: 'developer-2', brief: '模板' }, { name: 'tester-6', brief: '模板' }])
  assert.match(bare, /no acceptance checks and no file ownership/)
  assert.match(bare, /@developer-2, @tester-6/)
  assert.match(bare, /revise them with swarm_manage/)
  assert.equal(bareNotice([{ name: 'fix-1', owns: ['src/a.js'], acceptance: [{ command: 'node a', expect: 'ok' }] }]), '')
  // 只有 owns、没有 acceptance 时不触发：提示说的是「既没有验收项也没有归属」，
  // 而规则模板这一路结构上两者都给不了（config.js 的 normalizeWorker 没有这两个字段），
  // 所以这条提示只负责把「纯模板批」标出来，不承担「有归属缺验收」的通用告警。
  assert.equal(bareNotice([{ name: 'fix-1', owns: ['src/a.js'] }]), '')
})

// 自动建队那条路没有人可以拦（它在用户消息到达时自动起，协调者还没介入），
// 所以只能强提示。但提示必须只在该出现时出现——否则每轮都说，等于没说。
test('自动建队：工作目录不是仓库时，指引里必须要求先 git init', async () => {
  const { noRepoAdvisory } = await import('../src/runtime.js')
  const outside = mkdtempSync(join(tmpdir(), 'whale-advisory-'))
  try {
    const scope = { get: name => name === 'workingDirectory' ? { get: () => outside } : undefined }
    const hint = noRepoAdvisory(scope, { session: {} })
    assert.match(hint, /not a git repository/)
    assert.match(hint, /run git init/)
    assert.match(hint, /cannot finish/)
    // 在真实仓库里就该保持安静
    assert.equal(noRepoAdvisory({ get: name => name === 'workingDirectory' ? { get: () => process.cwd() } : undefined }, { session: {} }), '')
    // 服务缺失时也不许炸
    assert.equal(noRepoAdvisory(undefined, { session: {} }), '')
  } finally {
    rmSync(outside, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})
