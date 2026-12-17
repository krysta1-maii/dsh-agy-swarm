# 异机验收

在一套可对话的 DSH `0.3.x` 环境中验收（`engines.dsh` 为 `^0.3.0-rc.1`；0.2.x 会被拒绝）。下面列的是预期结果。请在实际运行后记录 DSH 版本、Node 版本、模型 ID、相关帖号和观察到的结果。

## 当前正式版的异机放行条件

当前正式版见 [`CHANGELOG.md`](./CHANGELOG.md) 顶部条目（安装用 `@tigaly/dsh-whale-pod@latest`，或本地 tgz）——**这里不写死版本号**：`0.9.0` 那句一路留到 0.9.32，被外部评审当事实核对时才暴露。每次发布都需重新验收。请为每个通道选择满足对应宿主 `engines.node` 的 Node 版本，记录 tgz 的 SHA-256，保留一份带有非默认规则、黑名单和旧会话的独立 profile。请同时更新宿主插件和 Web 资产。历史版本的实机结论只供对照。

### 本轮重点

| 操作 | 应观察到的结果 | 建议留存的证据 |
| --- | --- | --- |
| 填满并发名额，连续两次点击一个等待成员的恢复按钮，再释放名额 | 先显示排队，原帖和游标保持不变。释放后只接纳原任务，更新进度并隐藏重试。其他成员没有因按钮被额外点名 | 目标成员 ID、原帖号、前后游标、实际启动或收件次数 |
| 让已收完消息的成员执行失败，再恢复。用另一个停留在旧简报的面板重试 | 仅写一个定向公开提醒。过期操作明确失败，不能修改新简报，也不能唤醒同名替补 | 两次操作前后的板和子会话记录 |
| 切换等待成员的模型，同时公开点名。再试一次并在握手期间退员或重开根会话 | 该成员的公开投递等待换模结论，其他成员可继续工作。退员后无旧结果复活，重开后不会等待旧投递 | 目标路由、实际使用路由、事件顺序和成员状态 |
| 目录不可用时创建继承团队并保存重开，再只选 Provider，最后改成禁用路线 | 继承可以保存，半条路线和命中黑名单的显式路线均被拒绝。使用协调者的实际路由开班 | 保存的规则、有效路由与配置错误提示 |
| 同一验收员待审两份，返工其中一份，签收另一份后更换验收员 | 两份代码报告各出现一次。返工回到执行者，已签报告继续署原签收人，新的报告交给新验收员 | 工作线、交接面板、公开验收帖、导出的 Markdown |
| 在侧栏 380/420 和主区 900/1100 像素点击「最新」与发送，跳到长板早期证据后注入新帖 | 两个按钮可分别命中，目标帖高亮且获焦，未读更新不移走目标，回到最新后重新跟随 | 当前焦点帖号、发送次数、滚动位置 |
| 用受控任务板查看 32 名执行者、8 名验收员、协调者与监控者 | 全屏画布能纵向读取全部 42 个节点，标签完整且节点不相交。可使用预制板验证布局，无需实际启动 40 个子会话 | 视口尺寸、末行节点、退出全屏后的状态 |

### 原有能力回归

