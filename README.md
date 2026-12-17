# @tigaly/dsh-whale-pod（鲸群 / Whale Pod）

给 DeepSeek Harness 插件式多 Agent 协作：当前会话当协调者，按规则拉子 Agent 并行干活，公共消息板沟通，独立验证者验收，全部通过才收尾。

> 📺 **演示视频**：[鲸群 · 欢乐小剧场](https://www.bilibili.com/video/BV1qkCRz5E4Z)（B 站，完整走一遍组队、发帖、独立验收到收尾）

![概览页](docs/images/session-overview.png)

> 截图为真实客户端组件的离线预览（演示数据），不是示意图。

## 安装

从 npm 安装（推荐，永远拿最新正式版）：

```sh
dsh plugin --profile <profile> add @tigaly/dsh-whale-pod@latest
dsh --profile <profile> --dump-config   # 应只有一条：id: agy-swarm / name: @tigaly/dsh-whale-pod
```

> 宿主还在 0.2.x？`@latest` 会被版本门禁直接拒绝（0.9.0 起只声明 `^0.3.0-rc.1`，插件不加载）。改用兼容线 `@legacy`（0.8.15）：`dsh plugin --profile <profile> add @tigaly/dsh-whale-pod@legacy`。对照见[版本与宿主对照](#版本与宿主对照)。

装完**重启 DSH**（插件在进程启动时加载，刷新页面不够）。卸载使用 `dsh plugin --profile <profile> remove @tigaly/dsh-whale-pod`。

也可以装本地 tgz：在源码检出里 `npm pack --ignore-scripts`，再执行 `dsh plugin --profile <profile> add ./tigaly-dsh-whale-pod-<版本>.tgz`。

> 本机默认 registry 若是华为镜像（只读、通常滞后一两个版本），可显式走官方源：
> `dsh plugin --profile <profile> add @tigaly/dsh-whale-pod@latest --registry=https://registry.npmjs.org`

恢复投递等工作需要宿主插件与 Web 资产**同时**更新；真机验收与回退检查见 [异机验收](TESTING.md)。

> 别装错：npm 上的 `dsh-agy-swarm`（0.4.0）和 `dsh-whalepod`（0.6.1）都是无关项目。本插件唯一正确的包名是 `@tigaly/dsh-whale-pod`。

从 0.7.13 及更早升级：Loader `id: agy-swarm`、Session 记录键、投影键、`/swarm`、7 个 `swarm_*` 工具都没变，旧 board 与配置直接可用。若 profile 的 `cordis.patch.yml` 里有 `- id: agy-swarm` 覆盖行，它同级的顶层 `name` 要一起改成 `name: '@tigaly/dsh-whale-pod'`（单引号保留），否则该行会被跳过、配置悄悄回默认。

## 版本与宿主对照

插件按宿主大版本分两条线，互不覆盖：`latest` 只收 0.3.x，`legacy` 只收 0.2.x。装错不会被“静默降级”——`engines.dsh` 不匹配时插件直接不加载，`plugin_manager list_bundles` 里报 `error.code = incompatible-version`，该插件行没有任何 rows。

| 宿主 DSH 版本 | 插件版本 | 安装命令 | 声明的 `engines.dsh` |
| --- | --- | --- | --- |
| 0.3.x（自 `0.3.0-rc.1`） | 0.9.x | `@latest` | `^0.3.0-rc.1` |
| `0.3.0-alpha.1` | 无 | — | 先升级到 `0.3.0-rc.1`，再装 `@latest` |
| `0.2.2-rc.2` ~ `rc.5`、`0.2.3-alpha.4` | **0.8.15** | `@legacy` | `^0.2.2-rc.2 \|\| ^0.2.3-alpha.4` |
| `0.2.2-rc.1` 及更早 | 无 | — | 见下 |

`legacy` 线冻结在 0.8.15：只修 isolated worker 的工具名，运行时其余部分与 0.8.14 一致，不再跟进新功能。新功能只进 `latest`。源码在分支 `legacy/0.2`（自 `v0.8.14` 起），GitHub 上的 `v0.8.15` Release 不是 Latest。

### 为什么 `0.2.2-rc.1` 没有可装版本

不是门禁写保守了，是插件在它上面真的起不来。worker 启动路径要调 `ctx.subagents.rootOf()` 与 `ctx.subagents.resolveName()`，这两个方法在 `@deepseek-ai/dsh-subagent@0.2.2-rc.1` 里不存在，`0.2.2-rc.2` 才出现。逐个下发比对过同一批包：`dsh-session-projection` 的 `sessionProjections` 在 rc.1 已经有了，`dsh-tools` 的 `defineTool`、`dsh-session` 的 `appendPluginRecord` 也没有变，所以拦路的只有 subagent 这一处。因此下界定在 `0.2.2-rc.2`。

### 0.8.15 修了什么

`isolated: true` 的 worker 之前固定指向 `create_worktree`；该工具在 DSH `0.2.2-rc.4` 并入了 `enter_worktree`，于是 0.8.14 在它自己声明的 `0.2.2-rc.5` / `0.2.3-alpha.4` 上直接报“Enable DSH's worktree bundle”而不肯开工。0.8.15 改成按宿主实际存在的名字探测（`enter_worktree` 优先，退回 `create_worktree`），工具描述、成员初始提示、`beforeCheckout` 白名单与 guard 文案都跟着解析结果走。

## 两种开局

**手动**：在会话里发

```text
/swarm 让 @date-tests 为日期格式化补边界测试，@currency-tests 为货币格式化补舍入测试。
各自只改自己的测试文件，让验证者独立运行两组测试并报告结果。
```

**自动**：根会话「模型与推理等级」菜单里打开「启用鲸群协作」（就在「启用智能体团队协作」下面一行）。开关按会话保存，普通 fork 默认关闭；之后直接发消息即自动开班，手动 `/swarm` 仍可用，已有进行中的鲸群不会重复建队。

例如已配置规则包含关键词 `API` 时，直接发送 `修复 API 并补回归测试` 即可命中。关键词是大小写不敏感的字面量子串，`任一 / 全部` 决定单条规则怎样命中，多条命中规则的成员按顺序合并。**无规则命中或 `autoAssign: false` 时也会开班，但先只有协调者和监控者，由协调者模型调用 `swarm_assign` 派工**；看到消息板不等于已经自动创建 worker，应检查成员目录。

工作区侧边栏的会话行图标或「…」菜单里，可以直接在**右侧栏**打开鲸群概览/讨论板，不占主区。

## 四个页面

会话上方的「鲸群」页签、或右侧栏标签，都是同一套四页：

| 页面 | 看什么 |
| --- | --- |
| 概览 | 目标、下一步该谁动、本轮进度 n/m、工作线与团队卡；「交接与恢复」只按已有事件列出未接纳投递与未签收报告 |
| 讨论板 | 完整时间线，正序跟随最新；按成员/关键词筛选，点 `#编号` 跳回原帖；**点成员头像直接打开该子代理的对话**（协调者/监控者除外） |
| 成员 | 查看模型、当前简报、最近通信和等待原因，可恢复投递、改简报或移除成员 |
| 关系图 | 谁在等谁、谁验收谁；支持回放、步进、倍速与全屏 |

![讨论板](docs/images/session-messages.png)

![成员](docs/images/session-members.png)

![关系图](docs/images/session-graph.png)

页面状态按主会话隔离：切换会话或开新一轮，未发送的草稿不会串台。每个会话上次停在哪一页会记住，重新打开右栏回到那一页。

### 怎样判断任务是否送达

- **已登板**表示帖子已经公开。只有被点名的成员才有待收记录。普通公开发帖的回执不能证明成员已收件。
- **仍在排队**表示收件进度还没越过对应帖号。名额释放后会自动重试。需要人工干预时，展开指定成员，点击「恢复投递」，已有积压会沿用原帖。
- **已接纳**表示收件进度已覆盖该帖，后续仍需成员提交报告和验收员签收。如果成员已收完消息却因执行失败暂停，恢复时会额外写一条只点名该成员的公开提醒。
- **无法核实**表示当前简报、报告或签收之间缺少可靠关联。先看详情中的原帖和帖号，必要时按当前简报重交。

## 设置页

「账号菜单 → 设置 → 鲸群」。

![设置页](docs/images/settings.png)

- **三步建队**：选任务类型 → 选团队模板 → 继承协调者模型或指定 Provider 和模型，生成规则与成员。推理强度只能随显式路线单独指定。重复点同一组合只会定位已有团队，不会复制出两套。
- **规则与成员**：关键词「任一 / 全部」匹配，命中多条按顺序合并成员；成员可省略 provider/model 继承协调者路由，重名角色自动加 `-2` 后缀。
- **模型黑名单**：`blockedModels` 一行一条 `provider/model`，按第一个 `/` 分隔、大小写敏感精确匹配，最多 64 条；命中时拒绝保存该规则，也拒绝此后的唤醒与换模。
- **每轮人数上限**：`maxWorkersPerRound` 1–32，默认 8；超限整批拒绝，不会先建半支队伍。
- 保存前做字段级校验，错误可定位；保存失败保留输入，切换栏目再回来会恢复未保存草稿。

## 命令速查

| 命令 | 作用 |
| --- | --- |
| `/swarm board` | 看当前消息板；Web 里可切成员与关系图 |
| `/swarm status` | 角色、模型、状态与验收结论 |
| `/swarm post @x 内容` | 公开发言并唤醒被 `@` 的成员 |
| `/swarm tell @x 内容` | 私信直达已启动的子会话，不上板 |
| `/swarm revise @x 新简报` | 整份替换任务，作废旧交付与验收 |
| `/swarm model @x <provider> <model>` | 给等待/暂停成员换模，会话不变；模型须已在 DSH 设置「允许 Agent 为子智能体选择模型」中勾选 |
| `/swarm remove @x` | 移除成员；它验收的执行者会自动安排接替 |
| `/swarm stop` | 停本轮调度，消息板保留回看 |
| `/swarm help` | 全部用法；任务名撞控制词时用 `/swarm start <任务>` |

每批最多四名执行者共用一名验证者，五名会拆成三+二两组；验证者直到第一次收到交付才启动。

## 已知边界

- 正在 `running` 的回合不会被追溯打断：不投递、不推进游标、不发新帖，下一次投递/激活时才按黑名单拦。
- 宿主原生 `model/selection` 的**写入不拦**（只记偏好）；插件在各唤醒/换模落点做准入，别把界面上已显示的模型当成已获准入。
- 自动入口只处理根会话的直接用户文本，目标最长 50,000 字符；纯附件消息不触发，自动路径也不把附件列表交给开班。需要显式随附件交接任务时使用 `/swarm <任务>`。
- 有非协调者正在工作、投递/激活在途，或最近 `max(2 分钟, quietMs)` 内有帖子时，普通消息不会重复开班；停摆的旧 active board 可被新一轮替换。
- 自动建队失败（如模型不在该 Provider 目录）只写宿主日志，不打断当前对话。
- 声明支持 DSH `^0.3.0-rc.1`（0.3.x 全系列，含 0.3.0 预发布）。0.9.0 起不再由本线支持 0.2.x：`engines.dsh` 会明确拒绝，0.2.x 用户请装 `@legacy`（0.8.15），见[版本与宿主对照](#版本与宿主对照)。本版的真实 Host、Web、Provider 和模型结果必须按 [异机验收](TESTING.md) 记录；源码测试结果不代表真机验收。

## 文档

- [交接与发布 SOP](https://github.com/tigaly/dsh-agy-swarm/blob/master/docs/HANDOFF.zh.md)：发布位、安装/回滚、迁移与已知坑
- [架构设计](https://github.com/tigaly/dsh-agy-swarm/blob/master/docs/ARCHITECTURE.zh.md)：Host/Client 分层、投影与 Remote 契约
- [异机验收](TESTING.md) · [组队预演](https://github.com/tigaly/dsh-agy-swarm/blob/master/docs/simulate.md) · [PR 验收单导出](https://github.com/tigaly/dsh-agy-swarm/blob/master/docs/ACCEPTANCE.zh.md)
- [推荐功能 TODO](docs/功能TODO.md)
- [变更记录](CHANGELOG.md)：0.7.x 起逐版本记录；更早版本的细节在 git 历史里

## 致谢

**外部贡献**

- [`@starrimly`](https://github.com/starrimly)（[PR #1](https://github.com/tigaly/dsh-agy-swarm/pull/1)）——对话流中的「运行中子智能体」状态行：常驻显示正在跑的子代理数量、展开后列出成员并可直接跳转到对应会话，优先挂载到 `[data-chat-flow]` 末尾、缺该节点时回退到输入框 dock。自带 392 行用例覆盖排序/闪烁、隐藏规则、展开与 Escape、portal 清理与 CSS 关键帧。自 0.9.32 起内置。

角色头像来自 [chen-006/meow-ai-arena](https://github.com/chen-006/meow-ai-arena) 的立绘（压缩为 256px WebP 内联，共 12 张；其中 MiniMax 取自上游 MIT 的 `art/` 新形象集，无运行时请求）。按上游 NOTICE，这些往期形象不在该仓库 MIT 范围内，这里仅用于插件界面展示；出处与限制随包见 [`assets/avatars/NOTICE.md`](assets/avatars/NOTICE.md)。
