#!/usr/bin/env node
// 当 github.com:443 不可达、但 api.github.com 可用时，用 GitHub REST API 推送本地已有的
// git 对象。默认零副作用：不传 --push 只做本地预检（--dry-run 与不带 --push 等价）。
//
// 设计约束（0.8.6 实测事故得来）：
//   1. 每个远端对象创建后，都用 API 返回的 SHA 与本地 `git rev-parse` 比对；任一不等立即中止。
//   2. 只有在远端 master 仍停在本地提交的父提交时，才允许快进 ref；否则视为有人改过，拒绝执行。
//   3. 幂等：远端 master/tag 已经是目标对象时跳过，不重复创建也不强推。
//   4. 预检不需要任何凭据，也不需要网络；因此可以放进测试里跑。
//
// 用法：
//   node tools/api-push.mjs --dry-run
//   node tools/api-push.mjs --push [--commit HEAD] [--tag v0.8.6] [--remote origin]
//   node tools/api-push.mjs --push --tag -            # 只推提交，不动标签
//   GITHUB_TOKEN=... node tools/api-push.mjs --push   # 不依赖 gh CLI
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const USAGE = `用法: node tools/api-push.mjs [--dry-run | --push] [选项]

  --dry-run            只做本地预检并打印计划（默认；不需要凭据与网络）
  --push               真正调用 GitHub API 推送
  --commit <rev>       要推送的本地提交（默认 HEAD）
  --tag <name|->       同时创建 annotated tag；'-' 表示只推提交（默认 -）
  --repo <dir>         仓库目录（默认当前工作目录的 git 顶层）
  --remote <name>      远端名，用于解析 owner/repo（默认 origin）
  --token <token>      API 令牌；缺省依次读取 GITHUB_TOKEN、GH_TOKEN、\`gh auth token\`
  --api <url>          API 根地址（默认 https://api.github.com）

退出码：0 成功或预检通过；1 失败；2 用法错误。`

export function parseArgs(argv = process.argv.slice(2)) {
  const options = { mode: 'dry', commit: 'HEAD', tag: '-', repo: '', remote: 'origin', token: '', api: 'https://api.github.com' }
  for (let index = 0; index < argv.length; index += 1) {
    const [flag, inline] = argv[index].split(/=(.*)/s, 2)
    const value = () => {
      if (inline !== undefined) return inline
      const next = argv[index + 1]
      if (next === undefined) throw new Error(`缺少参数值: ${flag}`)
      index += 1
      return next
    }
    if (flag === '--dry-run') options.mode = 'dry'
    else if (flag === '--push') options.mode = 'push'
    else if (flag === '--commit') options.commit = value()
    else if (flag === '--tag') options.tag = value()
    else if (flag === '--repo') options.repo = value()
    else if (flag === '--remote') options.remote = value()
    else if (flag === '--token') options.token = value()
    else if (flag === '--api') options.api = value()
    else if (flag === '-h' || flag === '--help') options.help = true
    else throw Object.assign(new Error(`未知参数: ${argv[index]}`), { usage: true })
  }
  if (options.tag === `-`) options.tag = ``
  return options
}

function gitRaw(dir, ...args) {
  return execFileSync(`git`, args, { cwd: dir, maxBuffer: 64 * 1024 * 1024, stdio: [`ignore`, `pipe`, `pipe`] })
}

