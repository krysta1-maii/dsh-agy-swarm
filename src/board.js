import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { namePattern, validAlias } from './alias.js'
import { briefOf, briefVersion, currentPass, currentReport, deliveryFacts, indexHistory, recordedVerdict, reviewOf, revisionPrefix } from './facts.js'

export const EVENT = 'plugin:dsh-agy-swarm/change'
export const WORKTREE = 'plugin:worktree/created'
export const KEY = 'agySwarm'
export const LEAD = 'coordinator'
export const MONITOR = 'monitor'
const nameSchema = z.string().regex(namePattern)
const routeSchema = z.object({ provider: z.string(), model: z.string(), reasoningEffort: z.string().optional() })
const checkoutSchema = z.object({ path: z.string(), branch: z.string(), baseCommit: z.string(), repositoryRoot: z.string() })
const postNo = z.number().int().positive()
const decision = z.enum(['changes', 'pass'])
const factSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('brief'), memberId: z.string(), brief: z.string(), reviewer: nameSchema.optional() }),
  z.object({ type: z.literal('report'), memberId: z.string(), briefNo: postNo, reviewer: nameSchema }),
    z.object({ type: z.literal('review'), memberId: z.string(), workerName: nameSchema, reviewerId: z.string(),
      briefNo: postNo, reportNo: postNo, verdict: decision, evidence: z.string(),
      // 旧板的 review 没有这一栏（可选），但新签收必须有；门禁在 finish() 里拦。
      residualRisk: z.string().optional() }),
  z.object({ type: z.literal('retire'), memberId: z.string(), workers: z.array(z.string()), nextReviewer: nameSchema.optional(),
    // 被显式作废的悬空报告编号：退员时若还有未签收的报告，要么先签，要么显式作废并记在这里。
    voidedReport: postNo.optional() }),
  // 收队记录：合并线冒烟的凭据（或显式的「不适用」理由）。
  z.object({ type: z.literal('finish'), commit: z.string().optional(), command: z.string().optional(),
    output: z.string().optional(), selfVerified: z.boolean().optional(), skipReason: z.string().optional(),
    // 凭据里那个 commit 有没有被本地 git 证实：true/false 都记，没验也要记成 false，不许沉默。
    repo: z.string().optional(), commitVerified: z.boolean().optional(), commitOnHead: z.boolean().optional(),
    // 会话工作目录不是 git 仓库时的显式交代：为什么这轮不需要版本控制。
    noRepoReason: z.string().optional(),
    // 这一轮确实改写过历史（reset/amend）时的说明，来自 reflog 检查。
    rewriteReason: z.string().optional() }),
])
const memberSchema = z.object({
  id: z.string(), name: nameSchema, role: z.enum(['coordinator', 'worker', 'verifier', 'monitor']),
  brief: z.string(), group: z.string().optional(), reviewer: z.string().optional(),
  briefNo: postNo.optional(),
  // 显示名（可中文）只是 UI 标签，不参与 @提及/唤醒/验收匹配。它必须出现在 schema 里：
  // zod 会剥掉未声明的键，0.7.0 就是因为漏了这一行，plan() 写进去的 displayName
  // 在 apply 与 wire 两处被静默丢弃，界面上永远只显示 @别名。
  displayName: z.string().optional(),
  cwd: z.string().optional(), route: routeSchema.optional(),
  // 文件归属：并行施工时谁负责哪些路径。重叠会被 plan() 直接拒绝，
  // 这样「各自在自己的 worktree 里改自己的文件」是协议保证的，而不是口头约定。
  owns: z.array(z.string()).optional(),
  // 可执行的验收项：命令 → 期望输出。自由文本的 brief 没法被验收者「直接跑」，
  // 于是只能自由发挥；这一项就是把验收从「判断」变成「比对」的载体。
  acceptance: z.array(z.object({ command: z.string(), expect: z.string() })).optional(),
  routeOrigin: z.enum(['explicit', 'default', 'inherited']).optional(), pendingRoute: z.boolean().optional(),
  isolated: z.boolean().optional(), checkout: checkoutSchema.optional(),
  started: z.boolean(), state: z.enum(['waiting', 'working', 'paused', 'killed']),
  cursor: z.number().int().nonnegative(), report: z.number().int().nonnegative(),
  deliveryHold: z.enum(['capacity', 'closing']).nullable().optional(),
  verdict: z.enum(['pending', 'changes', 'pass']), fault: z.string().optional(),
})
const postSchema = z.object({
  no: z.number().int().positive(), at: z.string(), from: z.string(), to: z.array(z.string()),
  kind: z.enum(['goal', 'brief', 'post', 'report', 'review', 'monitor', 'notice', 'finish']),
  text: z.string(), fact: factSchema.optional(),
})
const boardSchema = z.object({
  id: z.string(), title: z.string(), objective: z.string(),
  phase: z.enum(['active', 'complete', 'stopped']),
  members: z.array(memberSchema), posts: z.array(postSchema),
})
const stateSchema = z.object({ rootId: z.string(), inherited: z.number().int().nonnegative(),
  checkout: checkoutSchema.nullable(), allowedRoutes: z.array(routeSchema).nullable(), board: boardSchema.nullable() })
