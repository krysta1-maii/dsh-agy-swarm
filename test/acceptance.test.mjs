import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, linkSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { EVENT, finish, openBoard, plan, projection, report, review } from '../src/board.js'
import { DEMO_BOARD, extractReportSections, renderAcceptance } from '../tools/acceptance.mjs'

const TOOL = fileURLToPath(new URL('../tools/acceptance.mjs', import.meta.url))
const run = args => spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8' })

function productionSnapshot() {
  const root = {
    id: 'root-acceptance-test',
    session: { header: { id: 'root-acceptance-test' } },
    model: { current: () => ({ provider: 'gateway', model: 'moma/kimi-k3.1-pro', reasoningEffort: 'max' }) },
  }
  let board = openBoard(root, '验证生产 board 快照导出，并保留返工与最终通过。')
  let state = projection.init(root.session.header, 0)
  let sequence = 0
  const apply = delta => {
    state = projection.apply(state, {
      seq: sequence++, type: EVENT, ignorable: true,
      data: { version: 1, rootId: root.id, boardId: board.id, ...delta },
    })
    board = state.board
  }
  apply({ open: board })
  apply(plan(board, { workers: [{
    name: 'developer', brief: '实现验收单并运行独立检查。',
    route: { provider: 'gateway', model: 'moma/kimi-k3.1-pro', reasoningEffort: 'max' },
  }] }, root.model.current()))
  const worker = () => board.members.find(member => member.name === 'developer')
  const verifier = () => board.members.find(member => member.name === 'verifier')
  apply({ update: [{ id: worker().id, cursor: worker().briefNo }] })
  apply(report(board, worker(), '变更文件：\n- tools/acceptance.mjs：初版\n命令与结果：\n- node tools/acceptance.mjs --demo：失败，未保留返工\n风险：\n- 需要补充返工覆盖', worker().briefNo))
  apply(review(board, verifier(), { worker: 'developer', report: worker().report, verdict: 'changes',
    evidence: '独立复跑确认返工历史缺失。', residualRisk: 'Remaining call sites not re-run.' }))
  apply(report(board, worker(), '变更文件：\n- tools/acceptance.mjs：保留完整评审时间线\n命令与结果：\n- node --check tools/acceptance.mjs：通过\n- node tools/acceptance.mjs --demo：通过\n风险：\n- 无', worker().briefNo))
  apply(review(board, verifier(), { worker: 'developer', report: worker().report, verdict: 'pass', evidence: '独立重跑语法与 demo 检查，结果一致。', residualRisk: 'Snapshot reuse beyond this check.' }))
  apply(finish(board, '生产投影构造的轮次已完成，报告和评审均可重放。'))
  return { board: projection.wire.viewSchema.parse(board) }
}

