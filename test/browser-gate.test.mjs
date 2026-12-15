// 0.9.18：发版闸门默认要求真实浏览器用例真的跑过，跳过必须显式。
// 这里只测「跳过必须说出来」和「闸门确实接上了」两件事——真跑 29 条 Edge 用例要 68 秒，
// 那是 release:check 的活，不是每次 npm test 的活。
import assert from 'node:assert/strict'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const repo = new URL('../', import.meta.url)
const pkg = JSON.parse(readFileSync(new URL('package.json', repo), 'utf8'))

test('browser gate: 跳过必须显式且说出来，不能悄悄当成通过', () => {
  const child = spawnSync(process.execPath, ['tools/browser-check.mjs'], {
    cwd: repo, encoding: 'utf8', env: { ...process.env, SWARM_SKIP_BROWSER: '1' },
  })
  assert.equal(child.status, 0)
  assert.match(child.stdout, /BROWSER: SKIPPED \(explicit SWARM_SKIP_BROWSER=1\)/)
  assert.match(child.stdout, /没有真实浏览器证据/, '跳过的后果要写在输出里')
})

test('browser gate: 发版闸门必须包含它，否则默认门禁又变回没有浏览器证据', () => {
  assert.match(pkg.scripts['release:check'], /browser-check\.mjs/, 'release:check 要跑真实浏览器用例')
  assert.match(pkg.scripts['test:browser'], /browser-check\.mjs/, '提供一个单独的入口')
  // 29 条用例靠这个环境变量才不 skip，写错名字等于闸门空跑
  const script = readFileSync(new URL('tools/browser-check.mjs', repo), 'utf8')
  assert.match(script, /SWARM_PREVIEW_BROWSER_TEST: '1'/, '必须设成测试认的那个变量')
  assert.match(script, /test\/visual\/preview-harness\.test\.mjs/, '要跑带真实 Edge 用例的那个文件')
  assert.match(script, /test\/whale-ui\.test\.mjs/)
})
