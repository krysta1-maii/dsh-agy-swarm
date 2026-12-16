// 0.9.24 独立回归（@tester-2 视角）：两个 worker 共享接口时的「跨模块冒烟」，
// 从 worker 的验收项里移除，改由「验合并线的那一个人」执行。
//
// 与 test/verifier-brief.test.mjs 里实现者自己补的那条互补：
//   ① 这里锁语义（谁执行、运行期只能落一个角色、失败/未跑怎么算），不复制整句文案；
//   ② 验收者简报（src/board.js，开工前下发）与验收者角色提示（src/tools.js，运行期授权）
//      是同一条职责的两个入口。任何一侧单独改，另一侧就变成「验收者自己发明的额外检查」，
//      验收者有权拒跑——这是本次改动的接缝，必须一起锁；
//   ③ 失败路径：0.9.23 的「验收项里必须有跨模块冒烟」不得回流，且这条职责不得被重新塞回 worker。
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile, readdir } from 'node:fs/promises'
import { EVENT, byName, openBoard, plan, projection, report, review } from '../src/board.js'
import { registerSwarmTools } from '../src/tools.js'

const root = { id: 'root-cm', model: { current: () => ({ provider: 'test', model: 'base' }) } }

function journal() {
  let seq = 0
  let state = projection.init({ id: root.id }, 0)
  const board = openBoard(root, 'Cross-module smoke')
  function append(delta) {
    const event = { seq: seq++, type: EVENT, ignorable: true, data: {
      version: 1, rootId: root.id, boardId: board.id, ...delta } }
    state = projection.apply(state, event)
    return state.board
  }
  append({ open: board })
  return { get board() { return state.board }, append }
}
const workers = n => Array.from({ length: n }, (_, i) =>
  ({ name: 'fix-' + (i + 1), brief: 'Check package ' + i, group: 'fixes' }))

// 真实下发给子会话的角色系统提示（与 test/verifier-brief.test.mjs 的 harness 同构，
// 但这里独立实现，避免两处一起改时互相掩盖）。
function promptHarness() {
  const rootAgent = { id: 'root', session: { header: {} }, model: { current: () => undefined } }
  const workerAgent = { id: 'worker', session: { header: { origin: 'subagent' } } }
  const verifierAgent = { id: 'verifier', session: { header: { origin: 'subagent' } } }
  const agents = new Map([[rootAgent.id, rootAgent], [workerAgent.id, workerAgent],
    [verifierAgent.id, verifierAgent]])
  const board = { id: 'round-cm', phase: 'active', title: 'Test', objective: 'Test', posts: [], members: [
    { id: rootAgent.id, name: 'coordinator', role: 'coordinator', state: 'waiting' },
    { id: workerAgent.id, name: 'fix-1', role: 'worker', state: 'waiting', reviewer: 'verifier' },
    { id: verifierAgent.id, name: 'verifier', role: 'verifier', state: 'waiting' },
  ] }
  let section
  const located = agent => agents.get(agent.id) ? { root: rootAgent, board,
    member: board.members.find(m => m.id === agent.id) } : undefined
  const ctx = { agents, tools: { guard() {}, get() {}, register() {} },
    systemPrompt: { section(contribution) { section = contribution }, getSectionOrder() { return 10 } } }
  const rt = { locate: located, roundNote: () => '', current: (_, id) => id === board.id ? board : undefined,
    require() {}, validateRoute() {}, resolveDefaultRoute() { return { origin: 'inherited' } },
    validateAssignments() {}, publish() {} }
  registerSwarmTools(ctx, rt, { mode: { enabled: () => true } })
  return { prompt: agent => section.text({ agent }), rootAgent, workerAgent, verifierAgent }
}

// ---- 正常路径：职责被移出 worker 验收项，落到合并线 ----

test('正常路径：共享接口的跨模块冒烟留在合并线，worker 仍要锁自己的接口契约', () => {
  const f = promptHarness()
  const coordinator = f.prompt(f.rootAgent)
  assert.match(coordinator, /does not belong in any worker's acceptance checks/,
    '一个分支缺另一边，所以不能写进任何 worker 的验收项')
  assert.match(coordinator, /keep the per-worker check to its own interface contract/,
    '移走的是跨模块冒烟，不是 worker 自己的检查——不能读成「不用写检查」')
  assert.match(coordinator, /place the smoke on the merged line/, '冒烟落在合并后的线上')
  assert.doesNotMatch(coordinator, /include one cross-module smoke command/,
    '0.9.23 的旧要求不得残留')
})

test('正常路径：有验收员时由验收员执行，且这是开工前就声明的职责而不是临时加码', () => {
  const f = promptHarness()
  const coordinator = f.prompt(f.rootAgent)
  // 断言语义而不是词序：默认落到验收员，时点在合并之后。
  assert.match(coordinator, /if this batch has a verifier,/, '默认落到验收员')
  assert.match(coordinator, /ask it on the board/, '通过板上点名要求，而不是偷偷塞进它的简报')
  assert.match(coordinator, /(after you merge|merge first)/, '合并之后才问')
  assert.match(coordinator, /wait(?:ing)? for its finding/, '要等它的结论，不能发完就算')
  assert.match(coordinator, /Name the merge commit you ran it on/, '证据必须绑到合并提交')
  // 验收者一侧同样要接到授权，否则它会按「只验自己简报里的验收项」拒跑
  const verifier = f.prompt(f.verifierAgent)
  assert.match(verifier, /cross-module smoke on the merged commit/, '验收者知道要跑的是合并提交上的冒烟')
  assert.match(verifier, /declared as a post-merge check, not an invented substitute/,
    '验收者被告知这不是替你发明额外检查')
  assert.match(verifier, /run it on the commit you are given/, '跑在给定的合并提交上')
  assert.match(verifier, /(name|report) that commit/, '跑在哪个提交就报哪个提交')
})

