// 驱动 swarm_finish **工具的 execute 路径**，而不是只调 board.js 的 finish()。
//
// 这个缺口是 reviewer-8 抓到的：我把 seam 校验抽到 src/seam.js、改了签名，tools.js 的调用点
// 没跟上，于是多 worker 轮次的收队全断——**全量套件依然全绿**，因为所有用例都直接调 board.js
// 的纯函数，从来不经过「工具参数 → 校验 → finish」这段胶水。
//
// 这里用真实 git 仓库构造三种凭据状态，从工具入口一路走到 rt.close。
import assert from 'node:assert/strict'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EVENT, byName, openBoard, plan, projection, report, review } from '../src/board.js'
import { registerSwarmTools } from '../src/tools.js'

const hasGit = spawnSync('git', ['--version']).status === 0

async function scratchRepo() {
  const dir = await mkdtemp(join(tmpdir(), 'finish-tool-'))
  const git = args => spawnSync('git', args, { cwd: dir, encoding: 'utf8' })
  git(['init', '-q'])
  git(['config', 'user.email', 'f@example.invalid'])
  git(['config', 'user.name', 'f'])
  await writeFile(join(dir, 'a.txt'), 'base\n', 'utf8')
  git(['add', '-A'])
  git(['commit', '-qm', 'base'])
  const head = git(['rev-parse', '--short', 'HEAD']).stdout.trim()
  git(['checkout', '-q', '-b', 'side'])
  await writeFile(join(dir, 'b.txt'), 'side\n', 'utf8')
  git(['add', '-A'])
  git(['commit', '-qm', 'side: never merged'])
  const side = git(['rev-parse', '--short', 'HEAD']).stdout.trim()
  git(['checkout', '-q', 'master'])
  if (git(['rev-parse', '--verify', 'master']).status !== 0) git(['checkout', '-q', 'main'])
  return { dir, head, side, dispose: () => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) }
}

/** 造一块「两个 worker 都签收完」的真板，再把 swarm_finish 工具挂上去。 */
function finishHarness(options = {}) {
  const root = { id: 'root', session: { header: {} }, model: { current: () => ({ provider: 'p', model: 'm' }) } }
  const board = openBoard(root, 'Seam gate')
  let state = projection.init({ id: root.id }, 0)
  let seq = 0
  const append = delta => {
    state = projection.apply(state, { seq: seq++, type: EVENT, ignorable: true,
      data: { version: 1, rootId: root.id, boardId: board.id, ...delta } })
    return state.board
  }
  append({ open: board })
  append(plan(state.board, { workers: options.workers ?? [{ name: 'left', brief: 'L' }, { name: 'right', brief: 'R' }] }))
  const verifier = byName(state.board, 'verifier')
  for (const name of ['left', 'right']) {
    const member = () => byName(state.board, name)
    append({ update: [{ id: member().id, cursor: member().briefNo }] })
    append(report(state.board, member(), 'done', member().briefNo))
    append(review(state.board, verifier, { worker: name, report: member().report, verdict: 'pass',
      evidence: 'Read the diff.', residualRisk: 'Only this path was checked.' }))
  }

  const tools = new Map()
  const closed = []
  const ctx = {
    agents: new Map([[root.id, root]]),
    // 收队门禁要问「这一轮的工作目录是不是 git 仓库」；默认不提供该服务，
    // 于是退回宿主进程 cwd（测试进程就在仓库里），既有用例因此不受影响。
    get(name) {
      if (name !== 'workingDirectory' || options.workingDirectory === undefined) return undefined
      return { get: () => options.workingDirectory }
    },
    tools: { guard() {}, get() { return undefined }, register(tool) { tools.set(tool.name, tool) } },
    systemPrompt: { section() {}, getSectionOrder: () => 10 },
  }
  const live = () => state.board
  const rt = {
    locate: agent => agent === root ? { root, board: live(), member: { role: 'coordinator', state: 'waiting', name: 'coordinator' } } : undefined,
    roundNote: () => '', current: () => live(), validateAssignments() {},
    async publish() {}, async remove() {}, async validateRoute() {}, async resolveDefaultRoute() { return { origin: 'inherited' } },
    require(agent) { return { root, board: live(), member: { role: 'coordinator', state: 'waiting', name: 'coordinator' } } },
    close(_root, _board, delta) { closed.push(delta) },
  }
  registerSwarmTools(ctx, rt, { mode: { enabled: () => true }, auto: null })
  const exec = { agent: root, signal: { throwIfAborted() {} } }
  return { tool: tools.get('swarm_finish'), tools, exec, closed }
}

test('swarm_finish 工具：无凭据拒绝，真实 commit 放行并落 commitVerified', { skip: hasGit ? false : 'git unavailable' }, async () => {
  const repo = await scratchRepo()
  try {
    // ① 不带凭据 —— 多 worker 轮次必须拒
    const bare = finishHarness()
    await assert.rejects(bare.tool.execute({ summary: 'done' }, bare.exec), /needs cross-module evidence/)
    assert.equal(bare.closed.length, 0, '拒绝时不能收队')

    // ② 存在但没合并的旁支 commit —— 必须拒
    const side = finishHarness()
    await assert.rejects(side.tool.execute({ summary: 'done', seam_commit: repo.side,
      seam_command: 'node seam.mjs', seam_output: 'ok', seam_repo: repo.dir }, side.exec),
    /is not on the line HEAD is on/)
    assert.equal(side.closed.length, 0)

    // ③ 伪造 sha —— 必须拒
    const fake = finishHarness()
    await assert.rejects(fake.tool.execute({ summary: 'done', seam_commit: 'deadbeef',
      seam_command: 'node seam.mjs', seam_output: 'ok', seam_repo: repo.dir }, fake.exec), /does not exist in/)

    // ④ HEAD 上的 commit —— 放行，并带上校验结果
    const good = finishHarness()
    await good.tool.execute({ summary: 'done', seam_commit: repo.head,
      seam_command: 'node seam.mjs', seam_output: 'ok', seam_repo: repo.dir, seam_self_verified: true }, good.exec)
    assert.equal(good.closed.length, 1, '通过时才收队')
    const fact = good.closed[0].posts.at(-1).fact
    assert.equal(fact.type, 'finish')
    assert.equal(fact.commitVerified, true)
    assert.equal(fact.commitOnHead, true)
    assert.equal(fact.selfVerified, true)
  } finally { await repo.dispose() }
})