const deltaSchema = z.object({
  rootId: z.string(), boardId: z.string(), version: z.literal(1),
  open: boardSchema.optional(), title: z.string().optional(),
  add: z.array(memberSchema).optional(),
  update: z.array(memberSchema.partial().required({ id: true })).optional(),
  posts: z.array(postSchema.omit({ no: true })).optional(),
  phase: z.enum(['complete', 'stopped']).optional(),
})

export const projection = {
  key: KEY, stateVersion: 1, stateSchema,
  init: (header, inherited = 0) => ({ rootId: header.id, inherited, checkout: null, allowedRoutes: null, board: null }),
  apply(state, event) {
    // Legacy DSH releases recorded the allowlist in the Session. Current releases
    // keep it in the Host settings service; runtime.js uses this projection only
    // when that service is unavailable, so a stale event cannot override it.
    if (event.type === 'subagent/model-selection-policy' && state.allowedRoutes === null) {
      const routes = z.array(routeSchema).safeParse(event.data?.allowedModels)
      return { ...state, allowedRoutes: routes.success ? routes.data : [] }
    }
    if (event.ignorable !== true || event.seq < state.inherited) return state
    if (event.type === WORKTREE) {
      const checkout = checkoutSchema.safeParse(event.data)
      return checkout.success ? { ...state, checkout: checkout.data } : state
    }
    if (event.type !== EVENT || event.data?.rootId !== state.rootId) return state
    const parsed = deltaSchema.safeParse(event.data)
    if (!parsed.success) {
      const board = state.board
      if (board?.phase !== 'active' || board.id !== event.data.boardId) return state
      // Broken plugin data can stop its own run; the host Session must remain readable.
      const at = new Date(event.time)
      const p = { no: board.posts.length + 1, at: Number.isNaN(at.getTime()) ? board.posts.at(-1)?.at ?? '' : at.toISOString(), from: 'system',
        to: [], kind: 'notice', text: 'Whale Pod stopped at an unreadable board record #' + event.seq + '.' }
      return { ...state, board: { ...board, phase: 'stopped', posts: board.posts.concat(p) } }
    }
    const delta = parsed.data
    if (delta.open) return { ...state, board: delta.open }
    const board = state.board
    if (!board || board.phase !== 'active' || board.id !== delta.boardId) return state
    // An older writer records a revision as a member update plus a free-text
    // post in the same delta. Recover the numbered assignment on journal replay
    // (including after a rollback) without interpreting a user's ordinary post.
    for (const [index, post] of (delta.posts ?? []).entries()) {
      if (!post.fact && post.kind === 'notice' && post.from === LEAD) {
        const removed = delta.update?.find(change => change.state === 'killed')
        const member = removed && board.members.find(m => m.id === removed.id)
        if (member && post.text === 'Retired @' + member.name) {
          const transfers = delta.update.filter(change => typeof change.reviewer === 'string')
          post.fact = { type: 'retire', memberId: member.id, workers: transfers.map(change => change.id),
            ...(transfers.length && { nextReviewer: transfers[0].reviewer }) }
        }
      }
      if (post.fact || post.kind !== 'post' || !post.text.startsWith(revisionPrefix)) continue
      const worker = board.members.find(m => m.role === 'worker' && post.to.length === 1 && post.to[0] === m.name)
      const update = worker && delta.update?.find(change => change.id === worker.id && change.report === 0
        && change.verdict === 'pending' && change.brief === post.text.slice(revisionPrefix.length))
      if (!update) continue
      update.briefNo = board.posts.length + index + 1
      post.fact = { type: 'brief', memberId: worker.id, brief: update.brief, reviewer: worker.reviewer }
    }
    let members = board.members
    if (delta.add?.length) members = members.concat(delta.add)
    if (delta.update?.length) {
      members = members.map(member => {
        const changes = delta.update.filter(item => item.id === member.id)
        return changes.length ? Object.assign({}, member, ...changes) : member
      })
    }
    const posts = delta.posts?.length ? board.posts.concat(delta.posts.map((post, index) =>
      ({ ...post, no: board.posts.length + index + 1 }))) : board.posts
    return { ...state, board: {
      ...board, title: delta.title ?? board.title, phase: delta.phase ?? board.phase, members, posts,
    } }
  },
  wire: { summary: false, viewSchema: boardSchema.nullable(), view: state => state.board },
}

