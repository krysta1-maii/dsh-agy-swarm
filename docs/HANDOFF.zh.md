# Whale Pod 交接与发布 SOP

## 当前正式版 0.9.0（适配 DSH 0.3.0）

0.9.0 是一次**兼容性发布**：DSH 升级到 0.3.0-rc.1 后，旧版插件被 `engines.dsh` 判定 `incompatible-version` 并在启动时禁用。本版把声明与受影响接口一起迁移。

| 项 | 当前事实 |
| --- | --- |
| 版本 | `package.json` 为 **0.9.0**，`engines.dsh` = `^0.3.0-rc.1`（0.2.x 宿主会被拒） |
| Git | master `68c9569`；annotated tag `v0.9.0`（tag 对象 `7e0f3db3`）→ `68c9569` |
| npm | `latest` = `next` = 0.9.0；registry 回读与本地逐字节一致（1,067,100 B / `ae14859f…`） |
| GitHub | Release <https://github.com/tigaly/dsh-agy-swarm/releases/tag/v0.9.0>，`draft=false`；资产 digest 同上 |
| 本机 profile | 已装 0.9.0；DSH 0.3.0-rc.1 重启后 `list_plugins` 的 `include:agy-swarm` 为 `enabled: true` / `fiberPhase: "active"` |
| 验证 | 默认 310 / 281 / 0 / 29；真实 Edge 310/310/0/0 |
| 迁移要点 | `create_worktree` 已并入 `enter_worktree`（插件曾长期指向旧名）；`appendPluginRecord`、`Session` 类在 `@deepseek-ai/dsh-session-store`；投影定义形状、`ctx.tools`、`ctx.subagents.startActivation`、客户端槽位与服务均未变 |

### 0.2.x 兼容线（0.8.15，`legacy` 通道）

0.9.0 把 `engines.dsh` 收到 `^0.3.0-rc.1` 后，0.2.x 宿主上没有任何可装版本。同日从 `v0.8.14` 起分支 `legacy/0.2` 补了一个只改一处的 0.8.15，走独立通道，主线不变。

| 项 | 当前事实 |
| --- | --- |
| 版本 | **0.8.15**，`engines.dsh` = `^0.2.2-rc.2 \|\| ^0.2.3-alpha.4` |
| Git | 分支 `legacy/0.2`（自 `v0.8.14`）`a6c170c`；annotated tag `v0.8.15`（tag 对象 `5fae5d6`） |
| npm | `legacy` = 0.8.15；`latest` = `next` = 0.9.0 不动。回读 tarball 与本地逐字节一致（1,068,136 B / `c111d724…`） |
| GitHub | Release <https://github.com/tigaly/dsh-agy-swarm/releases/tag/v0.8.15>，`draft=false`，**不是 Latest**（`gh release create --latest=false`） |
| 改动 | 只改 `src/tools.js` 的工作树工具名探测（`enter_worktree` 优先、退回 `create_worktree`）+ 两条单测；运行时其余部分与 0.8.14 相同 |
| 验证 | 默认 312 / 283 / 0 / 29；真实 Edge 312/312/0/0；**未在 0.2.x 真机重跑验收** |

**下界为什么是 `0.2.2-rc.2`**：worker 启动路径要调 `ctx.subagents.rootOf()` 与 `ctx.subagents.resolveName()`，逐个下发 `@deepseek-ai/dsh-subagent` 比对确认这两处在 `0.2.2-rc.1` 缺失、`0.2.2-rc.2` 才出现；`dsh-session-projection` 的 `sessionProjections`、`dsh-tools` 的 `defineTool`、`dsh-session` 的 `appendPluginRecord` 在 rc.1 都已具备，不是卡点。`0.3.0-alpha.1` 两线都不收（存在不到一天），直接用 0.3.0-rc.1。

**维护规则**：新功能只进 `latest`。`legacy` 只在 0.2.x 真机报 bug 时打补丁，补丁从 `v0.8.14` 起分支做，别再往 `legacy` 线上加功能。

**`origin/pod-dev-probe` 决定不合入**（`d857c66`，2026-12-13 演练产出）：那条分支给 `toolHarness` 补了「宿主没有 `ctx.tools.get` 时必须可读报错」的用例，实现与验收都通过，但没有并入主线——0.2.x 兼容线只是过渡版本，长期都会升级到 0.3.x，不值得为它改 master 的测试脚手架。要合入得先给 master 的 `toolHarness` 补 `available` / `isolated` 开关（那是 0.8.15 才加的），属一次独立改动 + 独立验证。

### 排查这类问题的顺序（下次直接照做）

1. `plugin_manager list_bundles`：`error.code = incompatible-version` 时问题在**声明**，不在代码。
2. 运行版本从 `app.asar` 内的 `dsh/package.json` 读（`runtimeVersion` 同值），不要拿 profile `node_modules` 里的旧拷贝当依据。
3. 按 `dsh/node_modules/@deepseek-ai/dsh-agent-preset/skills/dsh-doc/references/dsh-version.md` 的规则写区间：**预发布版本只在区间里出现同 `major.minor.patch` 且带预发布后缀的比较符时才参与匹配**，所以 `>=0.2.2-rc.5 <0.4.0-0` 无法接受 `0.3.0-rc.1`。
4. 升级指南在 `app.asar` 内：`dsh/node_modules/@deepseek-ai/dsh/docs/upgrade-guide/README.md`（索引），逐节读 `v<T>/<item>/guide.zh.md`，`v<T>` 是升级前的版本。
5. 改了 `file:` 源的 `package.json` 后，pnpm 可能复用缓存不重新解包；`--force` 或先删 `node_modules/@tigaly/dsh-whale-pod` 再装。

> **发布顺序教训**：`gh release create vX` 会在远端**按默认分支 HEAD 自动建同名轻量 tag**。正确顺序是 **本地 `git tag -a` → `git push origin vX` → 再 `gh release create vX`**；若先建 Release 后补 tag，必须删远端 tag 重推 annotated tag，此时 Release 会退化成 draft（`untagged-…`），需 `gh release edit vX --draft=false` 重新挂回。

> **补线发布教训**：给旧宿主补的兼容版本号必然小于主线，`gh release create` 默认 `make_latest=true` 会把仓库首页的 Latest 抢走。补线一律加 `--latest=false`（`gh release edit vX --latest=false` 也可补救），并在 README 写清「latest 收哪些宿主、legacy 收哪些宿主」，别让用户去猜。

### 编排与审计的十一条教训（2026-12-13 全流程演练沉淀）

用真实鲸群（4 worker + 独立 verifier）对 0.8.15 做交叉验收时踩出来的，全部有复现，不是推测：