test('demo output is deterministic, ordered and retains the full acceptance chain', () => {
  const first = renderAcceptance(DEMO_BOARD)
  const second = renderAcceptance(DEMO_BOARD)
  assert.equal(first, second)
  const headings = ['## 轮次', '## 目标原文', '## 成员', '## 按成员归集的交付', '## 独立验证者结论', '## 收尾摘要', '## 未完成与风险', '## 数据缺口']
  const positions = headings.map(heading => first.indexOf(heading))
  assert.ok(positions.every(position => position >= 0))
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b))
  assert.match(first, /返工项：#5/)
  assert.match(first, /最终通过：#7（报告 #6）/)
  assert.match(first, /tools\/acceptance\.mjs：保留全部报告和评审/)
  assert.match(first, /node --check tools\/acceptance\.mjs：通过/)
  assert.match(first, /## 数据缺口\n\n- 无\n$/)
  assert.ok(!first.includes('\u001b'))
})

test('production board transitions and Remote wrapper export reports, changes and final pass', () => {
  const snapshot = productionSnapshot()
  assert.equal(snapshot.board.phase, 'complete')
  assert.equal(snapshot.board.posts.filter(post => post.kind === 'report').length, 2)
  const markdown = renderAcceptance(snapshot)
  assert.match(markdown, new RegExp(snapshot.board.id))
  assert.match(markdown, /独立复跑确认返工历史缺失/)
  assert.match(markdown, /独立重跑语法与 demo 检查/)
  assert.match(markdown, /报告 #4 原文/)
  assert.match(markdown, /报告 #6 原文/)
  assert.match(markdown, /## 数据缺口\n\n- 无\n$/)
})

test('missing fields and null wrappers degrade to em dash and explicit data gaps', () => {
  const empty = renderAcceptance({})
  assert.equal(renderAcceptance({ board: null }), empty)
  assert.match(empty, /board 缺少字段：id/)
  assert.match(empty, /board\.members 不是数组/)
  assert.match(empty, /board\.posts 不是数组/)
  assert.match(empty, /轮次状态为 —/)
  assert.match(empty, /—/)
  assert.throws(() => renderAcceptance(null), /Board snapshot must be a JSON object/)
})

test('malformed members, reports and reviews remain readable and identify evidence gaps', () => {
  const markdown = renderAcceptance({
    id: 'malformed', title: 'Malformed', objective: 'Keep readable', phase: 'active',
    members: [{ name: 'worker', role: 'worker' }, 'bad-member'],
    posts: [
      { kind: 'report', from: 'worker', text: 'unlabelled evidence' },
      { no: 2, kind: 'review', from: 'nobody', text: '[pass] unclear' },
    ],
  })
  assert.match(markdown, /未标注「变更文件/)
  assert.match(markdown, /不符合「@成员 #报告号/)
  assert.match(markdown, /不是成员表中的 verifier/)
  assert.match(markdown, /尚未提交交付报告/)
})

test('only the assigned verifier and current report count as the final pass', () => {
  const mismatched = structuredClone(DEMO_BOARD)
  mismatched.members.push({ id: 'verifier-2', name: 'verifier-2', role: 'verifier', brief: 'Other', started: true, state: 'waiting', cursor: 7, report: 0, verdict: 'pending' })
  mismatched.posts[6].from = 'verifier-2'
  const mismatch = renderAcceptance(mismatched)
  assert.match(mismatch, /不是 @developer 指定的 @verifier/)
  assert.match(mismatch, /pass 缺少可核对的独立验证者结论/)
  assert.match(mismatch, /最终通过：—/)

  const revised = structuredClone(DEMO_BOARD)
  const worker = revised.members.find(member => member.name === 'developer')
  worker.report = 4
  worker.verdict = 'changes'
  const oldPass = renderAcceptance(revised)
  assert.match(oldPass, /最终通过：—/)
  assert.match(oldPass, /#7 \| 2026-12-10T09:25:00\.000Z .* \| pass \|/)
})

test('label extraction supports Chinese and English headings without guessing prose', () => {
  const sections = extractReportSections('**Changed files**： `a.js`\nTests:\n- `npm test` — 2 pass\nRisks:\n- none')
  assert.deepEqual(sections, { changes: '`a.js`', checks: '- `npm test` — 2 pass', risks: '- none' })
  assert.deepEqual(extractReportSections('changed a.js and ran npm test'), { changes: '', checks: '', risks: '' })
})

test('embedded Markdown fences and table pipes cannot truncate or reshape evidence', () => {
  const board = structuredClone(DEMO_BOARD)
  board.posts[5].text += '\n```text\nnested fence\n```'
  board.posts[6].text += ' with | pipe'
  const markdown = renderAcceptance(board)
  assert.match(markdown, /````text\n变更文件：/)
  assert.match(markdown, /nested fence/)
  assert.match(markdown, /with \\| pipe/)
})

test('evidence-less pass is not exported as a final pass', () => {
  const board = structuredClone(DEMO_BOARD)
  board.posts[6].text = '@developer #6 [pass]'
  const markdown = renderAcceptance(board)
  assert.match(markdown, /最终通过：—/)
  assert.match(markdown, /没有证据正文/)
  assert.match(markdown, /pass 缺少可核对的独立验证者结论/)
})

test('a pass needs an earlier, existing, uniquely numbered report and a current pass verdict', () => {
  for (const modify of [
    board => { board.posts = board.posts.filter(post => post.no !== 6) },
    board => { board.posts[6].no = 5 },
    board => { board.posts.push({ ...board.posts[5] }) },
    board => { board.members.find(member => member.name === 'developer').verdict = 'changes' },
    board => { board.posts[6].text = 'Someone quoted @developer #6 [pass] yes.' },
    board => { board.posts[6].text = '@developer #6 [changes] expected [pass]' },
  ]) {
    const board = structuredClone(DEMO_BOARD)
    modify(board)
    assert.doesNotMatch(renderAcceptance(board), /最终通过：#/)
  }
})

test('fenced text in a declared risk or checks section is kept verbatim without creating new sections', () => {
  const content = ['Risks:', '```log', 'timeout in integration tests', 'Tests: PASS is only sample output', '```'].join('\n')
  assert.deepEqual(extractReportSections(content), {
    changes: '', checks: '', risks: 'timeout in integration tests\nTests: PASS is only sample output',
  })
  const board = structuredClone(DEMO_BOARD)
  board.posts[5].text = content
  assert.match(renderAcceptance(board), /## 未完成与风险\n\n- @developer 当前报告 #6：timeout/)
})

test('a pass signed before its verifier was replaced still counts as the final pass', () => {
  const board = structuredClone(DEMO_BOARD)
  const worker = board.members.find(member => member.name === 'developer')
  worker.reviewer = 'verifier-2'
  board.members.find(member => member.name === 'verifier').state = 'killed'
  board.members.push({ id: 'verifier-2-demo', name: 'verifier-2', role: 'verifier', brief: 'Take over verification.',
    started: true, state: 'waiting', cursor: 8, report: 0, verdict: 'pending' })
  const markdown = renderAcceptance(board)
  assert.match(markdown, /最终通过：#7（报告 #6）/)
  assert.doesNotMatch(markdown, /未找到对报告 #6 的独立验证者 pass 帖/)
  assert.doesNotMatch(markdown, /不是 @developer 指定的/)
})

test('reports whose author is missing from the snapshot are retained verbatim, not dropped', () => {
  const board = structuredClone(DEMO_BOARD)
  board.posts.push({ no: 9, at: '2026-12-10T09:30:00.000Z', from: 'ghost', to: ['verifier'], kind: 'report',
    text: '变更文件：\n- ghost.js\n命令与结果：\n- node --check ghost.js：ok' })
  const markdown = renderAcceptance(board)
  assert.match(markdown, /## 无法归属的报告/)
  assert.match(markdown, /ghost\.js/)
  assert.match(markdown, /作者 ghost 不在成员表中/)
  assert.ok(markdown.indexOf('## 无法归属的报告') < markdown.indexOf('## 数据缺口'))
})

test('fenced examples never become report sections or command results', () => {
  assert.deepEqual(extractReportSections('说明\n```text\nTests: PASS\n```\n命令与结果：真的'),
    { changes: '', checks: '真的', risks: '' })
  assert.deepEqual(extractReportSections('~~~\nChanged files: fake.js\n~~~'),
    { changes: '', checks: '', risks: '' })
  // 围栏之后的真实段落仍然可用
  assert.deepEqual(extractReportSections('```\n风险：示例\n```\n风险：真实风险'),
    { changes: '', checks: '', risks: '真实风险' })
})

test('--print-schema is derived from and checked against the live projection schema', () => {
  const result = run(['--print-schema'])
  assert.equal(result.status, 0, result.stderr)
  const printed = JSON.parse(result.stdout)
  const board = projection.wire.viewSchema.unwrap()
  const member = board.shape.members.element
  const post = board.shape.posts.element
  assert.deepEqual(printed.board.required, Object.keys(board.shape))
  assert.deepEqual(printed.post.required, Object.entries(post.shape).filter(([, field]) => !field.safeParse(undefined).success).map(([name]) => name))
  const requiredMemberFields = Object.entries(member.shape)
    .filter(([, schema]) => !schema.safeParse(undefined).success)
    .map(([field]) => field)
  assert.deepEqual(printed.member.required, requiredMemberFields)
  assert.deepEqual(Object.keys(printed.member.properties).sort(), Object.keys(member.shape).sort())
  assert.equal(printed.board.properties.phase, board.shape.phase.options.join(' | '))
  assert.equal(printed.member.properties.role, member.shape.role.options.join(' | '))
  assert.equal(printed.member.properties.state, member.shape.state.options.join(' | '))
  assert.equal(printed.member.properties.verdict, member.shape.verdict.options.join(' | '))
  assert.equal(printed.post.properties.kind, post.shape.kind.options.join(' | '))
})

test('CLI demo is byte-stable and argument failures are explicit', () => {
  const demo = run(['--demo'])
  assert.equal(demo.status, 0, demo.stderr)
  assert.equal(demo.stdout, renderAcceptance(DEMO_BOARD))
  assert.equal(run(['--demo']).stdout, demo.stdout)
  assert.equal(run(['--help']).status, 0)
  for (const [args, pattern] of [
    [[], /Supply --board/],
    [['--unknown'], /Unknown argument/],
    [['--board'], /--board requires a file path/],
    [['--demo', '--demo'], /Choose exactly one/],
    [['--print-schema', '--out', 'not-written.md'], /--out is only valid/],
  ]) {
    const result = run(args)
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, pattern)
  }
})

// v0.7.11 评审 D：--out 指向输入的任何别名（大小写/链接/硬链接）都必须拒绝，且失败不写文件。
test('--out cannot alias the input board snapshot and an error never writes the requested file', () => {
  const directory = mkdtempSync(join(tmpdir(), 'agy-swarm-acceptance-'))
  try {
    const board = join(directory, 'board.json')
    const text = JSON.stringify(DEMO_BOARD)
    writeFileSync(board, text)
    const aliases = [join(directory, 'BOARD.JSON')]
    const hard = join(directory, 'hard.json')
    linkSync(board, hard)
    aliases.push(hard)
    const link = join(directory, 'link.json')
    try { symlinkSync(board, link, 'file'); aliases.push(link) } catch { /* 无符号链接权限时只测大小写/硬链接 */ }
    // Windows 8.3 短名（卷启用 8.3 名称时才与长名不同；取不到就跳过这一条）
    if (process.platform === 'win32') {
      try {
        const script = `(New-Object -ComObject Scripting.FileSystemObject).GetFile('${board}').ShortPath`
        const short = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script],
          { encoding: 'utf8' }).stdout.trim()
        if (short && existsSync(short) && short.toLowerCase() !== board.toLowerCase()) aliases.push(short)
      } catch { /* 没有 PowerShell/FSO 时只测大小写/硬链接/符号链接 */ }
    }
    for (const out of aliases) {
      const result = run(['--board', board, '--out', out])
      assert.equal(result.status, 1, `${out} 必须被拒绝: ${result.stderr}`)
      assert.match(result.stderr, /must not overwrite the input board snapshot/)
      assert.equal(readFileSync(board, 'utf8'), text, `${out} 拒绝后输入字节不变`)
    }
    // 普通输出仍然工作
    const destination = join(directory, 'out.md')
    const ok = run(['--board', board, '--out', destination])
    assert.equal(ok.status, 0, ok.stderr)
    assert.match(readFileSync(destination, 'utf8'), /# Whale Pod 验收单/)
    // 解析错误：退出 1 且不创建 out
    const broken = join(directory, 'broken.json')
    writeFileSync(broken, '{ not a board')
    const failed = run(['--board', broken, '--out', join(directory, 'failed.md')])
    assert.equal(failed.status, 1)
    assert.match(failed.stderr, /Cannot read board JSON/)
    assert.equal(existsSync(join(directory, 'failed.md')), false)
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test('ambiguous identities and mismatched evidence cannot certify an imported snapshot', () => {
  const mutations = [
    board => board.members.push({ ...board.members[3], id: 'another-verifier' }),
    board => { board.members[2].id = board.members[3].id },
    board => { board.members[2].brief = 'This is a different assignment.' },
    board => { board.posts[6].to = ['developer'] },
    board => { board.posts[6].text = { toString: false } },
  ]
  for (const modify of mutations) {
    const board = structuredClone(DEMO_BOARD)
    modify(board)
    const markdown = renderAcceptance(board)
    assert.match(markdown, /最终通过：—/)
    assert.match(markdown, /当前结论：无法核实/)
    assert.match(markdown, /报告 #6 原文/)
  }
})

test('damaged brief fields and large Markdown payloads preserve the report without throwing', () => {
  const board = structuredClone(DEMO_BOARD)
  board.members[2].brief = { bad: true }
  const manyTicks = '` '.repeat(150000)
  board.posts[5].text += '\n' + manyTicks
  const markdown = renderAcceptance(board)
  assert.ok(markdown.includes(manyTicks))
  assert.match(markdown, /任务简报不是文本/)
  assert.match(markdown, /最终通过：—/)
})