// 0.9.35：一整夜的项目开发在非仓库目录里裸奔过去，事后谁都看不出来——
// 因为没有仓库，「必须提交」「合并线冒烟」「owns 冲突检测」全都无处落地。
// 这里不猜「像不像项目开发」，只要求非仓库目录收队时必须显式交代，理由进板史。
test('工作目录不是 git 仓库时，收队必须显式说明为什么不需要版本控制', async () => {
  const outside = mkdtempSync(join(tmpdir(), 'whale-norepo-'))
  try {
    // 非仓库 + 不给理由 -> 拒绝，并明确提示先 git init
    const bare = finishHarness({ workingDirectory: outside })
    await assert.rejects(bare.tool.execute({ summary: 'done', seam_skip_reason: 'single module, no shared interface' },
      bare.exec), /not a git repository/)
    assert.equal(bare.closed.length, 0, '被拒时不得收队')

    // 理由太短也不行——「n/a」不是交代
    const shrug = finishHarness({ workingDirectory: outside })
    await assert.rejects(shrug.tool.execute({ summary: 'done', seam_skip_reason: 'single module, no shared interface',
      no_repo_reason: 'n/a' }, shrug.exec), /at least 8 characters/)

    // 给足理由才放行，且理由写进 finish 事实
    const explained = finishHarness({ workingDirectory: outside })
    await explained.tool.execute({ summary: 'done', seam_skip_reason: 'read-only research round, no files changed',
      no_repo_reason: 'read-only research round, no files changed' }, explained.exec)
    assert.equal(explained.closed.length, 1)
    assert.equal(explained.closed[0].posts.at(-1).fact.noRepoReason, 'read-only research round, no files changed')
  } finally {
    rmSync(outside, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})

// 0.9.35：仓库检查必须在**派活**时就做。收队时才拦等于让一整夜的项目开发裸奔完再问，
// 那时既没有 diff 也没有回滚点，损失已经发生。
test('派活前就检查仓库：非仓库目录且不交代，直接拒绝派活', async () => {
  const outside = mkdtempSync(join(tmpdir(), 'whale-assign-norepo-'))
  try {
    const h = finishHarness({ workingDirectory: outside })
    const assign = h.tools.get('swarm_assign')
    // 不交代 -> 拒绝，并明确给出 git init 与 no_repo_reason 两条出路
    await assert.rejects(assign.execute({ title: 't', workers: [{ name: 'a', brief: 'do a thing' }] }, h.exec),
      /not a git repository/)
    await assert.rejects(assign.execute({ title: 't', workers: [{ name: 'a', brief: 'do a thing' }] }, h.exec),
      /Run git init/)
    // 交代太短 -> 同样拒绝
    await assert.rejects(assign.execute({ title: 't', workers: [{ name: 'a', brief: 'do a thing' }], no_repo_reason: 'nah' }, h.exec),
      /at least 8 characters/)
    // 拒绝发生在任何板面写入之前
    assert.equal(h.closed.length, 0)
  } finally {
    rmSync(outside, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})

// —— 0.9.37：两个由「测试目录 + git init」实测暴露的缺口 ——————————————

// ① worker 的 cwd 可以指到协调者目录之外：那里没有版本控制，
//    而协调者那一侧的检查会显得一切正常。
test('派活时就要拦住「worker 的 cwd 在仓库之外」', async () => {
  const outside = mkdtempSync(join(tmpdir(), 'whale-stray-'))
  try {
    const h = finishHarness()
    const assign = h.tools.get('swarm_assign')
    await assert.rejects(assign.execute({ title: 't', no_repo_reason: 'probe only, no files written',
      workers: [{ name: 'a', brief: 'do a thing', cwd: outside }] }, h.exec), /outside any git repository/)
  } finally {
    rmSync(outside, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})

// ② reflog 里出现 reset / amend = 有人改写了别人脚下的历史。
//    真实事故里，一个 worker 的提交被抹掉而作者并不知道。
test('收队时发现本轮出现过 reset/amend，就必须交代', async () => {
  const repo = await scratchRepo()
  try {
    const h = finishHarness({ workingDirectory: repo.dir })
    // 板已经建好（posts[0] 早于此刻），再改写历史——正是「轮次进行中有人动历史」的形状
    spawnSync('git', ['commit', '--amend', '-m', 'reworded'], { cwd: repo.dir, encoding: 'utf8' })
    await assert.rejects(h.tool.execute({ summary: 'done', seam_skip_reason: 'single module, no shared interface' }, h.exec),
      /rewrote history/)
    // 交代之后放行，理由写进 finish 事实
    await h.tool.execute({ summary: 'done', seam_skip_reason: 'single module, no shared interface',
      rewrite_reason: 'the amend was mine and deliberate, done before any worker touched the tree' }, h.exec)
    assert.equal(h.closed.length, 1)
    assert.match(h.closed[0].posts.at(-1).fact.rewriteReason, /the amend was mine/)
  } finally {
    await repo.dispose()
  }
})