export function note(from, to, kind, text) {
  return { at: new Date().toISOString(), from, to: [...new Set(to)], kind, text }
}

function member(name, role, brief, fields = {}) {
  return { id: randomUUID(), name, role, brief, started: false, state: 'waiting',
    cursor: 0, report: 0, verdict: 'pending', ...fields }
}

export function openBoard(root, objective) {
  const selection = root.model.current()
  return {
    id: randomUUID(), title: objective.split(/\r?\n/)[0].slice(0, 90), objective, phase: 'active',
    members: [
      member(LEAD, 'coordinator', '分工、处理分歧并根据验证结果汇总。', {
        id: root.id, started: true, ...(selection && { route: { provider: selection.provider, model: selection.model,
          ...(selection.reasoningEffort && { reasoningEffort: selection.reasoningEffort }) } }),
      }),
      member(MONITOR, 'monitor', '全员空闲且目标未完成时提醒协调者。'),
    ],
    posts: [{ ...note('user', [LEAD], 'goal', objective), no: 1 }],
  }
}

export function nonblank(value, field) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${field} requires text.`)
  return value.trim()
}

export function byName(board, name) {
  const found = board.members.find(m => m.name === name)
  if (!found) throw new Error(`Unknown swarm member @${name}.`)
  return found
}

/** Normalize one ownership spec so `src/x`, `./src/x` and `src\x` compare equal. */
const ownsPath = value => String(value).trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '').toLowerCase()

/** Two ownership specs collide when either path is a prefix of the other (`src` covers `src/x`). */
const ownsCollide = (a, b) => a === b || a.startsWith(b + '/') || b.startsWith(a + '/')

/** Reject overlapping file ownership so parallel workers never edit the same file. */
function assertOwnershipFree(board, batch) {
  const claims = []
  for (const item of board.members) {
    if (item.state === 'killed' || !Array.isArray(item.owns)) continue
    // 改判自己（revise）时，自己原有的声明不算冲突。
    if (batch.some(spec => spec.id && spec.id === item.id)) continue
    for (const path of item.owns) claims.push({ name: item.name, path: ownsPath(path) })
  }
  for (const spec of batch) {
    if (!Array.isArray(spec.owns) || !spec.owns.length) continue
    const mine = spec.owns.map(path => ({ name: spec.name.trim(), path: ownsPath(nonblank(path, 'owns')) }))
    for (const claim of mine) {
      const hit = claims.find(other => ownsCollide(claim.path, other.path))
      if (hit) throw new Error(`@${claim.name} claims ${claim.path}, which @${hit.name} already owns. Split the files or run the work in sequence.`)
    }
    claims.push(...mine)
  }
}

// Commit all assignments and public briefs before any child can read the board.
export function plan(board, args, defaultRoute, defaultOrigin = 'inherited') {
  if (!Array.isArray(args.workers) || !args.workers.length) throw new Error('Supply at least one worker.')
  const existing = new Set(board.members.map(m => m.name))
  const groups = new Set(board.members.map(m => m.group).filter(Boolean))
  assertOwnershipFree(board, args.workers)
  const names = args.workers.map(spec => {
    const name = validAlias(nonblank(spec.name, 'name'))
    if (existing.has(name) || groups.has(name)) throw new Error(`Name already in use: ${name}`)
    existing.add(name)
    return name
  })
  const add = [], posts = []
  let verifierCount = board.members.filter(m => m.role === 'verifier').length
  // 验收者由谁当：`separate`（默认）与旧行为一致——按每四人一个验收者分批；`self` 让小队伍
  // 不另派验收员，由协调者自己验一轮，省掉一个 agent。auto 暂与 separate 同义：把「按人数自动
  // 分级」做成默认会影响所有既有的 1–2 人派单（实测会让 runtime 套件挂住），先只提供显式开关，
  // 默认分级留到单独一版验证后再改。
  const verifyMode = String(args.verify ?? 'auto')
  if (!['auto', 'self', 'separate'].includes(verifyMode)) throw new Error('verify must be auto, self or separate.')
  const separate = verifyMode !== 'self'
  let i = 0
  for (let groupsLeft = separate ? Math.ceil(names.length / 4) : 1; groupsLeft > 0; groupsLeft--) {
    let reviewer = LEAD
    if (separate) {
      verifierCount++
      reviewer = verifierCount === 1 ? 'verifier' : `verifier-${verifierCount}`
    }
    const batch = args.workers.slice(i, i + (separate ? Math.ceil((names.length - i) / groupsLeft) : names.length - i))
    const targets = names.slice(i, i + batch.length).map(n => '@' + n).join(', ')
    // 验收者由运行时自动创建，客户端不会为它生成显示名；这里给一个可读的默认标签，
    // 否则关系图/成员卡上只有 @别名，与新队伍里带显示名的执行者显得格格不入。
    // 显式传入的 verifier_display_name 优先，其次取本组第一个执行者的显示名（或别名）。
    const explicitLabel = String(args.verifier_display_name ?? '').trim()
    const batchLabel = String(batch.find(spec => String(spec.displayName || '').trim())?.displayName
      ?? batch[0]?.name ?? '').trim().slice(0, 16)
    const verifierDisplayName = explicitLabel ? explicitLabel.slice(0, 24)
      : batchLabel ? `验收 · ${batchLabel}`.slice(0, 24) : ''
    const verifierFields = {
      ...(verifierDisplayName && { displayName: verifierDisplayName }),
      ...((args.verifier_route || defaultRoute) ? { route: args.verifier_route ?? defaultRoute,
        routeOrigin: args.verifier_route ? 'explicit' : defaultOrigin } : {}),
    }
    // 验收的价值在于「独立判断」，不在于「独立重做」。旧文案要求 exercise the stated acceptance
    // criteria，结果验收者把作者已经给出证据的环境事实（哈希、版本、安装路径）和整轮测试重演一遍，
    // 线性烧 token 却几乎不提高置信度。现在明确收窄：只核「结论所依赖的那些主张」。
    // 有结构化验收项时直接把它们摊进验收简报：验收者只需要「跑这条命令、比对这段输出」，
    // 不需要自己猜该验什么——猜是复算哈希、重跑全套的根源。
    const checks = []
    for (const spec of batch) {
      for (const item of spec.acceptance ?? []) {
        checks.push(`@${String(spec.name).trim()}: \`${nonblank(item?.command, 'acceptance.command')}\` → \`${nonblank(item?.expect, 'acceptance.expect')}\``)
      }
    }
    const acceptanceText = checks.length
      ? ` Run exactly these declared acceptance commands and compare their actual output: ${checks.join('; ')}. If one cannot run, say why instead of inventing a substitute check.`
      : ''
    const check = separate ? member(reviewer, 'verifier',
      `Verify ${targets} against the acceptance criteria in each brief, not by redoing the work. Read the delivered `
      + `artifacts and recompute only what the report leaves unproven or what the verdict actually turns on. Skip facts `
      + `the report already established and nobody disputes (version strings, file hashes, install paths, a second `
      + `full-suite run). Read the diff before the summary: check it stays inside each worker's declared file ownership, `
      + `that it does what the brief asked, and that no assertion was weakened or deleted just to make tests pass. Reuse `
      + `the worker's test output only when it names the same base/head; once the snapshot moves that evidence is void. `
      + `Cover what crosses pieces: when the change touches a shared module or something its callers depend on, check the `
      + `seam itself — all modules can be green individually and still fail where they meet. `
      + `Send one swarm_review per report: pass with a one-line reason plus the residual risk you did not cover, or `
      + `changes with file:line, observed behaviour and expected behaviour. If the coordinator later asks for one cross-module smoke on the merged commit, it is a declared post-merge check: run it on the commit you are given and report that commit on the board — never a changes review of a worker whose own checks passed. In a shared directory the merged line is the working tree after the coordinator commits it; name that commit.${acceptanceText}`,
      verifierFields) : null
    if (check) {
      add.push(check)
      posts.push({ ...note(LEAD, [reviewer], 'brief', check.brief),
        fact: { type: 'brief', memberId: check.id, brief: check.brief } })
    }
    for (const spec of batch) {
      const fields = { reviewer, briefNo: board.posts.length + posts.length + 1 }
      // 显示名只是 UI 标签；协议仍用 @name。
      if (spec.displayName) fields.displayName = String(spec.displayName).slice(0, 24)
      if (spec.route || defaultRoute) {
        fields.route = spec.route ?? defaultRoute
        fields.routeOrigin = spec.route ? 'explicit' : defaultOrigin
      }
      if (spec.group) {
        fields.group = validAlias(spec.group)
        if (existing.has(fields.group)) throw new Error(`Group collides with member @${fields.group}.`)
      }
      if (spec.cwd) fields.cwd = nonblank(spec.cwd, 'cwd')
      if (spec.isolated) fields.isolated = true
      if (Array.isArray(spec.owns) && spec.owns.length) fields.owns = spec.owns.map(path => nonblank(path, 'owns'))
      if (Array.isArray(spec.acceptance) && spec.acceptance.length) {
        fields.acceptance = spec.acceptance.map(item => ({
          command: nonblank(item?.command, 'acceptance.command'),
          expect: nonblank(item?.expect, 'acceptance.expect'),
        }))
      }
      const worker = member(spec.name.trim(), 'worker', nonblank(spec.brief, 'brief'), fields)
      add.push(worker)
      posts.push({ ...note(LEAD, [worker.name], 'brief', worker.brief),
        fact: { type: 'brief', memberId: worker.id, brief: worker.brief, reviewer } })
      // 没有独立验收员时（verify: self），验收项没有「验收者简报」可以承载——它只存在
      // 成员的 acceptance 字段里，板上看不见。协调者代验时正是最需要看到它的，所以单独发一条。
      if (!separate && Array.isArray(fields.acceptance) && fields.acceptance.length) {
        posts.push({ ...note(LEAD, [LEAD], 'post',
          `Acceptance for @${worker.name} (coordinator verifies this one): `
          + `run exactly these and compare the actual output: ${acceptanceLines(worker.name, fields.acceptance).join('; ')}.`) })
      }
    }
    i += batch.length
  }
  return { ...(args.title && { title: nonblank(args.title, 'title') }), add, posts }
}

