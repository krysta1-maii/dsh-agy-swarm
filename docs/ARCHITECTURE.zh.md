# Whale Pod 架构设计

> 适用版本：`@tigaly/dsh-whale-pod` 当前正式版（见 CHANGELOG；0.8.7-rc.1 起的恢复投递、成员调度与事实链都已并入）
>
> 代码基线：0.8.6 → 0.8.7-rc.1（2026-12-12）→ 0.8.13（头像与结构角色）→ 0.9.0（适配 DSH 0.3.0）
>
> 本文描述当前实现，不把 0.4.x / 0.5.x 的历史行为当作现状。用户入口见 [README](../README.md)，发布与运维见 [交接文档](HANDOFF.zh.md)。

## 本版的状态归属

| 问题 | 唯一写入或判定位置 | 读取和失效时机 |
| --- | --- | --- |
| 哪份交付可以完成任务 | `src/board.js` 写简报、报告、改派与评审事件；`src/facts.js` 读取同一事件链 | 宿主收尾、Web 和导出按板内帖号及当时授权验收员判断。修订后旧报告仍可查看，不再满足新任务。 |
| 待启动任务是否仍有效 | `SwarmAutoStart` 管待启动请求与取消，`SwarmRuntime` 在首笔写入前重查所有权和最新策略 | 模式关掉、会话替换、实例销毁使准备阶段失效；排队交付从未接纳的板记录恢复。 |
| 这一条文字能发到哪里 | 编辑器保存草稿版本及板/目标/投递范围；`SwarmRemote` 验证这些标识并返回本次操作回执 | 目标或板变更须重新选择。服务实例内短期去重不等于跨进程恰好一次；公开回执只确认登板。 |
| 两端怎样找到同一 RPC | `src/rpc-contract.js` 定义包名、服务名、方法、作用范围及描述符公共字段 | `src/typert.js` 提供宿主 codec；自包含 Web 与 Host 元数据由 `node tools/sync-wire.mjs --write` 同步，`npm run check` 校验漂移。 |

保持原有 Loader id、Session 记录名与投影键。新增验收字段挂在 v1 事件外壳内。旧活动会话和证据不足时的读取策略见 [验收单说明](ACCEPTANCE.zh.md)。历史命令结果按当时输出显示，当前实时板需要明确的轮次身份。

## 1. 目标与边界

Whale Pod 是 DSH 的 Host + Web Client 插件：当前主会话担任协调者，worker 与 verifier 运行在独立的 DSH 子会话中；消息板写入主会话的 Session 记录，浏览器通过投影读取同一份状态。

核心目标是：

- 具名成员并行工作，公开简报、公开通信和按提及唤醒；
- 每批最多四名 worker 配一名独立 verifier；
- 每份交付按准确帖号验收，返工或改简报会使旧验收失效；
- 主会话重开后恢复消息板、成员状态、路由和投递游标；
- 支持关键词规则自动建队，也支持协调者用工具手动建队。

本插件**不是**独立服务：没有额外数据库、消息队列或常驻 HTTP 服务。关键词匹配是大小写不敏感的字面量子串匹配，不是语义路由；实际模型调用、权限、并发上限、会话持久化与工作树均由 DSH Host 提供。

## 2. 进程与模块分层

```mermaid
flowchart LR
  U[用户 / 协调者模型] --> CMD[/swarm 命令]
  U --> MODE[模型菜单：启用鲸群协作]
  WEB[Web 设置页 / 会话页] --> RPC[Remote Client]
  CMD --> RT[SwarmRuntime]
  MODE --> AUTO[SwarmAutoStart]
  AUTO --> RT
  RPC --> SVC[dsh-whale-pod Cordis Service]
  SVC --> REMOTE[SwarmRemote]
  REMOTE --> RT
  RT --> BOARD[board.js：状态与协议不变量]
  RT --> REC[appendPluginRecord]
  REC --> PROJ[sessionProjections：agySwarm / agySwarmMode]
  PROJ --> WEB
  RT --> SPAWN[DSH subagents spawn]
  SPAWN --> W[worker 子会话]
  SPAWN --> V[verifier 子会话]
  W --> TOOLS[swarm_* 工具]
  V --> TOOLS
  TOOLS --> RT
```

### 2.1 Host 模块