1. **载入和迁移**　比较升级前后的有效配置、原板和其他 bundle 顺序。首次打开设置并调用 config/options。分别验证引号、换序键、重复 override、错误模块名与安装失败恢复。严格发布门禁传入对应宿主包内的入口，核对宿主版本、Node、两版 peer 及 Alpha 的 session-store。
2. **消息与轮次**　给成员写私信后移除该成员，点击发送时应保留草稿、公开板零新增。重新选择协调者的公开定向或另一名成员的私信，检查真实接纳和可见范围。两个面板分别输入草稿，切页、连续按两次快捷键、延迟回执、超时重试；同一操作仍只有一条，下一份草稿保留。让 A 轮的停止确认框跨到 B，B 不得改变。
3. **实际模型与调度**　启用会话模式，记录首个模型请求中的协调工具和提示，子成员只应看到其角色可用的工具。在异步目录校验挂起期间关模式、重载服务、降低上限；相应取消或拒绝不得增加板或启动成员。容量被占时等待超过静默窗口，释放槽位后只接纳一次。显式路由分别测父路由被排除、继承路由及改 effort。
4. **验收链**　启动两名 worker、一名 verifier，让其中一名 worker 运行中改简报。新 `swarm_report` 用参数 `brief` 指向该 worker 已收到的简报帖号，旧成果不能通过新版任务验收。按新简报重交并签收。在返工证据中引用字面量 `[pass]` 和其他成员名字。比较实时板、早期历史帧和导出单，三处都应保留真实返工关系。再移除验收员，合法历史签收仍在；从副本中移走所评报告，导出不能显示最终通过。
5. **老数据与回退**　开启旧活动板并读旧记录，能核实的历史结论继续显示。旧记录缺少关联时保留原文和缺口，可对最新简报重新报告。新增字段沿用 v1 事件外壳；老读端会忽略新事实，也不执行新验收校验。在隔离副本完成降级与再次升级，正式回退前先停掉活动写入并保留原 profile/Session 备份。
6. **记录结果**　列出每个通道实际运行的宿主、Node、包哈希、模型、关键板/帖号和跳过项。先在干净源码检出执行 `npm ci --ignore-scripts`、`npm run check`、`npm test`；再用该平台的浏览器开关和真实宿主走上述场景。

## 加载与入口

可直接使用已有测试 Web profile，也可在测试机上用一个全新的 profile 名称创建隔离的 Web 配置。`--from-default-profile` 会替换同名配置，因此以下示例使用一个此前未用过的名称。[DSH CLI 行为参考](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.1/apps/cli/reference/README.md)

```sh
dsh --profile swarm-acceptance --from-default-profile web --dump-config
dsh plugin --profile swarm-acceptance add @tigaly/dsh-whale-pod@latest
# 或本地 tgz：add ./tigaly-dsh-whale-pod-<版本>.tgz
dsh --profile swarm-acceptance --dump-config
dsh --profile swarm-acceptance
```

确认配置中只有一个鲸群插件条目，且为 `id: agy-swarm` / `name: @tigaly/dsh-whale-pod`；完整 `dump-config` 输出不得含 `name mismatch` / `skipping`。若从旧版升级，还必须比对有效 `quietMs`、`autoAssign`、`rules`、`blockedModels` / `maxWorkersPerRound` 等值与升级前一致，不能只凭 id/name 判定 override 已生效。Web 命令选择器能找到 `/swarm`。在普通新会话中输入 `/swarm help` 应显示帮助，`/swarm status` 应提示当前没有 Whale Pod。保持「启用鲸群协作」为默认关闭时，发送普通问题应保持正常对话。配置显示插件只证明 bundle 被组合，仍需验证下面的实际工作流。

## 配置页和会话页

