// 0.9.11 硬护栏回归：审查里抓到过的「走捷径」必须由 CI 拦住，而不是靠下一次审查再抓一次。
// 这里只测纯函数（parseDiff / violations / resolveBase），不依赖真实 git 历史，
// 所以任何机器、任何分支状态都能跑。
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { parseDiff, testGlobsFrom, violations } from '../tools/guard-shortcuts.mjs'

const diffOf = hunks => hunks.join('\n')

test('guard: 断言净减少会被拦下——这正是「改测试让实现变绿」的形态', () => {
  const diff = diffOf([
    'diff --git a/test/foo.test.js b/test/foo.test.js',
    '--- a/test/foo.test.js',
    '+++ b/test/foo.test.js',
    '-  assert.equal(a, 1)',
    '-  assert.equal(b, 2)',
    '+  assert.equal(a, 1)',
  ])
  const found = violations(parseDiff(diff))
  assert.equal(found.length, 1)
  assert.match(found[0], /test\/foo\.test\.js: 断言净减少（删 2 条、加 1 条）/)
})

test('guard: 新增 skip/only/todo 会被拦下——把失败藏起来也算捷径', () => {
  const diff = diffOf([
    'diff --git a/test/bar.test.js b/test/bar.test.js',
    '--- a/test/bar.test.js',
    '+++ b/test/bar.test.js',
    "+test.skip('slow case', () => {})",
    "+describe.only('focused', () => {})",
    "+test.todo('later')",
  ])
  const found = violations(parseDiff(diff))
  assert.equal(found.length, 3)
  assert.match(found[0], /新增跳过\/独占标记 → test\.skip/)
  assert.match(found[1], /新增跳过\/独占标记 → describe\.only/)
  assert.match(found[2], /新增跳过\/独占标记 → test\.todo/)
})

test('guard: 恒真断言与删除测试文件都会被拦下', () => {
  const weak = violations(parseDiff(diffOf([
    'diff --git a/test/baz.test.js b/test/baz.test.js',
    '--- a/test/baz.test.js',
    '+++ b/test/baz.test.js',
    '+  assert.ok(true)',
  ])))
  assert.match(weak[0], /新增恒真断言 → assert\.ok\(true\)/)
  const removed = violations(parseDiff(diffOf([
    'diff --git a/test/old.test.js b/test/old.test.js',
    '--- a/test/old.test.js',
    '+++ b/test/old.test.js',
    'deleted file mode 100644',
  ])))
  assert.match(removed[0], /测试文件被删除/)
})

test('guard: 移除 npm test 脚本会被拦下——测试不再被默认执行', () => {
  const found = violations(parseDiff(diffOf([
    'diff --git a/package.json b/package.json',
    '--- a/package.json',
    '+++ b/package.json',
    '-    "test": "node --test test/*.test.js"',
  ])))
  assert.match(found[0], /npm test 脚本被移除或改名/)
})

test('guard: npm test 缩小范围或换成空命令也算改弱，不能只看脚本名还在', () => {
  for (const replacement of ['node --test test/smoke.test.js', 'echo tests passed']) {
    const found = violations(parseDiff(diffOf([
      'diff --git a/package.json b/package.json',
      '--- a/package.json',
      '+++ b/package.json',
      '-    "test": "node --test test/*.test.js test/*.test.mjs",',
      `+    "test": "${replacement}",`,
    ])))
    assert.equal(found.length, 1, replacement)
    assert.match(found[0], /npm test 脚本改变了原命令/)
  }
})

test('guard: 保留原 npm test 命令并追加检查时放行，不误伤正常扩展', () => {
  const found = violations(parseDiff(diffOf([
    'diff --git a/package.json b/package.json',
    '--- a/package.json',
    '+++ b/package.json',
    '-    "test": "node --test test/*.test.js",',
    '+    "test": "node --test test/*.test.js && node --test test/visual/*.test.mjs",',
  ])))
  assert.deepEqual(found, [])
})

test('guard: echo 里出现原命令不等于执行了原测试', () => {
  const found = violations(parseDiff(diffOf([
    'diff --git a/package.json b/package.json',
    '--- a/package.json',
    '+++ b/package.json',
    '-    "test": "node --test test/*.test.js",',
    '+    "test": "echo node --test test/*.test.js",',
  ])))
  assert.equal(found.length, 1)
  assert.match(found[0], /npm test 脚本改变了原命令/)
})

