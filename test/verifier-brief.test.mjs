// 0.9.10 独立回归：验收者只判断「结论所依赖的主张」，不复算已确立的事实。
// 与 @developer-2 在 test/board.test.js 的单点断言互补：这里同时覆盖
// ① plan() 生成的验收简报（单/多验收者、目标隔离、替补路径），
// ② 实际下发给验收者子会话的角色系统提示（tools.js 的 systemPrompt.section），
// ③ 工作者的简报与提示未被误改，④ src/ 内不得残留旧的「重做一遍」文案。
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile, readdir } from 'node:fs/promises'
import { EVENT, boardText, byName, openBoard, plan, projection, retire } from '../src/board.js'
import { registerSwarmTools } from '../src/tools.js'

const root = { id: 'root-a', model: { current: () => ({ provider: 'test', model: 'base' }) } }

function journal() {
  let seq = 0
  let state = projection.init({ id: root.id }, 0)
  const board = openBoard(root, 'Verifier brevity')
  const history = []
  function append(delta) {
    const event = { seq: seq++, type: EVENT, ignorable: true, data: {
      version: 1, rootId: root.id, boardId: board.id, ...delta } }
    history.push(event)
    state = projection.apply(state, event)
    return state.board
  }
  append({ open: board })
  return { get board() { return state.board }, append, history }
}
const workers = n => Array.from({ length: n }, (_, i) =>
  ({ name: 'fix-' + (i + 1), brief: 'Check package ' + i, group: 'fixes' }))

// 新文案的核心承诺。用语义正则而不是整句复制，避免把断言变成文案快照。
const judgement = /not by redoing the work/i
const scope = /only what the report leaves unproven or what the verdict actually turns on/i
const skipFacts = /Skip facts[\s\S]*version strings[\s\S]*file hashes[\s\S]*install paths[\s\S]*full-suite run/i
const perReport = /one swarm_review per report/i
const passShape = /pass with a one-line reason plus the residual risk you did not cover/i
const changesShape = /changes with file:line, observed behaviour and expected behaviour/i
const oldBrief = /exercise the stated acceptance criteria/i
const oldPrompt = /Independently inspect each assigned report|reproduce checks/i

function assertBrevity(text, label) {
  assert.match(text, judgement, label + ': 验收是判断而不是重做')
  assert.match(text, scope, label + ': 只核结论所依赖的主张')
  assert.match(text, skipFacts, label + ': 已确立的版本/哈希/安装路径/整轮测试默认跳过')
  assert.match(text, perReport, label + ': 每份报告一次验收')
  assert.match(text, passShape, label + ': pass 必须给一行理由和未覆盖风险')
  assert.match(text, changesShape, label + ': changes 必须给 file:line 与实测/预期')
  assert.doesNotMatch(text, oldBrief, label + ': 旧的 exercise the stated acceptance criteria 不得回流')
}

test('plan(): the auto-assigned verifier brief narrows verification to judgement, not replay', () => {
  const j = journal()
  j.append(plan(j.board, { workers: workers(1) }))
  const brief = byName(j.board, 'verifier').brief
  assertBrevity(brief, 'verifier brief')
  assert.match(brief, /@fix-1/, 'brief 仍点名它负责的执行者')
  assert.match(brief, /Verify @fix-1 against the acceptance criteria in each brief/, '仍然要求对照简报验收')
  // 简化不等于放水：仍然必须读产物、必须给结论。
  assert.match(brief, /Read the delivered artifacts/, '仍然要读交付产物')
})

test('plan(): every verifier in a multi-verifier batch gets the narrowed brief and only its own targets', () => {
  const j = journal()
  j.append(plan(j.board, { workers: workers(5) }))
  const v1 = byName(j.board, 'verifier')
  const v2 = byName(j.board, 'verifier-2')
  assertBrevity(v1.brief, 'verifier brief')
  assertBrevity(v2.brief, 'verifier-2 brief')
  // 5 个执行者按 4 人一组均分：v1 拿 fix-1..3，v2 拿 fix-4..5（与既有分组算法一致）。
  for (const n of ['fix-1', 'fix-2', 'fix-3']) assert.match(v1.brief, new RegExp('@' + n + '(?!\\d)'))
  for (const n of ['fix-4', 'fix-5']) assert.match(v2.brief, new RegExp('@' + n + '(?!\\d)'))
  assert.doesNotMatch(v1.brief, /@fix-4/, 'v1 不得认领 v2 的目标')
  assert.doesNotMatch(v2.brief, /@fix-1/, 'v2 不得认领 v1 的目标')
  assert.equal(v1.brief.split('@fix-2').length - 1, 1, '每个目标只点名一次')
  assert.equal(v2.brief.split('@fix-5').length - 1, 1, '每个目标只点名一次')
})