1. 打开「账号菜单 → 设置 → 鲸群」，确认这是设置父导航下的独立 entry，「内置插件」中不再有 Whale Pod 标签。页面首屏显示「鲸群自动组队」及「选择任务 → 选择团队 → 选择模型」。
2. 多选「前端、测试验收」，选择「质量交付」，从真实 Provider/模型目录选择路由及推理强度，点击「生成并添加团队」。确认自动生成规则名、内置关键词、成员角色、唯一别名和职责，不需要手填关键词或简报。连续点击或双击主按钮，应变为「查看团队」并定位同一规则，不得重复 append。切换 Provider 时模型重置，切换模型时推理强度读取该模型的真实 efforts，并可选择「模型默认」。
3. 用角色下拉菜单添加一个重复角色，确认别名使用确定性的 `-2`/`-3` 后缀；为成员填写自定义别名和职责后切换角色，确认两项保留，点击「重置为角色默认」才恢复模板值。移除一个成员，修改团队默认模型并「应用到全部成员」。再给单个成员设置不同路由，确认团队批量路由显示「多个值」且不自动统一，只有重新选择并明确应用才覆盖全组。展开高级设置，修改规则名、匹配方式、额外自定义关键词、别名、职责、group、cwd，保存后离开再返回，确认显式 `taskTypes`、`role` 和自定义字段均持久化。
4. 检查空态、未保存提示、重置、重复添加幂等、保存校验和加载态。修改配置后切换到其他设置栏目再返回，以及关闭整个设置 Shell 再打开，确认恢复最新脏草稿并显示「已恢复未保存修改」；模拟 Host 配置在离开期间变化，返回的 config/options 响应也不得覆盖草稿或 baseline。重置或完整成功保存后再次离开/返回，不应恢复旧草稿。模拟慢速保存并在请求期间继续修改，响应返回后后续修改仍在且仍标记未保存；保存中按钮应在无障碍树中暴露 `aria-busy=true`。脏草稿重置必须出现确认。用空规则名、非法别名、空简报或无效路由尝试保存，应看到可点击的本地化错误摘要，自动展开并聚焦对应字段，profile 不被写入。删除临时规则并恢复测试前配置。
5. 分别模拟 Provider 总目录、单 Provider 模型目录和 modelInfo 请求失败。Provider 总目录失败时仍应显示任务、模板、已有规则及高级字段，并提供局部重试；含已下线 Provider/模型或旧 reasoningEffort 的配置必须原样显示为不可用/未验证，保存其他无关修改不得删除旧值。目录恢复后重试应重新出现真实可选项，不显示假模型。
6. 在有未保存修改时切换 zh/en，确认所有新文案和 Host 下发的任务/角色/模板 label、description 同步切换，但草稿不被重载或覆盖。仅用键盘完成类型多选、模板选择、角色添加、模型选择、详情展开和保存，检查 `aria-invalid` / `aria-describedby`、错误焦点和焦点可见性。分别在 320px、375px 和 ≤680px 宽度检查任务/模板单列、长英文换行及无横向溢出。
7. 在一个新会话输入 `/swarm <专用关键词>`。对话里应显示命中规则并已自动建队；会话上方应出现「对话｜轨迹｜鲸群」，且「鲸群」显示该规则配置的 worker、独立验证者、目标、任务简报和初始通信。
8. 等 worker 交付后，在「讨论板」「成员」「关系图」之间切换，按成员和关键词筛选并打开原帖。用页面发送一条公开消息和一条定向消息，确认它们进入正确的会话/消息板；修改简报或移除成员前先确认影响。
9. 打开另一个主会话，确认看不到第一条会话的 board 和未发送草稿。重新打开原主会话，确认历史通信与验收状态恢复。

### 旧数据兼容

升级前保存一份只有 `keywords/workers`、没有 `taskTypes/role` 的 0.1.0 配置。升级后打开独立设置页，确认规则、关键词、别名、职责和路由完整；页面可按关键词/别名/已知职责推断选择状态。保存后仍按原 keywords/workers 匹配，不要求用户手工迁移。

针对 0.7.13 → 0.8.0 的分发名迁移，另准备一份**非默认** override，例如 `quietMs: 15000`、`autoAssign: false`、自定义规则、模型黑名单和人数上限。迁移后确认 `- id: agy-swarm` 同级的顶层 `name` 已在 YAML 中写成 `name: '@tigaly/dsh-whale-pod'`，且上述有效配置值全部保留。若 `dump-config` 虽显示正确 id/name，却出现 `name mismatch` / `skipping` 或回落为 `quietMs: 30000` 等默认值，本项明确失败。

## 真实模型闭环

### 普通消息自动组队

