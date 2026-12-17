// 合并线冒烟凭据的校验。
//
// 0.9.26 把「收队必须给 merge commit」做成硬门禁，但那个 sha 是协调者自己写的：
// 编一个不存在的、拿别的分支的、拿还没合并的，都能过。这里用**本地 git** 做两层校验：
//   ① cat-file -e       这个 commit 在仓库里真的存在
//   ② merge-base --is-ancestor   它真的在你要收队的那条线的历史里
//
// 刻意不做：不重放那条命令、不 clone。跑任意命令的成本和风险不可控（可能拉起浏览器、
// 跑全量套件），而「随手写个 sha」才是最常见的敷衍——两件事的性价比差一个数量级。
import { spawnSync } from 'node:child_process'

const gitOk = (repo, args) => spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).status === 0

/**
 * 这个目录属于哪个仓库？返回仓根，或 null。
 * 用来回答「这一轮到底有没有版本控制」——没有仓库时，worker 的「必须提交」、
 * 合并线冒烟、owns 冲突检测全都无处落地，这件事不能靠协调者自觉。
 */
export function repositoryOf(dir) {
  if (!dir) return null
  const probe = spawnSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' })
  return probe.status === 0 ? probe.stdout.trim() : null
}

/**
 * 收队时读 reflog，找出这一轮里出现过的改写历史操作。
 *
 * 真实事故的形状就是这样：reflog 里一行 `reset: moving to ...`，再一行 `commit (amend): ...`
 * ——一个 worker 的提交被从分支上抹掉，而作者不知道自己的提交已经消失。
 * 只读，不装 hook：hook 要写进用户的 .git/hooks，会和已有 hook 冲突，代价远大于收益。
 *
 * @returns {{sha: string, action: string, at: string}[]} 轮次开始之后发生的改写
 */
export function rewritesSince(dir, sinceIso) {
  if (!dir) return []
  const log = spawnSync('git', ['-C', dir, 'reflog', '--date=iso', '-n', '300', '--format=%H|%gs|%cd'],
    { encoding: 'utf8' })
  if (log.status !== 0) return []
  const since = Date.parse(sinceIso)
  if (Number.isNaN(since)) return []
  // reflog 的 %cd 只到秒，而轮次开始时间是毫秒：同一秒内发生的改写会被算成「早于轮次」
  // 而整条漏掉（实测踩到——板子建于 .602s，同秒内的 amend 记成 .000s 被过滤）。
  // 把下界回退不到一秒，代价是最多少算 1 秒之前的一条，换来不漏检。
  const from = since - 999
  const out = []
  for (const line of log.stdout.split('\n')) {
    const [sha, subject, at] = line.split('|')
    if (!sha || !subject || !at) continue
    const when = Date.parse(at)
    if (Number.isNaN(when) || when < from) continue
    // 只认改写历史的两种：reset 移动分支、amend 替换提交。普通 commit / pull 不算。
    if (/\breset: moving to\b/.test(subject) || /\(amend\)/.test(subject)) {
      out.push({ sha: sha.slice(0, 7), action: subject, at })
    }
  }
  return out
}

/** 找到凭据该拿去哪个仓库比对：显式指定的优先，其次成员 worktree 的仓根，最后成员 cwd。 */
export function resolveSeamRepo(members, explicit) {
  if (explicit) return explicit
  const roots = (members ?? []).map(member => member.checkout?.repositoryRoot).filter(Boolean)
  if (roots.length) return roots[0]
  for (const cwd of (members ?? []).map(member => member.cwd).filter(Boolean)) {
    if (gitOk(cwd, ['rev-parse', '--show-toplevel'])) return cwd
  }
  return null
}

/**
 * 校验合并线凭据。
 * @param {{commit?: string, repo?: string}} seam
 * @param {string|null} repo 比对用的仓库（由 resolveSeamRepo 决定）
 * @returns 带上 repo / commitVerified / commitOnHead 的结果
 */
export function verifySeamCommit(seam, repo) {
  if (!seam?.commit) return seam
  // 推断不出仓库时必须拒绝，不能「记一笔 false 然后放行」——审计者指出这条路在
  // 会话 cwd 不是 git 仓库时即可达，等于给闭锁开了个后门：记了也没人读。
  if (!repo) {
    throw new Error(`Cannot check the seam commit ${seam.commit}: no repository could be inferred. `
      + 'Pass seam_repo with the absolute path of the repository that commit lives in — '
      + 'evidence nobody can check is not evidence.')
  }
  // 先分辨「这里根本不是一个仓库」和「commit 不存在」：装饰成一句话会让三种原因
  // （路径写错 / git 不可用 / commit 真没有）长得一样，排查时只能猜。
  if (!gitOk(repo, ['rev-parse', '--show-toplevel'])) {
    throw new Error(`${repo} is not a git repository, or git is unavailable here, so the seam commit `
      + `${seam.commit} cannot be checked. Point seam_repo at a real checkout.`)
  }
  if (!gitOk(repo, ['cat-file', '-e', `${seam.commit}^{commit}`])) {
    throw new Error(`The seam commit ${seam.commit} does not exist in ${repo}. `
      + 'Do not report a commit you cannot show — pass seam_repo if the round happened in another repository.')
  }
  if (!gitOk(repo, ['merge-base', '--is-ancestor', seam.commit, 'HEAD'])) {
    // 存在但不在 HEAD 历史里：要么没合并，要么拿错了仓库。两种都不能算「跑在合并线上」。
    throw new Error(`The seam commit ${seam.commit} exists in ${repo} but is not on the line HEAD is on. `
      + 'Either merge it first, or point seam_repo at the checkout whose HEAD is the merged line.')
  }
  return { ...seam, repo, commitVerified: true, commitOnHead: true }
}