test('plan(): publishing the brief keeps the new wording readable on the public board', () => {
  const j = journal()
  j.append(plan(j.board, { workers: workers(1) }))
  const text = boardText(j.board, {})
  assert.match(text, /not by redoing the work/, '板上同步可见收窄后的验收要求')
})

test('plan(): worker briefs and reviewer wiring are untouched by the verifier wording change', () => {
  const j = journal()
  j.append(plan(j.board, { workers: workers(2) }))
  for (const spec of [{ name: 'fix-1', brief: 'Check package 0' }, { name: 'fix-2', brief: 'Check package 1' }]) {
    const w = byName(j.board, spec.name)
    assert.equal(w.brief, spec.brief, 'worker brief 必须原样保留')
    assert.doesNotMatch(w.brief, /swarm_review|redoing the work/, 'worker brief 不得混入验收者指令')
    assert.equal(w.reviewer, 'verifier')
  }
  const briefs = j.board.posts.filter(p => p.kind === 'brief')
  assert.equal(briefs.length, 3, '2 条 worker brief + 1 条 verifier brief')
  assert.ok(briefs.some(p => p.fact?.brief?.includes('not by redoing the work')), 'brief 事实里保存收窄后的原文')
})

test('retire(): a replacement verifier keeps the public handoff brief; narrowing survives via the role prompt', () => {
  const j = journal()
  j.append(plan(j.board, { workers: workers(1) }))
  const verifier = byName(j.board, 'verifier')
  j.append({ update: [{ id: verifier.id, state: 'killed' }] })
  const handoff = retire(j.board, verifier)
  j.append(handoff)
  const replacement = byName(j.board, handoff.posts.find(p => p.fact?.type === 'retire').fact.nextReviewer)
  // 观察到的现状：替补简报只说接管范围，收窄来自角色系统提示（下一条用例锁住）。
  assert.equal(replacement.brief, 'Take over independent verification for @fix-1.')
  assert.doesNotMatch(replacement.brief, oldBrief, '替补简报不得把旧的完整重做要求带回来')
})

// ---- 角色系统提示：实际下发给子会话的文本 ----

function promptHarness() {
  const rootAgent = { id: 'root', session: { header: {} }, model: { current: () => undefined } }
  const workerAgent = { id: 'worker', session: { header: { origin: 'subagent' } } }
  const verifierAgent = { id: 'verifier', session: { header: { origin: 'subagent' } } }
  const monitorAgent = { id: 'monitor', session: { header: { origin: 'subagent' } } }
  const agents = new Map([[rootAgent.id, rootAgent], [workerAgent.id, workerAgent],
    [verifierAgent.id, verifierAgent], [monitorAgent.id, monitorAgent]])
  const board = { id: 'round', phase: 'active', title: 'Test', objective: 'Test', posts: [], members: [
    { id: rootAgent.id, name: 'coordinator', role: 'coordinator', state: 'waiting' },
    { id: workerAgent.id, name: 'fix-1', role: 'worker', state: 'waiting', reviewer: 'verifier' },
    { id: verifierAgent.id, name: 'verifier', role: 'verifier', state: 'waiting' },
    { id: monitorAgent.id, name: 'monitor', role: 'monitor', state: 'waiting' },
  ] }
  let section
  const located = agent => agents.get(agent.id) ? { root: rootAgent, board,
    member: board.members.find(m => m.id === agent.id) } : undefined
  const ctx = { agents,
    tools: { guard() {}, get() {}, register() {} },
    systemPrompt: { section(contribution) { section = contribution }, getSectionOrder() { return 10 } } }
  const rt = { locate: located, roundNote: () => '', current: (_, id) => id === board.id ? board : undefined,
    require() {}, validateRoute() {}, resolveDefaultRoute() { return { origin: 'inherited' } },
    validateAssignments() {}, publish() {} }
  registerSwarmTools(ctx, rt, { mode: { enabled: () => true } })
  return { prompt: agent => section.text({ agent }), rootAgent, workerAgent, verifierAgent, monitorAgent }
}

test('role prompt: verifier is told to skip already-proven facts and not re-derive the change', () => {
  const f = promptHarness()
  const prompt = f.prompt(f.verifierAgent)
  assert.match(prompt, /You are @verifier, a Whale Pod verifier/, '角色身份不变')
  assert.match(prompt, /Do not re-derive the whole change|not by redoing the work/i, '角色提示同样要求判断而非重做')
  assert.match(prompt, /skip what the report already proved/i)
  assert.match(prompt, /file hashes/i)
  assert.match(prompt, /full-suite run/i)
  assert.match(prompt, /Do not re-derive the whole change/i)
  assert.match(prompt, /Send swarm_review with the report post number/i, '仍必须按报告号落一次验收')
  assert.match(prompt, /pass with one line of reasoning plus the residual risk you did not cover/i)
  assert.match(prompt, /changes with file:line and observed versus expected behaviour/i)
  assert.match(prompt, /Use swarm_board to read public briefs and swarm_post for coordination/, '协作入口不变')
  assert.doesNotMatch(prompt, oldPrompt, '旧的「独立复跑/复现检查」文案不得回流')
})