export function recipients(board, addresses, from) {
  const live = board.members.filter(m => m.state !== 'killed')
  const targets = new Set()
  for (const raw of addresses) {
    const address = raw.replace(/^@/, '').toLowerCase()
    let matches
    if (address === 'all') matches = live
    else if (address === 'lead') matches = live.filter(m => m.role === 'coordinator')
    else if (address === 'workers' || address === 'verifiers') matches = live.filter(m => m.role + 's' === address)
    else matches = live.filter(m => m.name === address || m.group === address)
    if (!matches.length) throw new Error(`Unknown or retired mention @${address}.`)
    for (const m of matches) if (m.name !== from && m.role !== 'monitor') targets.add(m.name)
  }
  return [...targets]
}

export function parseMentions(text) {
  // Ignore email addresses and inline words. Chinese punctuation is a delimiter.
  return [...text.matchAll(/(?<![a-zA-Z0-9_@.+-])@([a-z][a-z0-9-]{0,31})(?![a-zA-Z0-9_-])/g)].map(hit => hit[1])
}

export function message(board, from, text, to = parseMentions(text)) {
  return { posts: [note(from, recipients(board, to, from), 'post', nonblank(text, 'message'))] }
}

/** Render one worker's executable acceptance checks the way the verifier brief states them. */
const acceptanceLines = (name, acceptance) => (acceptance ?? []).map(item =>
  `@${String(name).trim()}: \`${nonblank(item?.command, 'acceptance.command')}\` → \`${nonblank(item?.expect, 'acceptance.expect')}\``)

