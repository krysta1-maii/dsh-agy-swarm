import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import test from 'node:test'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { findRuntimeEntry, runtimeCandidates } from '../../tools/test-loader.mjs'
import { checkLockfile, packageVersions, parseArgs, verifyChannel } from '../../tools/release-check.mjs'

const TOOL = fileURLToPath(new URL('../../tools/release-check.mjs', import.meta.url))

test('strict rc channel verifies its host, provider peers, session-store and the Node engine', () => {
  const root = mkdtempSync(join(tmpdir(), 'whale-channel-'))
  try {
    const hostVersion = '0.3.0-rc.1'
    const entry = join(root, 'index.js')
    const manifest = { name: '@deepseek-ai/dsh', version: hostVersion, engines: { node: '>=22' } }
    writeFileSync(entry, '')
    writeFileSync(join(root, 'package.json'), JSON.stringify(manifest))
    for (const [name, version] of Object.entries({
      'dsh-llm': hostVersion, 'dsh-session': hostVersion, 'dsh-tools': hostVersion, 'dsh-session-store': hostVersion,
      cordis: '4.2.0', schemastery: '3.20.0',
    })) {
      const directory = join(root, 'node_modules', '@deepseek-ai', name)
      mkdirSync(directory, { recursive: true })
      writeFileSync(join(directory, 'package.json'), JSON.stringify({ name: '@deepseek-ai/' + name, version }))
    }
    assert.equal(verifyChannel('rc', entry, true)['@deepseek-ai/dsh-session-store'], hostVersion)
    writeFileSync(join(root, 'package.json'), JSON.stringify({ ...manifest, name: 'unrelated' }))
    assert.throws(() => verifyChannel('rc', entry, true), /inside the DSH Host package/)
    writeFileSync(join(root, 'package.json'), JSON.stringify({ ...manifest, engines: { node: '0.1.0' } }))
    assert.throws(() => verifyChannel('rc', entry, true), /Host requires Node/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('R7 npm lockfile matches the manifest without modifying dependency declarations', () => {
  assert.doesNotThrow(() => checkLockfile())
})

test('R7 runtime discovery is portable and explicit missing paths fail readably', () => {
  const hostSuffix = join('node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
  const candidates = runtimeCandidates({ LOCALAPPDATA: 'C:\\Users\\Example\\AppData\\Local' }, 'win32')
  assert.equal(candidates[0], resolve('.runtime', hostSuffix))
  assert.ok(candidates.some(path => path.includes('Example') && path.includes('app.asar.unpacked')))
  const installCandidates = candidates.slice(1)
  assert.ok(installCandidates.every(path => path.endsWith(hostSuffix)))
  assert.ok(installCandidates.every(path => !path.includes('pi-tmp') && !path.includes('dsh-asar')))
  for (const platform of ['darwin', 'linux']) {
    const paths = runtimeCandidates({}, platform)
    assert.equal(paths[0], resolve('.runtime', hostSuffix))
    assert.ok(paths.slice(1).every(path => path.endsWith(hostSuffix)))
  }

  const root = mkdtempSync(join(tmpdir(), 'whale-loader-'))
  try {
    const localAppData = join(root, 'Users', 'Example', 'AppData', 'Local')
    const installation = join(localAppData, 'Programs', 'DeepSeek Harness')
    const archive = join(installation, 'resources', 'app.asar')
    const hostLib = join(installation, 'resources', 'app.asar.unpacked', 'dsh', 'node_modules', '@deepseek-ai', 'dsh', 'lib')
    const entry = join(hostLib, 'bin.js')
    mkdirSync(hostLib, { recursive: true })
    writeFileSync(archive, '')
    writeFileSync(entry, '')
    const expected = pathToFileURL(entry).href
    assert.equal(findRuntimeEntry({ LOCALAPPDATA: localAppData }, 'win32'), expected,
      'automatic discovery selects the real Host package entry')
    assert.throws(() => findRuntimeEntry({ DSH_ASAR: archive }, 'win32'),
      /DSH_ASAR cannot be used directly[\s\S]*@electron\/asar extract[\s\S]*DSH_RUNTIME_ENTRY=<dir>\/dsh\/node_modules\/@deepseek-ai\/dsh\/lib\/bin\.js/,
      'even a complete unpacked directory does not make the ASAR archive itself a resolver')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }

  assert.throws(() => findRuntimeEntry({ DSH_RUNTIME_ENTRY: resolve('missing-runtime', hostSuffix) }),
    /selected DSH runtime does not exist[\s\S]*DSH_RUNTIME_ENTRY[\s\S]*lib\/bin\.js/)
  assert.throws(() => findRuntimeEntry({ DSH_ASAR: resolve('missing-runtime', 'app.asar') }),
    /DSH_ASAR cannot be used directly[\s\S]*@electron\/asar extract[\s\S]*DSH_RUNTIME_ENTRY[\s\S]*lib\/bin\.js/)
})

test('R7 release-check validates channel arguments and refuses a plugin source entry as Host identity', () => {
  assert.deepEqual(parseArgs(['--channel', 'rc', '--runtime', 'runtime/index.js', '--browser']),
    { channel: 'rc', runtime: 'runtime/index.js', browser: true, strict: false, help: false })
  assert.deepEqual(parseArgs(['--strict']),
    { channel: null, runtime: null, browser: false, strict: true, help: false })
  assert.throws(() => parseArgs(['--runtime', 'runtime/index.js']), /requires --channel/)
  assert.throws(() => parseArgs(['--channel', 'beta']), /rc/)
  // 本仓 devDependencies 就带着这三个包；用插件自己的入口过去会打印“身份通过”，必须拒绝。
  assert.throws(() => packageVersions(resolve('index.js')), /plugin source/)
})

test('R7 dependency identity is read from an extracted Host entry, not from this plugin', () => {
  const directory = mkdtempSync(join(tmpdir(), 'agy-swarm-host-'))
  try {
    const runtime = join(directory, 'app.asar.unpacked', 'dsh')
    const host = join(runtime, 'node_modules', '@deepseek-ai', 'dsh')
    const entry = join(host, 'lib', 'bin.js')
    const expected = {
      '@deepseek-ai/dsh-llm': '0.2.2-rc.5',
      '@deepseek-ai/dsh-session': '0.2.2-rc.5',
      '@deepseek-ai/dsh-session-store': '0.2.2-rc.5',
      '@deepseek-ai/dsh-tools': '0.2.2-rc.5',
    }
    mkdirSync(host, { recursive: true })
    writeFileSync(join(host, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh' }))
    mkdirSync(join(host, 'lib'), { recursive: true })
    writeFileSync(entry, '')
    for (const [name, version] of Object.entries(expected)) {
      const packageDirectory = join(runtime, 'node_modules', ...name.split('/'))
      mkdirSync(packageDirectory, { recursive: true })
      writeFileSync(join(packageDirectory, 'package.json'), JSON.stringify({ name, version }))
      writeFileSync(join(packageDirectory, 'index.js'), '')
    }
    assert.deepEqual(packageVersions(entry), expected)
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test('R7 strict release mode fails when a supported channel has no runtime', () => {
  const env = { ...process.env }
  for (const name of ['DSH_RC_RUNTIME', 'DSH_ALPHA_RUNTIME', 'DSH_RUNTIME_ENTRY', 'DSH_ASAR']) delete env[name]
  const strict = spawnSync(process.execPath, [TOOL, '--strict'], { encoding: 'utf8', env })
  assert.equal(strict.status, 1)
  assert.match(strict.stdout, /PASS lockfile/)
  assert.match(strict.stdout, /SKIP rc/)
  assert.match(strict.stderr, /strict release mode/)
  // 诊断模式保持原语义：缺通道是 SKIP，退出码 0。
  const diagnostic = spawnSync(process.execPath, [TOOL], { encoding: 'utf8', env })
  assert.equal(diagnostic.status, 0)
  assert.match(diagnostic.stdout, /1 skipped/)
})


// tools/api-push.mjs 是 443 被阻断时的等价推送路径：预检必须零副作用、零凭据，
// 且预检算出的提交/父提交/文件必须与本地 git 事实一致，否则测试没有意义。
const API_PUSH = fileURLToPath(new URL('../../tools/api-push.mjs', import.meta.url))
const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url))

test('api-push dry-run plans the current commit without credentials or network', () => {
  const env = { ...process.env }
  for (const name of ['GITHUB_TOKEN', 'GH_TOKEN']) delete env[name]
  const run = spawnSync(process.execPath, [API_PUSH, '--dry-run'], { encoding: 'utf8', env, cwd: REPO_ROOT })
  assert.equal(run.status, 0, run.stderr)
  const plan = JSON.parse(run.stdout)
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', cwd: REPO_ROOT }).stdout.trim()
  const parent = spawnSync('git', ['rev-parse', 'HEAD^'], { encoding: 'utf8', cwd: REPO_ROOT }).stdout.trim()
  assert.equal(plan.mode, 'dry')
  assert.equal(plan.commit, head)
  assert.equal(plan.parent, parent)
  assert.equal(plan.owner, 'tigaly')
  assert.equal(plan.name, 'dsh-agy-swarm')
  assert.ok(plan.files.length > 0, 'a commit must change at least one file')
  assert.equal(plan.tag, null)
})

test('api-push parses flags, accepts ssh and https remotes, and rejects unknown options', async () => {
  const { parseArgs, parseRemote, collectLocal } = await import(pathToFileURL(API_PUSH).href)
  assert.equal(parseArgs([]).mode, 'dry')
  assert.equal(parseArgs(['--push']).mode, 'push')
  assert.equal(parseArgs(['--commit=abc123']).commit, 'abc123')
  assert.equal(parseArgs(['--tag', '-']).tag, '')
  assert.equal(parseArgs(['--tag', 'v0.8.6']).tag, 'v0.8.6')
  assert.throws(() => parseArgs(['--nope']), error => error.usage === true)
  assert.deepEqual(parseRemote('git@github.com:tigaly/dsh-agy-swarm.git'), { owner: 'tigaly', name: 'dsh-agy-swarm' })
  assert.deepEqual(parseRemote('https://github.com/tigaly/dsh-agy-swarm'), { owner: 'tigaly', name: 'dsh-agy-swarm' })
  assert.throws(() => parseRemote('D:/some/local/path'))

  const plan = collectLocal({ repo: REPO_ROOT, commit: 'HEAD' })
  assert.equal(plan.localTree, spawnSync('git', ['rev-parse', 'HEAD^{tree}'], { encoding: 'utf8', cwd: REPO_ROOT }).stdout.trim())
  assert.equal(plan.parentTree, spawnSync('git', ['rev-parse', 'HEAD^^{tree}'], { encoding: 'utf8', cwd: REPO_ROOT }).stdout.trim())
  for (const file of plan.files) {
    assert.equal(file.sha, spawnSync('git', ['rev-parse', `HEAD:${file.path}`], { encoding: 'utf8', cwd: REPO_ROOT }).stdout.trim())
    assert.ok(file.bytes > 0, `${file.path} must have content`)
  }
  // annotated tag 的 tagger 与消息必须能原样复刻；没有本地 tag 时跳过（干净检出可能不带标签）。
  const tagName = 'v0.8.6'
  const hasTag = spawnSync('git', ['rev-parse', '--verify', '--quiet', `refs/tags/${tagName}`], { cwd: REPO_ROOT }).status === 0
  if (hasTag) {
    const withTag = collectLocal({ repo: REPO_ROOT, commit: tagName, tag: tagName })
    assert.equal(withTag.commitSha, spawnSync('git', ['rev-parse', `${tagName}^{commit}`], { encoding: 'utf8', cwd: REPO_ROOT }).stdout.trim())
    assert.equal(withTag.tag.sha, spawnSync('git', ['rev-parse', `refs/tags/${tagName}`], { encoding: 'utf8', cwd: REPO_ROOT }).stdout.trim())
    assert.match(withTag.tag.message, /\S/)
    assert.ok(withTag.tag.tagger.name.length > 0)
  }
})


// 0.9.32：合并提交（--no-ff 合 PR）过去会让 api-push 预检直接抛「只支持单父提交」，
// 而兜底推送最需要它的时候恰恰是刚合完一个 PR 的时候。这里用真实 git 造一个双父提交，
// 断言 plan 带出两个 parent，且改动面以第一父为基准——否则它会在真正要用时失败。
test('api-push plans a merge commit instead of refusing it', async () => {
  const { collectLocal } = await import(pathToFileURL(API_PUSH).href)
  const repo = mkdtempSync(join(tmpdir(), 'whale-merge-'))
  const git = args => spawnSync('git', args, { cwd: repo, encoding: 'utf8' })
  try {
    git(['init', '-q'])
    git(['config', 'user.email', 'merge@example.invalid'])
    git(['config', 'user.name', 'merge'])
    writeFileSync(join(repo, 'base.txt'), 'base\n')
    git(['add', '-A'])
    git(['commit', '-qm', 'base'])
    git(['checkout', '-q', '-b', 'side'])
    writeFileSync(join(repo, 'side.txt'), 'side\n')
    git(['add', '-A'])
    git(['commit', '-qm', 'side work'])
    const mainBranch = git(['rev-parse', '--verify', 'master']).status === 0 ? 'master' : 'main'
    git(['checkout', '-q', mainBranch])
    writeFileSync(join(repo, 'main.txt'), 'main\n')
    git(['add', '-A'])
    git(['commit', '-qm', 'main work'])
    assert.equal(git(['merge', '--no-ff', '-m', 'merge side', 'side']).status, 0)
    const firstParent = git(['rev-parse', 'HEAD^1']).stdout.trim()

    const plan = collectLocal({ repo, commit: 'HEAD' })
    assert.equal(plan.parents.length, 2, 'merge commit must carry both parents')
    assert.equal(plan.parent, firstParent, 'first parent stays the tree base')
    assert.deepEqual(plan.files.map(file => file.path).sort(), ['side.txt'])
  } finally {
    rmSync(repo, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})


test('release diagnostics detect a stale root version and optional peer metadata', () => {
  const root = mkdtempSync(join(tmpdir(), 'whale-lock-'))
  try {
    const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
    writeFileSync(join(root, 'package.json'), JSON.stringify(manifest))
    const lock = { name: manifest.name, version: manifest.version, lockfileVersion: 3, packages: { '': manifest } }
    for (const key of ['name', 'version', 'peerDependenciesMeta']) {
      const changed = structuredClone(lock)
      delete changed.packages[''][key]
      writeFileSync(join(root, 'package-lock.json'), JSON.stringify(changed))
      assert.throws(() => checkLockfile(root), new RegExp('root ' + key + ' is stale'))
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