1. 在隔离 profile 配一条含唯一关键词 `whale-real-smoke` 的规则，安排两名职责不同的 worker，并使用真实可调用的 Provider/模型。新建根会话，在「模型与推理等级」中开启「启用鲸群协作」。
2. **不输入 `/swarm`**，直接发送 `whale-real-smoke：分别核对两个独立输入并给出结果`。记录首个协调者模型请求、实际创建的两个 worker 子会话及独立 verifier 的会话 ID、Provider/模型/推理强度和公开简报帖号。只有内存板或静态预览不算真实模型验收。
3. 确认同一目标只创建一轮，worker 的 `swarm_report` 使用参数 `brief` 引用各自实际收到的简报帖号；verifier 亲自核对产物后用当前报告号提交 `swarm_review`。全部当前报告通过后协调者才能 `swarm_finish`。保留报告、评审和收尾帖号作为证据。
4. 本轮仍在运行时再发一条普通消息，不得重复开班。另开根会话发送不含任何规则关键词的普通任务：可以先只有 coordinator + monitor，但首个协调者请求必须能看到 `swarm_board` / `swarm_assign` 并实际派工，不能把“空队已开班”写成“自动创建 worker 成功”。
5. 记录命中的规则名、实际包版本和首个模型请求证据。若自动启动失败，应只有 Host warning，原对话继续；不得把 warning、仅有 goal 帖或只有 roster 当成真实模型闭环通过。

### `/swarm` 手动命令对照

1. 在一个可回滚的测试工作区放入 `left.txt` 和 `right.txt`，两份文件的初值都是 `pending`。在 DSH 中打开这个目录，选定可调用工具的模型。
2. 输入下列任务。观察同一主会话下的两份公开分工、两条不同的子会话 ID、两名执行者及一名验证者。先后次序可不同，两个执行者应能同时工作。
3. 输入 `/swarm board`。记录两个执行者的 `report` 帖号。验证者应亲自读取两份文件并复核每份报告，`review` 帖要引用相应报告号。在两份报告都获 `pass` 后，主会话应给出总结。检查磁盘上的两份文件确实满足要求。
4. 在 Web 面板按成员筛选、关闭和开启跟随，再拖动关系图时间滑块。历史位置只统计截至该帖的提及。切回实时应能看到新增帖子。文本入口 `/swarm board 2 @left` 应仅列第 2 帖之后与 `@left` 相关的记录。

```text
/swarm 分成 @left 和 @right 两个执行者并行工作。@left 只把 left.txt 的内容改为 left-ok，@right 只把 right.txt 的内容改为 right-ok。完成后提交路径和读取结果。请独立验证者重新读取两个文件，并分别给出验收结论。
```

## 生命周期和异常路径