| 文件 | 责任 |
| --- | --- |
| `index.js` | 组合根；声明 Host 依赖、Config schema、`/swarm` 命令，注册投影、工具、Remote Service 和 Session/Agent 事件观察器。 |
| `src/board.js` | 纯状态协议：board/member/post schema、投影折叠、建队、提及、交付、验收、改简报、移除和收尾。 |
| `src/runtime.js` | 有副作用的运行时：开班、路由校验、公开记录、投递、子会话激活、恢复、暂停、换模、工作树和空闲监控。 |
| `src/config.js` | 配置规范化与限制；把目标文本解析为自动分派结果。 |
| `src/options.js` | 设置页使用的八类任务、角色目录和六种团队模板。 |
| `src/tools.js` | 七个 `swarm_*` 工具、角色权限、系统提示和工具 guard。 |
| `src/auto.js` | 观察已提交的 `user/message`，在开启每消息自动协作的根会话中触发一次开班。 |
| `src/mode.js` | 每会话自动协作开关及其 `agySwarmMode` 投影。 |
| `src/remote.js` | 校验 Remote 参数白名单和根会话身份，再转交业务层。 |
| `src/delivery.js` | 消费游标、寻址、未启动验收员的简报等待和恢复前置条件。通过 sync-wire 同步到浏览器。 |
| `src/scheduler.js` | 按根 Agent 实例、轮次和成员合并投递，协调换模与投递。成员退出、会话分离及实例销毁时取消对应任务。 |
| `src/abort.js` | 解除被取消的调用者与共享任务之间的等待关系。 |
| `src/config-policy.js` · `src/alias.js` | 两端共用的字段上限、默认值、路线组合、禁用模型键和别名规则。 |
| `src/service.js` | `dsh-whale-pod` 行本地 Cordis Service 薄封装；npm 包名是 `@tigaly/dsh-whale-pod`，合法 RPC `serviceKey` / `namespace` 则是独立的 `dsh-whale-pod`，构造时冻结 `typertRemote`。 |
| `src/typert.js` / `lib/typert.host.js` | 宿主编解码器和自动生成的描述符。修改源模块后运行 `node tools/sync-wire.mjs --write`。 |

### 2.2 Client 与资源

| 文件 | 责任 |
| --- | --- |
| `lib/client.js` | 单文件浏览器 ModuleLoader bundle；包含 Remote descriptor、设置页、会话四页签、图表、i18n 和样式。不是独立 Web 应用。 |
| `lib/avatar.js` | 12 个内联 WebP 头像、FNV-1a 稳定分配和矢量兜底；同一实现同步到 Client 标记区。 |
| `assets/avatars/` | 与内联 base64 逐字节一致的 12 张头像素材。 |
| `cordis.patch.yml` | 默认配置：`quietMs: 30000`、`autoAssign: true`、`rules: []`。 |
| `tools/preview/` | 使用真实 `lib/client.js` 的离线 Edge 预览；只替换 ModuleLoader、Remote 和投影测试桩。 |

Client 在 `apply()` 中注册以下 slot：

- `settings.section` 与 `settings.section.icon`：独立「鲸群」设置页；
- `conversation.view`：「概览 / 讨论板 / 成员 / 关系图」主视图；
- RC 的 `conversation.session.header.actions.subagent.footer` 与 Alpha 的 `conversation.session.panel.section`：紧凑 LivePanel；
- `conversation.chat.commandview`：`/swarm` 命令结果视图；
- `conversation.input.model.options`：每会话「启用鲸群协作」开关。

Client 只通过 `ctx.remote.$mount()` 调 Host，不直接 import Harness Client 组件包。

## 3. 持久化与投影

### 3.1 消息板记录

| 项 | 当前契约 |
| --- | --- |
| Session record | `plugin:dsh-agy-swarm/change`（legacy 协议键，不是 npm 包名） |
| projection key | `agySwarm` |
| state / wire version | `stateVersion: 1`；delta `version: 1` |
| 归属 | delta 同时带 `rootId` 与 `boardId`；只折叠到匹配的主会话和当前 board |
| Client view | `state.board`，即 board 或 `null` |
| fork | `inherited` 之前的记录被跳过，普通 fork 不接管原队伍 |