1. **`brief` 要在 `swarm_assign` 那一刻写对，`revise` 只该发给已经 waiting 的成员。** `revise` 命中正在 running 的成员时，它会看到新 brief 但按新 brief 交付必被拒——`board.js:249` 只改 `briefNo` 不推进 `cursor`，而 `board.js:293` 要求 `briefNo === currentBrief && worker.cursor >= briefNo`，`runtime.js:337` 又明确不为 running 的回合推进 cursor。代价是**白丢一轮**。计数要分清机制：**有据可查的 cursor 拒收是 2 例**（`#27` reviewer-8、`#30` tester-6，报错原文均为「Submit against the numbered brief you received…」）；另 1 名（developer-2）是「主动上报基线矛盾（`#16`）→ 等 `#17` 到达 → 在 `brief: 17` 下提交 `#41` 时未被 cursor 拒收」，属**等指令**而不是被拒——`#41` 当时确实提交成功，后来因「未 push」表述被判 changes、`#47` 才通过，那是另一条（见 lesson 3），两者不要混计。
2. **`isolated: true` 时，若会话 cwd 不是 Git 仓库，就必须同时给 `cwd`。** `enter_worktree` 吃的是**会话 cwd**，而 `cwd` 只在 `swarm_assign` 时注入（`runtime.js:364`）、`revise` 无法补。**注意不是无条件必需**：会话 cwd 本身就是一个 checkout 时，不传 `cwd` 也能成功，所以 `tools.js` 只在指派返回串与 guard 文案上给出条件提示，**不硬拒绝**（`a1eae95`）。指派漏了它且 cwd 又不是仓库时，只能在轮外人工重启；轮内表现为「建不出 checkout → 交付被 guard 与 `board.js:284` 双层拦掉，但仍能公开上报卡点」。
3. **成员交稿后不要动远端。** 一次事后 `git push` 会让报告里「未 push/publish」这种当时为真的陈述变成假，而报告作者无权解释、也无人知情。
4. **判的是文档状态，不是作者动机。** 交付后被外部因素改变的声明，应判 `changes` 让记录保持准确（而非改判 `pass` 掩盖），但重交只改文字**不计返工**；归属写在同线程的公开帖里。
5. **扫描器的盲区偏向「你最先想到的写法」。** 同一轮审计里 `from '<spec>'` 漏了 `await import('...')`、反斜杠路径漏了正斜杠路径；本轮实测 `N:\pi-tmp`（单反斜杠）的 5 行也曾被漏掉，完整口径应取 `N:\pi-tmp`、`N:\\pi-tmp`、`N:/pi-tmp` 三种写法的并集（11 行）。对策：先定概念再穷举写法（静态/动态导入、`require`/`createRequire`、正反斜杠、裸 token、`file:///`），并且**给扫描器做自检**——故意植入一条必定命中的样本，确认它能报出来，再拿它扫真实目标；否则「0 命中」只证明正则没匹配上。
6. **跳过 ≠ 通过，数字一致 ≠ 真宿主验收。** 29 条 Edge 场景未开 `SWARM_PREVIEW_BROWSER_TEST=1` 时是 skipped；`312/283/0/29` 与 `312/312/0/0` 都属源码级结论，写「0.2.x 兼容已验证」是越界表述。
7. **收尾门禁有顺序，全员退休后再 `swarm_finish` 已太晚。** 本轮实测，全员退休后再调 `swarm_finish` 会报 `Assign workers before finishing.`；存在比已签报告更新的待签报告时会报 `Independent verification pending: <成员名>`。正确顺序是**保留最后一名已 pass 的 retained 成员 → finish → 再考虑退休**；finish 期间不要再产生新提交，否则会不断产生新的待签报告。
8. **自动建队的 `brief` 只有角色模板，不带任务范围。** 连续三轮演练，规则建队发出的 brief 都是「负责调研和方案对比」「负责文档」「负责独立代码评审」这种通用文本：不带 `tree`/`task id`、不带具体文件、不带验收标准。结果每轮都是同一套流程——建队 → 成员开工后立刻回帖要范围 → 协调者 `revise` → 才算真正开工。**自动建队省掉的是组队，不是写范围**，还多一次往返。修法：把 pending/active 叶任务与可选文件边界拼进自动 brief（`src/config.js` 的 `resolveAutoAssignment` 已持有 `tree` 变量，只是没拼进去）。
9. **先退休、后收报告 → 那份报告永久无法签收。** `review()` 对 `worker.state === 'killed'` 直接拒绝（`board.js:318-320`）。本轮在收到「paused: aborted」后抢先退休，而报告在那之后才落板，于是它永远停在 pending。正确顺序：**先等 verdict，再 retiring**；`finish()` 虽然会把 killed 过滤掉（`board.js:339`）所以不挡收尾，但会留下一份谁也签不了的报告。
10. **全量测试不要在剥掉 `.git` 的副本里跑。** `test/visual/release-infrastructure.test.mjs` 的 `api-push` 用例要读当前 commit，无 `.git` 的副本里必然出 2 条假红（`not a git repository`）。本轮验收者踩过一次并及时排除；隔离验证 `diff` 用副本可以，跑全量必须回真实检出或带 `.git` 的克隆。
11. **协调者自己最容易把「局部观测」当「全局事实」。** 本轮三次：只看两种斜杠写法就报「全仓 6 处」（实为三种写法 11 行）、只读第一条 rule 就说「每个 worker 都写了 `reasoningEffort: max`」（实有一条 rule 三个成员漏配）、名字对上就写「本轮建队选中」（实为上一轮，本轮全部 `max`）。**对策**：任何「全部/每条/本轮」类断言，落笔前先数一遍全集，并写明统计口径与基线 commit。

## 0.8.6 及更早版本的维护记录

> **0.8.6 交接**　源码已基于 0.8.5 更新至 0.8.6（筛选栏统一控件规格、成员页头像跳子会话、关系图验收者与评审图例）。下方历史版本记录只用于对照，当前发布事实以 0.8.6 各行及实际回读为准；本版验证边界与异机步骤见 [TESTING.md](../TESTING.md)，源码部署步骤见第 4 节。