test('guard: 等强断言换成真值断言会被拦下，即使断言总数不变', () => {
  const found = violations(parseDiff(diffOf([
    'diff --git a/test/value.test.js b/test/value.test.js',
    '--- a/test/value.test.js',
    '+++ b/test/value.test.js',
    '-  assert.equal(actual, expected)',
    '+  assert.ok(actual)',
  ])))
  assert.equal(found.length, 1)
  assert.match(found[0], /强断言净减少/)
})

test('guard: 正常的新增测试放行，不误伤', () => {
  const found = violations(parseDiff(diffOf([
    'diff --git a/test/new.test.js b/test/new.test.js',
    '--- a/test/new.test.js',
    '+++ b/test/new.test.js',
    "+test('does the thing', () => { assert.equal(1, 1) })",
    'diff --git a/src/board.js b/src/board.js',
    '--- a/src/board.js',
    '+++ b/src/board.js',
    '-  const old = 1',
    '+  const next = 1',
  ])))
  assert.deepEqual(found, [])
})

test('guard: 同一文件里删断言又补等价断言（净不减少）放行', () => {
  const found = violations(parseDiff(diffOf([
    'diff --git a/test/moved.test.js b/test/moved.test.js',
    '--- a/test/moved.test.js',
    '+++ b/test/moved.test.js',
    '-  assert.equal(value, 17)',
    '+  assert.equal(measured.value, 17)',
  ])))
  assert.deepEqual(found, [])
})

// 0.9.14 补丁（由 @reviewer-5 的独立评审实测发现）：护栏自己被三种方式绕过/误伤。
test('guard: 测试文件 rename 到非测试路径等于删测试——只看新路径会整条漏掉', () => {
  // 夹具必须是真实 git 对 100% 改名的**完整**产出：只有这四行，没有 `---`/`+++`。
  // 0.9.14 的回归手写了 git 从不产出的 `--- a/` 行，于是用例绿了、现实漏了。
  const renamed = violations(parseDiff([
    'diff --git a/test/foo.test.js b/src/foo.js',
    'similarity index 100%',
    'rename from test/foo.test.js',
    'rename to src/foo.js',
  ].join('\n')))
  assert.equal(renamed.length, 1)
  assert.match(renamed[0], /test\/foo\.test\.js → src\/foo\.js: 测试文件被改名\/搬到非测试路径/)
})

test('guard: 改成 .md 或换个目录名同样是「把测试搬走」，不能靠后缀躲过', () => {
  for (const [from, to] of [['test/foo.test.js', 'test/foo.md'], ['test/foo.test.js', 'srcs/foo.test.js']]) {
    const found = violations(parseDiff([
      `diff --git a/${from} b/${to}`,
      'similarity index 100%',
      `rename from ${from}`,
      `rename to ${to}`,
    ].join('\n')))
    assert.equal(found.length >= 1, true, `${to} 应被拦下，实际：${JSON.stringify(found)}`)
  }
})

test('guard: 护栏夹具里的断言被删弱同样要拦，整文件豁免会让自己失明', () => {
  const weakened = violations(parseDiff([
    'diff --git a/test/guard.test.mjs b/test/guard.test.mjs',
    '--- a/test/guard.test.mjs',
    '+++ b/test/guard.test.mjs',
    '-  assert.equal(state, 2)',
    '-  assert.equal(other, 1)',
  ].join('\n')))
  assert.match(weakened.join('\n'), /断言净减少/)
})

test('guard: rename 到另一个测试路径不算删测试，不误伤', () => {
  const moved = violations(parseDiff([
    'diff --git a/test/old.test.js b/test/new.test.js',
    'similarity index 92%',
    'rename from test/old.test.js',
    'rename to test/new.test.js',
    '--- a/test/old.test.js',
    '+++ b/test/new.test.js',
  ].join('\n')))
  assert.deepEqual(moved, [])
})

test('guard: 注释与文档里的规则原文不算捷径，否则护栏在自己的 diff 上必红', () => {
  const commented = violations(parseDiff([
    'diff --git a/tools/some.mjs b/tools/some.mjs',
    '--- a/tools/some.mjs',
    '+++ b/tools/some.mjs',
    '+// 不要写成 assert.ok(true)，也不要 test.skip()',
    'diff --git a/CHANGELOG.md b/CHANGELOG.md',
    '--- a/CHANGELOG.md',
    '+++ b/CHANGELOG.md',
    '+- 拦 assert.ok(true) 与 test.skip()',
  ].join('\n')))
  assert.deepEqual(commented, [])
})