一条 delta 可携带 `open`、`title`、`add`、`update`、`posts`、`phase`。帖号不依赖调用方传入：投影按当前 `posts.length` 顺序编号。`change()` 在同一 JavaScript turn 内完成读取、校验和 append，await 只发生在提交之后。

board 阶段为 `active / complete / stopped`；成员角色为 `coordinator / worker / verifier / monitor`，运行状态为 `waiting / working / paused / killed`。worker 的 `report` 是当前交付帖号，`verdict` 为 `pending / changes / pass`。

无法解析的本插件记录只会停止对应的活动 board 并追加 notice，不应让整个 Host Session 无法读取，也不能伪造 `pass`。

### 3.2 每消息自动协作开关

| 项 | 当前契约 |
| --- | --- |
| Session record | `plugin:dsh-agy-swarm/mode`（legacy 协议键，不是 npm 包名） |
| projection key | `agySwarmMode` |
| view | `{ enabled: boolean }` |
| 默认值 | 新会话和普通 fork 均为 `false` |
| 保存 | 值变化才 append；Remote `setMode` 随后 `sessions.flush()` |

0.8.0 改分发名时必须保留上述两个 legacy Session record 键；否则已有主会话无法重放旧 board 或自动协作开关。它们与 npm 包名无关，不能做机械全局替换。

### 3.3 工作树记录

Host 另观察 `plugin:worktree/created`。只有标记为 `isolated` 的当前成员会把实际 checkout（路径、分支、基准提交和仓库根）写回 board。worker 在 checkout 被记录前不能提交 report。

### 3.4 显示名（displayName）数据链

成员身份有两个字段，职责严格分开：

- `name`：ASCII 别名，`[a-z][a-z0-9-]{0,31}`，承担 `@提及`、唤醒、验收匹配与 `recipients()` 精确匹配，是稳定的协议身份；界面中的 `@别名` 也来自它。
- `displayName`：可选、可中文、24 字上限（`sanitizeDisplayName()` 去掉控制字符并折叠空白），只影响界面文字，**永不用于展示以外的逻辑**。

数据链（0.7.1 修复后）：

```text
设置页/角色模板 ──> config.rules[].workers[].displayName
                        │  resolveAutoAssignment() 原样带出
                        ▼
              plan() 写入 member.displayName
                        │  projection.memberSchema 必须声明该字段
                        ▼
          apply() 存进 board.members ──> wire.viewSchema 下发到 Client
                        │
                        ▼
   Client：memberLabel(member, liveNames) = 快照 → 实时 config → 空
           memberIdentity() = "@alias · 显示名"，memberTitle() = 显示名 或 @alias
```

三个必须同时成立的环节，缺一会让显示名「静默消失」：

1. `src/config.js` 的 `resolveAutoAssignment()` 必须把 `displayName` 传进 `plan()`（规则建队路径）；
2. `src/board.js` 的 `memberSchema` 必须声明 `displayName`——zod 会剥掉未声明的键，`apply()` 与 `wire` 两处都会丢字段（0.7.0 的真实缺陷就在这里）；
3. Client 端统一走 `memberLabel()`，不要在各视图里自己读 `member.displayName`。

老舰队兜底：会话页挂载时用 Remote `config` 端点读一次实时配置，摊平成 `alias → displayName`；所以给「建队时还没有显示名」的成员补名字不需要重开舰队。设置页的「补齐显示名」按角色标签只补空值。

## 4. 开班与自动分派

### 4.1 统一入口

手动 `/swarm <任务>`、Web `start` 和每消息自动协作最终都进入：

```text
SwarmRuntime.startConfigured
  → resolveAutoAssignment(config, objective)
  → 校验所有不同的显式 provider/model/reasoningEffort
  → openBoard（ coordinator + monitor ）
  → 有命中：plan() 一次性写入全部 worker / verifier 与公开 brief
  → publish() / deliver()
  → 给协调者注入插件 notice 引导副本
```

无规则命中或 `autoAssign:false` 时走 followup：先建立 coordinator + monitor，再由协调者调用 `swarm_assign`。因此“已启动”不等于“已自动创建 worker”，应查看成员目录确认。

匹配规则按显示顺序筛选 `enabled` 项；`any` 要求任一词、`all` 要求全部词被目标文本包含。多条命中规则的 worker 取并集；`taskTypes` 和 `role` 只用于设置页选择恢复，不参与 Host 匹配。配置中的 worker 别名全局唯一，避免并集冲突。