test('role prompt: worker and coordinator prompts are not rewritten by the verifier change', () => {
  const f = promptHarness()
  const worker = f.prompt(f.workerAgent)
  assert.match(worker, /Own only your assigned scope/, 'worker 职责不变')
  assert.doesNotMatch(worker, /skip what the report already proved|Judge each assigned report/i,
    'worker 不应收到验收者指令')
  const coordinator = f.prompt(f.rootAgent)
  assert.match(coordinator, /The runtime assigns independent verifiers/, '协调者策略不变')
  assert.match(coordinator, /Use swarm_finish only after every retained worker has a current pass/, '完成门禁不变')
  assert.doesNotMatch(coordinator, /Judge each assigned report/i, '协调者不承担逐份验收')
})

// 0.9.12：两个验收者对着同一个 HEAD 报出 342/313/0/29 与 301/300/1 两个互斥数字，
// 差别只在 cwd、命令子集和快照没说清。所以「可复核」必须写进提示词，而不是靠人自觉。
test('证据三件套：命令 + cwd/repo + HEAD，缺一不可复用', () => {
  const f = promptHarness()
  const prompt = f.prompt(f.verifierAgent)
  assert.match(prompt, /name the three things that make it reproducible/)
  assert.match(prompt, /the exact command, the cwd or repo it ran in, and the HEAD it ran at/)
  assert.match(prompt, /a number without them cannot be reused by anyone/)
  // 协调者要知道：验收命令必须带绝对 repo 路径，否则 cwd=D:\pi 直接 fatal
  const coordinator = f.prompt(f.rootAgent)
  assert.match(coordinator, /Write each acceptance command with the absolute repo path/)
  assert.match(coordinator, /a bare "git diff" fails when the session cwd is not a repository/)
})

test('source scan: no stale replay-everything wording survives anywhere under src/', async () => {
  const dir = new URL('../src/', import.meta.url)
  const files = (await readdir(dir)).filter(name => name.endsWith('.js'))
  assert.ok(files.length >= 10, '扫描到 src 下的源文件')
  const stale = []
  for (const name of files) {
    const text = await readFile(new URL(name, dir), 'utf8')
    for (const marker of ['exercise the stated acceptance criteria',
      'Independently inspect each assigned report', 'reproduce checks']) {
      if (text.includes(marker)) stale.push(name + ': ' + marker)
    }
  }
  assert.deepEqual(stale, [], '旧文案只允许存在于回归断言的否定匹配中')
})

// 0.9.22：真实小任务里发现的规格矛盾——简报正文写「求和后舍入」，验收项写的是逐行舍入的
// 数字。worker 当时选择按验收项实现并上报，这个行为要固定下来：可执行的检查才是契约。
test('规格正文与验收项冲突时，worker 按验收项实现并上报', () => {
  const f = promptHarness()
  const worker = f.prompt(f.workerAgent)
  assert.match(worker, /When the brief text and its declared acceptance checks disagree, the checks are the contract/)
  assert.match(worker, /never quietly pick one/)
  // 协调者一侧：两个描述指向同一契约，冲突由协调者裁决
  const coordinator = f.prompt(f.rootAgent)
  assert.match(coordinator, /Your prose and your acceptance checks are two descriptions of one contract/)
  assert.match(coordinator, /never leave a worker to guess which one you meant/)
})