const normalizeAcceptance = acceptance => acceptance.map(item => ({
  command: nonblank(item?.command, 'acceptance.command'),
  expect: nonblank(item?.expect, 'acceptance.expect'),
}))

// 改判可以连「文件归属」和「可执行验收项」一起换。只换 brief 会留下旧的 acceptance——
// 验收者照样跑旧命令、按旧标准签收，而协调者以为验收标准已经变了。
export function revise(board, from, worker, brief, expectedBriefNo, patch = {}) {
  if (worker.role !== 'worker' || worker.state === 'killed') throw new Error('Select an assigned worker.')
  if (expectedBriefNo !== undefined && expectedBriefNo !== briefVersion(board, worker)) {
    throw new Error('The brief changed while you were editing. Copy your draft and reopen the latest brief before saving.')
  }
  brief = nonblank(brief, 'replacement brief')
  const update = { id: worker.id, brief, briefNo: board.posts.length + 1, report: 0, verdict: 'pending' }
  if (patch.owns !== undefined) {
    if (!Array.isArray(patch.owns) || !patch.owns.length) throw new Error('owns must list the files this worker now owns.')
    assertOwnershipFree(board, [{ name: worker.name, id: worker.id, owns: patch.owns }])
    update.owns = patch.owns.map(path => nonblank(path, 'owns'))
  }
  if (patch.acceptance !== undefined) {
    if (!Array.isArray(patch.acceptance)) throw new Error('acceptance must be an array of command/expect checks.')
    update.acceptance = normalizeAcceptance(patch.acceptance)
  }
  const posts = [{ ...note(from, [worker.name], 'post', revisionPrefix + brief),
    fact: { type: 'brief', memberId: worker.id, brief, reviewer: worker.reviewer } }]
  // 验收标准/归属换了就必须让验收者知道：它手里的旧命令和旧范围都已经过期。
  const changed = []
  if (update.acceptance !== undefined) {
    changed.push(`Acceptance for @${worker.name} changed. The previous commands are void; re-verify against these — `
      + `run exactly them and compare the actual output: ${acceptanceLines(worker.name, update.acceptance).join('; ')}.`)
  }
  if (update.owns !== undefined) {
    changed.push(`File ownership for @${worker.name} is now: ${update.owns.join(', ')}. Keep the diff inside it.`)
  }
  if (changed.length) posts.push({ ...note(from, [worker.reviewer || LEAD], 'post', changed.join(' ')) })
  return { update: [update], posts }
}