显式路由在创建 board 前校验授权、catalog 和 call config；校验或取消失败不得留下活动 board。未写 provider/model 的 worker 继承协调者当前路由，verifier 默认也继承协调者路由，而不是继承某个 worker。

### 4.2 每消息自动触发链

`index.js` 观察 `session/event` 中的 `user/message`，交给 `SwarmAutoStart.maybeStart()`。必须同时满足：

1. 事件来自直接人类输入：`data.source.kind === 'user'`；
2. 当前 Agent 是真实根会话，不是子会话；
3. `agySwarmMode.enabled` 为真；
4. 上一轮**还没在跑**：`boardIsLive(board)` 为假。判据有三类——存在非协调者的 `working` 成员、存在投递/激活在途请求，或最近 `max(LIVE_WINDOW_MS=2 分钟, quietMs)` 内有帖子。0.7.2 及之前只判 `phase === 'active'`，于是「协调者忘了 swarm_finish / 会话被压缩 / 用户直接关掉」的一轮会把后续每条消息都挡掉，表现为「鲸群模式开着却再也不建队」；
5. 文本非空、不以 `/swarm` 开头且不超过 50,000 字符；纯附件消息没有文本目标，不触发。自动路径向 `startConfigured` 传空附件列表，需要附件随目标显式交接时使用 `/swarm <任务>`；
6. 同一根会话没有另一个在途 start。

停摆的一轮不会先被「关闭」再建队，而是直接被新一轮的 `open` 记录取代（投影里仍是单 board）；`SwarmRuntime.open()` 使用同一条判据，所以手动 `/swarm` 也不会被停摆的一轮卡死。

**注入方式（delivery）**：`startConfigured()` / `start()` 都带 `delivery` 参数，区分两条路径：

- `prompt`（自动轮次，`auto.js` 传）：**绝不** `root.followup()` user 消息。用户消息本身就是目标；需要补的上下文（「本轮由规则 X 建队」或「无规则命中、只有协调者和监控者，请用 swarm_assign 派工」）写进 `SwarmRuntime.roundNotes`，由 `systemPrompt.section('agy-swarm:role')` 的协调者分支随提示装配，不进会话记录。
- `followup`（`/swarm <任务>` 命令路径）：命令文本不会进入模型上下文，必须显式交接一条 `Swarm objective: …` 的 notice 消息。

历史：0.7.2 及之前自动路径也走 followup，于是「插件自己发了一段话排在用户消息后面」被真机复现三次；0.7.3 只堵了命中规则的分支，0.7.5 才把回退分支一起堵住。改动这里必须同时跑 `test/mode.test.js` 与 `test/runtime.test.js` 的三条契约用例。

自动开班失败只写 Host warning，不打断原会话。关闭开关只阻止后续自动开班，不停止已开始的 board。

## 5. 投递、恢复与验收

### 5.1 公开消息到子会话

成员待收消息满足 `post.no > member.cursor` 且 `post.to` 包含成员名；`goal` 不直接投递。未启动 verifier 只有 brief 时不启动，第一次 report 或显式提及时才启动。

每个 `boardId/memberId` 只有一个 in-flight drain：

1. 先 `sessions.flush(root.session)`，保证公开 outbox 落盘；
2. 协调者走 `root.steer()`；已启动子会话走 `subagents.sendMessage()`；
3. 新子会话走 `subagents.startActivation({ provider: 'spawn', childId: member.id, ... })`；
4. 请求被接受后才提交 `started` 和 `cursor`。

Host 返回容量或关闭中的错误时，公开任务保留在 outbox，等下一次子会话结束释放容量后重试。进程在“对端接受”和“cursor 提交”之间退出时允许同帖号重投；消费者必须按帖号与交付版本去重，不能把恢复语义当作严格 exactly-once。

模型或生命周期错误把成员置为 `paused`。新的定向 post/report/review 会让暂停收件人回到 `waiting`；换模只接受 waiting/paused 且当前无 in-flight 请求的 worker/verifier。

### 5.2 交付状态机

