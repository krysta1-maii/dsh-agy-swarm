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
function finishHarness() {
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
  append(plan(state.board, { workers: [{ name: 'left', brief: 'L' }, { name: 'right', brief: 'R' }] }))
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
  return { tool: tools.get('swarm_finish'), exec, closed }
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