export function retire(board, m, options = {}) {
  if (!['worker', 'verifier'].includes(m.role) || m.state === 'killed') throw new Error('Select a current worker or verifier.')
  // 退员会把成员置 killed，而 review 只认 live 验收者与成员——「先退休后验收」会让最后那份
  // 报告永久悬空、谁也不能签。这里直接拒绝，除非调用方显式声明作废（作废会记进板史）。
  const pending = m.role === 'worker' && m.report > 0 && m.verdict === 'pending'
  if (pending && !options.voidReports) {
    throw new Error('@' + m.name + ' still has pending report #' + m.report
      + '. Review it first, or retire with voidReports to void it explicitly.')
  }
  const fact = { type: 'retire', memberId: m.id, workers: [] }
  if (pending) fact.voidedReport = m.report
  const delta = { update: [{ id: m.id, state: 'killed' }], posts: [{ ...note(LEAD, [], 'notice', 'Retired @' + m.name), fact }] }
  const workers = board.members.filter(w => w.reviewer === m.name && w.state !== 'killed')
  if (workers.length) {
    const index = board.members.filter(v => v.role === 'verifier').length + 1
    const reviewer = 'verifier-' + index
    fact.nextReviewer = reviewer
    fact.workers = workers.map(worker => worker.id)
       const brief = 'Take over independent verification for ' + workers.map(w => '@' + w.name).join(', ') + '.'
       // 替补验收者沿用原验收者的显示名，避免退员后同一批人在 UI 上突然只剩 @别名。
       // routeOrigin 必须一起继承：只抄 route 会让「显式选择」在替补节点上退化成来源未知，
       // 而来源未知时按 fail-closed 推断只在「路由 ≠ 协调者模型」时成立；一旦被撤销的显式路由
       // 恰好等于协调者模型，就会误判成继承并被放行。
       delta.add = [member(reviewer, 'verifier', brief, {
         ...(m.displayName && { displayName: m.displayName }),
         ...(m.route ? { route: m.route } : {}),
         ...(m.routeOrigin && { routeOrigin: m.routeOrigin }),
       })]
    delta.posts.push({ ...note(LEAD, [reviewer], 'brief', brief),
      fact: { type: 'brief', memberId: delta.add[0].id, brief } })
    for (const w of workers) {
      delta.update.push({ id: w.id, reviewer })
      if (w.report && w.verdict === 'pending')
        delta.posts.push(note(LEAD, [reviewer], 'post', 'Review @' + w.name + ' report #' + w.report + '.'))
    }
  }
  return delta
}