// 0.9.23：两条真机跑出来的缺口。
// ① worker 在 worktree/分支里改完不提交——协调者策略说「合并分支」，但分支等于 base，
//    工作树里的改动没有任何地方可合。提交必须是交付的一部分。
// ② 两个 worker 共享接口时，各自的验收项都绿、拼起来仍可断（多文件任务实测）。
test('worktree 里的工作必须先提交再交付，且合并前要核对 commit 真在分支上', () => {
  const f = promptHarness()
  const worker = f.prompt(f.workerAgent)
  assert.match(worker, /not delivered until it is committed/)
  assert.match(worker, /report the branch, the commit hash and the files you touched/)
  assert.match(worker, /The coordinator merges branches, not working trees/)
  const coordinator = f.prompt(f.rootAgent)
  assert.match(coordinator, /Require the worker's report to name its branch and commit/)
  assert.match(coordinator, /a branch still sitting on its base commit means nothing was committed/)
})

// 0.9.24：跨模块冒烟不能塞进单个 worker 的验收项（一个分支缺另一边），
// 而且它属于「验合并线的人」——有验收员就该验收员跑，只有 self 模式才轮到协调者。
test('跨模块冒烟：运行时解析到单一角色，且 self 模式不得记成独立通过', () => {
  const f = promptHarness()
  const coordinator = f.prompt(f.rootAgent)
  // 不写「A 或 B」：责任由「谁验合并线」解析，唯一的例外是 self 模式
  assert.match(coordinator, /The duty resolves to exactly one role at run time/)
  assert.match(coordinator, /merge first and then ask it on the board for the smoke on the merge commit/)
  assert.match(coordinator, /never files it as a changes review against a worker whose own checks passed/)
  assert.match(coordinator, /with no separate verifier you run it yourself and record it as self-verified in your finish summary — never as an independent pass/)
  assert.match(coordinator, /Name the merge commit you ran it on/)
  // 豁免只限端到端冒烟；worker 仍要自检自己的接口契约
  assert.match(coordinator, /keep the per-worker check to its own interface contract instead/)
  // 接缝要有强弱可区分的用例
  assert.match(coordinator, /Give it a large-magnitude or boundary case/)
  // 闭锁：没跑也不等于没事——留痕为空不能当绿色通过
  assert.match(coordinator, /Not running it is not a neutral state either/)
  assert.match(coordinator, /you may not report the combination as working while it is missing/)
  // 退休时序：人退了就没人可问，签过的也不作数
  assert.match(coordinator, /retire members only after the merged check is done and its merge commit is on the board/)
  assert.match(coordinator, /a review signed before retirement does not count/)
  // 接缝挂在集成而不在 worker：自身验收项过了的 worker 不应被否决
  assert.match(coordinator, /Failing it blocks the round, not the worker/)
  assert.match(coordinator, /you may not report the combination as working/)
})

test('共享目录模式下由协调者负责最终提交，否则改动永远躺在工作树里', () => {
  const f = promptHarness()
  assert.match(f.prompt(f.rootAgent), /In a shared directory \(no branch per worker\) you commit the verified work yourself before finishing/)
})

test('验收者拿到「后合并冒烟」的合法通道，但不许把它记成对已通过 worker 的改动要求', () => {
  const f = promptHarness()
  const verifier = f.prompt(f.verifierAgent)
  assert.match(verifier, /post-merge check, not an invented substitute/)
  assert.match(verifier, /run it on the commit you are given and report that commit on the board/)
  assert.match(verifier, /rather than filing it as a changes review against a worker whose own checks passed/)
  // 简报同步带边界：接缝失败是集成失败，不得变成 worker 的 changes
  const j = journal()
  j.append(plan(j.board, { workers: workers(1) }))
  assert.match(byName(j.board, 'verifier').brief, /never a changes review of a worker whose own checks passed/)
})

// 0.9.31：委派是干净上下文。鲸群一直用 spawn（inheritsParentContext=false），
// 但从没写进规则；fork 会把手误连同结论一起交给子代理，独立性就假了。
test('委派是干净上下文：简报自包含，fork 不算独立验证', () => {
  const f = promptHarness()
  const coordinator = f.prompt(f.rootAgent)
  assert.match(coordinator, /runs in a fresh context and never sees this conversation/)
  assert.match(coordinator, /summarize that into the brief instead of forking the context/)
  assert.match(coordinator, /you know what you left out/)
  assert.match(coordinator, /Never treat an opinion from a forked context as independent verification/)
})

// 0.9.36：真实事故——共享工作区里一个 worker 用 --amend 把别人已 staged 的文件卷进自己的提交，
// 随后 git reset 把另一个 worker 的提交从分支上抹掉，对方不知道自己的提交已经没了。
// 根因之一是我们的提示词只写了「run git add and commit」：在共享索引里，这正是 git add -A 的起点。
test('提交纪律必须限定到自己 owns 的路径，并禁止共享树里的改写操作', () => {
  const f = promptHarness()
  const worker = f.prompt(f.workerAgent)
  assert.match(worker, /stage only the exact paths you own \(never git add -A and never git add \.\)/)
  assert.match(worker, /no --amend, no git reset in any form, no rebase, no checkout -- \./)
  assert.match(worker, /To unstage, use git restore --staged <path>/)
  assert.match(worker, /git show --stat <sha> rather than base\.\.HEAD/)
  const coordinator = f.prompt(f.rootAgent)
  assert.match(coordinator, /stage only the paths those workers own and never git add -A/)
  assert.match(coordinator, /a reset can silently erase a commit whose author does not know it is gone/)
})