| 场景 | 操作 | 可核实的结果 |
| --- | --- | --- |
| 公开沟通与唤醒 | 要求两名成员加入同一组 `editors` 并等待用户信号。用 `/swarm post @editors 继续`，再用 `/swarm tell @left 只回复你看到的文件名`。 | 公开帖子仅有一个编号，全组均可查看。被提及者在原有会话中接收。定向用户消息只进入指定子会话及用户命令记录。 |
| 拒绝、返工与旧报告 | 要求验证者先检查一条尚未满足的验收条件，向作者发送 `changes`。修正后再次提交，用旧报告号尝试 `swarm_review`。 | 缺陷回到原作者。新版有新帖号；旧帖不能签收新版。只有分配的验证者可评审。 |
| 改变已验收的任务 | 让第二名执行者先等待，使整轮保持开放。对已验收的第一名执行 `/swarm revise @left 改为 left-v2 并重新读取`。 | 原通过结论失效，`swarm_finish` 在新报告通过前返回错误。 |
| 并发上限 | 将测试 profile 的宿主子代理并发上限设为 1，分配至少三名执行者。 | 任务在板上保持可见，活动子会话依次释放容量并启动余下成员。没有重复分配或遗漏的简报。 |
| 安静与模型故障 | 让整组在未结束的任务上停下且暂不发帖。随后在测试提供商中触发一次可恢复的配额或模型错误。 | 空闲约 30 秒有一次 `@monitor` 提醒。相同的空闲状态不会产生连续提醒。故障成员显示暂停，新的定向消息或换模后可以继续。 |
| 移除与停止 | 在成员尚活动时 `/swarm remove @left`，再向其发帖。用 `/swarm stop` 结束，随后在同一会话开始新一轮并重用 `left` 别名。 | 旧成员不能被本轮提及唤醒。停止后不再派发本轮新任务；新轮的同名成员使用新的 DSH 子会话 ID。 |
| 会话隔离与恢复 | 并行开两个主会话，使用同样的成员名但不同的任务。关闭并重新打开第一个持久化会话，再向已休眠成员发帖。也可从主会话创建普通 fork。 | 两个主会话的帖子互不可见。恢复原会话保留原帖号、简报、验收状态及子会话 ID；普通 fork 不接管原队伍。 |
| 冷启动游标 | 在测试环境模拟非正常退出并恢复，检查原帖号和成员 ID。 | 已登记的待投递项仍在板上。接受与游标提交之间发生中断时允许原帖重投，应核对帖号和实际文件改动。 |
| 选择模型 | 配置两个真实可用的模型。让休眠的验证者执行 `/swarm model @verifier <provider> <model>`。 | 在同一验证者会话的下一次请求中观察到新模型。未被允许的模型请求应有错误提示。 |
| 工作树 | 在 Git 仓库启用 DSH 工作树工具，要求一个成员使用 `isolated: true`。在验证前让协调者安排合入。 | 子会话先经 DSH 原生工具创建工作树；公开记录显示分支、路径和基准提交。验证者可据此检查独立副本和最终合入结果。 |

## 可单独运行的回归用例

从**源码仓库**运行以下命令；发布 tgz 只含发版闸门要用的 `tools/guard-shortcuts.mjs` 与 `tools/browser-check.mjs`，**不含 `test/` 和其余 `tools/` 脚本**（如 `api-push.mjs`），所以不能只解包发布包来跑源码回归。此组用例使用内存会话和受控的子代理接口，覆盖编号、过期复核、返工、重放、容量、提及、暂停和停滞监控。真实 DSH 对话和 Web 界面由上面的步骤覆盖。

R7 选择 **npm + `package-lock.json`（lockfileVersion 3）**，因为仓库既有脚本和验收命令都使用 npm，不再引入第二套包管理器。前置条件是 Node `>=24.9.0` 与可访问锁文件 registry 的网络；`npm ci` 会严格按锁文件安装 RC 开发依赖，不修改 manifest，也不需要复制任何已有 `node_modules`。

```sh
npm ci --ignore-scripts
npm test
```

未设置 `SWARM_PREVIEW_BROWSER_TEST=1` 时，真实 Edge 场景会明确显示为 skipped；跳过数必须和这类场景数量一致，不能把 skipped 写成 pass。

2026-12-10 R7 在独立 worktree（不复制原 `node_modules`）、Node `v24.22.3` / npm `11.17.0` 实测：`npm ci --ignore-scripts` 新增 24 包，随后 `npm test` 为 `tests 150 / pass 136 / fail 0 / skipped 14`；其中 150 包含新增 3 项 R7 基础设施检查，14 项均为未开启环境变量的真实 Edge 场景。后续合入其他功能测试后总数会增加，应记录当次真实输出。

### 干净副本与可移植 runtime 解析

完整源码 ZIP 可直接解压到新目录后安装锁定的开发依赖。Git 检出也可用以下命令建立独立工作树，目标目录须尚未存在。

```sh
git worktree add --detach ../whale-check HEAD
cd ../whale-check
npm ci --ignore-scripts
npm run check
npm test
```

验证未提交补丁时，请先把对应源码、脚本和锁文件同步到验收副本。不要复制 `node_modules`。从开发机打出的候选包应与验收副本的运行文件逐项一致。

源码命名检查在 Git 检出中读取跟踪文件，在完整源码 ZIP 内直接检查源文件。发布记录仍应注明对应提交、实际验收包哈希和真实宿主结果。