```text
worker swarm_report({ brief: <已收简报帖号>, evidence })
  → Host 校验简报版本、成员身份和收件游标
  → report=<新帖号>, verdict=pending
  → 只有该 worker 的 assigned verifier 可 swarm_review

verifier verdict=changes
  → 唤醒原 worker，修改后生成新 report 帖号

verifier verdict=pass
  → 通知 coordinator

coordinator revise / 用户 /swarm revise
  → report=0, verdict=pending，旧通过立即失效

coordinator swarm_finish
  → 仅当所有未移除 worker 都有当前 pass，phase=complete
```

旧帖号、非当前 pending report、非指定 verifier 都不能签收。移除 verifier 时创建新身份并转移其 worker；待审 report 会重新发给接替者。

## 6. 命令、工具与 Remote 契约

### 6.1 七个 Agent 工具

| 工具 | 可用角色 | 参数与作用 |
| --- | --- | --- |
| `swarm_assign` | coordinator | `workers` 必填，`title` / `verifier_route` 可选；每个 worker 至少需要 `name` 与 `brief`，可另带 `displayName/group/cwd/isolated/route`。一次性发布一批分工，每最多四名 worker 自动配一名 verifier。 |
| `swarm_board` | coordinator / worker / verifier | 可选 `after`（非负整数帖号）与 `member`（不带 @），按游标和成员读取公开 roster、验收状态与帖子。 |
| `swarm_post` | 同上 | `text` 必填；可选 `to` 显式指定唤醒对象，空数组只发布不唤醒。 |
| `swarm_report` | worker | `evidence` 必填；新简报及每次修订后必须传 `brief=<已收到的简报帖号>`。只有旧版留下、已收件且从未修订的唯一首次简报允许省略，以兼容升级中的旧调用。 |
| `swarm_review` | verifier | `worker`, `report`, `verdict`, `evidence` 均必填；只能由指定 verifier 对当前 pending 报告记录 `changes` 或 `pass`。 |
| `swarm_manage` | coordinator | `action`, `member` 必填；`revise` 需要完整 `brief`，`model` 需要 `route`，也可 `remove`。换模仅接受等待/暂停且当前无在途请求的 worker/verifier。 |
| `swarm_finish` | coordinator | `summary` 必填；全部未移除 worker 都有与当前简报、报告和指定 verifier 相符的有效 pass 后才收尾。 |

`/swarm` 另提供用户命令：`board [编号] [@成员]`、`status`、`post`、`tell`、`revise`、`model`、`remove`、`stop`、`help`。`tell` 走 DSH 子会话用户消息，不把正文复制到公开板。命令控制词开头有歧义时，用 `/swarm start <完整任务>` 强制按任务处理。

### 6.2 十三个 Remote 端点

下表列出全部许可字段，额外字段一律拒绝。除标为“可选”的参数外，其余字段都是当前 Host 的必填项；尤其不能用旧版只带 `sessionId` 的写请求操作现有 board。

| 端点 | 参数 | 用途 |
| --- | --- | --- |
| `config` | 无 | 读取规范化配置副本。 |
| `saveConfig` | `config`；可选 `baseline` | 在 configEditor 锁内按显式修改字段合并；带 baseline 时，同字段并发冲突会拒绝。 |
| `options` | 无 | 任务/角色/模板与真实 Provider 目录；Provider 失败可降级。 |
| `models` | `provider` | 读取指定 Provider 的真实模型目录。 |
| `modelInfo` | `provider`, `model` | 读取推理强度及默认值。 |
| `start` | `sessionId`, `objective` | 从 Web 开启一轮，目标最长 50,000 字符。 |
| `post` | `sessionId`, `boardId`, `text`；可选 `clientRequestId` | 用户公开发帖，正文最长 50,000 字符；请求 ID 必须是 UUID，用于同服务实例、同轮次内重试去重。 |
| `tell` | `sessionId`, `boardId`, `memberId`, `name`, `text`；可选 `clientRequestId`, `visibility` | 给已启动且未移除的 worker/verifier 发私信。worker/verifier 的 visibility 默认为 `private`；协调者必须显式传 `board`，正文成为公开定向帖。 |
| `revise` | `sessionId`, `boardId`, `memberId`, `name`, `brief`；可选 `expectedBriefNo` | 替换 worker 简报（最长 10,000 字符）并作废旧验收；带预期简报帖号时可拒绝并发覆盖。 |
| `removeMember` | `sessionId`, `boardId`, `memberId`, `name` | 移除成员；不能命名为 `remove`，以免撞 Cordis 生命周期方法。 |
| `stop` | `sessionId`, `boardId` | 停止确认时看到的那一轮并中断相关执行；旧 boardId 会被拒绝。 |
| `setMode` | `sessionId`, `enabled` | 保存并 flush 每消息自动协作开关。 |
| `recoverMember` | `sessionId`, `boardId`, `memberId`, `name`, `expected` | 对等待且有积压或已暂停的 worker/verifier 恢复投递。返回 `boardId`、`memberId`、`through`、`cursor`、`status` 和可选 `fault`。 |