export function report(board, worker, evidence, briefNo) {
  worker = board.members.find(person => person.id === worker.id)
  if (worker?.role !== 'worker' || worker.state === 'killed') throw new Error('Only an assigned worker can submit work.')
  if (worker.isolated && !worker.checkout) throw new Error('Create the assigned worktree before reporting.')
  let currentBrief = worker.briefNo
  if (currentBrief == null) {
    const briefs = board.posts.filter(post => briefOf(post, worker) != null)
    currentBrief = briefs.at(-1)?.no
    // A pre-upgrade tool call can safely omit the reference only for an
    // unchanged, delivered first assignment written by the legacy Host.
    if (briefNo === undefined && briefs.length === 1 && !briefs[0].fact && briefs[0].kind === 'brief') briefNo = currentBrief
  }
  if (!Number.isSafeInteger(briefNo) || briefNo <= 0) {
    throw new Error('Submit against the numbered brief you received. Wait for the latest assignment, complete it, then pass its post number as brief.')
  }
  if (briefNo !== currentBrief) {
    // An outdated reference only needs a corrected resubmit once the cursor has
    // received the current brief; ending the turn is required solely while that
    // brief is still undelivered.
    const next = worker.cursor < currentBrief
      ? `End this turn to receive it, complete it, then resubmit with brief: ${currentBrief}.`
      : `Resubmit with brief: ${currentBrief}.`
    throw new Error(`Submitted numbered brief #${briefNo} is not current; current brief is #${currentBrief}. ${next}`)
  }
  if (worker.cursor < briefNo) {
    throw new Error(`Submitted numbered brief #${briefNo} is current, but cursor #${worker.cursor} has not received it. End this turn to receive the latest brief #${currentBrief}, complete it, then resubmit with brief: ${currentBrief}.`)
  }
  let text = nonblank(evidence, 'evidence')
  if (worker.checkout) text += '\nCheckout: ' + worker.checkout.path + '\nBranch: ' + worker.checkout.branch + '\nBase: ' + worker.checkout.baseCommit
  return { update: [{ id: worker.id, report: board.posts.length + 1, verdict: 'pending' }],
    posts: [{ ...note(worker.name, [worker.reviewer], 'report', text),
      fact: { type: 'report', memberId: worker.id, briefNo, reviewer: worker.reviewer } }] }
}

export function review(board, verifier, args) {
  const worker = byName(board, args.worker)
  verifier = board.members.find(person => person.id === verifier.id)
  // 小队伍不另派验收员时，worker.reviewer 就是协调者（LEAD）：协调者以「验收者」身份签收。
  // 这条只对「本板上确实没有独立验收员」的成员生效——有 verifier 时协调者不能代签。
  const selfReviewed = worker.reviewer === LEAD && verifier?.role === 'coordinator'
  if (!(verifier?.role === 'verifier' || selfReviewed) || verifier.state === 'killed' || worker.role !== 'worker'
      || worker.reviewer !== verifier.name || worker.state === 'killed') {
    throw new Error('Only the assigned verifier (or the coordinator when no verifier was assigned) may review an active worker’s report.')
  }
  if (!worker.report || worker.report !== args.report || worker.verdict !== 'pending') {
    throw new Error('Review the latest pending report on the board.')
  }
  const current = deliveryFacts(worker, board.posts, board.members)
  if (!currentReport(worker, current) || current.review || current.reviewer !== verifier.name) {
    throw new Error('The pending report no longer matches this assignment or verifier. Read the board again.')
  }
  if (!['changes', 'pass'].includes(args.verdict)) throw new Error('Expected changes or pass.')
  const to = args.verdict === 'pass' ? [LEAD] : [worker.name]
  const evidence = nonblank(args.evidence, 'evidence')
  // 「通过」必须自带一条它没有覆盖的风险。没有这一栏时，`evidence: "ok"` 也能收队，
  // 验收就退化成盖章——Astra 的 80/20 就是要把这件事从「提示词希望」变成「结构上做不到」。
  const residualRisk = nonblank(args.residualRisk, 'residualRisk')
  if (residualRisk.length < 8) throw new Error('Name the residual risk you did not cover, in at least 8 characters.')
  return { update: [{ id: worker.id, verdict: args.verdict }],
    posts: [{ ...note(verifier.name, to, 'review',
      `@${worker.name} #${worker.report} [${args.verdict}] ${evidence}\nResidual risk: ${residualRisk}`),
      fact: { type: 'review', memberId: worker.id, workerName: worker.name, reviewerId: verifier.id,
        briefNo: current.briefNo, reportNo: worker.report, verdict: args.verdict, evidence, residualRisk } }] }
}

