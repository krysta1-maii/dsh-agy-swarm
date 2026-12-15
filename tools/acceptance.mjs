#!/usr/bin/env node

import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { currentPass, indexHistory, recordedVerdict, reviewOf } from '../src/facts.js'
import { sameFile } from './file-identity.mjs'

const USAGE = `Usage:
  node tools/acceptance.mjs --board <board.json> [--out <file>]
  node tools/acceptance.mjs --demo [--out <file>]
  node tools/acceptance.mjs --print-schema
  node tools/acceptance.mjs --help

Input may be a board object or a Remote snapshot wrapper: { "board": { ... } }.
`

const SCHEMA = {
  source: 'src/board.js: boardSchema and projection.wire.view; src/remote.js: snapshot()',
  acceptedRoots: [
    { board: '<board object>' },
    '<board object>',
  ],
  board: {
    type: 'object',
    required: ['id', 'title', 'objective', 'phase', 'members', 'posts'],
    properties: {
      id: 'string',
      title: 'string',
      objective: 'string',
      phase: 'active | complete | stopped',
      members: 'member[]',
      posts: 'post[]',
    },
  },
  member: {
    type: 'object',
    required: ['id', 'name', 'role', 'brief', 'started', 'state', 'cursor', 'report', 'verdict'],
    properties: {
      id: 'string',
      name: 'string',
      role: 'coordinator | worker | verifier | monitor',
      brief: 'string',
      started: 'boolean',
      state: 'waiting | working | paused | killed',
      cursor: 'non-negative integer',
      report: 'non-negative integer; latest report post number, or 0',
      verdict: 'pending | changes | pass',
      briefNo: 'positive integer (optional); current assignment post',
      reviewer: 'string (optional in the schema; expected for workers)',
      displayName: 'string (optional)',
      group: 'string (optional)',
      cwd: 'string (optional)',
      route: {
        provider: 'string',
        model: 'string',
        reasoningEffort: 'string (optional)',
      },
      routeOrigin: 'explicit | default | inherited (optional for legacy boards)',
      owns: 'array of strings (optional); files this member owns, no overlap with other live members',
      acceptance: 'array of { command, expect } (optional); executable checks the verifier runs',
      pendingRoute: 'boolean (optional)',
      deliveryHold: 'capacity | closing | null (optional)',
      isolated: 'boolean (optional)',
      checkout: {
        path: 'string',
        branch: 'string',
        baseCommit: 'string',
        repositoryRoot: 'string',
      },
      fault: 'string (optional)',
    },
  },
  post: {
    type: 'object',
    required: ['no', 'at', 'from', 'to', 'kind', 'text'],
    properties: {
      no: 'positive integer',
      at: 'ISO timestamp string produced by the board',
      from: 'member name or system/user',
      to: 'string[]',
      kind: 'goal | brief | post | report | review | monitor | notice | finish',
      text: 'string',
      fact: 'optional typed brief, report, review, or retirement metadata; old snapshots use numbered posts',
    },
  },
  reportConvention: {
    optional: true,
    note: 'Reports remain free-form. Label sections to populate the summary columns; full report text is always retained.',
    labels: {
      changes: '变更文件: / 改动文件: / Changed files: / Files changed:',
      checks: '命令与结果: / 验证: / 测试: / Commands: / Tests: / Verification:',
      risks: '风险: / 未完成: / 限制: / Risks: / Remaining: / Limitations:',
    },
  },
}

const SECTION_LABELS = new Map()
for (const [section, labels] of Object.entries({
  changes: ['变更', '变更文件', '改动', '改动文件', '交付文件', '文件清单', 'changed', 'changes', 'changed files', 'files', 'files changed', 'artifacts', 'deliverables'],
  checks: ['命令', '命令与结果', '验证', '验证结果', '验证命令与结果', '测试', '测试结果', '检查', '检查结果', 'commands', 'command results', 'tests', 'test results', 'validation', 'verification', 'checks', 'check results'],
  risks: ['风险', '未完成', '未完成与风险', '限制', '已知问题', '残余风险', 'risks', 'remaining', 'remaining risks', 'limitations', 'known issues', 'unresolved'],
})) {
  for (const label of labels) SECTION_LABELS.set(label, section)
}

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const hasText = value => typeof value === 'string' && value.trim().length > 0
const display = value => hasText(value) ? String(value) : '—'
const postNumber = value => Number.isInteger(value) && value > 0 ? `#${value}` : '—'