// ---- 接缝：简报（board.js）与角色提示（tools.js）必须同频 ----

test('接缝：验收者简报与角色提示指向同一次「协调者在板上提出的合并后冒烟」', () => {
  const j = journal()
  j.append(plan(j.board, { workers: workers(2) }))
  const brief = byName(j.board, 'verifier').brief
  // 开工前：简报里已经有这条职责，验收者不会以为是自己加的
  assert.match(brief, /cross-module smoke on the merged commit/)
  assert.match(brief, /post-merge check/i, '简报把它声明成合并后的检查')
  assert.match(brief, /run it on the commit you are given/)
  // 两个入口共享的最小不变量：触发者（协调者）+ 对象（merged commit）+ 执行方式（跑给定的提交）
  const f = promptHarness()
  const prompt = f.prompt(f.verifierAgent)
  for (const [text, label] of [[brief, 'brief'], [prompt, 'prompt']]) {
    assert.match(text, /cross-module smoke/, label + '：都指同一件事')
    assert.match(text, /merged commit/, label + '：都绑合并提交')
    assert.match(text, /run it on the commit you are given/, label + '：都以「给定的提交」为准')
  }
  assert.match(prompt, /inside your mandate/, '运行期授权：验收者知道这是职责内的事')
  // 多验收员批次里每个验收员都拿到这条声明，而不是只有第一个
  const many = journal()
  many.append(plan(many.board, { workers: workers(5) }))
  for (const name of ['verifier', 'verifier-2']) {
    assert.match(byName(many.board, name).brief, /post-merge check/i, name + ' 也要收到同一条声明')
  }
})

// ---- 边界：两条分支在运行期各自可执行、且彼此不能串 ----

test('边界：无独立验收员时协调者自己跑（self 分支确实存在），且只能记成自验', () => {
  const f = promptHarness()
  const coordinator = f.prompt(f.rootAgent)
  assert.match(coordinator, /with no separate verifier you run it yourself/, 'self 分支存在')
  assert.match(coordinator, /record it as self-verified/, '自己跑要标注为自验')
  assert.match(coordinator, /never as an independent pass/, '自验不能算独立通过')
  // 机制上确认：verify:self 时确实没有验收员，worker.reviewer 就是协调者，
  // 所以「run it yourself」有一个能签收的人，不是一句空话。
  const j = journal()
  j.append(plan(j.board, { workers: workers(2), verify: 'self' }))
  assert.equal(j.board.members.filter(m => m.role === 'verifier').length, 0)
  assert.equal(byName(j.board, 'fix-1').reviewer, 'coordinator')
})

test('边界：有独立验收员时协调者不能代签，自验那条分支不能被拿来冒充独立通过', () => {
  const j = journal()
  j.append(plan(j.board, { workers: workers(1) }))
  const worker = () => byName(j.board, 'fix-1')
  const coordinator = byName(j.board, 'coordinator')
  assert.ok(byName(j.board, 'verifier'), '默认路径仍有独立验收员')
  j.append({ update: [{ id: worker().id, cursor: worker().briefNo }] })
  j.append(report(j.board, worker(), 'implementation', worker().briefNo))
  assert.throws(() => review(j.board, coordinator, { worker: worker().name, report: worker().report,
    verdict: 'pass', evidence: 'self', residualRisk: 'Snapshot reuse beyond this check.' }),
  /assigned verifier/, '有验收员时协调者的签收必须被拒绝')
})

// ---- 失败路径：冒烟本身的可证伪性 + 旧要求回流 ----

test('失败路径：冒烟必须用强弱可区分的输入，失败或未跑都不允许宣称组合可用', () => {
  const coordinator = promptHarness().prompt(promptHarness().rootAgent)
  assert.match(coordinator, /large-magnitude or boundary case/,
    '必须给大数值/边界输入，温顺输入下两套实现本来就一致')
  assert.match(coordinator, /on tame inputs two different implementations often agree and the smoke proves nothing/)
  assert.match(coordinator, /Failing it blocks the round, not the worker/,
    '冒烟失败拦的是整合，不是已自检通过的 worker')
  assert.match(coordinator, /an unrun smoke leaves the integration unproven/,
    '没跑不是中性状态，不能当成通过')
})

test('失败路径：worker 侧没有被重新塞回跨模块冒烟，旧文案不得在 src/ 回流', async () => {
  const worker = promptHarness().prompt(promptHarness().workerAgent)
  assert.doesNotMatch(worker, /cross-module smoke/i, 'worker 的职责里不该出现跨模块冒烟')
  assert.doesNotMatch(worker, /merged commit/i, 'worker 也不负责合并线上的检查')
  const dir = new URL('../src/', import.meta.url)
  const files = (await readdir(dir)).filter(name => name.endsWith('.js'))
  assert.ok(files.length >= 10, '扫描到 src 下的源文件')
  const stale = []
  for (const name of files) {
    const text = await readFile(new URL(name, dir), 'utf8')
    for (const marker of ['include one cross-module smoke command',
      'the split is not clean enough to run in parallel']) {
      if (text.includes(marker)) stale.push(name + ': ' + marker)
    }
  }
  assert.deepEqual(stale, [], '0.9.23 的旧要求只允许存在于历史提交里')
})
