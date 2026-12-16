import assert from 'node:assert/strict'
import test from 'node:test'
import { EVENT, boardText, byName, finish, message, openBoard, plan, projection, report, retire, review, revise } from '../src/board.js'
import { boardAt, deliveryFacts } from '../src/facts.js'

const root = { id: 'root-a', model: { current: () => ({ provider: 'test', model: 'base' }) } }

test('member pages include reviews of that worker in both latest and explicit cursor mode', () => {
  const board = openBoard(root, 'Paging')
  board.posts = [
    { no: 1, kind: 'post', from: 'user', to: ['ada'], text: 'first' },
    { no: 2, kind: 'report', from: 'ada', to: ['verifier'], text: 'delivery' },
    { no: 3, kind: 'review', from: 'verifier', to: ['coordinator'], text: '@ada #2 [pass] checked' },
    { no: 4, kind: 'post', from: 'user', to: [], text: 'other' },
  ]
  const latest = boardText(board, { member: 'ada', limit: 1, latest: true })
  assert.match(latest, /^#3 /m)
  assert.doesNotMatch(latest, /^#(?:1|2|4) |\/swarm board/m)
  const cursor = boardText(board, { member: 'ada', limit: 1, after: 1 })
  assert.match(cursor, /^#2 /m)
  assert.match(cursor, /\/swarm board 2 @ada$/)
})

function journal() {
  let seq = 0
  let state = projection.init({ id: root.id }, 0)
  const history = []
  const board = openBoard(root, 'Implement independent packages')
  function append(delta) {
    const event = { seq: seq++, type: EVENT, ignorable: true, data: {
      version: 1, rootId: root.id, boardId: board.id, ...delta,
    } }
    history.push(event)
    state = projection.apply(state, event)
    return state.board
  }
  append({ open: board })
  return { get board() { return state.board }, append, history }
}
const workers = n => Array.from({ length: n }, (_, i) => ({ name: 'fix-' + (i + 1), brief: 'Check package ' + i, group: 'fixes' }))

test('balanced independent reviewers and public briefs precede parallel work', () => {
  const j = journal()
  const board = j.append(plan(j.board, { workers: workers(5) }))
  const assigned = board.members.filter(m => m.role === 'worker')
  assert.deepEqual(assigned.map(m => m.reviewer), ['verifier', 'verifier', 'verifier', 'verifier-2', 'verifier-2'])
  assert.equal(board.posts.filter(p => p.kind === 'brief').length, 7)
  const post = message(board, 'fix-1', '@fixes and @fix-2 please check. a@host.test is email.')
  assert.deepEqual(post.posts[0].to, assigned.slice(1).map(m => m.name))
  assert.throws(() => message(board, 'user', '@missing test'), /Unknown/)
  assert.throws(() => plan(board, { workers: workers(2) }), /already in use/)
})

test('@lead resolves to the live coordinator without changing group or role mentions', () => {
  const j = journal()
  const board = j.append(plan(j.board, { workers: workers(2) }))
  assert.deepEqual(message(board, 'user', '@lead please review').posts[0].to, ['coordinator'])
  assert.deepEqual(message(board, 'user', '@workers continue').posts[0].to, ['fix-1', 'fix-2'])
  assert.deepEqual(message(board, 'user', '@fixes continue').posts[0].to, ['fix-1', 'fix-2'])
  const all = message(board, 'user', '@lead and @all status').posts[0].to
  assert.equal(all.filter(name => name === 'coordinator').length, 1)
})

test('a changed report or replacement brief invalidates approval', () => {
  const j = journal()
  j.append(plan(j.board, { workers: workers(1) }))
  const w = () => byName(j.board, 'fix-1')
  const v = () => byName(j.board, 'verifier')
  const check = (n, verdict) => review(j.board, v(), { worker: w().name, report: n, verdict, evidence: 'Independently ran the check.', residualRisk: 'Other call sites not re-run.' })
  const originalBrief = w().briefNo
  j.append({ update: [{ id: w().id, cursor: originalBrief }] })
  j.append(report(j.board, w(), 'first version', originalBrief))
  const first = w().report
  assert.throws(() => review(j.board, w(), { worker: w().name, report: first }), /assigned verifier/)
  assert.deepEqual(j.append(check(first, 'changes')).posts.at(-1).to, ['fix-1'])
  j.append(report(j.board, w(), 'updated version', originalBrief))
  assert.throws(() => check(first, 'pass'), /latest/)
  j.append(check(w().report, 'pass'))
  j.append(revise(j.board, 'user', w(), 'Exercise another case.'))
  assert.throws(() => finish(j.board, 'done'), /pending/)
  const replacement = w().briefNo
  assert.throws(() => report(j.board, w(), 'late old work', originalBrief), /numbered brief/)
  assert.throws(() => report(j.board, w(), 'undelivered assignment', replacement), /numbered brief/)
  j.append({ update: [{ id: w().id, cursor: replacement }] })
  assert.throws(() => report(j.board, w(), 'late after delivery', originalBrief), /numbered brief/)
  assert.throws(() => report(j.board, w(), 'no reference'), /numbered brief/)
  j.append(report(j.board, w(), 'case included', replacement))
  j.append(check(w().report, 'pass'))
  assert.equal(j.append(finish(j.board, 'verified')).phase, 'complete')
})

test('report rejection identifies stale, undelivered and invalid brief numbers', () => {
  const j = journal()
  j.append(plan(j.board, { workers: workers(1) }))
  const worker = () => byName(j.board, 'fix-1')
  const original = worker().briefNo
  j.append({ update: [{ id: worker().id, cursor: original }] })
  j.append(revise(j.board, 'user', worker(), 'Use the replacement assignment.'))
  const current = worker().briefNo
  const rejection = briefNo => {
    let failure
    try {
      report(j.board, worker(), 'work evidence', briefNo)
    } catch (error) {
      failure = error
    }
    assert.ok(failure instanceof Error, `brief ${String(briefNo)} must be rejected`)
    return failure.message
  }

  const stalePrefix = `Submitted numbered brief #${original} is not current; current brief is #${current}.`
  // Delivered current brief: only the number is wrong, so the same turn can resubmit.
  j.append({ update: [{ id: worker().id, cursor: current }] })
  const staleDelivered = rejection(original)
  assert.equal(staleDelivered, `${stalePrefix} Resubmit with brief: ${current}.`)
  assert.doesNotMatch(staleDelivered, /End this turn/)

  // The current brief is still undelivered, so both rejections must end the turn.
  j.append({ update: [{ id: worker().id, cursor: original }] })
  const undelivered = rejection(current)
  assert.equal(undelivered,
    `Submitted numbered brief #${current} is current, but cursor #${original} has not received it. End this turn to receive the latest brief #${current}, complete it, then resubmit with brief: ${current}.`)
  assert.match(undelivered, /End this turn/)
  const staleUndelivered = rejection(original)
  assert.equal(staleUndelivered, `${stalePrefix} End this turn to receive it, complete it, then resubmit with brief: ${current}.`)
  assert.match(staleUndelivered, /End this turn/)

  const invalidMessage = 'Submit against the numbered brief you received. Wait for the latest assignment, complete it, then pass its post number as brief.'
  for (const invalid of [undefined, 0, -1, 1.5]) assert.equal(rejection(invalid), invalidMessage)

  j.append({ update: [{ id: worker().id, cursor: current }] })
  j.append(report(j.board, worker(), 'replacement complete', current))
  assert.equal(j.board.posts.at(-1).fact.briefNo, current)
})

test('retiring a verifier transfers pending reports to a new identity', () => {
  const j = journal()
  j.append(plan(j.board, { workers: workers(1) }))
  const worker = byName(j.board, 'fix-1')
  j.append({ update: [{ id: worker.id, cursor: worker.briefNo }] })
  j.append(report(j.board, byName(j.board, 'fix-1'), 'artifact', worker.briefNo))
  j.append(retire(j.board, byName(j.board, 'verifier')))
  assert.equal(byName(j.board, 'verifier').state, 'killed')
  assert.equal(byName(j.board, 'fix-1').reviewer, 'verifier-2')
  assert.deepEqual(j.board.posts.at(-1).to, ['verifier-2'])
  assert.throws(() => message(j.board, 'user', '@verifier old target'), /retired/)
  j.append(review(j.board, byName(j.board, 'verifier-2'), { worker: worker.name, report: byName(j.board, worker.name).report,
    verdict: 'pass', evidence: 'Verified after the handoff.', residualRisk: 'Snapshot reuse beyond this check.' }))
  assert.equal(finish(j.board, 'done').phase, 'complete')
})

test('typed signoffs ignore names and verdicts in evidence; each replay frame keeps its own roster', () => {
  const j = journal()
  j.append(plan(j.board, { workers: workers(2) }))
  const worker = () => byName(j.board, 'fix-1')
  const verifier = () => byName(j.board, 'verifier')
  const brief = worker().briefNo
  j.append({ update: [{ id: worker().id, cursor: brief }] })
  j.append(report(j.board, worker(), 'work evidence', brief))
  j.append(review(j.board, verifier(), { worker: worker().name, report: worker().report, verdict: 'changes', residualRisk: 'Remaining call sites not re-run.',
    evidence: 'Expected [pass] but tests fail. Cross-checked with @fix-2.' }))
  const before = j.board.posts.length
  assert.equal(deliveryFacts(worker(), j.board.posts, j.board.members).passed, false)
  assert.equal(deliveryFacts(byName(j.board, 'fix-2'), j.board.posts, j.board.members).review, null)
  j.append(retire(j.board, verifier()))
  const atReview = boardAt(j.board, before)
  assert.ok(atReview.members.some(m => m.name === 'verifier' && m.state !== 'killed'))
  assert.ok(!atReview.members.some(m => m.name === 'verifier-2'))
  assert.equal(byName(atReview, 'fix-1').reviewer, 'verifier')
  assert.equal(byName(atReview, 'fix-1').verdict, 'changes')
  assert.equal(boardAt(j.board, 1).members.filter(m => m.role === 'worker').length, 0)
})

test('an existing v1 assignment can receive a version-bound report after upgrade', () => {
  const j = journal()
  const legacy = plan(j.board, { workers: workers(1) })
  for (const m of legacy.add) delete m.briefNo
  for (const p of legacy.posts) delete p.fact
  j.append(legacy)
  const w = () => byName(j.board, 'fix-1')
  const no = j.board.posts.at(-1).no
  j.append({ update: [{ id: w().id, cursor: no }] })
  assert.equal(report(j.board, w(), 'in-flight legacy invocation').posts[0].fact.briefNo, no)
  j.append(report(j.board, w(), 'Delivered after upgrade.', no))
  j.append(review(j.board, byName(j.board, 'verifier'), { worker: w().name, report: w().report,
    verdict: 'pass', evidence: 'Checked the files.', residualRisk: 'Snapshot reuse beyond this check.' }))
  assert.equal(finish(j.board, 'Verified.').phase, 'complete')
})

test('a v1 revision after a rollback restores the correct brief number when the journal is reopened', () => {
  const j = journal()
  j.append(plan(j.board, { workers: workers(1) }))
  const worker = () => byName(j.board, 'fix-1')
  const initial = worker().briefNo
  const text = 'Revised assignment. Submit a new report.\nNew scope'
  j.append(message(j.board, 'user', text, [worker().name]))
  assert.equal(deliveryFacts(worker(), j.board.posts, j.board.members).briefNo, initial, 'ordinary text cannot revise the assignment')
  j.append({ update: [{ id: worker().id, brief: 'New scope', report: 0, verdict: 'pending' }],
    posts: [{ at: new Date(0).toISOString(), from: 'user', to: [worker().name], kind: 'post', text }] })
  const next = worker().briefNo
  assert.equal(next, j.board.posts.at(-1).no)
  j.append({ update: [{ id: worker().id, cursor: next }] })
  assert.throws(() => report(j.board, worker(), 'old', initial), /numbered brief/)
  assert.equal(j.append(report(j.board, worker(), 'new', next)).posts.at(-1).fact.briefNo, next)
})

test('replay restores the board on its original root and skips inherited or unrelated records', () => {
  const j = journal()
  j.append(plan(j.board, { workers: workers(1) }))
  j.append(message(j.board, 'user', '@fix-1 use the new fixture'))
  const history = JSON.parse(JSON.stringify(j.history))
  const replay = (id, inherited) => history.reduce(projection.apply, projection.init({ id }, inherited))
  assert.deepEqual(replay(root.id, 0).board, j.board)
  assert.equal(replay('fork', history.length).board, null)
  assert.equal(replay('other-root', 0).board, null)
  assert.deepEqual(j.board.posts.map(p => p.no), j.board.posts.map((_, i) => i + 1))
})

test('an isolated worker reports its actual DSH checkout', () => {
  const j = journal()
  j.append(plan(j.board, { workers: [{ ...workers(1)[0], isolated: true }] }))
  const worker = () => byName(j.board, 'fix-1')
  assert.throws(() => report(j.board, worker(), 'not yet'), /worktree/)
  const checkout = { path: '/tmp/test-tree', branch: 'fix-1', baseCommit: 'abc', repositoryRoot: '/tmp/project' }
  j.append({ update: [{ id: worker().id, checkout, cursor: worker().briefNo }] })
  j.append(report(j.board, worker(), 'verified artifact', worker().briefNo))
  assert.match(j.board.posts.at(-1).text, /Branch: fix-1/)
})

test('an unknown record version stops only its own board and cannot fabricate a pass', () => {
  const j = journal()
  j.append(plan(j.board, { workers: workers(1) }))
  const state = j.history.reduce(projection.apply, projection.init({ id: root.id }, 0))
  const event = { type: EVENT, ignorable: true, seq: 100, time: 0,
    data: { rootId: root.id, boardId: j.board.id, version: 999 } }
  const next = projection.apply(state, event)
  assert.equal(next.board.phase, 'stopped')
  assert.equal(byName(next.board, 'fix-1').verdict, 'pending')
  assert.match(next.board.posts.at(-1).text, /unreadable/)
})

test('displayName survives plan, projection apply and the wire view', () => {
  // 0.7.0 的真因：memberSchema 没声明 displayName，zod 在 delta/wire 两处把它剥掉，
  // 于是正文里的显示名永远是空的，界面只能退回 @别名（用户看到的「显示名都不对」）。
  const j = journal()
  const board = j.append(plan(j.board, { workers: [
    { name: 'refactorer', brief: 'Refactor packages', displayName: '重构优化' },
    { name: 'tester', brief: 'Test packages' },
  ] }))
  const byAlias = name => board.members.find(m => m.name === name)
  assert.equal(byAlias('refactorer').displayName, '重构优化')
  assert.equal('displayName' in byAlias('tester'), false, '没显式给的成员不写字段')
  const wire = projection.wire.viewSchema.safeParse(board)
  assert.equal(wire.success, true)
  assert.equal(wire.data.members.find(m => m.name === 'refactorer').displayName, '重构优化')
  // 协议标识不受影响：提及与验收仍然只认 @别名
  assert.equal(byAlias('refactorer').name, 'refactorer')
  assert.equal(byAlias('refactorer').role, 'worker')
})

test('projection round-trips a board whose members carry displayName', () => {
  const j = journal()
  const board = j.append(plan(j.board, { workers: [{ name: 'docs', brief: 'Write docs', displayName: '文档发布' }] }))
  const state = projection.init({ id: root.id }, 0)
  const replay = j.history.reduce((acc, event) => projection.apply(acc, event), state)
  assert.equal(replay.board.members.find(m => m.name === 'docs').displayName, '文档发布')
  assert.equal(board.phase, 'active')
})

test('only the live verifier identity can review the exact current assignment', () => {
  const j = journal()
  j.append(plan(j.board, { workers: workers(1) }))
  const worker = () => byName(j.board, 'fix-1')
  const verifier = byName(j.board, 'verifier')
  j.append({ update: [{ id: worker().id, cursor: worker().briefNo }] })
  j.append(report(j.board, worker(), 'implementation', worker().briefNo))
  const args = { worker: worker().name, report: worker().report, verdict: 'pass', evidence: 'Checked independently.', residualRisk: 'Snapshot reuse beyond this check.' }
  assert.throws(() => review(j.board, { ...verifier, id: 'stale-session' }, args), /assigned verifier/)
  const damaged = structuredClone(j.board)
  byName(damaged, 'fix-1').brief = 'Another task'
  assert.throws(() => review(damaged, verifier, args), /no longer matches/)
  j.append(review(j.board, verifier, args))
  assert.equal(finish(j.board, 'Signed.').phase, 'complete')
})

test('auto-assigned verifiers carry a readable display name and keep it through replacement', () => {
  // 验收者由运行时自动创建，客户端不会为它生成显示名：关系图上只有 @别名时，
  // 与带显示名的执行者混在一起会显得格格不入（用户反馈）。这里是唯一的来源。
  const j = journal()
  const board = j.append(plan(j.board, { workers: [
    { name: 'docs', brief: 'Write docs', displayName: '文档发布' },
    { name: 'tester', brief: 'Run tests' },
  ] }))
  const verifier = board.members.find(m => m.role === 'verifier')
  assert.equal(verifier.displayName, '验收 · 文档发布', '默认取本组第一个带显示名的执行者')

  const explicit = journal()
  const named = explicit.append(plan(explicit.board, {
    workers: [{ name: 'docs', brief: 'Write docs' }], verifier_display_name: '独立复核',
  }))
  assert.equal(named.members.find(m => m.role === 'verifier').displayName, '独立复核', '显式名称优先')

  const bare = journal()
  const plain = bare.append(plan(bare.board, { workers: [{ name: 'docs', brief: 'Write docs' }] }))
  assert.equal(plain.members.find(m => m.role === 'verifier').displayName, '验收 · docs', '没有显示名时退回别名')

  j.append({ update: [{ id: verifier.id, state: 'killed' }] })
  const handoff = retire(j.board, verifier)
    j.append(handoff)
    const nextReviewer = handoff.posts.find(post => post.fact?.type === 'retire').fact.nextReviewer
    const replacement = byName(j.board, nextReviewer)
    assert.equal(replacement.displayName, '验收 · 文档发布', '替补验收者沿用原显示名')
  })

  // 0.9.10：验收者的价值是「独立判断」而不是「独立重做」。旧文案要求 exercise the stated
  // acceptance criteria，结果验收反复重算哈希/版本、重跑整轮测试，线性烧 token 却几乎不提高
  // 置信度，还会去核根本不存在的范围。brief 必须明确收窄到「结论所依赖的主张」。
  test('验收 brief 要求只核结论所依赖的主张，不复算已确立的事实', () => {
    const j = journal()
    j.append(plan(j.board, { workers: workers(1) }))
    const brief = byName(j.board, 'verifier').brief
    assert.match(brief, /not by redoing the work/, 'verification is judgement, not a replay')
    assert.match(brief, /only what the report leaves unproven or what the verdict actually turns on/)
    assert.match(brief, /Skip facts[\s\S]*file hashes[\s\S]*full-suite run/, 'established facts are skipped by default')
    assert.match(brief, /residual risk you did[\s\S]*not cover/, 'a pass must name the risk it did not cover')
    assert.doesNotMatch(brief, /exercise the stated acceptance criteria/, 'the old replay-everything wording must not come back')
  })

  // 0.9.11：并行施工靠「文件归属」而不是口头约定——两个成员认领同一文件必须被拒绝，
  // 前缀关系也算重叠（src 覆盖 src/x），否则两个 worktree 会改同一行然后合并冲突。
  test('文件归属重叠会被拒绝，前缀关系也算重叠', () => {
    const j = journal()
    j.append(plan(j.board, { workers: [
      { name: 'left', brief: 'Left side', owns: ['src/board.js', 'test/board.test.js'] },
      { name: 'right', brief: 'Right side', owns: ['src/tools.js'] },
    ] }))
    assert.deepEqual(byName(j.board, 'left').owns, ['src/board.js', 'test/board.test.js'])
    // 同一文件
    assert.throws(() => plan(j.board, { workers: [{ name: 'dup', brief: 'Dup', owns: ['src/tools.js'] }] }),
      /@dup claims src\/tools\.js, which @right already owns/)
    // 目录覆盖其下文件（前缀）
    assert.throws(() => plan(j.board, { workers: [{ name: 'dir', brief: 'Dir', owns: ['src'] }] }),
      /@dir claims src, which @left already owns/)
    // 归一化：反斜杠、./ 前缀、大小写、尾斜杠都算同一路径
    assert.throws(() => plan(j.board, { workers: [{ name: 'norm', brief: 'Norm', owns: ['.\\SRC\\Tools.JS\\'] }] }),
      /@norm claims src\/tools\.js/)
    // 互不重叠时放行
    assert.doesNotThrow(() => plan(j.board, { workers: [{ name: 'free', brief: 'Free', owns: ['docs/'] }] }))
  })

  // 0.9.11：验收项必须可执行。自由文本 brief 没法被「直接跑」，验收者只能自由发挥，
  // 于是去复算哈希、重跑全套；结构化 command → expect 才能把验收变成比对。
  test('结构化验收项会进入验收简报，供验收者直接执行', () => {
    const j = journal()
    j.append(plan(j.board, { workers: [{
      name: 'fix-1', brief: 'Fix the composer',
      acceptance: [{ command: 'node N:/pi-tmp/measure-composer.mjs', expect: '"gapToScrollportBottom": 17' }],
    }] }))
    const worker = byName(j.board, 'fix-1')
    assert.deepEqual(worker.acceptance, [{ command: 'node N:/pi-tmp/measure-composer.mjs', expect: '"gapToScrollportBottom": 17' }])
    const brief = byName(j.board, 'verifier').brief
    assert.match(brief, /Run exactly these declared acceptance commands/)
    assert.match(brief, /@fix-1: `node N:\/pi-tmp\/measure-composer\.mjs` → `"gapToScrollportBottom": 17`/)
    assert.match(brief, /If one cannot run, say why instead of inventing a substitute check/)
    // 没有验收项时不塞空话
    const plain = journal()
    plain.append(plan(plain.board, { workers: [{ name: 'no-check', brief: 'Nothing to run' }] }))
    assert.doesNotMatch(byName(plain.board, 'verifier').brief, /Run exactly these declared acceptance commands/)
  })

// 0.9.17：`verify: 'self'` 是「省掉一个 agent」的显式开关，但 0.9.15 交付时它一条测试都没有——
// 只有默认路径被覆盖，等于这个开关从没真跑过。这里补上端到端：不建验收员、reviewer 指向协调者、
// 协调者能以验收者身份签收、完成门禁仍然要求签收。
test('verify: self 不建独立验收员，由协调者代验并签收', () => {
  const j = journal()
  j.append(plan(j.board, { workers: workers(2), verify: 'self' }))
  assert.equal(j.board.members.filter(m => m.role === 'verifier').length, 0, '小队伍不另派验收员')
  const worker = () => byName(j.board, 'fix-1')
  assert.equal(worker().reviewer, 'coordinator', 'reviewer 指向协调者')
  const coordinator = byName(j.board, 'coordinator')
  // 两个 worker 都要走完「报告 → 协调者签收」，完成门禁才不会因为漏签而拒绝
  for (const name of ['fix-1', 'fix-2']) {
    const member = () => byName(j.board, name)
    j.append({ update: [{ id: member().id, cursor: member().briefNo }] })
    j.append(report(j.board, member(), 'implementation', member().briefNo))
    j.append(review(j.board, coordinator,
      { worker: name, report: member().report, verdict: 'pass', evidence: 'Ran the seam check.', residualRisk: 'Snapshot reuse beyond this check.' }))
    assert.equal(member().verdict, 'pass')
  }
  // 0.9.26 起，多 worker 轮次收队必须留下合并线冒烟凭据（或显式不适用理由）
  assert.throws(() => finish(j.board, 'Signed by the coordinator.'), /cross-module evidence/)
  const done = finish(j.board, 'Signed by the coordinator.', {
    commit: 'ab12cd3', command: 'node seam.mjs', output: 'seam: ok', selfVerified: true })
  assert.equal(done.phase, 'complete')
  assert.equal(done.posts[0].fact.commit, 'ab12cd3', '凭据落在板史里')
  assert.equal(done.posts[0].fact.selfVerified, true, 'self 模式只能记 self-verified')
})

test('verify: self 时协调者不能替「另有验收员」的成员代签', () => {
  const j = journal()
  j.append(plan(j.board, { workers: workers(1) }))
  const worker = () => byName(j.board, 'fix-1')
  const coordinator = byName(j.board, 'coordinator')
  assert.ok(byName(j.board, 'verifier'), '默认仍派独立验收员')
  j.append({ update: [{ id: worker().id, cursor: worker().briefNo }] })
  j.append(report(j.board, worker(), 'implementation', worker().briefNo))
  assert.throws(() => review(j.board, coordinator,
    { worker: worker().name, report: worker().report, verdict: 'pass', evidence: 'x', residualRisk: 'Snapshot reuse beyond this check.' }), /assigned verifier/)
})

test('verify: auto 目前等同 separate——按人数自动分级还没开启，别以为它已经生效', () => {
  for (const count of [1, 2, 3]) {
    const j = journal()
    j.append(plan(j.board, { workers: workers(count), verify: 'auto' }))
    assert.equal(j.board.members.filter(m => m.role === 'verifier').length, Math.ceil(count / 4),
      `${count} 个 worker 仍按每四人一个验收员派`)
  }
  assert.throws(() => plan(journal().board, { workers: workers(1), verify: 'bogus' }), /verify must be auto, self or separate/)
})

// 0.9.18：签收必须自带「你没有覆盖的那一条风险」。没有这一栏时 `evidence: "ok"` 也能收队，
// 验收就退化成盖章——Astra 的 80/20 就是要把这件事从「提示词希望」变成「结构上做不到」。
test('签收必须给出残余风险，且它进帖子与事实两处', () => {
  const j = journal()
  j.append(plan(j.board, { workers: workers(1) }))
  const worker = () => byName(j.board, 'fix-1')
  const verifier = byName(j.board, 'verifier')
  j.append({ update: [{ id: worker().id, cursor: worker().briefNo }] })
  j.append(report(j.board, worker(), 'implementation', worker().briefNo))
  const base = { worker: worker().name, report: worker().report, verdict: 'pass', evidence: 'Read the diff.' }
  assert.throws(() => review(j.board, verifier, base), /residualRisk/)
  assert.throws(() => review(j.board, verifier, { ...base, residualRisk: 'short' }), /at least 8 characters/)
  j.append(review(j.board, verifier, { ...base, residualRisk: 'The mobile layout was not re-rendered.' }))
  const post = j.board.posts.at(-1)
  assert.match(post.text, /Residual risk: The mobile layout was not re-rendered\./)
  assert.equal(post.fact.residualRisk, 'The mobile layout was not re-rendered.', '事实里也要有，才能被门禁读到')
  assert.equal(finish(j.board, 'Signed with the risk named.').phase, 'complete')
})

// 0.9.20：改判只能换 brief 的时代，改了验收标准验收者还在跑旧命令——协调者以为门关上了，
// 实际上验收者手里是上一版标准。现在 revise 可以连 acceptance/owns 一起换，并且必须
// 明确告诉验收者「旧命令作废」。
test('改判可以替换验收项与文件归属，并明确通知验收者旧命令作废', () => {
  const j = journal()
  j.append(plan(j.board, { workers: [{ name: 'fix-1', brief: 'First pass', owns: ['src/a.js'],
    acceptance: [{ command: 'node tools/a.mjs', expect: 'gap: 17' }] }] }))
  assert.deepEqual(byName(j.board, 'fix-1').acceptance, [{ command: 'node tools/a.mjs', expect: 'gap: 17' }])
  j.append(revise(j.board, 'coordinator', byName(j.board, 'fix-1'), 'Second pass', undefined, {
    owns: ['src/b.js', 'test/b.test.js'],
    acceptance: [{ command: 'node tools/b.mjs', expect: 'gap: 0' }],
  }))
  const worker = byName(j.board, 'fix-1')
  assert.deepEqual(worker.acceptance, [{ command: 'node tools/b.mjs', expect: 'gap: 0' }], '验收项被替换而不是叠加')
  assert.deepEqual(worker.owns, ['src/b.js', 'test/b.test.js'], '归属也被替换')
  const notice = j.board.posts.at(-1)
  assert.deepEqual(notice.to, ['verifier'], '通知发给验收者')
  assert.match(notice.text, /The previous commands are void/)
  assert.match(notice.text, /@fix-1: `node tools\/b\.mjs` → `gap: 0`/)
  assert.match(notice.text, /File ownership for @fix-1 is now: src\/b\.js, test\/b\.test\.js/)
})

test('改判换归属仍然不许与别人撞车，但可以换自己的', () => {
  const j = journal()
  j.append(plan(j.board, { workers: [
    { name: 'left', brief: 'L', owns: ['src/left.js'] },
    { name: 'right', brief: 'R', owns: ['src/right.js'] },
  ] }))
  assert.throws(() => revise(j.board, 'coordinator', byName(j.board, 'left'), 'L2', undefined,
    { owns: ['src/right.js'] }), /already owns/)
  assert.doesNotThrow(() => revise(j.board, 'coordinator', byName(j.board, 'left'), 'L2', undefined,
    { owns: ['src/left.js', 'test/left.test.js'] }), '换自己的归属不该撞到自己')
})

test('改判不带 patch 时保持原样，不静默清空验收项', () => {
  const j = journal()
  j.append(plan(j.board, { workers: [{ name: 'fix-1', brief: 'A', owns: ['src/a.js'],
    acceptance: [{ command: 'node tools/a.mjs', expect: '17' }] }] }))
  j.append(revise(j.board, 'coordinator', byName(j.board, 'fix-1'), 'A reworded'))
  const worker = byName(j.board, 'fix-1')
  assert.deepEqual(worker.acceptance, [{ command: 'node tools/a.mjs', expect: '17' }])
  assert.deepEqual(worker.owns, ['src/a.js'])
  assert.doesNotMatch(j.board.posts.at(-1).text, /previous commands are void/, '没改就不该发作废通知')
})

// 0.9.21：冒烟实测发现的缺口——verify:self 时不建验收者，而验收项原本只被摊进「验收者简报」，
// 于是首版验收项在板上根本看不见。协调者代验时恰恰最需要看到它。
test('verify:self 时验收项要单独发给协调者，否则代验的人看不到', () => {
  const acceptance = [{ command: 'node tools/x.mjs', expect: 'gap: 17' }]
  const selfBoard = journal()
  selfBoard.append(plan(selfBoard.board, { workers: [{ name: 'fix-1', brief: 'Do it', acceptance }], verify: 'self' }))
  assert.equal(selfBoard.board.members.filter(m => m.role === 'verifier').length, 0)
  const notice = selfBoard.board.posts.find(post => /^Acceptance for @fix-1/.test(post.text))
  assert.ok(notice, '必须有一条给协调者的验收项通知')
  assert.deepEqual(notice.to, ['coordinator'])
  assert.match(notice.text, /coordinator verifies this one/)
  assert.match(notice.text, /@fix-1: `node tools\/x\.mjs` → `gap: 17`/)

  // 有独立验收员时不需要这条：验收项走验收者简报
  const separate = journal()
  separate.append(plan(separate.board, { workers: [{ name: 'fix-1', brief: 'Do it', acceptance }] }))
  assert.equal(separate.board.posts.filter(post => /^Acceptance for @fix-1/.test(post.text)).length, 0)
  assert.match(byName(separate.board, 'verifier').brief, /Run exactly these declared acceptance commands/)
})

// 0.9.26：两条闭锁从措辞变成结构门禁。
test('多 worker 轮次收队必须留下合并线冒烟凭据，或显式说明不适用', () => {
  const setup = n => {
    const j = journal()
    j.append(plan(j.board, { workers: workers(n) }))
    const coordinator = byName(j.board, 'coordinator')
    const verifier = byName(j.board, 'verifier')
    for (const w of j.board.members.filter(m => m.role === 'worker')) {
      j.append({ update: [{ id: w.id, cursor: w.briefNo }] })
      const member = () => byName(j.board, w.name)
      j.append(report(j.board, member(), 'done', member().briefNo))
      j.append(review(j.board, verifier, { worker: w.name, report: member().report, verdict: 'pass',
        evidence: 'Read the diff.', residualRisk: 'Only this path was checked.' }))
    }
    return { j, coordinator }
  }

  // 两个 worker：没有凭据就拒绝收队
  const two = setup(2)
  assert.throws(() => finish(two.j.board, 'done'), /needs cross-module evidence/)
  // 凭据必须点名 merge commit
  assert.throws(() => finish(two.j.board, 'done', { command: 'node seam.mjs', output: 'ok' }), /must name the merge commit/)
  // 显式不适用理由可用，且要够具体
  assert.throws(() => finish(two.j.board, 'done', { skipReason: 'n/a' }), /at least 8 characters/)
  const skipped = finish(two.j.board, 'done', { skipReason: 'Two independent samples, no shared module.' })
  assert.equal(skipped.posts[0].fact.skipReason, 'Two independent samples, no shared module.')
  const recorded = finish(two.j.board, 'done', { commit: 'ab12cd3', command: 'node seam.mjs', output: 'seam: ok' })
  assert.equal(recorded.posts[0].fact.commit, 'ab12cd3')

  // 单个 worker：没有接缝风险，不强制
  const one = setup(1)
  assert.equal(finish(one.j.board, 'done').phase, 'complete')
})

test('有未签收报告的 worker 不能被静默退休——否则那份报告永久悬空', () => {
  const j = journal()
  j.append(plan(j.board, { workers: workers(1) }))
  const worker = () => byName(j.board, 'fix-1')
  j.append({ update: [{ id: worker().id, cursor: worker().briefNo }] })
  j.append(report(j.board, worker(), 'delivered', worker().briefNo))
  assert.equal(worker().verdict, 'pending')
  assert.throws(() => retire(j.board, worker()), /still has pending report/)
  const delta = retire(j.board, worker(), { voidReports: true })
  assert.equal(delta.posts[0].fact.voidedReport, worker().report, '显式作废要留痕')
})

// 0.9.27：凭据里的 merge commit 不能只是声明。用本地 git 做两层零 token 校验：
// ① 这个 commit 真的存在；② 它是 HEAD 的祖先（真合进去了）。不重放命令、不 clone。
test('finish 凭据里的 commit 必须能被本地 git 证实存在', () => {
  const setup = () => {
    const j = journal()
    j.append(plan(j.board, { workers: workers(2) }))
    const verifier = byName(j.board, 'verifier')
    for (const w of j.board.members.filter(m => m.role === 'worker')) {
      const member = () => byName(j.board, w.name)
      j.append({ update: [{ id: w.id, cursor: w.briefNo }] })
      j.append(report(j.board, member(), 'done', member().briefNo))
      j.append(review(j.board, verifier, { worker: w.name, report: member().report, verdict: 'pass',
        evidence: 'Read the diff.', residualRisk: 'Only this path was checked.' }))
    }
    return j
  }
  // 校验结果一律落盘：没验就记 false，不沉默
  const unchecked = finish(setup().board, 'done', { commit: 'ab12cd3', command: 'node seam.mjs', output: 'ok' })
  assert.equal(unchecked.posts[0].fact.commitVerified, false, '没给 repo 时不能假装验过')
  const verified = finish(setup().board, 'done', { commit: 'ab12cd3', command: 'node seam.mjs', output: 'ok',
    repo: 'D:/pi/dsh-agy-swarm', commitVerified: true, commitOnHead: true })
  assert.equal(verified.posts[0].fact.commitVerified, true)
  assert.equal(verified.posts[0].fact.commitOnHead, true)
  assert.equal(verified.posts[0].fact.repo, 'D:/pi/dsh-agy-swarm')
})