`root(sessionId)` 要求 ID 对应内存中的真实根 Agent，且 `session.header.id` 与 `subagents.rootOf()` 都匹配。`start` 和 `setMode` 只要求真实根会话；操作现有队伍的端点还要求活动 board 中的 coordinator 身份。`post/tell` 的短期请求缓存不保存私信正文，但只覆盖当前服务实例内的有限重试，不构成跨进程恰好一次保证；公开回执只确认登板，私信回执只确认 Host 已接纳。

### 6.3 恢复投递的边界

`expected` 由收件游标 `cursor`、简报号 `briefNo`、报告号 `reportNo`、验收结论 `verdict` 和最后待收帖号 `through` 组成。旧板可缺少简报号，未记录的编号按 0 比较。宿主按当前投影重建并比较这些字段。成员变更、板过期、工作中、被禁用或正在切换模型时拒绝该操作。

有积压时复用原始公开帖。暂停且没有积压时，宿主追加一条仅点名该成员的公开提醒。两条路径都只调度这个成员。v1 成员新增可选 `deliveryHold` 表示名额不足（`capacity`）或等待先前会话释放（`closing`），成功后清空。收件游标覆盖 `through` 才返回 `accepted`，否则返回 `queued` 或 `paused`。页面以后续投影修正较早回执。此机制不承诺跨进程恰好投递一次。

同一份不可变板使用 `indexHistory` 建立帖号和参与人索引。签收依据签署时的授权及身份，替补验收员只接手待办。切换历史帧时先截取前缀，再还原当时的简报、退员和验收状态。网页仍接收整份投影，定位旧帖时只渲染目标附近的一段历史。

## 7. Client 状态与图形不变量

### 7.1 设置草稿

设置页用模块级 `settingsDraftStore` 在栏目切换/设置 Shell 重开时恢复脏草稿。保存以请求时快照为准；响应只更新 baseline，不覆盖保存期间的新编辑。切换 zh/en 只本地化目录，不重载草稿。该存储不是跨浏览器进程重启的草稿持久化，真正配置只有 `saveConfig` 成功后才写入 profile。

### 7.2 会话隔离与滚动

board 投影按主会话隔离。讨论板草稿以 `board.id` 为 scope，启动目标草稿以 `sessionId` 为 scope，切换会话或新一轮不会串稿。会话面板依赖 Host `.scrollBody` 或 document 滚动，页签吸顶、讨论板发帖区吸底；不要再给 `.agy-session-scroll` 自建 `overflow:auto + overscroll-behavior:contain`。

### 7.3 会话页版式不变量（0.7.1）