> 原维护记录的基线为 **`@tigaly/dsh-whale-pod` 0.8.6**，已正式发布（npm `latest` + GitHub Release `v0.8.6` 并装进本机 desktop profile）。用户真机已确认讨论板筛选栏对齐；成员页头像跳子会话与关系图验收者两项在当次真机会话里**没有活动项目可点**，只完成自动化与真实 Edge 验证，仍需一次有活跃鲸群的会话复核。0.8.0 因 Typert namespace 崩溃已 deprecated。
>
> 更早的发布基线：**0.7.11**，`master@99b48c5`（tag `v0.7.11`）。
>
> 源码：`D:\pi\dsh-agy-swarm`（历史目录名，不是 npm 包名）。
>
> 上游：[GitHub `tigaly/dsh-agy-swarm`](https://github.com/tigaly/dsh-agy-swarm)（Git 仓库 slug 暂未改，不是 npm 包名）。
>
> 架构依据：[ARCHITECTURE.zh.md](ARCHITECTURE.zh.md)
>
> 0.8.2 独立验收（2026-12-11；运行时与 0.8.1 相同）：`npm test` 为 **227 tests / 212 pass / 0 fail / 15 skipped**；`SWARM_PREVIEW_BROWSER_TEST=1 npm test` 为 **227/227**。0.8.0 因 Typert namespace 崩溃不可用。这是带日期的实测证据，后续改动以当次实跑为准，不沿用这里的计数。
>
> 0.7.13 已发布基线验证：`npm test` 为 **221 tests / 206 pass / 0 fail / 15 skipped**；`SWARM_PREVIEW_BROWSER_TEST=1 npm test` 为 **221 tests / 221 pass / 0 fail / 0 skipped**。Alpha 真宿主通道未实测，不把 RC 结果当作 Alpha 通过。

## 1. 0.8.6 发布位（归档）

> 以下是 0.8.6 正式版的发布位事实，仅作对照；当前候选见上方 0.8.7-rc.2 一节。

| 项 | 当前事实 | 接手后先做什么 |
| --- | --- | --- |
| 版本 | 上一轮归档的 `package.json` 为 **0.8.5**，`name` 为 **`@tigaly/dsh-whale-pod`**，已发布（npm `latest` + GitHub Release + tag `v0.8.5`）。Loader `id: agy-swarm` 不变。0.8.0 因 Typert namespace 崩溃不可用，已 deprecated。F2 为**右侧栏标签**（会话行/行菜单 → 右栏四页）。0.8.1 全面评审的 2.1–2.8 与候选实现对应关系见 `docs/候选版修复对照.md`，仍须按 `TESTING.md` 留下真实结果。 | README 位于 tgz 内，文档变更后必须重新 pack；不要复用文档修改前计算的字节数或 hash。 |
| Git | 0.8.6 已推送：annotated tag `v0.8.6`（tag 对象 `dcb49dae`）→ `980752d`；上一已发布 tag 为 `v0.8.5`。本机 `github.com:443` 被网络阻断（TLS 反复重协商后重置），而 `ssh.github.com`/`github.com:22` 可达：已生成专用密钥 `~/.ssh/github_tigaly_ed25519` 并在 GitHub 登记，`origin` 改为 `git@github.com:tigaly/dsh-agy-swarm.git`，`git push`/`ls-remote` 走 SSH 22 正常（master 与 tag 均 Everything up-to-date）。本次发布当时 SSH 尚未就绪，先用 REST API 逐对象推送：blob/tree/commit 的 SHA 与本地逐一比对后快进 `refs/heads/master`，annotated tag 对象与本地逐字节一致（`dcb49dae`），退化实现已入仓为 `tools/api-push.mjs`：`npm run push:api -- --dry-run` 只做本地预检（不联网、不要凭据），`-- --push [--commit <rev>] [--tag vX.Y.Z|-]` 才真正调 API；令牌依次取 `--token`、`GITHUB_TOKEN`、`GH_TOKEN`、`gh auth token`。 | 改动后核对 `git rev-parse HEAD origin/master` 与 `git ls-remote --tags origin v0.8.6`，不要复用同名 tag。若直连恢复，优先用普通 `git push`；API 路径只作为阻断时的等价替代，并且必须先比对 SHA 再更新 ref。 |
| GitHub Release | `v0.8.6` 已发布（<https://github.com/tigaly/dsh-agy-swarm/releases/tag/v0.8.6>），资产 `tigaly-dsh-whale-pod-0.8.6.tgz` 为 **1,045,450 B**，API 回读 `digest = sha256:26fd3e81dbdc77d11b759d23bc92e6e254e88625be3a2ff259f074c415cdea75`，与本地文件一致。创建方式见第 5 节（`gh` 需 `GH_CONFIG_DIR=N:\goldbach-tools\gh-config`）。 | 后续补丁要重新打包并 bump 版本；不要覆盖同名 tag/资产。GitHub 直连偶发 `Recv failure`/`Could not connect`，push 与 `gh` 都需要重试并回读确认。 |
| npm | `@tigaly/dsh-whale-pod@0.8.6` 已发布，`dist-tags` 的 `latest` 与 `next` 均为 `0.8.6`；`0.8.0` 已 `npm deprecate`（Typert namespace 崩溃）。安装命令：`dsh plugin --profile <p> add @tigaly/dsh-whale-pod@0.8.6`。注意本机默认 registry 是华为镜像（只读），发布必须显式 `--registry=https://registry.npmjs.org`（`publishConfig.registry` 已固定该值）。 | 同名版本不可覆盖；发布失败先回读 registry 实际状态，再决定补丁版本。`npm publish <dir>/x.tgz` 会把路径当 git spec，必须用 `./dist/x.tgz` 或绝对路径。 |
| 本地包 | 最终发版包为 `dist/tigaly-dsh-whale-pod-0.8.6.tgz`，**1,045,450 B**，SHA-256 `26fd3e81dbdc77d11b759d23bc92e6e254e88625be3a2ff259f074c415cdea75`；从 registry `npm pack` 回来与本地逐字节一致。`dist/` 被 gitignore。 | Release、npm、Confluence 与 profile 必须使用同一组字节/hash；上传或安装后回读核对，不再改动包内 README/TESTING。 |
| Confluence | 页面 **461473105**（`http://conf.cmss.com/pages/viewpage.action?pageId=461473105`）子页 **461473105 v29** 与父页 **457936594 v11** 已改为**版本无关**的稳定页：只写 npm 通用安装（不带版本号）、零附件、5 张外链截图，版本与发布信息指向 npm/GitHub；因此常规发版**不需要**再改 Confluence。`verify --hash` 为 **ALL PASS**，tgz 回环 SHA-256 一致。 | 下次更新前先 `get` 回读版本与附件；更新后立刻 `verify --hash`，删旧包走 `DELETE /rest/api/content/{attachmentId}`（`conf_client` 无 delete 子命令，用 `cli.s.delete`）。 |
| Desktop profile | desktop `package.json` spec 指向 `dist/tigaly-dsh-whale-pod-0.8.6.tgz`（已重装并重启）、`pnpm-lock.yaml` 已同步、`dsh.profile.bundles` 与 `- id: agy-swarm` 覆盖行的顶层 `name` 均为新包名；重启后设置页/右栏/旧 board、普通消息自动组队与真实模型调用已由用户确认；0.8.5 的右栏滚动、头像跳转与等待卡三项待用户当次确认。 | 核对 `$DSH_HOME/profiles/<profile>/package.json`、lockfile、`cordis.patch.yml`、`node_modules/` 与上述 hash；重启后按 TESTING 验收，不把安装成功等同于 GUI 已验收。 |
| 用户验收 | 自动化与真实 Edge 全绿不替代真机观感验收；0.7.5～0.7.11 的宿主端修复需要重启 DSH 才生效。 | 安装最终包并重启后核对进程 StartTime、GUI 地址、`设置 → 鲸群`、两个侧边栏入口（应打开**右侧栏**鲸群标签）、右栏四页与页签记忆。 |

> **0.8.3 发布物复核（2026-12-11）**　官方 tgz 与本地 dist 的 SHA-256 均为 `1a3f6b099b141e12ca6ee2d2a6e5b798fe0f6c93b55afe99dc087b7359f993a6`，共 **40 个文件**，包含 `docs/功能TODO.md`。与发布提交 `db55015` 对比，`TESTING.md` 和该 TODO 仍有 rc 版本文字；后续文档修正不在已发布的 0.8.3 tgz 内。若要让包内文档也消除这些残留，必须另发补丁版本并重打、回读，不得覆盖 0.8.3 或把后续提交声称为其原有内容。

### 1.1 0.8.0 改名与从 0.7.13 迁移

0.8.0 只把 npm 分发名改为 `@tigaly/dsh-whale-pod`，Loader `id: agy-swarm`、legacy Session 记录键、投影键、工具名和界面 id 均保持兼容。npm 上旧名对应的 0.4.0 包属于无关项目，不能用它升级或回滚本插件。

**下面是不运行源码安装脚本、只把发布 tgz 交给 `dsh plugin` 时的手工迁移路径。** 使用 `tools/install-local.sh` 时不必预先手工 remove/add，自动迁移见 4.1 节。

**步骤 1：备份并替换分发包。** 备份目标 profile 的 `package.json` 和 `cordis.patch.yml`（若存在）；手工 CLI 路径不会自动备份，也不会自动迁移 override。随后在发布 tgz 所在目录执行（desktop 将 `web` 换成 `desktop`）：

```bash
# 第一条只用于移除 0.7.13 及更早的旧分发包。
dsh plugin --profile web remove dsh-agy-swarm
dsh plugin --profile web add ./tigaly-dsh-whale-pod-0.8.2.tgz
```

**步骤 2：迁移已保存的 override。** 检查 `$DSH_HOME/profiles/<profile>/cordis.patch.yml`。如果存在 `- id: agy-swarm` 的鲸群 override，只把这一块中与 `id` **同级的顶层 `name:`** 改为 `name: '@tigaly/dsh-whale-pod'`（YAML 必须加引号，`@` 不能开始未加引号的标量）；`id` 和整个 `config` 必须原样保留，尤其不能误改 `config.rules[].name`。没有该 override 时跳过本步。不要做全局文本替换，也不要改动其他插件条目。

**步骤 3：核对组合后的身份和有效配置。**

```bash
dsh --profile web --dump-config
```

必须同时满足：

- 鲸群插件条目只出现一次，且为 **`id: agy-swarm` / `name: @tigaly/dsh-whale-pod`**，不能同时残留新旧两个包；
- 完整 stdout/stderr 中没有 `name mismatch` 或 `skipping` 告警；
- 组合后的 `quietMs`、`autoAssign`、`rules`，以及已有的 `blockedModels` / `maxWorkersPerRound` 等配置值与迁移前一致，没有回落成包内默认值。

**只看到正确的 id/name 不足以证明 override 已生效。** 若出现 name mismatch、skipping 或配置值回落，先停止后续验收并修正 override，不要继续使用默认配置运行。

随后重启原 DSH 服务，打开「设置 → 鲸群」复核已保存规则，再重开原主会话；旧 board 仍在，因为 `plugin:dsh-agy-swarm/change`、`plugin:dsh-agy-swarm/mode` 和 `agySwarm` / `agySwarmMode` 都是冻结的 legacy 键，迁移不重写 Session 数据。最后按 `TESTING.md` 验收 `/swarm`、右栏和原 board 恢复。

### 1.15 0.8.0 事故与 0.8.1 修复（2026-12-11）

**0.8.0 不可用，已从 npm 标为 deprecated；当时 latest 指向 0.8.1，现为 0.8.5。** 已装 0.8.0 的机器会出现 `typert: invalid invocation namespace "@tigaly/dsh-whale-pod"`，设置页读不到鲸群配置，客户端装载失败，只能禁用插件才能启动 DSH。

根因：Typert 的 namespace / Cordis service key 只接受 `/^[A-Za-z0-9_$.-]+$/`（`dsh-typert-registry` 的 `validateWireName`），0.8.0 把带 `@` 与 `/` 的 npm 包名直接当 RPC 标识使用。

修法：拆成两个身份。`PACKAGE = @tigaly/dsh-whale-pod` 只用于 npm 包名与 Web ModuleLoader id；`SERVICE = dsh-whale-pod` 用于 Cordis service key、Typert serviceKey/namespace、Remote namespace 与 `remote.<namespace>` 访问器；descriptor id 按官方格式 `<package>#<namespace>/<method>`。契约测试已加段语法断言。

升级：装 0.8.1 后重启即可，配置与 board 无需迁移（legacy 键未变）。若某台机器因 0.8.0 崩溃导致 profile `cordis.patch.yml` 被压缩丢了其它 override，用同一目录下 DSH 自动生成的 `cordis.patch.yml.bak-*` 备份把缺失条目补回，注意保留用户之后对 `llm-pi-ai` 等条目的更新。

### 1.2 npm 发布前置条件与 `next` 先行

发布者必须先在仓库外配置对 `@tigaly/dsh-whale-pod` 有发布权限的 npm 账号/token，并满足 npm 的 2FA 要求；不得把 token 写入仓库、文档、命令回显或验收帖。

发布后新版本在 registry 上是**异步落库**（先 202，约 1 分钟内 `npm view` 仍可能是旧版本或 404）；本机默认走华为镜像，**旧 packument 缓存会让 `npm pack <pkg>@<新版本>` 报 ETARGET/404**。核验前先换全新缓存（`npm view … --cache <空目录> --prefer-online`）或 `npm cache clean --force`，不要把缓存滞后当成发布失败。

```bash
# 核对登录身份与新名占用状态；未占用时 npm view 返回 404 是预期结果。
npm whoami
npm view @tigaly/dsh-whale-pod name version
npm pack --dry-run --ignore-scripts --json

# 首次只发 next，不直接占用 latest。
npm publish --access public --tag next
```

发布后先把 `next` 包装进隔离 profile：

```bash
dsh plugin --profile web add @tigaly/dsh-whale-pod@next
dsh --profile web --dump-config
```

核对包内 manifest/patch、`dump-config` 和真实工作流；通过后才执行 `npm dist-tag add @tigaly/dsh-whale-pod@0.8.2 latest`，并用 `npm dist-tag ls @tigaly/dsh-whale-pod` 回读。任一步失败都先读取 registry 实际状态，不盲目重发同一版本。

本仓库没有自动 `npm publish` 流程。当前发布路径是：源码检查 → 本地 tgz → profile 真机验收 → 具备 npm 凭据后先发 `next` → GitHub Release 资产与 Confluence 正文/附件 → 回读验收 → 最后才提升 `latest`。

## 2. 源码地图与日常命令

先读 `docs/ARCHITECTURE.zh.md`，再按改动进入对应模块：

- Host 组合根：`index.js`；状态协议：`src/board.js`；运行时：`src/runtime.js`。
- 自动组队：`src/config.js`、`src/options.js`、`src/auto.js`、`src/mode.js`。
- Agent 工具与 Remote：`src/tools.js`、`src/remote.js`、`src/service.js`、两处 typert。
- Client：`lib/client.js`；头像：`lib/avatar.js` + `assets/avatars/`。
- 离线浏览器：`tools/preview/`；本地安装：`tools/install-local.sh`。
- 组队预演：`tools/simulate-team.mjs` + `docs/simulate.md`；只读 JSON/YAML/profile，复用生产匹配与 plan，不启动 Host/子 agent。
- PR 验收单：`tools/acceptance.mjs` + `docs/ACCEPTANCE.zh.md`；输入 board JSON，输出稳定 Markdown，不连接 Host 或重跑证据命令。

常用命令（在仓库根目录）：

```bash
npm ci --ignore-scripts
npm run check
node tools/sync-avatar.mjs
npm test
SWARM_PREVIEW_BROWSER_TEST=1 node --test test/visual/preview-harness.test.mjs
node --test test/acceptance.test.mjs
node tools/acceptance.mjs --demo
npm pack --dry-run --ignore-scripts --json
```

2026-12-10 在基线 `8ded2f5`、Node `v24.22.3` 的实跑证据：

- `npm run check`：退出码 0；
- `node tools/sync-avatar.mjs`：头像区块一致；
- `npm test`：**tests 121 / pass 107 / fail 0 / skipped 14**；14 项是未启用真实 Edge 时跳过；
- 指定 browser 文件：**18/18 通过**，其中 4 项静态检查、14 项真实 Edge；
- `npm pack --dry-run --ignore-scripts --json`：30 个条目，确认 `test/`、`tools/`、`docs/` 不在包内。

这些结果不替代两套真实 DSH 的异机验收。按 `TESTING.md` 分别验证 `0.2.2-rc.5` 与 `0.2.3-alpha.4`，记录 Host/Node/Provider/模型、board 帖号和观察结果。

## 3. 发布前检查

1. 确认只包含预期改动，保存干净基线；记录最终 commit SHA。
2. 跑上面的语法、头像同步、主套件和真实 Edge；任何一项失败都先修复，不削减断言。
3. 如果修改了头像，先 `node tools/sync-avatar.mjs --write`，再跑无 `--write` 门禁；不要手改 Client 标记区。
4. 核对 `package.json` 版本、README 安装文件名、TESTING 安装文件名和发布说明一致。
5. 用 `npm pack --dry-run --json` 检查白名单。包内只应有运行时、头像、README/TESTING 等 `files[]` 内容；`docs/` 的仓库相对链接不要伪装成包内可用文件。
6. 发布说明写清 commit、DSH/Node 兼容版本、测试结果和仍未完成的真机事项。

## 4. 本地安装、备份、重启与回滚

### 4.1 源码安装与备份（0.8.5）

在目标机关闭对应 profile 的 DSH，使用含开发依赖的源码检出运行 `PROFILE=desktop ./tools/install-local.sh`。脚本执行源码回归，把 tgz 打到唯一目录，并把 profile 的 manifest、patch、锁文件备份到脚本打印的目录。迁移助手先检查包身份与 YAML 的目标行，保留其他 bundle 顺序、配置键和注释，将 tgz 记成不可变的本地 file spec。

依赖和锁文件随后由该机的 `dsh plugin --profile <profile> install --no-frozen-lockfile` 生成，脚本还会核对实际解析的包名和版本。若安装失败，脚本恢复原始配置并调用包管理器恢复依赖。检查恢复输出；原 tgz 和备份须能继续访问。脚本成功后仍需按 4.2 核对合成配置和真实会话。

### 4.2 重启与真机验收

使用原 DSH Desktop/Web 的重启入口，加载同一个 profile；不要另起无关服务后声称原 GUI 已更新。重启后：

1. 打开「账号菜单 → 设置 → 鲸群」，读取并保存一项可回滚的配置变更，确认 Provider/模型目录与草稿恢复。
2. 在新根会话开启「启用鲸群协作」，**不输入 `/swarm`**，直接发送一条命中测试规则的普通消息。记录真实协调者/子会话模型调用、成员路由、简报/报告/评审帖号；只有 board 或 goal 帖不算通过。再发送一条未命中消息，确认协调者拿到 `swarm_board` / `swarm_assign` 并实际派工。
3. 在另一测试会话启动 `/swarm` 作手动对照，检查「概览 / 讨论板 / 成员 / 关系图」、公开/定向消息、交付和独立验收。
4. 重点看 375px 与全屏关系图：监控者独立节点、无空标题行、一圈一人、圆形头像、标签不裁切、底部无大片空白。
5. 重开原主会话验证 board/开关/游标恢复；普通 fork 不应接管原队伍。
6. 按 `TESTING.md` 继续真实模型闭环和异常路径。

### 4.3 回滚

在停止对应 DSH 后，将这次安装打印的备份中存在的 `package.json`、`cordis.patch.yml`、`pnpm-lock.yaml` 恢复到同一 profile。若原来没有锁文件，移除本次生成的 profile 锁，再按还原的 manifest 安装。备份含锁时在该 profile 运行 `dsh plugin --profile <profile> install --frozen-lockfile`，否则使用 `--no-frozen-lockfile`。核对有效配置、实际包版本和原任务板，再重启。保留已有记录，并参考 [本版验收与回退](../TESTING.md) 处理活动任务。

## 5. GitHub Release SOP

### 5.1 推送与超时处理

GitHub 推送曾出现间歇超时。超时**不等于没有推送成功**，重试前先对账：

```bash
git rev-parse HEAD
> 本节命令中的版本号以当前 `package.json` 为准（示例为 0.8.2），发版时整体替换。

git ls-remote origin refs/heads/master refs/tags/v0.8.2
```

只有远端仍缺目标提交/tag 时才重试对应 push。若提交已上去而 Release 未建，继续 Release 步骤，不要重新制造提交或同名 tag。

### 5.2 `GH_CONFIG_DIR` 与 gh

发布 shell 必须能找到 `gh` 并使用**已认证的配置目录**。此前环境依赖 `GH_CONFIG_DIR`；新 shell 不继承时会出现未登录/找不到配置。不要凭猜测重新登录，也不要把 token 或 hosts 配置复制进仓库、文档和日志。

```bash
export GH_CONFIG_DIR='<上一发布会话实际使用且已认证的目录>'
gh auth status
gh repo view tigaly/dsh-agy-swarm
```

本次文档会话中 `GH_CONFIG_DIR` 为空且 PATH 未找到 `gh`，所以没有执行 Release 写操作。接手者应在原发布环境恢复该上下文，而不是把这里的占位符原样运行。

### 5.3 创建或补资产

先检查现状，避免把超时重试变成重复发布：

```bash
gh release view v0.8.2 --repo tigaly/dsh-agy-swarm
```

若确认 Release 不存在，且 tag 指向最终提交：

```bash
gh release create v0.8.2 \
  dist/tigaly-dsh-whale-pod-0.8.2.tgz \
  --repo tigaly/dsh-agy-swarm \
  --title 'Whale Pod 0.8.2' \
  --notes-file '<发布说明.md>'
```

若 Release 已存在，只上传经过核对且尚未存在的资产；替换同名资产前明确确认，避免无记录地覆盖。完成后重新 `gh release view`，下载资产到 `N:` 临时目录，对比本地与下载后的 SHA-256。

## 6. Confluence 更新、附件与验收

使用本机 `D:\DSH_HOME\skills\confluence-publish\scripts` 的既有工具。该站点是 Confluence 7.4.0，无 PAT；使用独立 Edge profile 的登录会话。Cookie 只放 `N:\conf-auth\`，不得提交或打印。

```powershell
$scripts = 'D:\DSH_HOME\skills\confluence-publish\scripts'
$env:PYTHONIOENCODING = 'utf-8'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new()

python -X utf8 "$scripts\conf_client.py" me
python -X utf8 "$scripts\conf_client.py" get --id 461473105 --body storage --chars 1200
python -X utf8 "$scripts\conf_client.py" update --id 461473105 --md '<页面正文.md>' --message 'Whale Pod 0.8.2'
python -X utf8 "$scripts\conf_client.py" attach --id 461473105 --replace '<绝对路径>\tigaly-dsh-whale-pod-0.8.2.tgz' --comment '0.8.2'
python -X utf8 "$scripts\conf_client.py" verify --id 461473105 --hash
node "$scripts\shot.mjs" --ids 461473105 --out-dir N:\conf-auth\shots
```

注意：

- 同名附件已存在才用 `--replace`；首次上传去掉它。附件 comment 保持 ASCII，中文写正文。
- `update` 只传页面 ID，由工具处理版本与直接父页；不要自己 PUT 整条 ancestors 链。
- 正文必须保留产品简介、核心能力、安装入口、当前版本、验证与附件区，不能只贴 changelog。
- `verify --hash` 必须检查 `body.view`、附件列表宏、附件真实下载和 hash；只看 storage 或 HTTP 200 不够。
- 将下载的 tgz 与本地文件再做 SHA-256 回环，并检查页面截图的表格、代码块和附件区。
- 完成后报告实际新版本号，不预设一定是 v6；清理 `N:\conf-auth\` 前先保存非敏感验收结果。

**附件只保留最新安装包（2026-12-10 用户确认）**：每发布一版，传完新 tgz 后把上一版的 tgz 从页面上删掉，页面上永远只有
`tigaly-dsh-whale-pod-<当前版本>.tgz` + 当前文档附件清单。理由：GitHub Release 已经保留全部历史包，页面上堆一长串旧包只会让人下错版本。

删除走 REST：`DELETE /rest/api/content/{attachmentId}`（返回 204）。**不要**用
`DELETE /rest/api/content/{pageId}/child/attachment/{attachmentId}`——这个实例上它返回 **405**（实测）。

```python
import sys; sys.path.insert(0, r'D:\DSH_HOME\skills\confluence-publish\scripts')
from conf_client import Client
cli = Client()
atts = cli.get('/rest/api/content/461473105/child/attachment?limit=100')['results']
keep = 'tigaly-dsh-whale-pod-0.8.2.tgz'
for a in atts:
    if a['title'].endswith('.tgz') and a['title'] != keep:
        assert cli.s.delete(cli.base + '/rest/api/content/' + a['id'], timeout=60).status_code == 204
```

删完必须重跑 `verify --hash`：正文若还引用被删文件名会当场失败（正文只应引用当前版本包）。

## 7. 已知坑

| 坑 | 正确处理 |
| --- | --- |
| `app.asar` 读取 | 普通 PATH Node、ls/grep 不能遍历 asar。用 Host 文件读取工具，或按 DSH 文档以运行中的 Electron + `ELECTRON_RUN_AS_NODE=1` 读取；先确认安装/package 版本。 |
| 测试 peer 解析 | `tools/test-loader.mjs` 从解包 runtime 或 `app.asar.unpacked` 候选位置解析 `@deepseek-ai/*`；机器布局不同就显式设 `DSH_RUNTIME_ENTRY`，不要另装一套不相关 Host 充当测试依据。 |
| 头像双实现 | 改 `lib/avatar.js` 后必须 sync 到 Client；`node tools/sync-avatar.mjs` 是只读门禁，`--write` 才修改。CRLF/LF 也属于回归范围。 |
| Client ModuleLoader | `lib/client.js` 入口是 `window.__ModuleLoader__.load({...})`，不是普通 ESM。VM/浏览器桩必须调用 factory、提供 `require('react')` 并捕获 exports；`__AGY_PURE_START__/END__` 与 avatar 标记区不能破坏。 |
| 离线预览过绿 | preview 使用 fake Remote，只证明真实 Client 在测试桩下的行为；Host 鉴权、Provider、Session 重开、profile 写回仍须真机验收。 |
| manifest 覆盖 | 只替换 profile `node_modules` 不够；重启会按 manifest 重装。安装与回滚都必须处理 `file:` spec。 |
| profile 里的 `file:` 路径会失效 | 0.8.6 安装时发现 desktop profile 的 `@xmanrui/dsh-im` 仍指向 `D:/pi/xmanrui-dsh-im-5.10.0-ecpan.1.tgz`，该文件已不存在（真身在 `D:/pi/dsh-im/dist/`），导致该 profile **任何** `pnpm install` 都 ENOENT，连别的插件升级也一起失败。安装前先 `node -e` 遍历 manifest 里所有 `file:` 依赖确认目标文件存在，失效就把 spec 指到真实路径（同版本同内容，不改语义），再跑安装。 |
| 直连 github.com:443 被阻断 | 本机 HTTPS 到 `github.com` 会 TLS 反复重协商后重置，但 `github.com:22` / `ssh.github.com:443` 可达、`api.github.com` 正常。**首选走 SSH**：`origin` 用 `git@github.com:...`，密钥为专用 `~/.ssh/github_tigaly_ed25519`（`~/.ssh/config` 里已固定 IdentityFile + IdentitiesOnly）。若某天 SSH 也不可用，用 `tools/api-push.mjs`（`npm run push:api -- --dry-run` 预检，`-- --push` 执行）：上传 blob → 以父提交树为基线建 tree → 建 commit，三步都比对 SHA 与本地一致后才快进 ref，最后建 annotated tag 对象；远端 master 不在本地父提交上时直接拒绝，不猜不硬推。**不要在没有 SHA 比对的情况下改 ref**。 |
| 重试发布 | push、gh 或附件上传超时后先读取远端状态，避免重复 tag、Release 或附件版本。 |
| 模式开着却不建队 | 自动建队/`open()` 只能按「这一轮是否真的在跑」判断，不能只看 `phase === 'active'`：一轮没收尾就会永久拦截。判据是 `boardIsLive()`（非协调者 working、投递/激活在途，或最近 `max(2min, quietMs)` 内有帖子）。排查时先看 board 的 `posts.at(-1).at`、成员 state 与 runtime inflight。 |
| 监控者刷屏 | 空 board（无 worker）不能发「All members are quiet」提醒：它没有任何可跟进的报告/评审，只会变成会话里的一条 user 消息。`monitor()` 先判 `members.some(role==='worker' && state!=='killed')`，再做原有的「实质变化」去重。 |
| 注入消息插队 | 插件不要用 `root.followup(userMessage)` 给协调者补上下文——那条消息会排在用户消息后面等下一轮，真机观感就是「插件自己发了一段话」。自动路径的说明走 `systemPrompt.section('agy-swarm:role')`；只有命令路径（`/swarm <任务>`，文本不进模型上下文）才用 followup。 |
| 进度两套算法 | Host 收尾、Web 工作线/回放和 PR 导出必须共同使用 `src/facts.js` 的事实读取器；Client 内的同步副本由 `node tools/sync-wire.mjs` 校验。新记录按 `post.fact` 绑定简报、成员、报告和当时的 verifier；旧记录只按固定简报/评审格式兼容解析，证据正文里的 `@别人` 或 `[pass]` 不得改变归属与结论。缺失或冲突证据显示未核实，不能只看孤立的 `member.verdict`。 |
| 显示名静默消失 | `displayName` 必须同时出现在 `config.resolveAutoAssignment`、`board.memberSchema`、`wire.viewSchema`（同一个 schema）三处；跳过任一处，zod 会静默剥掉字段，界面只剩 `@别名`，而日志里没有任何报错。回归：`test/board.test.js` 的回放/wire 用例 + `test/config.test.js` 的自动分派用例。 |
| 发帖框变宽 | 发帖框必须在 `.agy-discussion-panel` 内部；挂到 `.agy-session-stage` 会按整块面板算宽度，比消息卡宽 40px 以上。改完用 `--metrics` 比对 `spot.composer` 与 `spot.post`。 |

## 8. 未完成项与残余风险

1. **真机 GUI 观感待用户确认。** 即使自动化与当前 15 个真实 Edge 场景全绿，也不替代用户对实际桌面/Web 字体、密度、颜色和滚动的验收。
2. **`+N` 分支当前生产不可达。** `hexAvatarLayout()` 有多人裁剪与 `hidden` 逻辑，但 `buildHoneycomb()` 已是一圈一人，生产调用总是一个成员，且当前半径下一人可放下；纯函数多人测试不能当作该徽标的生产验收。若将来恢复一圈多人，必须新增从真实 board 到 `+N` 的端到端用例。
3. **紧凑布局的 0.5px / 空盒重叠仍待处理。** 现有几何断言含 0.5px 容差，紧凑节点的外接空盒/边缘仍可能出现观感重叠；“数值测试通过”不能关闭这个视觉项。修时同时检查节点圆、foreignObject、标签与相邻节点，不只放宽 tolerance。
4. **恢复可能重投同帖号。** 对端接受与 cursor 提交之间存在崩溃窗口；按帖号去重并核查实际文件副作用。
5. **关键词不是语义理解。** 多规则会并集派队，无排除词/优先级/命中即停；无命中时还要等协调者实际分派。
6. **旧头像不适用上游仓库级 MIT。** 当前 11 张 WebP 源自 `ctf/renderer/assets/avatars/`，上游该目录 NOTICE 明确将旧头像排除在 MIT 之外。必须保留 `docs/avatars-zh.md` 与随包 `assets/avatars/NOTICE.md` 的真实出处和使用限制，不得把顶层 `art/` 新形象的 MIT 许可套用到旧头像。
7. **清理尚未执行。** 废弃文档、旧 dist、`.artifacts/`、worktree 与 `N:` 临时产物必须等只读清单和用户确认后按项处理，本轮未删除任何文件。完整旧盘点在 `.artifacts/docs-inventory.md`；它自身是被忽略的待归档证据，且其中“lockfile 仍引用 0.3.1/0.6.3”的版本事实已过时，以第 1 节的实时复核为准。

### 8.1 待用户逐项判断的清理清单（2026-12-10 刷新）

以下都是**候选，不是已获授权的删除动作**。不要在仓库运行 `git clean -xdf`，也不要把整个 `docs/`、`dist/`、`.artifacts/` 或 `N:\pi-tmp` 当作垃圾目录。

| 编号 | 对象 | 建议与用户需要决定的事 |
| --- | --- | --- |
| C1 | 历史文档：`docs/team-config-audit-zh.md`、`whale-pod-ui-zh.md`、`ui-parity-zh.md`，以及 `preview.md` 的旧实测段 | **归档而非直接删。** 选择留原位加历史横幅，或移到 `docs/history/` 并修链接；`avatars-zh.md` 的来源与使用边界和 `preview.md` 的现行操作说明必须保留。 |
| C2 | `.artifacts/r4`、`r41`、`r50`、`r52`–`r58`、`r60`–`r73`：24 个旧截图目录、约 42 个文件 | 可优先批准删除，先保留仍需的回归对照；不要顺带删当前 `.artifacts/preview/`、debugger 三份日志和 `docs-inventory.md`。 |
| C3 | 8 个 clean 且 HEAD 已入 master 的 D 盘 worktree：`wt-art`、`wt-art2`、`wt-polish`、`wt-team`、`wt-ui2`、`wt-ui5`、`wt-ux`、`wt-verify` | 确认无会话占用后用 `git worktree` 流程移除；已合并的本地分支是否另删是独立决定。 |
| C4 | 4 个 dirty worktree：`wt-audit`（4 路径）、`wt-preview`（6）、`wt-team2`（5）、`wt-ui`（2） | **当前不删。** 先导出补丁并逐项评审未提交差异，再由用户决定合并、归档或放弃；分支已合并不代表未提交内容无价值。 |
| C5 | 10 个 clean N 盘临时 worktree：`N:\pi-tmp\verify-053`、`verify-055b`、`verify-polish2`；`N:\tmp\verify-060/061/062`；`N:\verify-wt`、`verify-wt-055/056/057` | 先归档 `N:\verify-*.md` 与必要探针/截图，确认无活动验证，再按 worktree 流程移除。 |
| C6 | 可再生浏览器/视觉临时产物：`agy-swarm-edge`（约 448 MiB）、`edge-agy-*`（约 193 MiB）、13 个随机 `swarm-preview-*`（约 87 MiB）、`agy-visual`（约 36 MiB）及旧 DOM/log/PNG | 删除当刻先查 Edge/CDP 进程，按明确路径分批处理；**`N:\pi-tmp\swarm-preview-deps`（约 5 MiB）是预览依赖自动探测来源，保留。** |
| C7 | 16 个旧 tgz：根目录 0.1.0；N 盘 0.2.0/0.2.1；dist 的 0.3.1、0.4.1/0.4.2、0.5.0–0.5.7、0.6.0/0.6.1 | 先确认 GitHub/Confluence 是否有 durable archive、核对文件名/hash 及所有 profile 引用，再删本地副本。保留当前 0.6.4、外部附件核对前的 0.6.3，以及用户真机验收前的 0.6.2 回滚包。 |
| C8 | 验证证据与备份：`N:\verify-probes`、关键 PNG/JSON/diff/patch、`.artifacts/docs-inventory.md`、`agy-swarm-backup`、choice-ui 备份、`installed-pre-020`、`agy-upstream-040` | 先选 durable 归档位置和回滚保留窗口，再清理本地过程副本；不能把“Git 有源码历史”当成 tgz/截图已有归档。 |
| C9 | `N:\art-ref`、`N:\art2` 头像源素材与来源记录 | 由维护者选择**合规归档**；不作为普通垃圾，也不直接放进公开附件。公开再分发前仍需核对上游 NOTICE 与各原作者要求。 |
| C10 | 临时 probe / ASAR / test 脚本和 merge-check 输出 | 若仍是唯一复现入口，先收编到正式工具或归档；确认已由正式工具与文档取代后才删除。 |

清理范围只覆盖已点名且明确关联本项目的条目；其他项目、npm/pnpm 缓存、认证目录和系统目录均未获审计或删除授权。

## 9. README / TESTING 事实修正记录

> 本节是 **0.6.x 的历史修正记录**，不是 0.8.5 的当前版本号或待办。当前安装包、自动组队、Remote 参数与验收边界以 `README.md`、`TESTING.md` 和 `ARCHITECTURE.zh.md` 为准。

| 文件 | 改前 | 改后与依据 |
| --- | --- | --- |
| `README.md` | 安装示例为 0.4.1。 | 改为 0.6.3，与 `package.json` 一致。 |
| `README.md` | 验证者默认继承被验证 worker 路由。 | 改为继承协调者路由；依据 `runtime.js` 构造 `defaultRoute` 与 `board.js plan()`。 |
| `README.md` | 当前头像被写成“无位图、六种纯矢量、未内嵌第三方图”。 | 改为 11 张内联 WebP + 矢量兜底，并保留素材权利限制；依据 `lib/avatar.js`、`assets/avatars/` 和头像测试。 |
| `README.md` | 空闲提醒写成固定 30 秒。 | 改为 `quietMs` 可配、默认 30 秒；依据 `config.js` 与 patch 默认值。 |
| `README.md` | 自动匹配边界和 0.6.3 变更未说明。 | 补字面量子串、多规则并集、无命中 followup、开发文档入口及 0.6.3 空标题行修复。 |
| `TESTING.md` | 安装示例为 0.2.0；页签写“通信”。 | 改为 0.6.3 与当前「讨论板」。 |
| `TESTING.md` | 暗示只拿发布 tgz 也能安装开发依赖后跑测试，且打包段称包内有测试。 | 明确必须 clone 源码；0.6.3 dry-run 证明包内无 `test/` / `tools/` / `docs/`。 |
| `TESTING.md` | “18 项真实浏览器”口径含混，主套件没有当前计数。 | 记录主套件 121/107/0/14，以及 browser 文件 18 = 4 静态 + 14 Edge 的实跑结果。 |
| `TESTING.md` | 离线 harness 段把布局参数写成 `internal/host`。 | 改为 `internal/page`；依据 `tools/preview/render.mjs` 的参数白名单，并实跑 `page` 布局确认可用。 |

## 10. 下一会话最短接续清单

```text
1. 读取 git status、最终 docs commit、用户真机观感反馈。
2. 若改实现：先跑主套件与真实 Edge，再决定版本号和发布说明。
3. 重新打包，不沿用本次文档修改前的 dist tgz。
4. 运行 install-local（自动备份 profile 并迁移旧身份），重启同一 DSH，按 TESTING 验收；手工回滚使用安装输出里的 install-<时间戳> 备份。
5. push 超时先 ls-remote；gh 超时先 release view；恢复正确 GH_CONFIG_DIR。
6. 更新 461473105，attach，verify --hash，截图与下载 SHA-256 回环。
7. 等只读清理清单 + 用户确认后，才删除旧文档和过程产物。
```