export function finish(board, summary, seam = null) {
  const workers = board.members.filter(m => m.role === 'worker' && m.state !== 'killed')
  if (!workers.length) throw new Error('Assign workers before finishing.')
  const history = indexHistory(board)
  const missing = workers.filter(member => !currentPass(member, history.forMember(member)))
  if (missing.length) throw new Error(`Independent verification pending: ${missing.map(m => '@' + m.name).join(', ')}`)
  // 结构化的签收还必须带着残余风险；只有 v1 的纯文本 review（没有 fact）才豁免，
  // 否则旧板回放会永远结束不了。
  const undocumented = workers.filter(member => {
    const review = reviewOf(history.forMember(member).review)
    return review && review.residualRisk === undefined
  })
  if (undocumented.length) {
    throw new Error(`Verification has no recorded residual risk: ${undocumented.map(m => '@' + m.name).join(', ')}. `
      + 'Re-run swarm_review with residualRisk before finishing.')
  }
  // 合并线冒烟的结构门禁：两个及以上 worker 的轮次里，接缝是真实存在的风险，
  // 「没跑」和「跑了但过了」都必须留下凭据，否则收队被拒——闭锁不能只是措辞。
  const multi = workers.length >= 2
  let fact = {}
  if (seam && typeof seam === 'object') {
    const skip = String(seam.skipReason ?? '').trim()
    const commit = String(seam.commit ?? '').trim()
    if (skip) {
      if (skip.length < 8) throw new Error('Explain why no cross-module smoke applies, in at least 8 characters.')
      fact = { skipReason: skip, ...(seam.noRepoReason ? { noRepoReason: seam.noRepoReason } : {}),
        ...(seam.rewriteReason ? { rewriteReason: seam.rewriteReason } : {}) }
    } else if (commit || seam.command || seam.output) {
      if (!/^[0-9a-f]{7,40}$/i.test(commit)) throw new Error('The cross-module smoke must name the merge commit it ran on (7-40 hex chars).')
      fact = { commit, command: nonblank(seam.command, 'seam.command'), output: nonblank(seam.output, 'seam.output'),
        ...(seam.selfVerified ? { selfVerified: true } : {}),
        ...(seam.repo ? { repo: seam.repo } : {}),
        // 校验结果一律落盘：验过记 true/false，没验记 false —— 沉默不是通过。
        commitVerified: seam.commitVerified === true,
        ...(seam.noRepoReason ? { noRepoReason: seam.noRepoReason } : {}),
        ...(seam.rewriteReason ? { rewriteReason: seam.rewriteReason } : {}),
        ...(seam.commitOnHead !== undefined ? { commitOnHead: seam.commitOnHead } : {}) }
    }
  }
  if (multi && !fact.commit && !fact.skipReason) {
    throw new Error('This round had ' + workers.length + ' workers, so the merged line needs cross-module evidence: '
      + 'pass the merge commit, the command and its actual output, or a skipReason if no seam applies. '
      + 'Not running it is not a neutral state.')
  }
  return { phase: 'complete', posts: [{ ...note(LEAD, [], 'finish', nonblank(summary, 'summary')), fact: { type: 'finish', ...fact } }] }
}

export function line(p) {
  const to = p.to.length ? ' → ' + p.to.map(n => '@' + n).join(' ') : ''
  const assignment = p.fact?.type === 'brief' && p.fact.reviewer ? ` (swarm_report brief: ${p.no})` : ''
  return `#${p.no} ${p.at} @${p.from}${to} [${p.kind}]${assignment} ${p.text}`
}

export function boardText(board, { after = 0, member: filter, limit = 40, latest = false } = {}) {
  if (!Number.isSafeInteger(after) || after < 0) throw new Error('after must be a non-negative post number.')
  const matching = board.posts.filter(p => p.no > after && (!filter || p.from === filter || p.to.includes(filter) || reviewOf(p)?.workerName === filter))
  const page = latest ? matching.slice(-limit) : matching.slice(0, limit)
  const history = indexHistory(board)
  const roster = board.members.map(m => {
    const verdict = m.report ? recordedVerdict(m, history.forMember(m)) : m.verdict
    const info = [m.role, m.state, m.route?.model, m.reviewer && 'review @' + m.reviewer, m.briefNo && 'brief #' + m.briefNo,
      m.group && 'group @' + m.group, m.report && `#${m.report} ${verdict}`, m.fault, m.checkout?.path ?? m.cwd].filter(Boolean)
    return `@${m.name}  ${info.join(' · ')}`
  })
  const more = !latest && matching.length > page.length ? `\n/swarm board ${page.at(-1).no}${filter ? ' @' + filter : ''}` : ''
  return [`${board.title} [${board.phase}] · ${board.posts.length} posts`, ...roster, '', ...page.map(line)].join('\n') + more
}