| 不变量 | 规则 | 核对方式 |
| --- | --- | --- |
| 发帖框与消息卡同宽 | 发帖框（`.agy-composer-wrap`）必须渲染在讨论板 `.agy-discussion-panel` 内部，宽度由同一套内边距决定；不要再挂到 `.agy-session-stage` 上按整块面板算宽度。讨论板尾部不留空白，否则吸底元素滚到底时会「落地」并露出空隙。 | `node tools/preview/render.mjs --page session --tab messages --metrics …`，比对 `spot.composer` 与 `spot.post` 的 `x/width`（420/600/768/1000/1200 均应为 0 误差）。 |
| 关系图不留空带 | 面板布局的行位置由 `ROW_TOP=24`、`ROW_GAP=292` 直接推出；协调者取首末行中点；监控者挂在协调者下方；画布高度由最底部节点 `+24` 反推。不要再把任务整体下移一条「监控带」。 | 纯函数测试断言 `min(y-ry) ∈ [16,40]`、`height - max(y+ry+labelHeight) ∈ [8,40]`。 |
| 进度共用事实读取器 | Host `finish/currentPass`、Web 的 `worklineFor` 与 `boardAt` 回放、PR 导出都读取 `src/facts.js` 的 `deliveryFacts/currentPass`；Client 内同一实现由 `sync-wire` 同步。新记录以 `post.fact` 关联简报、成员、报告与当时 verifier；旧记录只从固定简报/评审格式兼容读取。**「验收通过」的 review 帖 `to` 是协调者**（返工才发给执行者），所以不能只看收件人；证据正文里的其他成员名或判词文本不改变归属。缺失、乱序或冲突证据必须显示未核实。 | `test/board.test.js` 的结构化签收/逐帧 roster、`test/client.test.mjs` 的概览/图一致性，以及 `test/acceptance.test.mjs` 的同链导出。 |
| 名称紧贴头像 | 关系图节点的「脸块」高度 = `节点高/2 + 头像高/2`，头像贴底（圆心不变），名称再跟 8px；不要用整节点高度做脸块，否则头像下方会空出半个节点。讨论板头像列宽 36px，标签盒允许向外扩 7px 放 12px 的角色名。 | 浏览器断言 `titleTop - avatar.block.bottom ∈ [4, 24]`。 |
| 身份一律「@别名 · 显示名」 | 工作线首行、成员卡、团队卡使用 `memberIdentity()`；消息头保留 `@别名`（点击即筛选），显示名放头像下方（没有显示名时回退角色名：协调者/监控者/验收者/执行者）；关系图主标签用 `memberTitle()`。 | 结构断言 + 截图人工核对。 |

### 7.4 一圈一人、圆内 3px

当前协作图的协调者、monitor 和每个 worker 都是独立圆形节点，`members` 只含本人；verifier 仅显示为「验收 @名字」文字。monitor 的 title 固定为空，不渲染空任务标题行。

`hex*` / `honeycomb` 只是历史命名，当前几何必须是圆：`rx === ry`，节点使用 `<circle>`。头像位置满足：

```text
hypot(avatarCenter) + avatarRadius <= nodeRadius - 3px
```

布局逐步缩小头像，宁可少画也不越界。协作图连线按工作线组织，提及图只聚合当前回放游标内真实 `from → to`；切回实时才跟随新增帖子。

### 7.4 概览头部

`board.title` 是 `objective` 首行前 90 字（开板时写入，`swarm_assign` 可覆盖）。概览顶部的「目标」正文必须用 `objectiveTailOf(title, objective)` 渲染：相等时返回空（不重复印），标题是截断时只返回 `…尾巴`，标题被自定义时返回完整目标。

### 7.5 人的异步指挥通道

讨论板是**人**与鲸群之间的异步接口，不是只读回放：

- 「公开发言」以 `user` 身份写进 board；正文里的 `@lead` 解析成协调者，`@all` / `@成员` / `@组` 各自解析。投递走正常 `deliver()`：协调者收到一次 `steer`，worker/verifier 收到 `sendMessage`（异步唤醒，不需要人在 session 里打断当前回合）。
- 「定向消息」对 child 是私有的 `subagents.prompt`（不写板）；**对协调者则落成板上的定向帖**——协调者没有私有通道，它读的就是这块板。
- 发完给出投递回执（`composer.receipt.*`）：谁被唤醒、还是只写进了板子没人被 @。

### 7.6 监控者提醒

`SwarmRuntime.monitor()` 在 `quietMs` 后检查一次：有子会话在跑就跳过；**没有 worker（含全部 killed）的 board 直接跳过**——这类 board 没有「缺报告/缺评审」可言，提醒只会变成会话里的噪声（0.7.5 及之前在只有协调者的空洞 board 上反复触发，真机反馈过一次）。其余情况每个「实质变化」后最多一条：`posts` 里最后一条 monitor 提醒之后若没有新的 user 帖 / 定向帖 / notice，就不再发。提醒通过 `steer` 交给协调者，本身不会重新拉起已结束的子会话。

## 8. 配置上限与安全边界

