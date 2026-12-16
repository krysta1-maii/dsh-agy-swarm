// 结构回归：鲸群只能用「干净上下文」的 provider 起成员。
//
// app.asar 里的两个 in-process provider 是两套截然不同的契约：
//   SpawnInProcessProvider  inheritsParentContext = false   // 全新会话，永远看不到父对话
//   ForkInProcessProvider   inheritsParentContext = true    // 继承父对话，并inherits 父的 preset 组合
//
// 独立性全靠前者：一个 fork 出来的 verifier 读的是协调者的推理，不只是工件，
// 它签的 pass 不能算独立验证。这条纪律现在已经写进协调者策略，但策略管不到代码，
// 所以这里直接钉住派活用的 provider 名字——有人改成 'fork' 会红，而不是悄悄生效。
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const runtime = await readFile(fileURLToPath(new URL('../src/runtime.js', import.meta.url)), 'utf8')

test('派活必须用 spawn provider，绝不能用 fork', () => {
  // startActivation 是唯一创建子代理的入口，它的 provider 决定上下文契约
  assert.match(runtime, /ctx\.subagents\.startActivation\(\{[\s\S]{0,400}?provider:\s*'spawn'/,
    'startActivation 必须以 provider: spawn 起子代理（inheritsParentContext = false）')
  assert.doesNotMatch(runtime, /provider:\s*'fork'/,
    'fork provider 会继承父对话，鲸群成员必须是干净上下文')
  // 依赖缺失时必须显式失败，不能静默降级到别的 provider
  assert.match(runtime, /getProvider\('spawn'\)/)
})
