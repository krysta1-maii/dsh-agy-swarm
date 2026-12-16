// 合并线凭据的 git 校验：用真实仓库造出「commit 存在但不在 HEAD 祖先链上」。
//
// 0.9.27 的两个判据是在本仓真实 commit 上验的，而那一轮 e26cd3e **恰好就是 HEAD**——
// `merge-base --is-ancestor` 天然成立，于是 CHANGELOG 说要关掉的「拿别的分支的 / 拿还没
// 合并的」这条分支从未被真实 git 跑过。这里用临时真实仓库造四种形状，把接受与拒绝都钉住：
//   ① HEAD 自己 / 它的祖先                          → 接受
//   ② 从分叉点拉出去、从没合并的旁支 commit          → 拒绝（cat-file 0，is-ancestor 1）
//   ③ HEAD 的后代、在另一条还没合并的分支上          → 拒绝
//   ④ merge --no-ff 之后同一个 sha 变成祖先          → 接受（合并后 HEAD 再前进仍接受）
// 另加：伪造 sha、推断不出仓库、resolveSeamRepo 优先级，以及 swarm_finish 上的端到端路径。
// 端到端用真实 registerSwarmTools 注册的工具跑，而不只测 seam.js：这样 seam.js 被重构时
// 测试仍然锚在「协调者最终会走的那条路」上。
import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveSeamRepo, verifySeamCommit } from '../src/seam.js'
import { EVENT, byName, openBoard, plan, projection, report, review } from '../src/board.js'
import { registerSwarmTools } from '../src/tools.js'

const skip = spawnSync('git', ['--version']).status === 0 ? false : 'git unavailable'
// 仓库既有夹具都写 os.tmpdir()；本机按 AGENTS.md 把临时产物隔离到 N:\ 时可用 SWARM_TMP 覆盖。
const tempBase = () => process.env.SWARM_TMP || tmpdir()

/**
 * 造一个真实仓库：main 上有 root/base/head，side 分叉于 base 且**没有**合并回来。
 * 于是 side 这个 commit 真实存在（cat-file exit 0），却不是 HEAD 的祖先（is-ancestor exit 1）。
 */
function makeRepo() {
  const dir = mkdtempSync(join(tempBase(), 'seam-gate-'))
  const git = (...args) => spawnSync('git',
    ['-c', 'user.email=seam@example.invalid', '-c', 'user.name=seam', '-c', 'commit.gpgsign=false', ...args],
    { cwd: dir, encoding: 'utf8' })
  const ok = (...args) => {
    const result = git(...args)
    assert.equal(result.status, 0, `git ${args.join(' ')} 失败：${result.stderr}`)
    return result
  }
  const commit = (file, message) => {
    writeFileSync(join(dir, file), file + '\n', 'utf8')
    ok('add', file)
    ok('commit', '-qm', message)
    return ok('rev-parse', 'HEAD').stdout.trim()
  }
  ok('init', '-q')
  ok('checkout', '-q', '-b', 'main')
  const root = commit('root.txt', 'root')
  const base = commit('base.txt', 'base')
  ok('checkout', '-q', '-b', 'side')
  const side = commit('side.txt', 'side only')
  ok('checkout', '-q', 'main')
  const head = commit('head.txt', 'main tip')
  return {
    dir, git: ok, raw: git, commit, root, base, side, head,
    cleanup: () => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }),
  }
}

const evidence = { command: 'node tools/smoke.mjs', output: 'PASS 43/43' }

// 只读用例共用同一个夹具仓库：本机每次 git 启动约 220ms，每个用例各建一个仓库会把
// 这个文件拖到分钟级。夹具只被读取（verifySeamCommit / resolveSeamRepo 都不写仓库），
// 需要提交/合并的用例各自建仓库，互不影响。
let shared
const sharedRepo = () => (shared ??= makeRepo())
after(() => {
  shared?.cleanup()
  shared = undefined
})

test('HEAD 自己和它的祖先都被接受', { skip }, () => {
  const repo = sharedRepo()
  for (const [label, sha] of [['HEAD 本身', repo.head], ['HEAD 的祖先', repo.base], ['根 commit', repo.root]]) {
    const verified = verifySeamCommit({ commit: sha, ...evidence }, repo.dir)
    assert.equal(verified.commitVerified, true, `${label} 应该被接受`)
    assert.equal(verified.commitOnHead, true, `${label} 应该判定在 HEAD 的祖先链上`)
    assert.equal(verified.repo, repo.dir)
  }
  // 7 位缩写 sha 同样成立：finish() 允许 7–40 位，缩写必须能一路走通。
  const short = repo.raw('rev-parse', '--short=7', repo.base).stdout.trim()
  assert.equal(verifySeamCommit({ commit: short, ...evidence }, repo.dir).commitOnHead, true, '缩写 sha 也应被接受')
})

