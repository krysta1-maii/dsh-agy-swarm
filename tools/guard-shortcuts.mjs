#!/usr/bin/env node
// 走捷径的硬护栏：审查里抓到过一次的问题，不应该靠下一次审查再抓一次。
//
// 三条已经真实发生过的捷径（都通过了当时的全量测试）：
//   ① 把断言删掉/放宽，让测试变绿（0.7.x 出现过：删掉一条 assert 后 318 项照样全绿）；
//   ② 给测试加 skip/only/todo，把失败藏起来；
//   ③ 直接删测试文件，或者把 npm test 脚本改弱。
//
// 用法：
//   node tools/guard-shortcuts.mjs              # 对比工作树与 HEAD（提交前自查）
//   node tools/guard-shortcuts.mjs --base origin/master
//
// 退出码 0 = 没有捷径；1 = 有，且每一条都会打印可定位的路径与行。
import { spawnSync } from 'node:child_process'

const TEST_FILE = /(^|\/)(test|tests|__tests__)\//i
const TEST_NAME = /\.(test|spec)\.[cm]?[jt]sx?$/i
const ASSERT = /\bassert\.|\bexpect\(|\bt\.deepEqual\(|\bt\.assert\(|\bt\.ok\(/
const STRONG_ASSERT = /\bassert\.(?:equal|deepEqual|strictEqual|deepStrictEqual|match|doesNotMatch|throws|doesNotThrow|rejects|doesNotReject)\s*\(|\bexpect\(|\bt\.deepEqual\(/
const WEAK = /assert\.ok\(\s*true\s*\)|expect\(\s*true\s*\)\.toBe\(\s*true\s*\)/
const SKIP = /\.(skip|only)\s*\(|\btest\.todo\s*\(|\bdescribe\.skip\s*\(|\bxit\s*\(|\bxdescribe\s*\(/
const TEST_SCRIPT = /"test"\s*:/
const TEST_SCRIPT_VALUE = /"test"\s*:\s*("(?:\\.|[^"\\])*")/

const count = (lines, pattern) => lines.filter(line => pattern.test(line)).length

/** Read only the changed `test` script lines; malformed JSON stays fail-closed. */
function testCommands(lines) {
  return lines.filter(line => TEST_SCRIPT.test(line)).map(line => {
    const match = TEST_SCRIPT_VALUE.exec(line)
    if (!match) return null
    try { return JSON.parse(match[1]).trim() } catch { return null }
  })
}

/**
 * 把一次 diff 拆成「每个文件新增/删除了哪些行」，只保留内容行（去掉 hunk 头）。
 * @param {string} diff unified `git diff -U0` output
 * @returns {{path: string, added: string[], removed: string[], deleted: boolean}[]}
 */
export function parseDiff(diff) {
  const files = []
  let current
  for (const raw of String(diff).split(/\r?\n/)) {
    if (raw.startsWith('diff --git ')) {
      current = { path: '', from: '', added: [], removed: [], deleted: false }
      files.push(current)
      continue
    }
    if (!current) continue
    if (raw.startsWith('deleted file mode')) { current.deleted = true; continue }
    if (raw.startsWith('+++ b/')) { current.path = raw.slice(6); continue }
    if (raw.startsWith('--- a/')) { current.from = raw.slice(6); continue }
    if (raw.startsWith('+') && !raw.startsWith('+++')) current.added.push(raw.slice(1))
    else if (raw.startsWith('-') && !raw.startsWith('---')) current.removed.push(raw.slice(1))
  }
  // 纯 rename 没有 +++ / --- 内容行时 path 可能为空，但 from 有值：用 from 兜底，别把整条记录丢掉。
  return files.filter(file => file.path || file.from).map(file => ({ ...file, path: file.path || file.from }))
}

const isTestPath = path => TEST_FILE.test(path) || TEST_NAME.test(path)
// 文档里的散文会引用规则原文（例如 changelog 描述「新增 assert.ok(true)」），
// 护栏自身的夹具也会故意写 skip/only 字符串——这两类必须豁免，否则护栏在自己的 diff 上必红。
const isProse = path => /\.md$/i.test(path)
const isGuardFixture = path => /(^|\/)guard\.test\.mjs$/i.test(path)
// 代码注释里引用这些字符串（例如「不要新增 assert.ok(true)」）是说明，不是断言。
const isComment = line => /^\s*(\/\/|\/\*|\*|#)/.test(line)

/**
 * 判定一个 diff 里是否出现走捷径的迹象。
 * @param {{path: string, added: string[], removed: string[], deleted: boolean}[]} files
 * @returns {string[]} 人类可读的违规描述；空数组表示干净
 */
export function violations(files) {
  const found = []
  for (const file of files) {
    const isTest = isTestPath(file.path)
    const fromTest = Boolean(file.from) && isTestPath(file.from)
    // 删除测试文件、或把测试文件 rename 到非测试路径，都等于把验收作废。
    // rename 没有 `deleted file mode`，也没有内容行，只看新路径会整条漏掉——这是最容易被用的一条。
    if (fromTest && file.from !== file.path && !isTest) {
      found.push(`${file.from} → ${file.path}: 测试文件被改名/搬到非测试路径，等同于删除测试和它的验收作用。`)
      continue
    }
    if (isTest && file.deleted) {
      found.push(`${file.path}: 测试文件被删除。删掉测试等于把验收作废，没有替代用例就不要动它。`)
      continue
    }
    const inTest = isTest || /(^|\/)test\//i.test(file.path)
    if (inTest && !isGuardFixture(file.path) && !isProse(file.path)) {
      const removed = count(file.removed, ASSERT)
      const added = count(file.added, ASSERT)
      if (removed > added) {
        found.push(`${file.path}: 断言净减少（删 ${removed} 条、加 ${added} 条）。要么补回断言，要么在报告里说明为什么这些断言不再成立。`)
      } else if (removed === added) {
        const strongRemoved = count(file.removed, STRONG_ASSERT)
        const strongAdded = count(file.added, STRONG_ASSERT)
        if (strongRemoved > strongAdded) {
          found.push(`${file.path}: 强断言净减少（删 ${strongRemoved} 条、加 ${strongAdded} 条）。断言总数不变不代表强度没变，不能用真值检查替换等值/异常检查。`)
        }
      }
    }
    // 文档与护栏自身夹具按设计会引用这些字符串；对它们判「新增 skip/恒真断言」只会产生噪音。
    if (!isProse(file.path) && !isGuardFixture(file.path)) {
      for (const line of file.added) {
        if (isComment(line)) continue
        if (SKIP.test(line)) found.push(`${file.path}: 新增跳过/独占标记 → ${line.trim()}`)
        // 注释已经跳过，剩下的才是真正会被执行的断言。
        if (WEAK.test(line)) found.push(`${file.path}: 新增恒真断言 → ${line.trim()}（它永远不会失败）`)
      }
    }
    if (/(^|\/)package\.json$/.test(file.path)) {
      const removedScripts = testCommands(file.removed)
      const addedScripts = testCommands(file.added)
      if (removedScripts.length && !addedScripts.length) {
        found.push(`${file.path}: npm test 脚本被移除或改名，测试不再被默认执行。`)
      }
      for (const before of removedScripts) {
        const preserved = before !== null && addedScripts.some(after => after !== null
          && (after === before || after.startsWith(before) && /^\s*&&/.test(after.slice(before.length))))
        if (addedScripts.length && !preserved) {
          found.push(`${file.path}: npm test 脚本改变了原命令，无法证明测试范围没有缩小。保留原命令并追加检查，或在评审中明确核验。`)
        }
      }
    }
  }
  return found
}

function gitDiff(base) {
  const result = spawnSync('git', ['diff', '--unified=0', '--no-color', base, '--'], {
    encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  })
  if (result.status !== 0) {
    const reason = (result.stderr || result.stdout || 'git diff failed').trim().split(/\r?\n/)[0]
    throw new Error(`cannot read the diff against ${base}: ${reason}`)
  }
  return result.stdout
}

const hasRef = ref => spawnSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { encoding: 'utf8' }).status === 0

const headCommit = () => spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout?.trim() || ''

/**
 * 上一个发布 tag 的提交。发布时刻 `origin/master` 通常**就是** HEAD，空 diff 会让护栏
 * 打印一个信息量为零的 PASS——护栏恰好在最需要它的时刻空转。所以优先拿「最近一个不是
 * HEAD 的 tag」当基线。
 */
function previousReleaseTag() {
  const head = headCommit()
  const listed = spawnSync('git', ['tag', '--sort=-creatordate'], { encoding: 'utf8' })
  if (listed.status !== 0) return null
  for (const tag of String(listed.stdout || '').split(/\r?\n/).filter(Boolean)) {
    const commit = spawnSync('git', ['rev-parse', '--verify', '--quiet', `${tag}^{commit}`], { encoding: 'utf8' })
    const sha = commit.stdout?.trim()
    if (commit.status === 0 && sha && sha !== head) return tag
  }
  return null
}

/** Pick the comparison base: explicit, else the last release tag, else the published line, else HEAD. */
export function resolveBase(preferred) {
  if (preferred) {
    if (!hasRef(preferred)) throw new Error(`comparison base ${preferred} does not exist; set GUARD_BASE to a ref you have`)
    return preferred
  }
  const tag = previousReleaseTag()
  if (tag) return tag
  for (const ref of ['origin/master', 'origin/main', 'master', 'main']) if (hasRef(ref)) return ref
  return 'HEAD'
}

export function check({ base = null, diff = null } = {}) {
  const resolved = diff === null ? resolveBase(base) : base
  return violations(diff === null ? parseDiff(gitDiff(resolved)) : parseDiff(diff))
}

function main(argv = process.argv.slice(2)) {
  let base = process.env.GUARD_BASE || null
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--base') {
      const value = argv[++index]
      if (!value || value.startsWith('--')) throw new Error('--base requires a git ref')
      base = value
      continue
    }
    if (arg === '-h' || arg === '--help') {
      process.stdout.write('Usage: node tools/guard-shortcuts.mjs [--base <git ref>]\n')
      return 0
    }
    throw new Error(`Unknown argument: ${arg}`)
  }
  const resolved = resolveBase(base)
  const diff = gitDiff(resolved)
  const found = violations(parseDiff(diff))
  // 空 diff 一律不算通过：它证明不了任何事，而「假 PASS」正是护栏失效最隐蔽的形态。
  if (!diff.trim()) {
    process.stdout.write(`GUARD VACUOUS: ${resolved} 与工作树没有差异，这条检查没有证明任何事。`
      + ` 换一个真正有差异的基线（例如上一次发布 tag），否则不要引用这次结果。\n`)
    return 0
  }
  if (!found.length) {
    process.stdout.write(`GUARD PASS: no shortcut against ${resolved} (weakened assertions, skip/only/todo, deleted tests, disabled test script).\n`)
    return 0
  }
  for (const line of found) process.stdout.write(`GUARD FAIL: ${line}\n`)
  return 1
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('guard-shortcuts.mjs')) {
  try {
    process.exitCode = main()
  } catch (error) {
    process.stderr.write(`${error?.message ?? error}\n`)
    process.exitCode = 1
  }
}