test('guard: 护栏自身夹具里出现 skip/only 字符串不算捷径', () => {
  const fixture = violations(parseDiff([
    'diff --git a/test/guard.test.mjs b/test/guard.test.mjs',
    '--- a/test/guard.test.mjs',
    '+++ b/test/guard.test.mjs',
    "+  const bad = diffOf([\"+test.skip('slow case', () => {})\"])",
  ].join('\n')))
  assert.deepEqual(fixture, [])
})

// 0.9.15：名字启发式在子目录上会脱钩——`test/sub/foo.test.js` 名字像测试，但 test 脚本的
// `test/*.test.js` 是单层 glob，它已经不在套件里。只有按真实 glob 判断，才能同时拦住
// 「搬进子目录」和放过 `test/old.test.mjs → test/visual/new.test.mjs` 这种合法搬动。
test('guard: 从 package.json 推出 glob，子目录改名/换后缀照样拦得住，合法搬动仍放行', () => {
  const globs = testGlobsFrom(JSON.stringify({ scripts: {
    test: 'node --loader ./tools/test-loader.mjs --test test/*.test.js test/*.test.mjs test/visual/*.test.mjs' } }))
  assert.equal(globs.length, 3)
  const rename = (from, to) => violations(parseDiff([
    `diff --git a/${from} b/${to}`,
    'similarity index 100%',
    `rename from ${from}`,
    `rename to ${to}`,
  ].join('\n')), { globs })
  // 被搬出收集范围：子目录、换扩展、换目录
  assert.equal(rename('test/foo.test.js', 'test/sub/foo.test.js').length, 1, 'test/sub/ 不在单层 glob 里')
  assert.equal(rename('test/foo.test.js', 'test/foo.md').length, 1)
  assert.equal(rename('test/foo.test.js', 'srcs/foo.test.js').length, 1)
  // 仍被收集：同一层、以及 visual 那条 glob 真的收的
  assert.deepEqual(rename('test/old.test.js', 'test/new.test.js'), [])
  assert.deepEqual(rename('test/old.test.mjs', 'test/visual/new.test.mjs'), [], 'test/visual/*.test.mjs 收它')
  // 非收集文件改名不该误报（启发式会误报，glob 版不会）
  assert.deepEqual(rename('test/notes.md', 'src/notes.md'), [])
})

test('guard: 没有 glob 时退回启发式，但要能看出这是降级（fail-open 必须可见）', () => {
  const found = violations(parseDiff([
    'diff --git a/test/foo.test.js b/test/sub/foo.test.js',
    'similarity index 100%',
    'rename from test/foo.test.js',
    'rename to test/sub/foo.test.js',
  ].join('\n')))
  // 启发式只看「后缀 + test/ 目录」，子目录仍算收集 → 放行。这是已知降级路径。
  assert.deepEqual(found, [])
})

// 0.9.15：把「夹具必须是真实 git 形状」从注释约定升级为机制。0.9.14 漏掉纯改名的根因，
// 就是夹具手写了真实 git 从不产出的 `--- a/` 行——用例绿了、现实漏了。这条用例直接让 git 产出 diff。
test('guard: 用真实 git 产出驱动改名判定，不再手写 diff 形状', { skip: spawnSync('git', ['--version']).status !== 0 ? 'git unavailable' : false }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'guard-git-'))
  try {
    const git = args => spawnSync('git', args, { cwd: dir, encoding: 'utf8' })
    git(['init', '-q'])
    git(['config', 'user.email', 'guard@example.invalid'])
    git(['config', 'user.name', 'guard'])
    await mkdir(join(dir, 'test'), { recursive: true })
    await writeFile(join(dir, 'test', 'foo.test.js'), "test('x', () => { assert.equal(1, 1) })\n", 'utf8')
    git(['add', '-A'])
    git(['commit', '-qm', 'base'])
    await mkdir(join(dir, 'src'), { recursive: true })
    git(['mv', 'test/foo.test.js', 'src/foo.js'])
    const diff = git(['diff', '--unified=0', '--no-color', 'HEAD', '--']).stdout
    // 真实 git 对 100% 改名只给四行，没有 ---/+++；这里先断言这个形状，再用它驱动判定。
    assert.match(diff, /^rename from test\/foo\.test\.js$/m, '真实 git 必须给出 rename from')
    assert.doesNotMatch(diff, /^--- a\//m, '100% 改名没有 --- 行——这正是 0.9.14 夹具写错的地方')
    const found = violations(parseDiff(diff))
    assert.equal(found.length, 1)
    assert.match(found[0], /test\/foo\.test\.js → src\/foo\.js/)
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})