test('commit 存在但不在 HEAD 祖先链上 → 拒绝（0.9.27 漏掉的那条分支）', { skip }, () => {
  const repo = sharedRepo()
  // 先钉住场景前提，别让「用例绿了、场景没造成」蒙混过去。
  assert.equal(repo.raw('cat-file', '-e', `${repo.side}^{commit}`).status, 0, '前提：这个 commit 真的在仓库里')
  assert.equal(repo.raw('merge-base', '--is-ancestor', repo.side, 'HEAD').status, 1, '前提：它不在 HEAD 的祖先链上')
  assert.throws(() => verifySeamCommit({ commit: repo.side, ...evidence }, repo.dir),
    /exists in .* but is not on the line HEAD is on/, '旁支 commit 不能被当成合并线凭据')
  const short = repo.raw('rev-parse', '--short=7', repo.side).stdout.trim()
  assert.throws(() => verifySeamCommit({ commit: short, ...evidence }, repo.dir),
    /but is not on the line HEAD is on/, '缩写形式不能绕过同一条判据')
})

test('HEAD 的后代（另一条还没合并的分支）同样被拒绝', { skip }, () => {
  const repo = makeRepo()
  try {
    repo.git('checkout', '-q', '-b', 'ahead')
    const ahead = repo.commit('ahead.txt', 'descendant of HEAD')
    repo.git('checkout', '-q', 'main')
    assert.equal(repo.raw('cat-file', '-e', `${ahead}^{commit}`).status, 0)
    assert.equal(repo.raw('merge-base', '--is-ancestor', ahead, 'HEAD').status, 1)
    assert.throws(() => verifySeamCommit({ commit: ahead, ...evidence }, repo.dir),
      /but is not on the line HEAD is on/)
  } finally {
    repo.cleanup()
  }
})

test('合并之后同一个 sha 变成祖先 → 接受；HEAD 再前进仍然接受', { skip }, () => {
  const repo = makeRepo()
  try {
    assert.throws(() => verifySeamCommit({ commit: repo.side, ...evidence }, repo.dir), /not on the line HEAD is on/)
    repo.git('merge', '--no-ff', '-m', 'merge side', 'side')
    const merge = repo.git('rev-parse', 'HEAD').stdout.trim()
    // 合并线自己（两父提交）可用……
    assert.equal(verifySeamCommit({ commit: merge, ...evidence }, repo.dir).commitOnHead, true)
    // ……被合并进来的旁支 sha 也变成祖先（经第二父可达）。
    assert.equal(verifySeamCommit({ commit: repo.side, ...evidence }, repo.dir).commitOnHead, true,
      '合进来之后同一个 sha 应该被接受——判据看的是祖先关系，不是 sha 的身份')
    // 0.9.27 已知边界：合并后又提交一次，合并线 commit 仍是祖先。
    repo.commit('after.txt', 'after merge')
    assert.equal(verifySeamCommit({ commit: merge, ...evidence }, repo.dir).commitOnHead, true,
      'HEAD 前进之后 merge commit 仍在祖先链上')
  } finally {
    repo.cleanup()
  }
})

test('仓库里不存在的 sha → 拒绝，且与「不在祖先链上」是不同的失败原因', { skip }, () => {
  const repo = sharedRepo()
  assert.throws(() => verifySeamCommit({ commit: 'deadbeef', ...evidence }, repo.dir),
    /does not exist in .*seam-gate-/, '伪造 sha 必须被拒且指出是不存在')
  let message = ''
  try { verifySeamCommit({ commit: 'deadbeef', ...evidence }, repo.dir) } catch (error) { message = error.message }
  assert.doesNotMatch(message, /not on the line HEAD is on/, '不存在 ≠ 没合并，不能共用一句话')
  // 指向不存在的 seam_repo 时同样拒绝（不静默通过）。0.9.29 起报的是**仓库问题**而不是
  // 「commit 不存在」——三种原因（路径写错 / git 不可用 / commit 真没有）必须能分辨。
  assert.throws(() => verifySeamCommit({ commit: repo.head, ...evidence }, join(repo.dir, 'missing')),
    /is not a git repository, or git is unavailable/)
})