function markdownCell(value) {
  if (!hasText(value) && typeof value !== 'number') return '—'
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, '<br>')
    .trim() || '—'
}

function htmlText(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function fence(value) {
  const text = typeof value === 'string' ? value : '—'
  let longest = 0
  for (const match of text.matchAll(/`+/g)) longest = Math.max(longest, match[0].length)
  const marker = '`'.repeat(Math.max(3, longest + 1))
  return `${marker}text\n${text}\n${marker}`
}

function memberLabel(member, index = 0) {
  if (hasText(member?.name)) return `@${member.name}`
  if (hasText(member?.id)) return `成员 ${member.id}`
  return `成员 ${index + 1}`
}

function postLabel(post, index = 0) {
  return Number.isInteger(post?.no) && post.no > 0 ? `#${post.no}` : `帖子 ${index + 1}`
}

function routeText(route) {
  if (!isObject(route)) return '—'
  const provider = hasText(route.provider) ? route.provider : ''
  const model = hasText(route.model) ? route.model : ''
  if (provider && model) return `${provider}/${model}`
  return model || provider || '—'
}

function sectionHeading(line) {
  let value = line.trim()
    .replace(/^#{1,6}\s+/, '')
    .replace(/^[-*+]\s+/, '')
    .trim()
  value = value.replace(/^(?:\*\*|__)/, '').replace(/(?:\*\*|__)\s*$/, '').trim()
  const colon = value.search(/[:：]/)
  const label = (colon < 0 ? value : value.slice(0, colon)).trim()
    .replace(/(?:\*\*|__)\s*$/, '').toLowerCase().replace(/\s+/g, ' ')
  if (label.length > 48) return null
  const section = SECTION_LABELS.get(label)
  return section ? { section, rest: colon < 0 ? '' : value.slice(colon + 1).trim() } : null
}

/** Extract only explicitly labelled sections; never invent structure from free-form evidence. */
export function extractReportSections(text) {
  const result = { changes: '', checks: '', risks: '' }
  if (typeof text !== 'string') return result
  const buckets = { changes: [], checks: [], risks: [] }
  let current = null
  let fence = ''
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (fence) {
      const close = /^\s*(`{3,}|~{3,})\s*$/.exec(line)
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = ''
      else if (current) buckets[current].push(line)
      continue
    }
    const open = /^\s*(`{3,}|~{3,})/.exec(line)
    if (open) { fence = open[1]; continue }
    const heading = sectionHeading(line)
    if (heading) {
      current = heading.section
      if (heading.rest.trim()) buckets[current].push(heading.rest.trim())
      continue
    }
    if (/^\s*#{1,6}\s+/.test(line)) current = null
    if (current) buckets[current].push(line)
  }
  for (const section of Object.keys(result)) result[section] = buckets[section].join('\n').trim()
  return result
}

function parseReview(post) {
  const data = reviewOf(post)
  return { post, workerName: data?.workerName || '', report: data?.reportNo || 0,
    verdict: data?.verdict || '', evidence: data?.evidence || '', recognized: Boolean(data) }
}

function noRisk(text) {
  const normalized = text.split(/\r?\n/).map(line => line.trim().replace(/^[-*+\s]+/, '')).filter(Boolean).join(' ')
  return /^(?:无|暂无|没有|none|n\/?a|not applicable|no known risks?)[。.\s]*$/i.test(normalized)
}

function unwrapBoard(input) {
  if (isObject(input) && Object.hasOwn(input, 'board')) return isObject(input.board) ? input.board : {}
  return isObject(input) ? input : {}
}

export function renderAcceptance(input) {
  if (!isObject(input)) throw new TypeError('Board snapshot must be a JSON object or a { "board": ... } wrapper.')
  const board = unwrapBoard(input)
  const gaps = []
  const gapSet = new Set()
  const gap = message => {
    if (!gapSet.has(message)) {
      gapSet.add(message)
      gaps.push(message)
    }
  }

  for (const field of ['id', 'title', 'objective', 'phase', 'members', 'posts']) {
    if (board[field] === undefined || board[field] === null || board[field] === '') gap(`board 缺少字段：${field}。`)
  }
  const rawMembers = Array.isArray(board.members) ? board.members : []
  const rawPosts = Array.isArray(board.posts) ? board.posts : []
  const members = rawMembers.filter((member, index) => {
    if (isObject(member)) return true
    gap(`members[${index}] 不是对象，已忽略。`)
    return false
  })
  const posts = rawPosts.filter((post, index) => {
    if (isObject(post)) return true
    gap(`posts[${index}] 不是对象，已忽略。`)
    return false
  })
  if (!Array.isArray(board.members)) gap('board.members 不是数组，成员与交付按空列表处理。')
  if (!Array.isArray(board.posts)) gap('board.posts 不是数组，时间与交付按空列表处理。')

  members.forEach((member, index) => {
    const missing = ['id', 'name', 'role', 'brief', 'started', 'state', 'cursor', 'report', 'verdict']
      .filter(field => member[field] === undefined || member[field] === null || member[field] === '')
    if (missing.length) gap(`${memberLabel(member, index)} 缺少字段：${missing.join('、')}。`)
    if (member.role === 'worker' && !hasText(member.reviewer)) gap(`${memberLabel(member, index)} 未记录指定独立验证者 reviewer。`)
  })
  posts.forEach((post, index) => {
    const missing = ['no', 'at', 'from', 'to', 'kind', 'text']
      .filter(field => post[field] === undefined || post[field] === null || post[field] === '')
    if (missing.length) gap(`${postLabel(post, index)} 缺少字段：${missing.join('、')}。`)
  })

  const goal = posts.find(post => post.kind === 'goal' && hasText(post.at))
  const firstTimedPost = posts.find(post => hasText(post.at))
  const startAt = goal?.at || firstTimedPost?.at || '—'
  if (!goal) gap('缺少带时间的 goal 帖，轮次开始时间使用首条带时间的帖子或 —。')
  const finishPosts = posts.filter(post => post.kind === 'finish')
  const lastFinish = finishPosts.at(-1)
  const endAt = lastFinish?.at || '—'
  if (board.phase === 'complete' && !hasText(lastFinish?.at)) gap('轮次已 complete，但缺少带时间的 finish 帖，结束时间无法确定。')
  const latestAt = posts.findLast(post => hasText(post.at))?.at || '—'

  const workers = members.filter(member => member.role === 'worker')
  if (board.phase === 'complete' && !workers.some(member => member.state !== 'killed')) {
    gap('完成轮次缺少在任执行者，无法核实交付。')
  }
  const reports = posts.filter(post => post.kind === 'report')
  const reviewPosts = posts.filter(post => post.kind === 'review')
  const reviews = reviewPosts.map(parseReview)
  const { forMember, reviewersAtPost, roster, ordered } = indexHistory({ posts, members })
  for (const member of members) {
    if (!roster.has(member.name)) gap(`${memberLabel(member)} 的成员名或会话 ID 缺失、无效或重复，身份无法核实。`)
    if (member.brief != null && typeof member.brief !== 'string') gap(`${memberLabel(member)} 的任务简报不是文本，已忽略该字段。`)
  }
  const facts = new Map(workers.map(worker => [worker, forMember(worker)]))
  if (!ordered) gap('帖子编号缺失、重复或顺序错误，无法从快照核实签收。')
  const evidencePass = member => {
    const chain = facts.get(member)
    if (!currentPass(member, chain)) return null
    return parseReview(chain.review)
  }
  // 成员表里找不到作者的报告仍要出现在验收单里：导入的快照可能缺成员，静默丢掉会更危险。
  const orphanReports = reports.filter(post => !workers.some(member => member.name === post.from))
  for (const post of orphanReports) {
    gap(`报告 ${postLabel(post)} 的作者 ${display(post.from)} 不在成员表中的 worker 之列，未归入任何执行者；原文保留在「无法归属的报告」。`)
  }
  const risks = []
  const riskSet = new Set()
  const risk = message => {
    if (!riskSet.has(message)) {
      riskSet.add(message)
      risks.push(message)
    }
  }

  if (board.phase !== 'complete') risk(`轮次状态为 ${display(board.phase)}，尚无完成收尾。`)
  for (const member of workers) {
    if (member.state === 'killed') continue
    const label = memberLabel(member)
    if (!member.report) risk(`${label} 尚未提交交付报告。`)
    else if (member.verdict === 'pending') risk(`${label} 的报告 ${postNumber(member.report)} 尚未通过独立验证。`)
    else if (member.verdict === 'changes') risk(`${label} 的报告 ${postNumber(member.report)} 仍需返工。`)
    else if (member.verdict !== 'pass') risk(`${label} 的验收结论为 ${display(member.verdict)}。`)
    if (member.state === 'paused') risk(`${label} 当前暂停${hasText(member.fault) ? `：${member.fault}` : '。'}`)
    if (member.verdict === 'pass') {
      const finalPass = evidencePass(member)
      if (!finalPass) {
        const unsigned = reviews.findLast(review => review.workerName === member.name
          && review.verdict === 'pass' && review.report === member.report)
        if (unsigned && !hasText(unsigned.evidence))
          gap(`${label} 的通过帖 ${postLabel(unsigned.post)} 没有证据正文，缺少证据的标记不导出为最终通过。`)
        else gap(`${label} 标记为 pass，但未找到对报告 ${postNumber(member.report)} 的独立验证者 pass 帖。`)
        risk(`${label} 的 pass 缺少可核对的独立验证者结论。`)
      }
    }
  }

  const lines = []
  lines.push('# Whale Pod 验收单', '')
  lines.push('## 轮次', '')
  lines.push('| 字段 | 内容 |', '| --- | --- |')
  lines.push(`| 标题 | ${markdownCell(board.title)} |`)
  lines.push(`| 轮次 ID | ${markdownCell(board.id)} |`)
  lines.push(`| 状态 | ${markdownCell(board.phase)} |`)
  lines.push(`| 开始时间 | ${markdownCell(startAt)} |`)
  lines.push(`| 结束时间 | ${markdownCell(endAt)} |`)
  lines.push(`| 最近活动 | ${markdownCell(latestAt)} |`)
  lines.push('', '## 目标原文', '', fence(board.objective), '')

  lines.push('## 成员', '')
  lines.push('| 成员 | 角色 | 模型 | 推理强度 | 状态 | 指定验证者 |', '| --- | --- | --- | --- | --- | --- |')
  if (!members.length) lines.push('| — | — | — | — | — | — |')
  for (const member of members) {
    lines.push(`| ${markdownCell(hasText(member.name) ? `@${member.name}` : '—')} | ${markdownCell(member.role)} | ${markdownCell(routeText(member.route))} | ${markdownCell(member.route?.reasoningEffort)} | ${markdownCell(member.state)} | ${markdownCell(hasText(member.reviewer) ? `@${member.reviewer}` : '—')} |`)
  }
  lines.push('')

  lines.push('## 按成员归集的交付', '')
  if (!workers.length) lines.push('—', '')
  for (const member of workers) {
    const ownReports = reports.filter(post => post.from === member.name)
    const ownReviews = reviews.filter(review => review.workerName === member.name)
    lines.push(`### ${memberLabel(member)}`, '')
    lines.push(`- 任务简报：${hasText(member.brief) ? markdownCell(member.brief) : '—'}`)
    const verdict = recordedVerdict(member, facts.get(member))
    lines.push(`- 当前报告：${postNumber(member.report)}；当前结论：${verdict === 'unverified' ? '无法核实' : display(verdict)}；指定验证者：${hasText(member.reviewer) ? `@${member.reviewer}` : '—'}`)
    lines.push('')
    lines.push('| 报告 | 时间 | 改动 | 命令与结果 |', '| --- | --- | --- | --- |')
    if (!ownReports.length) lines.push('| — | — | — | — |')
    for (const post of ownReports) {
      const sections = extractReportSections(post.text)
      if (!sections.changes) gap(`报告 ${postLabel(post)}（${memberLabel(member)}）未标注「变更文件 / Changed files」段落；请查看报告原文。`)
      if (!sections.checks) gap(`报告 ${postLabel(post)}（${memberLabel(member)}）未标注「命令与结果 / Tests」段落；请查看报告原文。`)
      lines.push(`| ${postNumber(post.no)} | ${markdownCell(post.at)} | ${markdownCell(sections.changes)} | ${markdownCell(sections.checks)} |`)
    }
    const currentReport = ownReports.find(post => post.no === member.report)
    const currentRisks = extractReportSections(currentReport?.text).risks
    if (currentReport && !currentRisks) {
      gap(`报告 ${postLabel(currentReport)} 未声明风险，无法从快照核实剩余风险。`)
      risk(`${memberLabel(member)} 当前报告的剩余风险未知。`)
    }
    if (currentRisks && !noRisk(currentRisks)) risk(`${memberLabel(member)} 当前报告 ${postLabel(currentReport)}：${currentRisks.replace(/\r?\n/g, '；')}`)
    lines.push('')
    const rework = ownReviews.filter(review => review.verdict === 'changes')
    const finalPass = evidencePass(member)
    lines.push(`- 返工项：${rework.length ? rework.map(review => `${postLabel(review.post)} ${markdownCell(review.evidence)}`).join('；') : '—'}`)
    lines.push(`- 最终通过：${finalPass ? `${postLabel(finalPass.post)}（报告 ${postNumber(finalPass.report)}）${markdownCell(finalPass.evidence)}` : '—'}`, '')
    for (const post of ownReports) {
      lines.push('<details>', `<summary>报告 ${postLabel(post)} 原文 · ${htmlText(display(post.at))}</summary>`, '', fence(post.text), '', '</details>', '')
    }
  }

  lines.push('## 独立验证者结论', '')
  lines.push('| 帖号 | 时间 | 验证者 | 成员 | 报告 | 结论 | 证据 |', '| --- | --- | --- | --- | --- | --- | --- |')
  if (!reviews.length) lines.push('| — | — | — | — | — | — | — |')
  for (const review of reviews) {
    const verifier = roster.get(review.post.from)
    const worker = workers.find(member => member.name === review.workerName)
    if (!review.recognized) gap(`评审 ${postLabel(review.post)} 不符合「@成员 #报告号 [changes|pass] 证据」格式，关联信息可能不完整。`)
    if (!verifier || verifier.role !== 'verifier') gap(`评审 ${postLabel(review.post)} 的作者 ${display(review.post.from)} 不是成员表中的 verifier，独立性无法确认。`)
    if (!worker) gap(`评审 ${postLabel(review.post)} 未能关联成员表中的 worker。`)
    else {
      const assigned = reviewersAtPost.get(review.post)
      if (!assigned) gap(`评审 ${postLabel(review.post)} 的历史指派无法核实。`)
      else if (assigned !== review.post.from) gap(`评审 ${postLabel(review.post)} 的作者 @${review.post.from} 不是 ${memberLabel(worker)} 指定的 @${assigned}。`)
    }
    if (worker && review.report && !reports.some(post => post.no === review.report && post.from === worker.name)) gap(`评审 ${postLabel(review.post)} 引用的报告 ${postNumber(review.report)} 未在 ${memberLabel(worker)} 的交付中找到。`)
    lines.push(`| ${postNumber(review.post.no)} | ${markdownCell(review.post.at)} | ${markdownCell(hasText(review.post.from) ? `@${review.post.from}` : '—')} | ${markdownCell(review.workerName ? `@${review.workerName}` : '—')} | ${postNumber(review.report)} | ${markdownCell(review.verdict)} | ${markdownCell(review.evidence || review.post.text)} |`)
  }
  lines.push('')

  lines.push('## 收尾摘要', '')
  if (!finishPosts.length) lines.push('—', '')
  for (const post of finishPosts) lines.push(`- ${postLabel(post)} · ${display(post.at)} · ${markdownCell(post.from)}：${markdownCell(post.text)}`, '')
  lines.push('## 未完成与风险', '')
  if (!risks.length) lines.push(gaps.length ? '- 无法核实，见数据缺口。' : '- 无（仅依据当前快照；不包含快照之外的检查。）')
  else for (const item of risks) lines.push(`- ${item}`)
  if (orphanReports.length) {
    lines.push('', '## 无法归属的报告', '')
    lines.push('| 报告 | 时间 | 作者 | 原文 |', '| --- | --- | --- | --- |')
    for (const post of orphanReports) {
      lines.push(`| ${postNumber(post.no)} | ${markdownCell(post.at)} | ${markdownCell(post.from)} | ${markdownCell(post.text)} |`)
    }
  }
  lines.push('', '## 数据缺口', '')
  if (!gaps.length) lines.push('- 无')
  else for (const item of gaps) lines.push(`- ${item}`)
  lines.push('')
  return lines.join('\n')
}

export const DEMO_BOARD = {
  id: 'demo-acceptance-round',
  title: '为命令行增加验收单导出',
  objective: '为命令行增加验收单导出，并由独立验证者复核正常与返工路径。',
  phase: 'complete',
  members: [
    { id: 'root-demo', name: 'coordinator', role: 'coordinator', brief: '协调交付。', started: true, state: 'waiting', cursor: 8, report: 0, verdict: 'pending', route: { provider: 'gateway', model: 'moma/kimi-k3.1-pro', reasoningEffort: 'max' } },
    { id: 'monitor-demo', name: 'monitor', role: 'monitor', brief: '监控停滞。', started: false, state: 'waiting', cursor: 8, report: 0, verdict: 'pending' },
    { id: 'worker-demo', name: 'developer', role: 'worker', brief: '实现导出并自验。', reviewer: 'verifier', started: true, state: 'waiting', cursor: 8, report: 6, verdict: 'pass', route: { provider: 'gateway', model: 'moma/kimi-k3.1-pro', reasoningEffort: 'max' } },
    { id: 'verifier-demo', name: 'verifier', role: 'verifier', brief: '独立复跑并验收。', started: true, state: 'waiting', cursor: 8, report: 0, verdict: 'pending', route: { provider: 'moma', model: 'moma/deepseek-latest-flash', reasoningEffort: 'max' } },
  ],
  posts: [
    { no: 1, at: '2026-12-10T09:00:00.000Z', from: 'user', to: ['coordinator'], kind: 'goal', text: '为命令行增加验收单导出，并由独立验证者复核正常与返工路径。' },
    { no: 2, at: '2026-12-10T09:01:00.000Z', from: 'coordinator', to: ['verifier'], kind: 'brief', text: '独立复跑并验收。' },
    { no: 3, at: '2026-12-10T09:02:00.000Z', from: 'coordinator', to: ['developer'], kind: 'brief', text: '实现导出并自验。' },
    { no: 4, at: '2026-12-10T09:10:00.000Z', from: 'developer', to: ['verifier'], kind: 'report', text: '变更文件：\n- tools/acceptance.mjs：初版导出器\n命令与结果：\n- node tools/acceptance.mjs --demo：输出缺少返工记录\n风险：\n- 尚未覆盖返工后通过' },
    { no: 5, at: '2026-12-10T09:12:00.000Z', from: 'verifier', to: ['developer'], kind: 'review', text: '@developer #4 [changes] 请补充返工历史与最终 pass 的导出检查。' },
    { no: 6, at: '2026-12-10T09:20:00.000Z', from: 'developer', to: ['verifier'], kind: 'report', text: '变更文件：\n- tools/acceptance.mjs：保留全部报告和评审\n- docs/ACCEPTANCE.zh.md：补充使用示例\n命令与结果：\n- node tools/acceptance.mjs --demo：通过，包含 changes 与 pass\n- node --check tools/acceptance.mjs：通过\n风险：\n- 无' },
    { no: 7, at: '2026-12-10T09:25:00.000Z', from: 'verifier', to: ['coordinator'], kind: 'review', text: '@developer #6 [pass] 独立重跑两条命令，返工项、报告原文和最终通过均可核对。' },
    { no: 8, at: '2026-12-10T09:26:00.000Z', from: 'coordinator', to: [], kind: 'finish', text: '导出工具及文档已完成，独立验证通过。' },
  ],
}

function parseArguments(argv) {
  const options = { source: null, board: null, out: null, printSchema: false, help: false }
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index]
    if (argument === '--help' || argument === '-h') options.help = true
    else if (argument === '--demo') {
      if (options.source) throw new Error('Choose exactly one of --board, --demo or --print-schema.')
      options.source = 'demo'
    } else if (argument === '--print-schema') {
      if (options.source) throw new Error('Choose exactly one of --board, --demo or --print-schema.')
      options.source = 'schema'
      options.printSchema = true
    } else if (argument === '--board' || argument === '--out') {
      const value = argv[++index]
      if (!value || value.startsWith('--')) throw new Error(`${argument} requires a file path.`)
      if (argument === '--board') {
        if (options.source || options.board) throw new Error('Choose exactly one of --board, --demo or --print-schema.')
        options.source = 'board'
        options.board = value
      } else {
        if (options.out) throw new Error('--out may only be supplied once.')
        options.out = value
      }
    } else throw new Error(`Unknown argument: ${argument}`)
  }
  if (options.help) return options
  if (!options.source) throw new Error('Supply --board, --demo or --print-schema.')
  if (options.printSchema && options.out) throw new Error('--out is only valid with --board or --demo.')
  return options
}

async function output(markdown, path) {
  if (!path) {
    process.stdout.write(markdown)
    return
  }
  const destination = resolve(path)
  await mkdir(dirname(destination), { recursive: true })
  await writeFile(destination, markdown, 'utf8')
  process.stderr.write(`Acceptance Markdown written to ${destination}\n`)
}

function overwriteError(input) {
  return new Error(`--out must not overwrite the input board snapshot (${input}). Choose another file.`)
}

export async function main(argv = process.argv.slice(2)) {
  let options
  try {
    options = parseArguments(argv)
  } catch (error) {
    process.stderr.write(`${error.message}\n\n${USAGE}`)
    return 1
  }
  if (options.help) {
    process.stdout.write(USAGE)
    return 0
  }
  try {
    if (options.printSchema) {
      process.stdout.write(`${JSON.stringify(SCHEMA, null, 2)}\n`)
      return 0
    }
    let snapshot = DEMO_BOARD
    if (options.source === 'board') {
      let parsed
      try {
        parsed = JSON.parse(await readFile(options.board, 'utf8'))
      } catch (error) {
        throw new Error(`Cannot read board JSON ${options.board}: ${error.message}`)
      }
      snapshot = parsed
      // Resolve the real file identity, not just the string: `--board board.json --out BOARD.JSON`
      // (or a link) is the same file on Windows and must be refused before any write (评审 D).
      if (options.out && await sameFile(options.out, options.board)) throw overwriteError(options.board)
    }
    await output(renderAcceptance(snapshot), options.out)
    return 0
  } catch (error) {
    process.stderr.write(`${error.message}\n`)
    return 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await main()
}