`tools/test-loader.mjs` 按以下顺序解析 `@deepseek-ai/*`：

1. 显式 `DSH_RUNTIME_ENTRY=/path/to/node_modules/@deepseek-ai/dsh/lib/bin.js`（npm 安装或完整解包后的宿主包）；显式通道优先，避免混用宿主版本。`DSH_ASAR` 本身不能当 Node 包解析根使用：stock Desktop 的 `app.asar.unpacked/dsh` 里只有 Electron 解包的原生模块，没有 `@deepseek-ai/dsh`。请先 `npx @electron/asar extract <app.asar> <dir>`，再设 `DSH_RUNTIME_ENTRY=<dir>/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js`。
2. 未显式指定时，优先使用 `npm ci` 安装的本地锁定 devDependencies，普通离线回归不依赖某台机器的 DSH 目录。
3. 本地包不存在时，自动探测项目相对 `.runtime/node_modules/@deepseek-ai/dsh/lib/bin.js` 与完整解包的 `app.asar.unpacked/dsh`；stock Desktop 的 native-only 解包目录不参与自动发现。

显式路径不存在会给出可读错误，不再回退到 `<asar-dir>` 之类的个人临时路径。`tools/release-check.mjs` 对未提供 runtime 的宿主通道标记 `SKIP`；离线测试则通过本地 devDependencies 正常运行，不会把缺失宿主静默伪装成通道通过。

### RC / Alpha 可复现矩阵

`engines.dsh` 当前只声明 `^0.3.0-rc.1`，因此只需 0.3.x 一套结果；0.2.x 宿主会被直接拒绝：

```sh
# 只校验锁文件；未提供 runtime 的通道明确 SKIP，矩阵显示 INCOMPLETE
npm run release:check

# RC 包通道：--runtime 必须是解包后的 DSH 宿主入口（插件源码入口会被拒绝），不是 ./index.js
npm run release:check -- --channel rc --runtime /path/to/rc/node_modules/@deepseek-ai/dsh/lib/bin.js

# 真宿主通道：分别传入对应版本解包后的入口；加 --browser 同时跑真实 Edge
npm run release:check -- --channel rc --runtime /path/to/rc/node_modules/@deepseek-ai/dsh/lib/bin.js --browser
npm run release:check -- --channel alpha --runtime /path/to/alpha/node_modules/@deepseek-ai/dsh/lib/bin.js --browser
```

也可用 `DSH_RC_RUNTIME`、`DSH_ALPHA_RUNTIME` 一次提供两个入口。脚本读取 `dsh-llm`、`dsh-session`、`dsh-tools` 的实际版本，发现错通道会立即失败。没有 Alpha runtime 时只能记录 `SKIP alpha / matrix INCOMPLETE`，不得声称 Alpha 已通过；真实 Web profile 验收仍按本文开头步骤执行。

### 会话面板与关系图的真实浏览器回归

真实 Edge 场景分布在 `test/visual/preview-harness.test.mjs` 和 `test/whale-ui.test.mjs`。默认关闭时这些测试会列为 skipped。请以当次总数为准。下面的命令运行两份文件，覆盖真实渲染、键盘焦点、滚动、全屏几何、设置保存和收件回执。预览中的 Remote 与投影由演示数据提供。

浏览器套件按测试文件启动独立的 Edge 进程，每次截图都创建新的临时浏览器上下文。启用 `SWARM_PREVIEW_TIMING=1` 可分别观察进程启动、单次预览和首个 Remote 请求后的时间。命令行单次预览仍独立启动和关闭进程。

优先使用现有 React 18 UMD。可将 `SWARM_PREVIEW_DEPS` 指向含 `node_modules/react` 和 `node_modules/react-dom` 的独立目录。浏览器使用临时配置，默认在系统临时目录中运行，也可设置 `SWARM_PREVIEW_TEMP` 指向已有可写目录。Edge 在非默认位置时设置 `EDGE_PATH`。