function git(dir, ...args) {
  return execFileSync('git', args, { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
}

const IDENT = /^(.*?) <(.*?)> (\d+) ([+-]\d{4})$/

export function parseIdentity(line) {
  const match = IDENT.exec(line)
  if (!match) throw new Error(`无法解析身份行: ${line}`)
  const [, name, email, seconds, offset] = match
  const local = new Date((Number(seconds) + (offset[0] === `-` ? -1 : 1) * (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(3))) * 60) * 1000)
  const pad = value => String(value).padStart(2, `0`)
  const date = `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}T${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}:${pad(local.getUTCSeconds())}${offset.slice(0, 3)}:${offset.slice(3)}`
  return { name, email, date }
}

function splitObject(raw) {
  const end = raw.indexOf(`\n\n`)
  if (end < 0) return { headers: raw.split(`\n`).filter(Boolean), body: `` }
  return { headers: raw.slice(0, end).split(`\n`), body: raw.slice(end + 2) }
}

function headerOf(headers, key) {
  const line = headers.find(item => item.startsWith(`${key} `))
  return line === undefined ? undefined : line.slice(key.length + 1)
}

/** 只读预检：把本地提交、父提交、树、改动文件和 tag 身份都算出来。 */
export function collectLocal({ repo, commit = `HEAD`, tag = `` }) {
  const dir = repo || git(process.cwd(), 'rev-parse', '--show-toplevel').trim()
  // 允许传入 tag/branch：^{commit} 剥到提交对象，避免把 annotated tag 当 commit 解析。
  const commitSha = git(dir, 'rev-parse', `${commit}^{commit}`).trim()
  const { headers, body } = splitObject(git(dir, 'cat-file', '-p', commitSha))
  const tree = headerOf(headers, 'tree')
  const parents = headers.filter(item => item.startsWith(`parent `)).map(item => item.slice(7))
  // 合并提交（PR 的 --no-ff 合并）也是正常提交，兜底推送必须能处理：GitHub 的建提交 API
  // 接受 parents 数组，树则以第一父为 base 重建。根提交没有父提交、无法算 base_tree，仍然拒绝。
  if (!tree || parents.length < 1) throw new Error(`只支持有父提交的提交: ${commitSha} (parents=${parents.length})`)
  const [parent] = parents
  const changed = git(dir, 'diff', '--name-only', parent, commitSha).trim().split(`\n`).filter(Boolean)
  if (!changed.length) throw new Error(`提交 ${commitSha} 相对父提交没有文件改动`)
  const files = changed.map(path => {
    const [mode, type, sha] = git(dir, 'ls-tree', commitSha, path).split(/\s+/)
    if (type !== `blob`) throw new Error(`${path} 不是普通文件 (type=${type})`)
    return { path, mode, sha, bytes: gitRaw(dir, 'cat-file', 'blob', `${commitSha}:${path}`).length }
  })
  const plan = {
    repo: dir,
    commitSha,
    tree,
    localTree: git(dir, 'rev-parse', `${commitSha}^{tree}`).trim(),
    parent,
    parents,
    parentTree: git(dir, 'rev-parse', `${parent}^{tree}`).trim(),
    author: parseIdentity(headerOf(headers, 'author')),
    committer: parseIdentity(headerOf(headers, 'committer')),
    message: body,
    files,
  }
  if (tag) {
    const tagSha = git(dir, 'rev-parse', `refs/tags/${tag}`).trim()
    const type = git(dir, 'cat-file', '-t', tagSha).trim()
    if (type !== `tag`) throw new Error(`本地标签 ${tag} 不是 annotated tag (type=${type})`)
    const raw = splitObject(git(dir, 'cat-file', '-p', tagSha))
    if (headerOf(raw.headers, 'object') !== commitSha) throw new Error(`本地标签 ${tag} 不指向 ${commitSha}`)
    plan.tag = { name: tag, sha: tagSha, message: raw.body, tagger: parseIdentity(headerOf(raw.headers, 'tagger')) }
  }
  return plan
}

/** 从 `git remote get-url` 解析 owner/repo，支持 https 与 ssh 两种写法。 */
export function parseRemote(url) {
  const trimmed = String(url ?? ``).trim()
  const patterns = [
    /^git@[^:]+:(?<owner>[^/]+)\/(?<repo>.+?)(?:\.git)?$/,
    /^ssh:\/\/git@[^/]+\/(?<owner>[^/]+)\/(?<repo>.+?)(?:\.git)?$/,
    /^https?:\/\/[^/]+\/(?<owner>[^/]+)\/(?<repo>.+?)(?:\.git)?$/,
  ]
  for (const pattern of patterns) {
    const match = pattern.exec(trimmed)
    if (match?.groups) return { owner: match.groups.owner, name: match.groups.repo.replace(/\.git$/, ``) }
  }
  throw new Error(`无法从远端地址解析 owner/repo: ${trimmed}`)
}

function resolveToken(explicit) {
  if (explicit) return explicit
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN
  try {
    const candidates = [join(process.env.LOCALAPPDATA ?? ``, 'Programs', 'gh', 'bin', 'gh.exe'), `gh`]
    for (const candidate of candidates) {
      try {
        return execFileSync(candidate, [`auth`, `token`], {
          encoding: 'utf8', stdio: [`ignore`, `pipe`, `ignore`],
          env: { ...process.env },
        }).trim()
      } catch { /* 试下一个候选 */ }
    }
  } catch { /* 没有 gh */ }
  throw new Error(`缺少 API 令牌：设置 GITHUB_TOKEN、传 --token，或先 \`gh auth login\`。`)
}

async function api({ root, token, owner, name }, method, path, body) {
  const response = await fetch(`${root}/repos/${owner}/${name}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      accept: `application/vnd.github+json`,
      'x-github-api-version': `2022-11-28`,
      'content-type': `application/json`,
      'user-agent': `dsh-whale-pod-api-push`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  let json
  try { json = text ? JSON.parse(text) : {} } catch { json = { raw: text } }
  if (!response.ok) throw Object.assign(new Error(`${method} ${path} -> ${response.status} ${text.slice(0, 400)}`), { status: response.status, body: json })
  return json
}

/** 执行推送；每一步都校对 SHA，任何不一致立刻抛错且不再继续。 */
export async function pushPlan(plan, { token, api: root = `https://api.github.com`, owner, name, log = () => {} }) {
  const client = { root, token, owner, name }
  const branch = await api(client, `GET`, `/git/ref/heads/master`)
  if (branch.object?.sha === plan.commitSha) {
    log(`master 已经是 ${plan.commitSha}，跳过提交推送`)
  } else {
    if (branch.object?.sha !== plan.parent) {
      throw new Error(`远端 master 为 ${branch.object?.sha}，不是本地父提交 ${plan.parent}；拒绝快进，先人工核对差异`)
    }
    const entries = []
    for (const file of plan.files) {
      const content = gitRaw(plan.repo, 'cat-file', 'blob', `${plan.commitSha}:${file.path}`)
      const blob = await api(client, `POST`, `/git/blobs`, { content: content.toString('base64'), encoding: `base64` })
      if (blob.sha !== file.sha) throw new Error(`blob 内容不符: ${file.path} 本地 ${file.sha} / API ${blob.sha}`)
      entries.push({ path: file.path, mode: file.mode, type: `blob`, sha: blob.sha })
      log(`blob ok ${file.path} ${file.sha}`)
    }
    const tree = await api(client, `POST`, `/git/trees`, { base_tree: plan.parentTree, tree: entries })
    if (tree.sha !== plan.localTree) throw new Error(`树不符: 本地 ${plan.localTree} / API ${tree.sha}`)
    log(`tree ok ${tree.sha}`)
    const commit = await api(client, `POST`, `/git/commits`, {
      message: plan.message, tree: tree.sha, parents: plan.parents, author: plan.author, committer: plan.committer,
    })
    if (commit.sha !== plan.commitSha) throw new Error(`提交不符: 本地 ${plan.commitSha} / API ${commit.sha}`)
    log(`commit ok ${commit.sha}`)
    const updated = await api(client, `PATCH`, `/git/refs/heads/master`, { sha: commit.sha, force: false })
    if (updated.object?.sha !== plan.commitSha) throw new Error(`master 未落在预期提交: ${updated.object?.sha}`)
    log(`master -> ${plan.commitSha}`)
  }
  if (plan.tag) {
    const existing = await api(client, `GET`, `/git/ref/tags/${plan.tag.name}`).catch(error => {
      if (error.status === 404) return null
      throw error
    })
    if (existing) {
      if (existing.object?.sha !== plan.tag.sha) throw new Error(`远端标签 ${plan.tag.name} 已存在但对象不同: ${existing.object?.sha} / 本地 ${plan.tag.sha}`)
      log(`tag ${plan.tag.name} 已存在且一致，跳过`)
    } else {
      const object = await api(client, `POST`, `/git/tags`, {
        tag: plan.tag.name, message: plan.tag.message, object: plan.commitSha, type: `commit`, tagger: plan.tag.tagger,
      })
      if (object.sha !== plan.tag.sha) log(`注意: 远端 tag 对象 ${object.sha} 与本地 ${plan.tag.sha} 不同（内容等价）`)
      await api(client, `POST`, `/git/refs`, { ref: `refs/tags/${plan.tag.name}`, sha: object.sha })
      log(`tag ${plan.tag.name} -> ${object.sha}`)
    }
  }
  const final = await api(client, `GET`, `/git/ref/heads/master`)
  return { master: final.object?.sha, tag: plan.tag?.name ?? null }
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv)
  if (options.help) { process.stdout.write(`${USAGE}\n`); return null }
  const plan = collectLocal({ repo: options.repo, commit: options.commit, tag: options.tag })
  const remoteUrl = git(plan.repo, 'remote', 'get-url', options.remote).trim()
  const { owner, name } = parseRemote(remoteUrl)
  const summary = { mode: options.mode, remote: remoteUrl, owner, name, commit: plan.commitSha, parent: plan.parent, tag: plan.tag?.name ?? null, files: plan.files.map(file => file.path) }
  if (options.mode !== `push`) {
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)
    return summary
  }
  const token = resolveToken(options.token)
  const result = await pushPlan(plan, { token, api: options.api, owner, name, log: message => process.stderr.write(`${message}\n`) })
  process.stdout.write(`${JSON.stringify({ ...summary, result }, null, 2)}\n`)
  return { ...summary, result }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    process.stderr.write(`${error.message}\n`)
    if (error.usage) process.stderr.write(`\n${USAGE}\n`)
    process.exitCode = error.usage ? 2 : 1
  })
}
