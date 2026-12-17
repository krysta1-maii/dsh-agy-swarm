// 合并线凭据校验的模块级最小用例。
// 真正的 e2e（swarm_finish 路径）由 test/seam-gate.test.mjs 覆盖，这里只锁 seam.js 自己的语义。
// 全部用真实 git 仓库驱动：分支提交后切回 main，制造「存在但不在 HEAD 祖先链上」。
import assert from 'node:assert/strict'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveSeamRepo, rewritesSince, verifySeamCommit } from '../src/seam.js'

const hasGit = spawnSync('git', ['--version']).status === 0

async function scratchRepo() {
  const dir = await mkdtemp(join(tmpdir(), 'seam-'))
  const git = args => spawnSync('git', args, { cwd: dir, encoding: 'utf8' })
  git(['init', '-q'])
  git(['config', 'user.email', 'seam@example.invalid'])
  git(['config', 'user.name', 'seam'])
  await writeFile(join(dir, 'a.txt'), 'base\n', 'utf8')
  git(['add', '-A'])
  git(['commit', '-qm', 'base'])
  const head = git(['rev-parse', '--short', 'HEAD']).stdout.trim()
  // 一条永不合并的旁支
  git(['checkout', '-q', '-b', 'side'])
  await writeFile(join(dir, 'b.txt'), 'side\n', 'utf8')
  git(['add', '-A'])
  git(['commit', '-qm', 'side: never merged'])
  const side = git(['rev-parse', '--short', 'HEAD']).stdout.trim()
  git(['checkout', '-q', 'master'])
  if (spawnSync('git', ['-C', dir, 'rev-parse', '--verify', 'master'], { encoding: 'utf8' }).status !== 0) git(['checkout', '-q', 'main'])
  return { dir, head, side, dispose: () => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) }
}

test('seam: HEAD 上的 commit 通过，并记下仓库与两项校验结果', { skip: hasGit ? false : 'git unavailable' }, async () => {
  const repo = await scratchRepo()
  try {
    const seam = { commit: repo.head, command: 'node seam.mjs', output: 'seam: ok' }
    const verified = verifySeamCommit(seam, repo.dir)
    assert.equal(verified.commitVerified, true)
    assert.equal(verified.commitOnHead, true)
    assert.equal(verified.repo, repo.dir)
  } finally { await repo.dispose() }
})

test('seam: commit 存在但不在 HEAD 祖先链上，必须拒绝而不是记一笔了事', { skip: hasGit ? false : 'git unavailable' }, async () => {
  const repo = await scratchRepo()
  try {
    assert.throws(() => verifySeamCommit({ commit: repo.side }, repo.dir),
      /exists in .* but is not on the line HEAD is on/)
  } finally { await repo.dispose() }
})

test('seam: 伪造的 sha 直接拒绝，且与「没合并」是两条不同的错误', { skip: hasGit ? false : 'git unavailable' }, async () => {
  const repo = await scratchRepo()
  try {
    assert.throws(() => verifySeamCommit({ commit: 'deadbeef' }, repo.dir), /does not exist in/)
  } finally { await repo.dispose() }
})

// 0.9.29：从「记一笔 false 然后放行」改成 fail-closed。记下来的字段没人读，
// 那等于给闭锁开个后门——本会话 cwd 不是 git 仓库时这条路即可达。
test('seam: 推断不出仓库时拒绝，不是记一笔 false 放行', () => {
  assert.throws(() => verifySeamCommit({ commit: 'ab12cd3' }, null), /no repository could be inferred/)
})

test('seam: 仓库路径不是 git 仓库时，报的是仓库问题而不是「commit 不存在」', { skip: hasGit ? false : 'git unavailable' }, async () => {
  const repo = await scratchRepo()
  try {
    // 只接受「仓库问题」这一句：带 |does not exist 的交替正则会放旧的混同文案过关，
    // 那样这条用例就守不住「rev-parse 探测被删掉」的回归。
    assert.throws(() => verifySeamCommit({ commit: repo.head }, 'N:/definitely-not-a-repo'),
      /is not a git repository, or git is unavailable here/)
    assert.throws(() => verifySeamCommit({ commit: 'deadbeef' }, repo.dir), /does not exist in/)
  } finally { await repo.dispose() }
})

test('seam: 没有 commit 时原样返回，不去碰 git', () => {
  const skip = { skipReason: 'no shared interface this round' }
  assert.deepEqual(verifySeamCommit(skip, null), skip)
  assert.deepEqual(verifySeamCommit(null, null), null)
})

test('seam: 仓库推断——显式优先，其次成员 worktree 的仓根', () => {
  const members = [
    { cwd: 'N:/not-a-repo' },
    { checkout: { repositoryRoot: 'D:/pi/dsh-agy-swarm' } },
  ]
  assert.equal(resolveSeamRepo(members, 'X:/explicit'), 'X:/explicit')
  assert.equal(resolveSeamRepo(members, undefined), 'D:/pi/dsh-agy-swarm')
  assert.equal(resolveSeamRepo([{ cwd: 'N:/not-a-repo' }], undefined), null)
})

// 0.9.37：reflog 只到秒，轮次开始是毫秒，同一秒内的改写曾被整条漏掉。
// 这条用例固定「轮次开始与改写发生在同一秒」的形状，防止下界被改回去。
test('seam: 与轮次开始同一秒内的 rewrite 不能漏检', async () => {
  const repo = await scratchRepo()
  try {
    const since = new Date().toISOString()          // 毫秒精度
    spawnSync('git', ['commit', '--amend', '-m', 'same-second'], { cwd: repo.dir, encoding: 'utf8' })
    const hits = rewritesSince(repo.dir, since)     // 同一秒内发生
    assert.ok(hits.length >= 1, 'same-second rewrite must not be filtered out')
    assert.match(hits[0].action, /amend/)
    // 明显早于轮次的历史不该被算进来
    assert.equal(rewritesSince(repo.dir, new Date(Date.now() + 60_000).toISOString()).length, 0)
  } finally {
    await repo.dispose()
  }
})