```sh
SWARM_PREVIEW_BROWSER_TEST=1 node --test test/visual/preview-harness.test.mjs test/whale-ui.test.mjs
```

「回到最新」共用 `tools/preview/edge.mjs` 的 `waitForScrollStable()`：它按真实滚动器逐帧采样，要求 `scrollTop` 连续多帧稳定且确实到底；超时输出 selector、`scrollTop`、`scrollHeight`、`clientHeight` 与剩余距离，不用固定 sleep 或断言重试掩盖动画竞态。下面命令可单独复跑三条相关场景；发布前连续执行三次，三次都应是 `tests 3 / pass 3 / fail 0 / skipped 0`：

```sh
SWARM_PREVIEW_BROWSER_TEST=1 node --test --test-name-pattern="scrolling up reveals latest|new posts preserve scroll-back|unconstrained Host page follows document scrolling" test/visual/preview-harness.test.mjs
```

历史基线记录：2026-12-10 在 0.6.3 基线 `8ded2f5`、Node `v24.22.3` 实跑为 `tests 121 / pass 107 / fail 0 / skipped 14`；同一基线浏览器文件为 18/18 通过。当前变更的计数以当次命令输出为准，不能沿用历史数字。与面板/关系图修复直接相关的是：

| 用例 | 断言 |
| --- | --- |
| `real Edge mouse wheel scrolls the board, keeps tabs pinned and never snaps back` | 在**真机 DOM 链**（`.root → .body → .scrollBody{overflow-y:auto} → [data-slot] → .viewArea`）里用 `Input.dispatchMouseEvent(mouseWheel)` 真发滚轮：解析出的滚动器必须是 `.scrollBody`、`.agy-session-scroll` 必须不可滚且 `overscroll-behavior:auto`；滚轮后宿主 `scrollTop` 必须真的变化；滚动前后 `.agy-session-header` 的 `getBoundingClientRect().top` 不变（吸顶）；`__previewChurnStart(16)` 高频重投影 + 新消息到达时，`scrollTop` 偏移 ≤8px 并出现未读徽标 |
| `real Edge unconstrained document scrolling drives the wheel, keeps tabs pinned at the viewport top` | **非受限文档**（`--layout page`，`height:auto / overflow:visible`）：滚轮后 `document.scrollingElement.scrollTop` 必须变大；滚动后页签 `top` 仍在 0±1px；新消息到达时上滚位置不被抢（≤8px）且出现未读；点「最新 ↓」回到文档底部 |
| `real Edge fullscreen graph fills the viewport and restores the card` | 全屏卡片尺寸与 `innerWidth/innerHeight` 差 ≤1px；画布与 `svg` 撑满画布；圆形节点网格横向 >=75% 画布且无节点越界；退出后按钮状态恢复；再用 CSS 覆盖层 + Esc 复验同一行为 |
| `real Edge circular node avatars are non-overlapping and inside the node` | 800px 与 375px 两档：节点外接盒必须是**正方形**（宽高差 ≤1px，0.5.2 起为圆形）；头像块高度 / 节点直径 ∈ [0.34, 0.8]（单人约 0.7，并排两人约 0.46）；头像为 `border-radius:50%` 的圆、互不重叠、按 360 点采样全部落在节点圆内（含 1px 渲染容差）；主标签 `.agy-hex-alias` 离开节点边线 >= 4px；单个头像 >= 40px |
| `real Edge compact graph has finite replay time and non-overlapping nodes` | 375px 下节点之间不重叠、回放时间不为 `NaN` |

### 关系图图形验收（与现状对齐的必跑项）

关系图节点自 0.5.2 起是**圆形**（`<circle>`），头像画在圆内并留 3px 呼吸边距；不再是正六边形。改样式或调布局后按下面命令复跑，列表里的五个 Edge 用例任一失败都不算通过：

```sh
SWARM_PREVIEW_BROWSER_TEST=1 node --test test/visual/preview-harness.test.mjs
```