// 0.9.29 起 fail-closed：推断不出仓库就拒绝，不再「记一笔 false 放行」。
test('推断不出仓库时拒绝，不是静默放行', { skip }, () => {
  assert.throws(() => verifySeamCommit({ commit: 'abcdef0', ...evidence }, null), /no repository could be inferred/)
  assert.equal(verifySeamCommit({ ...evidence }, null).commit, undefined, '没有 commit 时原样返回，不报错')
})

// 0.9.29 的三种失败原因必须能分辨：仓库路径写错 / git 不可用 / commit 真没有。
// 仓库路径那条在上面；这里把 git 从 PATH 里拿走，报错必须落到「git/仓库问题」而不是
// 「commit 不存在」——否则「我的 PATH 有问题」会被误读成「我编了个 sha」。
test('git 不可用时报 git/仓库问题，不冒充「commit 不存在」', { skip }, () => {
  const repo = sharedRepo()
  const original = process.env.PATH
  try {
    process.env.PATH = join(tempBase(), 'no-git-here-' + process.pid)
    assert.throws(() => verifySeamCommit({ commit: repo.head, ...evidence }, repo.dir),
      /is not a git repository, or git is unavailable here/)
  } finally {
    process.env.PATH = original
  }
  // PATH 恢复后同一条调用必须重新通过：证明刚才的拒绝来自环境，不是 commit 本身。
  assert.equal(verifySeamCommit({ commit: repo.head, ...evidence }, repo.dir).commitOnHead, true)
})

test('resolveSeamRepo：显式 > worktree 仓根 > cwd（必须真是仓库）> null', { skip }, () => {
  const repo = sharedRepo()
  assert.equal(resolveSeamRepo([{ cwd: tempBase() }], 'D:/explicit/path'), 'D:/explicit/path', '显式指定优先')
  assert.equal(resolveSeamRepo([{ checkout: { repositoryRoot: repo.dir } }]), repo.dir, 'worktree 仓根优先于 cwd')
  assert.equal(resolveSeamRepo([{ cwd: repo.dir }]), repo.dir, '成员 cwd 是仓库时可用')
  assert.equal(resolveSeamRepo([{ cwd: tempBase() }]), null, 'cwd 不是仓库时不能拿来比对')
  assert.equal(resolveSeamRepo([]), null, '没有成员也没有显式路径 → null')
})

// ---- 端到端：协调者实际调用的那个工具 ----

const rootAgent = { id: 'root-seam', model: { current: () => ({ provider: 'test', model: 'base' }) } }

/** 造一块「两个 worker 都已签收」的可收队板子；workerFields 用来给成员加 cwd 等字段。 */
function roundBoard(workerFields = {}) {
  let seq = 0
  let state = projection.init({ id: rootAgent.id }, 0)
  const board = openBoard(rootAgent, 'Seam gate')
  const append = delta => {
    const event = { seq: seq++, type: EVENT, ignorable: true, data: {
      version: 1, rootId: rootAgent.id, boardId: board.id, ...delta } }
    state = projection.apply(state, event)
    return state.board
  }
  append({ open: board })
  append(plan(state.board, { workers: [
    { name: 'fix-1', brief: 'Cover the gate.', ...workerFields },
    { name: 'fix-2', brief: 'Cover the board.', ...workerFields },
  ] }))
  for (const name of ['fix-1', 'fix-2']) {
    const member = () => byName(state.board, name)
    append({ update: [{ id: member().id, cursor: member().briefNo }] })
    append(report(state.board, member(), 'delivered', member().briefNo))
    append(review(state.board, byName(state.board, 'verifier'), { worker: name, report: member().report,
      verdict: 'pass', evidence: 'Independently ran it.', residualRisk: 'Only this path was checked.' }))
  }
  return state.board
}

/** 只实现 swarm_finish 会用到的那部分宿主：注册真实工具，记录 rt.close 收到的收队增量。 */
function finishHarness(board) {
  const root = { id: rootAgent.id, session: { header: {} }, model: { current: () => undefined } }
  const entries = new Map()
  const closed = []
  const ctx = {
    agents: new Map([[root.id, root]]),
    tools: { guard() {}, get() { return undefined }, register(tool) { entries.set(tool.name, tool) } },
    systemPrompt: { section() {}, getSectionOrder() { return 10 } },
  }
  const located = agent => agent === root
    ? { root, board, member: { name: 'coordinator', role: 'coordinator', state: 'waiting' } }
    : undefined
  const rt = {
    closed: false, locate: located, roundNote: () => '', current: () => board,
    require(agent, roles) {
      const found = located(agent)
      if (!found || !roles.includes(found.member.role)) throw new Error('Role unavailable')
      return found
    },
    close(_root, _board, delta) { closed.push(delta) },
  }
  registerSwarmTools(ctx, rt, { mode: { enabled: () => true } })
  return {
    closed,
    finish: args => entries.get('swarm_finish').execute(args, { agent: root, signal: new AbortController().signal }),
  }
}

