#!/usr/bin/env node
// 真实浏览器验收闸门。
//
// 背景：这套里面 29 条用例只有在 `SWARM_PREVIEW_BROWSER_TEST=1` 时才跑，默认全被 skip。
// 结果是「默认门禁里一条真实浏览器行为都没有」——而 0.9.8 那个发帖框偏上的 bug，恰恰是
// 单测全绿、真实渲染错的形态。单测证明不了布局，只有真 Edge 能。
//
// 所以发版闸门默认要求这 29 条真的跑过。跳过必须显式：SWARM_SKIP_BROWSER=1，
// 且会打印 SKIPPED，不允许用「默认 skip」冒充通过。
import { spawnSync } from 'node:child_process'

const FILES = ['test/visual/preview-harness.test.mjs', 'test/whale-ui.test.mjs']

function main() {
  if (process.env.SWARM_SKIP_BROWSER === '1') {
    process.stdout.write('BROWSER: SKIPPED (explicit SWARM_SKIP_BROWSER=1) — 本次没有真实浏览器证据，不要当它验过了。\n')
    return 0
  }
  const child = spawnSync(process.execPath,
    ['--loader', './tools/test-loader.mjs', '--test', ...FILES],
    { stdio: 'inherit', env: { ...process.env, SWARM_PREVIEW_BROWSER_TEST: '1' } })
  if (child.error) {
    process.stderr.write(`BROWSER: could not start the test runner: ${child.error.message}\n`)
    return 1
  }
  if (child.status !== 0) {
    process.stdout.write('BROWSER: FAIL — 真实浏览器用例没全过。这类失败单测抓不到（布局、白屏、404 都在这一层）。\n')
    return child.status ?? 1
  }
  process.stdout.write('BROWSER: PASS — 真实 Edge 用例全部执行并通过（不再是默认 skip）。\n')
  return 0
}

process.exitCode = main()