- `real Edge mouse wheel scrolls the board, keeps tabs pinned and never snaps back`
- `real Edge unconstrained document scrolling drives the wheel, keeps tabs pinned at the viewport top`
- `real Edge fullscreen graph fills the viewport and restores the card`
- `real Edge circular node avatars are non-overlapping and inside the node`
- `real Edge compact graph has finite replay time and non-overlapping nodes`

只跑关系图这组时用 `--test-name-pattern="fullscreen graph|circular node avatars|compact graph"` 过滤即可。

### 离线 harness 为什么要复刻真机 DOM 链

0.4.0/0.4.1 的 harness 只做了「固定视口 + 面板内部滚动容器」，而真机上滚动的从来不是面板：DSH 的会话视图是 `.root{display:flex;flex-direction:column;height:100%;overflow:hidden} → .body{flex:1;min-height:0} → .scrollBody{flex:1;min-height:0;overflow-y:auto} → div[data-slot=conversation.session]{display:contents} → .viewArea{flex:1 0 auto;min-height:auto}`（app.asar 内 `ConversationRoot.module.css`）。

真机里 `.viewArea` 的高度由内容决定，面板 `height:100%` 等于内容高，内层 `.agy-session-scroll` 就成了「scroll container 但没有可滚内容」，再叠加 `overscroll-behavior:contain` 就被 Chromium 吞掉滚轮——离线 harness 里内层真的能滚，所以全绿。现在命令行 `--layout internal` 复刻上面这条真实链路，`--layout page` 覆盖非受限 document 流；`tools/preview/render.mjs` 只接受 `internal|page`，滚轮相关断言分别落在 `.scrollBody` 或 `window` 上。

出图自检（写入 `.artifacts/ux/`，不进入版本库）：

```sh
node tools/preview/preview.mjs --page messages --width 375 --out .artifacts/ux/messages-375x800.png
node tools/preview/preview.mjs --page messages --width 800  --out .artifacts/ux/messages-800x800.png
node tools/preview/preview.mjs --page messages --width 1200 --out .artifacts/ux/messages-1200x800.png
node tools/preview/preview.mjs --page graph    --width 1200 --out .artifacts/ux/graph-1200x800.png
node tools/preview/preview.mjs --page messages --scroll top --width 800 --out .artifacts/ux/messages-800x800-top.png
```

`--scroll top` 的截图用于确认「滚到最上面后页签仍在视口顶部」，`--scroll bottom` 用于确认底部同样常驻。全屏前后各一张需要交互，用 `capturePreview` 的 `probe`（`evaluate` / `wheel` / `input`）在脚本里点击 `[aria-label="全屏"]` 之后截图。

重新生成发布或验收 tgz 时，在完整源码目录运行 `npm run check` 和 `npm pack --ignore-scripts`。包内提供 Host、Web、头像、界面截图、功能 TODO、变更记录和使用说明。测试、迁移助手和验收导出 CLI 从交付 ZIP 的源码目录运行。

## 已知测试边界

- 自动开班守卫已有内存回归：`test/mode.test.js` 覆盖启用后从直接用户文本开班、活跃 board 不重复、同根会话在途 start 合并、无规则回退不注入伪用户消息、纯附件/超长按边界处理；`test/runtime.test.js` 另覆盖完成轮替换与进行轮拒绝。这些证明受控 Host 接口下的逻辑，不替代首个真实模型请求中的工具可见性、真实路由和子会话激活验收。
- 关系图节点的几何断言用与实现同源的判定：圆形只有「圆心距 + 头像半径 ≤ 节点半径 − 3px」一条（`test/client.test.mjs` 的 `inside()`）。历史：六边形时代要按六条边的法线判定，4 轴 + 4×45° 采样会漏掉斜边（漏过 2.48px）；现在不要退回采样断言。验证方法：把 `inside()` 改回采样，`node --test test/client.test.mjs` 应出现 1 fail。