test('swarm_finish 拒绝旁支 commit 且不写板；合并后同一份凭据放行', { skip }, async () => {
  const repo = makeRepo()
  try {
    const harness = finishHarness(roundBoard())
    const args = { summary: 'Verified.', seam_command: evidence.command, seam_output: evidence.output, seam_repo: repo.dir }
    await assert.rejects(harness.finish({ ...args, seam_commit: repo.side }),
      /but is not on the line HEAD is on/, '收队时必须拒绝不在合并线上的 commit')
    assert.deepEqual(harness.closed, [], '被拒时不能留下收队记录')
    // 只改 commit 一个参数（命令/输出/仓库都不变）就应该放行：证明拒绝是祖先关系导致的，
    // 而不是别的参数恰好没给、被 finish() 的其它门禁挡下。
    repo.git('merge', '--no-ff', '-m', 'merge side', 'side')
    const merge = repo.git('rev-parse', 'HEAD').stdout.trim()
    await harness.finish({ ...args, seam_commit: merge })
    assert.equal(harness.closed.length, 1, '合并后应当收队一次')
    const fact = harness.closed[0].posts[0].fact
    assert.equal(fact.commit, merge)
    assert.equal(fact.commitVerified, true)
    assert.equal(fact.commitOnHead, true)
    assert.equal(fact.repo, repo.dir)
  } finally {
    repo.cleanup()
  }
})

test('swarm_finish 从成员 cwd 推断仓库，并据此拒绝旁支 commit', { skip }, async () => {
  const repo = makeRepo()
  try {
    const harness = finishHarness(roundBoard({ cwd: repo.dir }))
    await assert.rejects(harness.finish({ summary: 'Verified.', seam_commit: repo.side,
      seam_command: evidence.command, seam_output: evidence.output }),
    /but is not on the line HEAD is on/, '没给 seam_repo 时也要从成员的 cwd 找到仓库并做判定')
    assert.deepEqual(harness.closed, [])
  } finally {
    repo.cleanup()
  }
})

// 0.9.29 起 fail-closed：推断不出仓库时收队直接被拒，凭据不落板。
test('swarm_finish 推断不出仓库时拒绝收队，不沉默放行', { skip }, async () => {
  const harness = finishHarness(roundBoard())
  await assert.rejects(harness.finish({ summary: 'Verified.', seam_commit: 'abcdef0',
    seam_command: evidence.command, seam_output: evidence.output }), /no repository could be inferred/)
  assert.equal(harness.closed.length, 0, '被拒时不能收队')
})

test('revision 表达式（HEAD / 分支名）不能冒充 merge commit', { skip }, async () => {
  const repo = makeRepo()
  try {
    const harness = finishHarness(roundBoard())
    const args = { summary: 'Verified.', seam_command: evidence.command, seam_output: evidence.output, seam_repo: repo.dir }
    // git 会把 HEAD / main 解析成真实 commit，seam.js 这一层因此会判 true/true；真正把
    // revision 表达式挡在外面的是 finish() 的 7–40 位十六进制正则。这里从工具入口钉住
    // 「表达式不能落成凭据」这条契约，不绑死由哪一层拒绝（把正则前移也算通过）。
    for (const name of ['HEAD', 'main']) {
      await assert.rejects(harness.finish({ ...args, seam_commit: name }), undefined, `${name} 不能收队`)
      assert.deepEqual(harness.closed, [], `${name} 被拒时不能落板`)
    }
    // 同一份参数换成真 sha 就能过：把上面两次拒绝归因到 commit 的形态，而不是别的门禁。
    await harness.finish({ ...args, seam_commit: repo.head })
    assert.equal(harness.closed.length, 1, '换成真 sha 后应当收队')
  } finally {
    repo.cleanup()
  }
})

test('合并线校验只有一份实现：tools.js 走 seam.js，不再自己 spawn git', () => {
  const source = readFileSync(new URL('../src/tools.js', import.meta.url), 'utf8')
  assert.match(source, /from '\.\/seam\.js'/, 'tools.js 必须复用 seam.js 的判定')
  assert.doesNotMatch(source, /merge-base|cat-file/, 'git 判定只能留在 seam.js：两份副本迟早漂移')
})