Host 配置上限以 `src/config.js` 为准：50 条规则、每规则 32 个 worker、全部规则合计 128 个 worker；每规则最多 16 个 taskTypes 和 32 个关键词；简报 10,000 字符，序列化配置 262,144 UTF-8 字节，`quietMs` 为 0–3,600,000 毫秒整数。别名必须匹配 `[a-z][a-z0-9-]{0,31}`，保留角色、组名和 `verifier*` 不能占用。

这些数字是**持久化自动分派配置**的限制，不是 DSH Host 的并发承诺。实际同时运行的子会话数由 Host 容量决定，超出容量会排队。

所有 Remote 参数先经过 plain-object 与字段白名单检查；board 数据经 zod schema 折叠；工具注册和执行都检查调用者角色、活动 board、成员状态和真实子会话树。模型路由还经过 DSH 授权策略、Provider catalog 和 call config 校验。

## 9. 扩展点与改动清单

- **新增 Remote 端点**：同时修改 `src/remote.js`、`src/service.js`、`src/typert.js`、`lib/typert.host.js`、`lib/client.js` 的 ENDPOINTS，并跑 contract/client/remote 测试。`removeMember` 的命名约束不能忘。
- **新增配置字段**：同时覆盖 `index.js` 的 Cordis schema、`src/config.js` 规范化、Client normalize/clean/validate 和必要的 UI；验证 Host 与 Client 限制一致。
- **修改 board 协议**：先设计旧 Session 重放和 fork 行为，再调整 schema/stateVersion、delta 与投影；不能只改 TypeScript 式数据结构而忽略已有记录。
- **新增角色/模板**：修改 `src/options.js`，确认中英文 label/brief、唯一别名和自动建队结果；不要改变 verifier 的独立分配语义。
- **修改头像**：只改 `lib/avatar.js` / 素材后运行 `node tools/sync-avatar.mjs --write`，再用无 `--write` 命令做门禁；保持 CRLF/LF 和逐字节素材断言。
- **修改 Client**：保留 `window.__ModuleLoader__.load(...)` 外壳和纯函数标记区；离线预览与真实 Edge 用例依赖这些桩。

### 新同学最容易改错的三处

1. **把引导副本当用户命令重新注入。** `GUIDANCE_SOURCE` 必须保持 `{ kind: 'agy-swarm', form: 'notice' }`，不能改成 `user` 或 `command`，文本也不能以 `/swarm` / `/鲸群` 开头，否则会重入命令并显示成用户自己发送。
2. **只改协议镜像的一侧。** Remote 端点、typert descriptor、头像实现、Host/Client 配置校验都存在有意的镜像；漏改一侧会在加载或运行时才发现漂移。
3. **把历史 `hex` 名称当成改回多边形的许可。** 当前是一圈一人的圆形节点、3px 圆内留白和 Host 滚动；改几何、空标题行或滚动容器时，必须同时跑纯函数、真实 Edge 和全屏/紧凑边界用例。

## 10. 验证层级

| 层级 | 命令 | 能证明什么 | 不能替代什么 |
| --- | --- | --- | --- |
| 语法 | `npm run check` | Host/Client 入口可解析 | 不执行行为 |
| 主套件 | `npm test` | 协议、配置、运行内存模型、Client 纯函数和静态预览契约 | 默认跳过启用开关控制的真实 Edge 场景，计数以本次运行结果为准 |
| 真实 Edge | `SWARM_PREVIEW_BROWSER_TEST=1 npm test`；也可按 `TESTING.md` 单跑浏览器文件 | 真实渲染、滚动、回放、全屏、圆形节点、设置失败态与右栏布局 | fake Remote 不证明真实 Host、Provider 或持久化 |
| 异机验收 | 按 `TESTING.md` | 真实 DSH RC/Alpha、模型、profile、重开恢复和 GUI 操作 | 必须由实际目标环境执行并记录版本与结果 |

发布包以 `package.json files[]` 为准：除运行时和头像外，当前还包含 `README.md`、`TESTING.md`、`CHANGELOG.md`、`docs/images/` 与 `docs/功能TODO.md`。`test/`、`tools/` 和其余开发文档不随 tgz 提供，须从源码检出运行；用 `npm pack --dry-run --ignore-scripts --json` 复核当次实际内容。发布 SOP 和当前未完成项见 [HANDOFF.zh.md](HANDOFF.zh.md)。
