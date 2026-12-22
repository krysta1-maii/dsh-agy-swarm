# CHANGELOG

> 关系图节点自 0.5.2 起为圆形；本文件 0.5.2 之前的条目只记录当时的实现，不代表现状。

## 0.9.47 · 2026-12-22 · 正式版

**自动组队太贵了：先派工再重排，近六成派工没有任何产出。**

真机实测（kimi 那个 session，22 个板）：38 人次派工里 **23 人次（61%）没有任何报告或评审产出**。最荒唐的一次是「你没提交git和发 confluence 吗？」——`confluence` 里的 `ue` 命中了「前端」规则，自动开出整套 **5 个 `reasoningEffort: max`** 的 worker 去回答一个是非问句。

- **短拉丁关键词改按词边界匹配。** 纯 ASCII 且 ≤4 字母的词（`ui`/`ue`/`ux`/`css`/`api`/`bug`/`test`/`docs`）用「非字母数字」边界匹配；中文关键词仍走子串。`ue` 不再命中 confluence/queue/value，`test` 不再命中 latest；长词（`frontend`）保持子串语义，`frontend-ui` 照样命中。
- **问句不自动派工。** 以 `?` 结尾或含「吗」「呢」的 objective 在自动路径降级为 followup，由协调者自己判断。只在自动建队路径生效——显式 `/swarm` 是用户的明确意图，不受影响。
- **一句话确认不再新开一轮。** 整句匹配「继续/对/做/发/重启了/我发了」这类（≤16 字、允许尾部标点）且已有板时直接跳过自动开板。22 个板里有 15 个是这么来的、一个 worker 都没派。不做前缀匹配：「对账单做一下」是任务，不会被误判。
- **规则命中改为「先提案」。** 规则只把候选名单写成一份提案帖并写进协调者的系统提示，由它在同一回合决定：确实需要并行且每人有可独立交付的产物才 `swarm_assign`（并补 `owns`/`acceptance`），问句、状态汇报或一个人更快就不派工。预检流程（路由校验、取消、换轮、容量）完全没动，只有「落成员」换成「落候选名单」；显式 `/swarm` 仍然直接派工并激活。
- 配置层同步收紧（不在包里，改的是 profile）：删掉「前端 · 前后端协同」规则里 `UI/UE/UX/页面/样式/按钮/布局/配色/间距/交互/响应式/组件/CSS` 这些宽词，只留 `前端`/`frontend`/`界面改版`。
- 验证：`npm test` **434 项全部通过**（真 Edge 全开）；`npm run release:check` 三道全过。改了 4 条钉住「直接派工」的旧契约用例。

## 0.9.46 · 2026-12-22 · 正式版

**协调者头像一直是 DeepSeek，不跟随主会话模型。**

- 协调者的 `route.model` 本来就是主会话当前模型——`src/board.js` 的 `openBoard` 用 `root.model.current()` 写进去。但渲染层有三处把它压成 0 号（DeepSeek 鲸鱼娘）：`avatarSvg` 的 `opts.coordinator ? 0`、`normalizeSeed` 里的 `seed !== 'coordinator'` 例外、以及 `Avatar` 先传数字种子（数字在 `normalizeSeed` 里又先于模型返回）。主会话换成 kimi / minimax 之后，协调者仍是 DeepSeek。
- 改为**模型优先**：`normalizeSeed` 先认模型再回退数字种子，`avatarSvg` 只在认不出模型时才用 `opts.coordinator` 兜底 0 号。无模型或未知模型时行为与以前一致。
- 端到端实测（预览夹具，只改 `coordinator.route.model`）：三个模型产出三个不同位图——kimi 的 `href` 长度 21063、deepseek 18895（正是硬编码的 `AVATAR_BITMAPS.deepseek`）、minimax 23431；渲染出来协调者从蓝发鲸鱼娘变成白发 Kimi 角色。
- 顺带清掉「协调者固定 0 号」的过时说法：`lib/avatar.js` 注释、`docs/avatars-zh.md`（表格 + 说明）、`docs/whale-pod-ui-zh.md`、预览夹具的示例帖文、头像对照表标题。CHANGELOG 的历史条目按惯例不改。
- 测试：`avatar.test.mjs` 原先把旧行为钉死（协调者带 opus 也必须等于 0 号），改成断言协调者与同模型普通成员同头像、且不等于 0 号，并补 minimax（只能靠模型匹配命中）；`client.test.mjs` 里那条同义反复的断言改成真正的回归守卫。
- 验证：`npm test` **429 项 400 通过 / 0 失败 / 29 跳过**；真 Edge 全开（`SWARM_PREVIEW_BROWSER_TEST=1`）**429 项全部通过 / 0 失败 / 0 跳过**；`npm run release:check` 三道全过。

## 0.9.45 · 2026-12-19 · 正式版

**头像本身已经是圆的，但外面那圈蓝框还是圆角方框。**

- 那圈是 `.agy-hex-node.coordinator .agy-hex-avatar` 的 `box-shadow`，而 `box-shadow` 跟着 `border-radius` 走——`border-radius` 在 SVG `<foreignObject>` 里正是 0.9.43 实测到的那条退化路径。
- 第一版改用「绝对定位伪元素 + `clip-path`」画圆环，预览里是对的，但 `inset:-4px` 把包裹层撑出 4px 横向溢出，**420px 窄栏那条真实 Edge 用例直接挂掉**（`agy-hex-avatars` 78 > 74）。这是我引入的回归，已放弃该方案。
- 最终改为在 `HoneycombNode` 里按每个头像的位置渲染**原生 SVG `<circle class="agy-hex-ring">`**，放在 `foreignObject` 外、与节点圆同级：原生 SVG 圆不走那条退化路径，也不占 HTML 布局。半径 = `avatars.size / 2 + 3`；协调者常亮，hover / focus-visible 时其余节点点亮。
- 验证：`npm test` **429 项 400 通过 / 0 失败 / 29 跳过**；真 Edge 全开（`SWARM_PREVIEW_BROWSER_TEST=1`）**429 项全部通过 / 0 失败 / 0 跳过**（420px 溢出用例恢复通过）；`npm run release:check` 三道全过。预览渲染确认圆环为正圆。**真机效果需重启 DSH 后确认。**

## 0.9.44 · 2026-12-19 · 正式版

**选中节点时那个罩住「节点+标签」的矩形焦点框。**

- 节点是圆的，但选中时会出现一个罩住节点 + 标签的直角矩形。根因：图节点是带 `tabindex` 的 SVG `<g>`，`.agy-swarm [tabindex]:focus-visible{outline:2px solid …}`（特异性 0,3,0）会给它画外接盒矩形，压过了 `.agy-graph-node{outline:none}`（0,1,0）。
- 补一条 `.agy-swarm .agy-graph-node[tabindex]:focus-visible{outline:none}`（0,4,0）关掉矩形框，焦点指示交给已有的 `.agy-graph-node:focus-visible .agy-hex-avatar` 圆环。
- 预览夹具实测（聚焦后）：`activeElement` 是节点、`matches(':focus-visible')` 为 true、`outlineStyle` 为 `none`、包裹层 `box-shadow` 变为 `0 0 0 3px` 且 `border-radius` 为 `50%`。
- 验证：`npm test` **429 项 400 通过 / 0 失败 / 29 跳过**；真 Edge 全开（`SWARM_PREVIEW_BROWSER_TEST=1`）**429 项全部通过 / 0 失败 / 0 跳过**；`npm run release:check` 三道全过。

## 0.9.43 · 2026-12-19 · 正式版

**图节点头像在真机上不是正圆——`<foreignObject>` 里的圆角裁剪退化了。**

- 0.9.42 把头像统一成 `border-radius:50%` 之后，成员卡头像确实是正圆，但**图节点头像在真机上仍是圆角方框**。根因：图节点的头像渲染在 SVG `<foreignObject>` 里，真机 Electron 的 Chromium 对 `foreignObject` 内的 `border-radius` + `overflow:hidden` 圆角裁剪走了退化路径，渲染成圆角矩形；预览夹具用 Edge，同一份代码渲染成完美正圆。
- 判别依据（都在真机实测）：成员卡头像（普通 HTML）12 倍放大是正圆；图节点头像（`foreignObject` 内）6 倍放大是圆角方框，四边平、圆角约占边长 25%；真机工具条容器有圆角，说明 CSS 确实是 0.9.42，不是旧包。
- 改法：给 `.agy-avatar` / `.agy-hex-avatars .agy-avatar` / `.agy-avatar-user,.agy-avatar-monitor` 加 `clip-path:circle(50% at 50% 50%)`——与 `border-radius`+`overflow` 是两条不同的合成路径，`border-radius` 保留作兜底。
- 副作用：头像自身的 2px `box-shadow` 白边会被 `clip-path` 一并裁掉（浅色底上几乎不可见）。
- 验证：`npm test` **429 项 400 通过 / 0 失败 / 29 跳过**；真 Edge 全开（`SWARM_PREVIEW_BROWSER_TEST=1`）**429 项全部通过 / 0 失败 / 0 跳过**；预览夹具 16 方向射线探针实测 72/72 正圆。**真机效果需重启 DSH 后确认**——预览夹具无法复现 `foreignObject` 的退化行为。

## 0.9.42 · 2026-12-19 · 正式版

**阶段 2：关系图首屏只落进一两个节点、6 处被 token 迁移弄丢的圆角、头像三种形状并存。**

- **关系图面板首屏只看得见 1–2 个节点。** 根因不在写死的坐标，在分支判据：`buildHoneycomb` 只在 fullscreen 时才传 `box`，面板走 compact 单列分支（viewBox 只有 360 宽、节点直径占 52%），而 compact 的判据是**图卡自身宽度 < 640**（不是窗口宽度）——600px 面板必然命中，7 个节点竖排成 3077px。改成面板也传 `canvasBox`，与全屏共用 `fullscreenGrid`（按宽度选列数、节点直径取能放下且可读的最大值）。实测 600px 面板图区 3077px → 586px、7/7 节点首屏可见；1020px 面板图区 936×852、7/7 可见、无横向溢出。
- **新布局引入的缺陷一并修掉。** 右上角缩放/全屏工具条是绝对定位浮在画布上的（`top:12px` + 约 38px 高），节点排密后会压住右上角那个。`fullscreenGrid` 的上内边距 8 → 52，实测最顶节点 `top=57` > 工具条底边 50。
- **6 处 `border-radius` 被 token 迁移弄丢。** 上一轮收敛圆角时只删了属性名、值留在原地（`var(--dsw-radius-sm,8px)` 之类），变成没有属性名的声明，浏览器直接丢弃——**CSS 不报错，所以一直没被发现**。受影响：首字母头像、未读徽标、协作图/提及图切换容器、缩放工具条容器、帖子头像、成员卡头像按钮。全部补回 `border-radius:`。
- **头像统一为圆形。** 此前三种形状并存：token 方框（sm/md）、5px、50% 圆——成员卡是方框、图节点是圆、运行中停靠栏是 5px。统一为 `50%`（改 8 处，另 4 处本来就是 50%）。图节点那条测试本来就断言头像必须是 50%，这次是让它更一致。
- 验证：`npm test` **429 项 400 通过 / 0 失败 / 29 跳过**；真 Edge 全开（`SWARM_PREVIEW_BROWSER_TEST=1`）**429 项全部通过 / 0 失败 / 0 跳过**；`npm run release:check` 三道全过。
- 一条断言跟随刻意变更：`whale-ui` 里钉死的 `buildHoneycomb` 调用签名改为 `box: canvasBox`。

## 0.9.41 · 2026-12-19 · 正式版

**设置页两处粗糙点：选中指示器语汇错位、模型黑名单要手打。**

- **选中指示器的语汇错位且不一致。** 任务类型卡是多选（`aria-pressed`），却画成圆圈——圆圈是单选语汇；团队模板卡是单选（`role=radio`），压根没有指示器，只换边框底色。改成多选用圆角方框 + 勾、单选用圆圈 + 圆点，两类都常驻（选中前就看得见可点）。勾和点改用 CSS 画，不再依赖字体里的 `✓` 字形。语义不变：`aria-pressed`、`role=radio` + `aria-checked`、roving tabindex 与方向键导航都没动。
- **模型黑名单要手打 `provider/model`。** 4 行 textarea，大小写敏感、打错静默无效；而同一页下方的「团队模型」早就是 Provider→模型两级下拉，两种录入方式并存本来就别扭。改成 Provider 下拉 + 模型下拉 + 「加入黑名单」，已屏蔽项渲染成带删除按钮的 chip。wire 格式不变（仍是 `string[]` 的 `provider/model`）。
- **两个刻意保住的边界**：已有的条目一律原样显示成 chip——黑名单里可能留着目录里已不存在的旧模型，必须照样看得见、删得掉；目录不可用（没有 Provider，或该 Provider 拉不到模型）时退回文本输入，避免在降级状态下彻底没法加。**不做「提前屏蔽目录里还没有的模型」**：目录里没有的模型在 UI 里本来也选不到，屏蔽它是空操作。
- **顺带修掉一处文案错**：黑名单的 Provider 下拉首项原本显示「继承协调者模型」（那是团队模型那行的占位语），现在是「选择 Provider」。
- 验证：`npm test` **429 项 400 通过 / 0 失败 / 29 跳过**；真 Edge 全开（`SWARM_PREVIEW_BROWSER_TEST=1`）**429 项全部通过 / 0 失败 / 0 跳过**；`npm run release:check` 三道全过。
- 一条断言跟随结构变更：黑名单不再是 `Field` + `textarea`，测试改为直接驱动 `BlockedModelPicker`。

## 0.9.40 · 2026-12-19 · 正式版

**设置页保存条：滚到文档底不再浮空，干净态不再占位挡内容。**

- **滚到文档底时保存条浮空 87px。** `.agy-settings` 的 `padding-bottom`（88px，窄屏 140px）在保存条的 **sticky 包含块内部**——滚到文档底时包含块底边比视口底高 88px，条被顶到 `y=752 h=61`（1282×900 实测），下面留一条空白。0.9.39 的 P0-4 把 `bottom` 从 8px 改成 0px，只在「下面还有内容」时成立，滚到底就露馅。`padding-bottom` 归零后，脏态条滚到文档底也贴住视口底（`y=839 h=61`，底边 900 = 视口高）。
- **干净态仍常驻 61px 挡内容。** 「配置已同步」+ 两个禁用按钮，滚动中途盖住「三步创建鲸群团队」卡片的正文，也就是用户正在配置的任务类型/团队模板选择器。改为干净态不渲染保存条。
- **保存条被移除时焦点会退回 BODY。** 脏 → 干净那一刻（点完「保存配置」或「重置」），焦点原本落在已被移除的按钮上。改为交给 `role=status` 的「已保存」状态；没有状态时退到页面标题（`tabIndex=-1`）。实测保存后 `document.activeElement` 是 `DIV.agy-status`，不是 BODY。
- 验证：`npm test` **429 项 400 通过 / 0 失败 / 29 跳过**；真 Edge 全开（`SWARM_PREVIEW_BROWSER_TEST=1`）**429 项全部通过 / 0 失败 / 0 跳过**；`npm run release:check` 三道全过。
- 断言跟随刻意变更，不是放宽检查：`savebarActions` 1 → 0（新增 `savebar === null`）；`settingsPaddingBottom` 88px / 140px → `0px`；窄屏用例改成先 `focus:'save'` 致脏再滚到底，并把 `y + height <= 720` **收紧**为 `=== 720`；保存后 `idleButtons > 0` → `=== 0`，并**新增**焦点落在 `agy-status` 的断言。

## 0.9.39 · 2026-12-18 · 正式版

**第一轮 UI 优化：四条 P0 功能缺陷 + 视觉取值收敛。** 依据 `docs/ui-design-review-2026-12-18.md`（三个独立成员评审 + 独立验收）。

- **P0-1 完成度圆点的对勾看不见。** `.agy-completion-check` 的背景被写成成功绿、文字色也是成功绿，✓ 与底色同色；而且 `0 / N` 时也是绿色，读起来像「已完成」。改成三态：0 完成是空心灰环、部分完成蓝环、全部完成才填绿。
- **P0-2 展开按钮没有可访问名称。** 工作线卡与成员卡的展开按钮把文字 `display:none`、图标 `aria-hidden`，只剩 `aria-expanded`，读屏只念「按钮，折叠」。补 `aria-label`（含成员名）。
- **P0-3 讨论板空态的死按钮。**`emptyAction` 恒传「清除筛选」，0 帖的新板也会出现一个点了没有任何变化的按钮。改为只在该板有筛选时才给。
- **P0-4 吸底浮层没有阴影。** 发帖框与保存条的 `box-shadow` 用背景色混合当颜色，在灰底上等于没有；保存条还浮起 8px 切断内容。改用带方向的真实投影，保存条改贴底通栏。
- **视觉层收敛到宿主词汇**：进度条默认业务蓝、仅完成态用成功绿；页签选中下划线改 `--dsw-alias-link`、字重 700→500、间距 12→20px、高度 42→40px（对齐宿主 Timeline）；回放滑轨从原生近黑实心条改自绘 4px 浅轨 + 12px 圆钮；字号 `11.5/12.5/9/19/26px` → `11/12/10/20/21px`；字重 `650/550/750` → `600/500/600`（30 处）；圆角 `7px/9px` → `--dsw-radius-md` / `--dsw-radius-sm`。
- **修掉 3 个插件自造的 CSS 变量名**（宿主零定义零引用，长期靠兜底值硬扛）：`--dsw-alias-radius-md`（5 处）、`--dsw-alias-state-warning-primary`（4 处，拼错，真名 `state-warn`）、`--dsw-mono-font`（1 处）；等宽字体统一走已定义的 `--dsh-font-family-code-default`，模型名那行不再掉到 Courier New。
- **同时纠正一处自己的误判**：初稿称「5 个宿主变量根本不存在」，实现时逐个核对宿主**引用**次数后确认，`--dsh-content-font-size`（宿主引用 79 次）与 `--dsw-font-mono`（18 次）是运行时注入的契约名，不是插件写错——真正自造的只有 3 个。文档已更正。
- **预览器补上侧栏模式**：新增 `--side` 与 `--panel`，视口保持真实窗口宽度、面板固定宽度，`@media (max-width:700px)` 不再因为「视口=面板宽」而误触发。此前所有离线预览图都是主区形态，与真机（1282 窗口里 600 面板、2560 窗口里 1020 面板）不等价。
- 验证：`npm test` **429 项 400 通过 / 0 失败 / 29 跳过**；`npm run release:check` 三道全过。前后对比图见 `N:\pi-tmp\whale-ui\round1\compare-*.png`（600px 侧栏，等价真机）。

## 0.9.38 · 2026-12-17 · 正式版

- **补上第 12 个角色：MiniMax。** 配置里加了 `moma/minimax-m4` 之后才发现，11 张立绘对应 11 个模型，**minimax 不在其中**——认不出模型就退回按成员名字哈希，于是同一个模型出来的成员各自顶着别人的立绘（`glm` 的、`kimi` 的），正是代码注释里说要避免的「对应关系错乱」。
- **素材取自上游 MIT 的那一套。** 现有 11 张来自 `ctf/renderer/assets/avatars/`（上游 NOTICE 明确**不在 MIT 内**）；MiniMax 只存在于上游顶层 `art/outfits/elevator/MiniMax/`（第 10 集起的新形象集，按上游说明属于 MIT）。所以本目录现在**两种许可并存**，`NOTICE.md` 与 `docs/avatars-zh.md` 都写清了哪张是哪种、再分发时分别对待。
- **取景按现有风格处理**：源图是 720×1080 级的全身白底立绘，现有 11 张是「头肩特写 + 深蓝底」。做法是裁 360×360 头肩方图 → **只从四角漫水填充**把连通的白底换成与其余一致的 `rgb(17,34,56)`（不碰角色身上的白色）→ 256×256 WebP q86（17.1 KB，与最大的 `opus` 17.2 KB 相当）。裁切位置对着 24/32/48/64/96px 实际尺寸比对过：鹿角、耳朵、脸三个识别点都在框内，小尺寸也看得出是谁。
- **一个不能想当然的细节**：`MEMBER_COUNT` 原本是 `AVATAR_VARIANTS.length - 1`。直接把 minimax 追加进变体表会让它变成 11，**所有按名字哈希的成员会整体换一遍头像**。已改成常量 10 并写明理由——`minimax` 只通过模型匹配命中，不参与名字哈希。回归里钉死了这条（种子必须落在 1..10、不带模型时不得命中 minimax）。
- **顺手纠正一个自己踩的坑**：第一次改完只跑了 `tools/sync-wire.mjs`，而真正把 `lib/avatar.js` 同步进 `lib/client.js` 的是 `tools/sync-avatar.mjs`——两者都在 `npm run check` 里，单独跑错那个会让「本地改了、浏览器端没改」静默通过。已按正确流程同步，`client.js` 的头像区块现在含 minimax。
- 验证：`npm test` **429 项 400 通过 / 0 失败 / 29 跳过**（新增 1 条 minimax 映射与哈希稳定性回归）；`npm run check` 头像区块一致；位图合计 170,742 字节，仍在 300KB 预算内。

## 0.9.37 · 2026-12-17 · 正式版

- **用测试目录 + `git init` 实测 `repositoryOf` 的四种形态**：普通目录 → null；**只 `git init`、一次提交都没有 → 识别为仓库**（说明门禁在首个提交前就放行，可接受——worker 的提交会成为首个提交）；有提交的仓库 → 仓库；**仓库里的子目录 → 返回父仓库**（符合 git 语义）。判据可靠。
- **实测顺带暴露一个我原先没想到的缺口：门禁只查协调者的工作目录。** worker 可以用 `cwd` 指到仓库之外，那种情况下「有版本控制」只是协调者那一侧的表象，实际产物依然无处落地。现在 **派活与收队两侧都逐个检查 worker 的 `cwd`**，报错点名是哪个成员指到了哪里。
- **#1 做成了「读 reflog」，而不是装 git hook。** hook 要写进用户的 `.git/hooks`，会和已有 hook 冲突，代价远大于收益。改成收队时只读检查：轮次开始之后 reflog 里若出现 `reset: moving to …` 或 `commit (amend) …`，要求用 `rewrite_reason` 说明（≥8 字符，记进 `finish` 事实），否则拒绝收队——这正是那次事故的证据形状（`git reflog` 里两行：`reset → 80fc979`、`commit (amend) R1R3`）。
- **写这条检查时踩到一个真 bug 并修掉了**：reflog 的 `%cd` 只到秒，而轮次开始时间是毫秒，**同一秒内发生的改写会被算成「早于轮次」而整条漏掉**（实测：板子建于 `.602s`，同秒内的 amend 记成 `.000s` 被过滤）。下界改为回退不到一秒，代价是最多少算 1 秒之前的一条，换来不漏检；补了一条「同一秒内不能漏检」的用例钉死它。
- **#3 不做**（不拦自动建队）：拦了会把非仓库目录里的研究类回合全部打死，包括日常使用本身。保留「收队必须显式交代」作为兜底，并把它记为设计边界。
- 验证：`npm test` **428 项 399 通过 / 0 失败 / 29 跳过**（新增 3 条：worker 越界 cwd、reflog 改写、同秒边界）；`npm run release:check` 三道全过。

## 0.9.36 · 2026-12-17 · 正式版

- **一次真实事故的直接原因，是我们提示词里那半句话。** 另一个会话在共享工作区里跑开发：一个 worker 提交后又 `--amend`，把**别人已经 staged 的文件**卷进了自己的提交；发现后用 `git reset` 回基线重来，**把另一个 worker 的提交从分支上抹掉了**，而对方不知道自己的提交已经消失。内容没丢（`reset` 默认 mixed 不动工作区），但提交身份没了、分支历史被改写。
- **我们写了什么**：`run git add and commit with a clear message`。**没限定只加自己 `owns` 的路径**——在多人共享同一个索引、同一条分支的目录里，这就是 `git add -A` 的起点。事故复盘的五条禁令里，第一条正是「只 add 自己 owns 的精确路径，禁 `-A`」。
- **现在写进两侧提示**：worker 侧「只 stage 自己 owns 的精确路径（不要 `git add -A`，也不要 `git add .`）；共享工作区里**禁止改写历史**——no `--amend`、no `git reset`（任何形式）、no `rebase`、no `checkout -- .`；撤暂存用 `git restore --staged <path>`；提交写错了就再提交一条说明；断言范围用 `git show --stat <sha>`，不要用 `base..HEAD`，因为 `base..HEAD` 里还有别人的提交」。协调者侧同样约束自己的收队提交，并点明 `reset` 可能悄悄抹掉一个作者都不知道已经消失的提交。
- **为什么这是插件的责任**：`--amend` 与 `git reset` 默认「索引和分支是我一个人的」——这个假设只在独占分支上成立。而本插件的**默认模式就是共享目录**，等于把五个 agent 放进一个假设失效的环境里，却只教了它们 `git add`。
- 验证：`npm test` **425 项 396 通过 / 0 失败 / 29 跳过**（新增 1 条锁住两侧措辞）；`npm run release:check` 三道全过。

## 0.9.35 · 2026-12-17 · 正式版

- **一整夜的项目开发可以在没有版本控制的目录里做完，事后什么都没留下。** 这不是假设：另一个会话用鲸群做了一夜开发，**全程没有 `git init`**，于是没有 diff、没有回滚、没有提交，worker 的「必须提交」、合并线冒烟、`owns` 冲突检测全部无处落地——而所有门禁都静默通过。
- **根因**：0.9.23 起的整套提交纪律默认「已经有仓库」。没有仓库时它不会报错，只是什么都不做。0.9.29 曾把「推断不出仓库」改成拒绝收队，但只要协调者把 `seam_repo` 指向别的仓库（比如插件仓库）就能满足门禁——这也正是 S-4 残余风险。
- **修法（按用户要求放在派活时，而不是收队时）**：`swarm_assign` 现在会先问会话工作目录属于哪个仓库；拿不到仓库时**直接拒绝派活**，并给出两条出路——先 `git init` 并完成首个提交，或者传 `no_repo_reason`（≥8 字符）说明这轮为什么不需要版本控制，理由记进会话语境。**收队时的同一检查保留为兜底**（`swarm_finish` 的 `no_repo_reason`，写进 `finish` 事实）。
- **为什么不猜「像不像写代码」**：启发式必然漏判，而这次失手的恰恰是规则模板批——它们结构上没有 `owns`、没有验收项，看起来像「轻量任务」。改成声明式门禁后，研究类回合只需一句话，真在写代码的回合就必须先建仓库，否则得撒谎——而撒谎会被记进板史。
- **自动建队那条路没有人可以拦**（它在用户消息到达时自动起，协调者还没介入），所以改为在协调者拿到的指引里强提示：指出工作目录不是仓库、要求先把 `git init` 与首个提交做掉、否则本轮产物既无法评审也无法回滚、且收队时必须解释。
- 验证：`npm test` **424 项 395 通过 / 0 失败 / 29 跳过**（新增 3 条：派活门禁拒绝且不写板、理由过短同样拒、自动路径提示在仓库里保持安静）；`npm run release:check` 三道全过。

## 0.9.34 · 2026-12-17 · 正式版

- **自动建队的简报里，结构上就不可能有验收项和归属——现在这件事会被明确说出来。** DSH 0.3.0-rc.3 上重启后跑了一轮实测，一位成员从 `cordis.patch.yml` 反查到：这一批的简报是规则模板逐字下发的，`resolveAutoAssignment` 返回的 worker 只有 `name/brief/displayName/route/group/cwd`，**`config.js` 的 `normalizeWorker` 里根本没有 `acceptance` 与 `owns` 这两个字段**。也就是说按规则自动建的每一批，交付都无法机器验收——这正好绕开了 0.9.11 起反复加固的那套契约。
- 处置：**不废掉自动建队**（快速开局是特性），也不偷偷给它加 schema（那是产品决定），而是把「这批没有可检契约」写进协调者拿到的那段指引：点名是哪几个成员、说明没有验收项与归属、并提示需要真契约时用 `swarm_manage revise` 补。**故意不发成帖子**——那会移动板上帖号，打乱所有按编号引用的地方；第一次尝试正是这么撞的，一串用例全红。
- **顺带修掉两处自己文档里的过期说法**（外部评审在核对时逐条复现出来的）：`TESTING.md` 里「当前正式版为 0.9.0」从 0.9.0 一路留到 0.9.32；「发布 tgz 不含 `test/` 和 `tools/`」也不准——发布包实际含 `tools/guard-shortcuts.mjs` 与 `tools/browser-check.mjs`（发版闸门要用）。前者改成指向 CHANGELOG 顶部并写明「这里不写死版本号」，后者改成准确描述。
- 验证：`npm test` **421 项 392 通过 / 0 失败 / 29 跳过**（新增 1 条：纯模板批必须点名、有契约时不得噪声、只有 `owns` 缺 `acceptance` 时不触发）；`npm run release:check` 三道全过。

## 0.9.33 · 2026-12-16 · 正式版

- **只改一个链接：致谢里的账号写错了。** 0.9.32 的 README 与 CHANGELOG 把贡献者写成 `@starrim`（那是他的 git 署名），但他的 GitHub 账号是 **`starrimly`**——写出去的链接指向一个不存在的页面。发现方式是合并后用 `gh pr view 1 --json author` 核对真实登录名，而不是照抄 commit 的 `%an`。零代码改动。
- 顺带确认了一件用户问过的事：**GitHub 的 Contributors 列表是自动的**，按提交邮箱统计，不存在的「手动加成员」这一步。`gh api repos/tigaly/dsh-agy-swarm/contributors` 现在返回 `tigaly 215` 与 `starrimly 1`，即合并保留原作者身份后自动出现。
- 验证：`npm test` **420 项 391 通过 / 0 失败 / 29 跳过**；`npm run release:check` 三道全过。

## 0.9.32 · 2026-12-16 · 正式版

- **对话流里的「运行中子智能体」状态行**（外部贡献：[`@starrimly`](https://github.com/starrimly) 的 [PR #1](https://github.com/tigaly/dsh-agy-swarm/pull/1)）。注册在 `conversation.input.dock` 槽位上：常驻显示正在跑的子代理数量（有 `working` 成员时文字带描边扫光），展开后列出成员、按 `working > paused > started` 排序，点一行直接跳到那个子代理的会话；`paused` 的单独计数显示。优先把自己挂到对话流 `[data-chat-flow]` 末尾，节点不存在时回退到 dock 内，卸载时清理 host 与 MutationObserver。
- **合入前核过的**（不是"CI 绿就合"）：
  - `conversation.input.dock` 槽位在运行时真实存在，且 PR 用到的 props 与槽位 `standardProps` 对得上；槽位文档里「fixed overlay 必须 portal 到 body」的要求，PR 用 `require('react-dom').createPortal` 实现——这个 bundle 本身就是 `window.__ModuleLoader__.load({factory: require => …})`，master 里已有 3 处 `require('react')`，所以 portal 路径不是死代码。
  - `inject()` 是既有 API（master 的 5004/5360/5368 同形），PR 复用了已有的 `openWhale` / `onScreenSession`，`getSessions` 包了 try/catch 并在缺失时降级到 `useProjection`。
  - `npm test` **419 项 390 通过 / 0 失败 / 29 跳过**（较 master +6，无回退）；sync-wire 一致性通过（`lib/client.js` 内联副本未被破坏）；GUARD PASS（无断言削弱、无 skip/only、未删测试）；真 Edge **43/43**；lockfile PASS。
  - 该 PR 顺带把 `test/client.test.mjs` 里的注册数从 7/12 更新到 8/13——这是新增一条注册的必然结果，不是弱化断言。
- **README 增加「外部贡献」小节致谢**；GitHub 的 Contributors 列表按提交邮箱自动统计，合并保留原作者身份后会自动出现，不需要手动加成员。
- **顺带修掉一个既有缺陷：兜底推送工具不认合并提交。** 合完 PR 跑全量时 2 条 `api-push` 用例红了，原因不是 flaky——`tools/api-push.mjs`（github.com:443 不通时改用 REST API 推送的兜底路径）在 `collectLocal` 里写死 `parents.length !== 1` 就抛「只支持单父提交」。**每次 `--no-ff` 合 PR 都会造出双父提交，也就是兜底工具最需要它的时候恰好不可用。** 现在支持多父：树以第一父为 base 重建，`parents` 数组原样交给 GitHub 的建提交接口；根提交仍拒绝（没有父提交可算 base）。新增一条用真实 git 造 `--no-ff` 合并的用例，断言 plan 带出两个 parent 且改动面以第一父为基准。
- 已知边界：预览 harness 只验证 `lib/client.js` 在合成环境下的行为，**「在真实 GUI 里长什么样」无法用它证明**；这条仍是上线后靠眼睛确认的部分。另外该状态行的 `order: 20` 与内置 `timeline`、`queue` 同序，三者相邻渲染。
- 验证：`npm test` **420 项 391 通过 / 0 失败 / 29 跳过**；`npm run release:check` 三道全过（guard 基线 `v0.9.31`、真 Edge 43/43、lockfile）。

## 0.9.31 · 2026-12-16 · 正式版

- **委派是干净上下文，这条纪律写进规则并钉进代码。** 鲸群从第一版起就用 `provider: 'spawn'`，成员**从来没看过协调者的对话**；但这只是「反正一直这么做」，规则里一个字都没有。用户问起才发现：换成 fork 也照样能跑，而没人会察觉。
- **两个 provider 是两套不同契约**（`app.asar` 里读到的实现）：`SpawnInProcessProvider` 的 `inheritsParentContext = false`——注释原文是 *"a spawned child starts fresh … it never sees the parent conversation"*；`ForkInProcessProvider` 的 `inheritsParentContext = true`。分叉点由 `forkAsOf = currentProvider().inheritsParentContext ? parent.session.seq : void 0` 决定，spawn 拿到 `undefined`。
- **为什么 fork 在这里是错的选择**：它继承的不只是事实，还有**协调者的结论和错误**。一个 fork 出来的 verifier 读的是我的推理而不是工件，它签的 pass 属于伪独立——今晚四个真问题（全量全绿但工具全断、门禁空转、缺失分支、数字取自旧快照）全是「子代理没有我的前提」才发现的，继承前提的那个不会去质疑。
- **规则原文**：成员在全新上下文里运行、永远看不到本对话，所以简报必须自包含；需要对话里已知的信息时，**把它摘进简报，而不是 fork 上下文**——你知道自己压掉了什么；**fork 出来的意见永远不能算独立验证**。
- **结构性回归**：新增 `test/fresh-context.test.mjs`，直接读 `src/runtime.js` 断言 `startActivation` 用的是 `provider: 'spawn'`、全文件不出现 `provider: 'fork'`、且缺 provider 时必须显式失败（`getProvider('spawn')`）——策略管不到代码，这条管得到。
- **顺带修掉发布闸门的一个结构性脆弱点。** 出闸时浏览器检查红了 29 条，报 `React UMD files were not found`：`findReactUmd` 的搜索路径最后一条是 `N:\pi-tmp\swarm-preview-deps`，而 AGENTS.md 要求「任务收尾把 `N:\pi-tmp` 清掉」——**闸门依赖的目录正好是规则要求清理的临时卷上目录**，清一次就红一次，只能靠重新 `npm install` 糊过去。现在把 `react@18.3.1` / `react-dom@18.3.1` 收进仓库自己的 devDependencies，搜索顺序里 `node_modules` 那条会命中，**闸门自包含，不再依赖外部临时目录**（真 Edge 43 条随即全过）。
- 验证：`npm test` **413 项 384 通过 / 0 失败 / 29 跳过**（新增 2 条：一条锁协调者措辞，一条锁 provider 名字）。

## 0.9.30 · 2026-12-16 · 正式版

- **只发改版说明里的两个数字，因为那是发版面。** 0.9.29 的验证行写的是 `410 项 381 通过` / `seam 三件套 20/20`，而**提交进去的树实际是 411/382 和 21/21**——成员在提交前把第 13 条用例（`PATH` 指向空目录模拟 git 不可用）加进了工作树，我的数字取自那次之前。**这已经是今晚第二次犯同一个错**（0.9.15 也是数字取自旧快照）。
- 顺带把那条用例的价值记下来：新报错里的 `or git is unavailable here` 这半句原本没有任何用例走到，只有「路径写错」和「commit 真没有」被覆盖；补上之后四种失败原因（无仓库 / 非 git 仓库或 git 不可用 / sha 不存在 / 存在但没合并）各有独立断言且文案互不重叠。
- 零代码改动。`npm test` **411 项 382 通过 / 0 失败 / 29 跳过**，seam 三件套 21/21。
- **反复出错的地方记在这里**：发版数字必须取自**最终提交那棵树**，不能沿用开发过程中的某次运行。两次都是靠外部评审抓到的，我自己没发现——说明「写完跑一次再提交」这个动作我执行得不稳定，下次要么改成提交后立刻复跑并核对，要么给发版脚本加一道自动比对。

## 0.9.29 · 2026-12-16 · 正式版

- **推断不出仓库时，从「记一笔 false 放行」改成拒绝收队。** 0.9.28 遇到仓库不可推断时只把 `commitVerified` 记成 false 就放行——而那个字段**没有任何消费者**，等于给闭锁开了个后门。这条路在本会话就有得走：成员 cwd 是 `D:\pi`（不是 git 仓库），不传 `seam_repo` 就静默跳过全部校验。现在直接拒绝：

  ```
  Cannot check the seam commit <sha>: no repository could be inferred.
  Pass seam_repo with the absolute path of the repository that commit lives in — evidence nobody can check is not evidence.
  ```

- **`does not exist` 不再一句话盖住三种原因。** 之前不管「sha 真不存在」「git 不可用」还是「`seam_repo` 路径写错」，报的都是「commit 不存在」——排查时只能猜。现在先用 `rev-parse --show-toplevel` 探一次：不是仓库就先报**仓库问题**，是仓库再报**commit 问题**。
- 验证：`npm test` **411 项 382 通过 / 0 失败 / 29 跳过**；seam 三件套 21/21（其中第 13 条由成员补上：把 `PATH` 指向空目录模拟 git 不可用，`finally` 恢复后同一条调用必须重新通过——此前 "or git is unavailable" 那半句没有任何用例走到）。改契约同时同步了三条按旧契约写的用例（`seam.test.mjs:61`、`seam-gate.test.mjs:145`、`seam-gate.test.mjs:257`），并把「指向不存在的 `seam_repo`」那条的预期从「commit 不存在」改成「仓库问题」。
- 这两个问题都是成员在收队前独立发现的（`@developer-2` 报 1(a) 与「三种原因混一句」，`@reviewer-8` 在 #13 残余里标记 S-2），不是我自己看出来的。

## 0.9.28 · 2026-12-16 · 正式版

- **「commit 存在但没合并」从软信号改成硬拒绝。** 0.9.27 只校验了 commit 存在，`is-ancestor` 的结果只记成 `commitOnHead: false`——一个没人会读的布尔。审计者指出：那等于「拿别的分支的 / 拿还没合并的」照样能过，0.9.27 的承诺是空的。现在 `exists 但不在 HEAD 祖先链上` 直接抛错：

  ```
  The seam commit <sha> exists in <repo> but is not on the line HEAD is on.
  Either merge it first, or point seam_repo at the checkout whose HEAD is the merged line.
  ```

  三种状态因此明确分开：**不存在**（`cat-file` 128）、**存在但没合并**（`is-ancestor` 1）、**在合并线上**（都通过）。
- **seam 校验抽成 `src/seam.js`。** 之前它埋在 `tools.js` 里，单测够不着，只能靠真机跑一轮才知道对不对。现在 `verifySeamCommit(seam, repo)` / `resolveSeamRepo(members, explicit)` 可独立测试。
- **补上「工具胶水」的覆盖缺口——这条是本轮最有价值的产出。** 评审在发版前抓到一次在途断裂：`tools.js` 的调用点没跟上 `seam.js` 的新签名，多 worker 轮次的收队全断，**而全量套件依然全绿**。原因：所有用例都直接调 `board.js` 的纯函数 `finish()`，**从来没有人走「工具参数 → seam 校验 → finish」这段胶水**。新增 `test/finish-tool.test.mjs`：真板（两个 worker 都签收）+ 真 git 仓库，从 `swarm_finish` 的 execute 入口驱动四条路径（无凭据拒 / 旁支 commit 拒 / 伪造 sha 拒 / 真 HEAD commit 放行且落 `commitVerified: true`）。
- 验证：`npm test` **409 项 380 通过 / 0 失败 / 29 跳过**；新增 19 条回归（`test/seam.test.mjs` 6 条锁模块语义、`test/finish-tool.test.mjs` 1 条锁工具路径、`test/seam-gate.test.mjs` 12 条由成员贡献、用真实 git 驱动三态）。全部用 `git init` 造场景，不手写 diff 形状。
- 已知边界：`is-ancestor` 判的是相对**被比对仓库的当前 HEAD**。若在另一个 checkout 里合并，必须用 `seam_repo` 指对，否则会被判成「没合并」——这是刻意 fail-closed。

## 0.9.27 · 2026-12-16 · 正式版

- **凭据里的 merge commit 不再只靠声明。** 0.9.26 的 `finish()` 已经强制要 `seam_commit`，但那个 sha 是协调者自己写的——编一个不存在的、拿别的分支的、拿还没合并的，都能过。现在收队前用**本地 git** 做两层零成本校验：① `git cat-file -e <sha>^{commit}` 确认这个 commit 在仓库里真的存在；② `git merge-base --is-ancestor <sha> HEAD` 确认它真的合进主线了。
- **刻意不做的事**：不重放那条命令、不 clone。跑任意命令的成本和风险不可控（可能拉起浏览器、跑全量套件），而「编一个不存在的 sha」才是最常见的敷衍——两件事的性价比差一个数量级。要指定仓库就用 `seam_repo`，不指定则从成员的 worktree/cwd 推断。
- **沉默不是通过**：校验结果一律写进 `finish` 的结构事实（`commitVerified` / `commitOnHead` / `repo`）。没推断出仓库时记 `commitVerified: false` 而不是省略——省略等于假装验过。
- 机制实测（本仓）：真 commit → `cat-file exit=0`、`is-ancestor exit=0`；伪造 `deadbeef` → `exit=128`；非仓库目录 → `exit=128`。
- 验证：`npm test` **390 项 361 通过 / 0 失败 / 29 跳过**；新增回归断言「没给 repo 不能假装验过」「给了 repo 且校验通过时两个字段都落盘」。
- 已知边界：`is-ancestor` 判的是相对**当前 HEAD**，若协调者在合并后又提交了一次仍成立；但若在另一个 clone 里合并，本机没这个 commit，会直接拒绝——那属于 `seam_repo` 要指对的地方。

## 0.9.26 · 2026-12-16 · 正式版

- **两条闭锁从措辞变成结构门禁。** 0.9.25 把「没跑合并线冒烟不得报整体可用」和「合并线检查做完才退休」写进了提示词——但提示词管不到工具本身：我当天刚写下这两条，转头自己就踩了「先退休导致报告永久悬空」。现在改成机器拒绝。
- **① `finish()` 拒绝没有合并线凭据的多 worker 收队。** 轮次里有 ≥2 个 worker 时，收队必须给出 `seam_commit` + `seam_command` + `seam_output`（commit 必须是 7–40 位十六进制），或者给出足够具体的 `seam_skip_reason`（≥8 字符）说明为什么这轮根本没有接缝。凭据写进 `finish` 帖的结构事实，可回放、可审计。单 worker 轮次不强制——没有接缝风险。`seam_self_verified` 用来标记「没有独立验收者、协调者自跑」，与独立通过区分开。
- **② `retire` 拒绝让报告永久悬空。** 成员只要还有未签收的报告（`report > 0 && verdict === 'pending'`），直接退员会被拒绝并提示先签收；确实要退，必须显式传 `void_reports: true`，该报告被作废**并记进板史**（`fact.voidedReport`）。此前的行为是：retire 把成员置 `killed` → review 只认 live → 那份报告永远没有任何人能签。
- 验证：`npm test` **389 项 360 通过 / 0 失败 / 29 跳过**；新增 2 条回归覆盖两个门禁的正反路径（有凭据/无凭据/不适用理由过短/单个 worker 不强制；有悬空报告拒绝/显式作废留痕）。`npm run release:check` 三道全过（guard、43 条真 Edge、lockfile）。
- 一个实现时的坑记在这里：用 PowerShell here-string 生成代码时 `\$` 会被原样保留，正则里就变成了「匹配字面美元符」，导致合法 commit 也被拒——是被测试抓出来的。

## 0.9.25 · 2026-12-16 · 正式版

- **退休时序：人退了就没人可问。** `retire` 立刻把成员置为 `killed`，`recipients()` 只认 live 成员，`facts.js` 也把 retired 签的 review 判无效。于是「合并后在板上问验收者」的前提是**它活到合并之后**——按「全部有 pass 就 retire」立刻收人，冒烟就退化成没人可问，闭锁条款只剩散文。现在写死：**合并线检查做完、merge commit 上了板，才退休成员**。
- **共享目录也算合并线。** 共享目录下没有每人的分支，协调者收口时那个 commit 就是合并线——点名它，而不是含糊说「合并后」。
- **跨模块冒烟从 worker 的验收项里搬走，交给「验合并线的人」。** 0.9.23 让协调者把跨模块冒烟写进同一批 worker 的验收项，但单个分支缺另一边：那条命令要么跑不起来，要么跑起来也证明不了接缝。现在写清：**它不进任何 worker 的验收项**，worker 只对自己的接口契约负责，端到端冒烟落在合并后的线上。
- **责任在运行时解析到唯一角色，不写成「A 或 B」。** 这一批有独立验收者：协调者**先合并**，再在板上点名验收者在 merge commit 上跑并等结论——这条由协调者声明，验收者不算自创检查；没有独立验收者（`self` 模式）：协调者自己跑，在 finish 摘要里记成 **self-verified**，绝不记成独立通过。两条路径都要报出跑在哪个 merge commit 上。
- **冒烟失败阻断这一轮，不阻断 worker。** 自身验收项已过的 worker 保持已验收——没过的是集成；「还没跑」也不是中性状态：集成未证实就不能把组合报成可用。
- **验收者侧补了合法通道和边界。** 协调者点名后跑合并线冒烟属于职责内，要报出所在 commit、回帖，且**不得把接缝失败记成对已通过 worker 的 `changes` 评审**——否则集成问题会被误判给个人重做。简报（开工前）与角色提示（运行期）两处同时下发；只改一侧，验收者就有权按「不跑简报外的检查」拒跑。
- 用例必须强弱可区分：给大数或边界输入，温和输入下两套实现常常一致，那种冒烟什么也证明不了。
- **采纳两条来自成员的改动**（越界但内容正确，如实记录）：① 有成员在未声明 `owns` 的情况下直接改了 `src/board.js`，把失败路由那句「不得把接缝失败记成对 worker 的 `changes` 评审」搬进了验收者简报——这正是我漏掉的一半（我写进了协调者策略，没写进简报），故采纳；② 另有成员新增了未认领的 `test/cross-module-smoke.test.mjs`（7 条，全绿），锁住「简报与角色提示必须同频」，与实现者自补的回归互补，故一并纳入。
- 验证：`npm test` **387 项 358 通过 / 0 失败 / 29 跳过**；`npm run release:check` 三道全过（guard 基线 `v0.9.22`、BROWSER PASS 43 条真 Edge、lockfile）；lockfile 与 `package.json` 的 0.9.25 一致。本改动只动服务端提示文案与回归，未触及客户端渲染。
- 已知 flaky：`api-push parses flags` 在全量并发跑时会因超时偶发失败（单独跑 8.5s 通过，全量里 4.8s 报错），重跑即绿。本次已观察一次，未修，记在这里以免下次被当成真回归。

## 0.9.24 · 2026-12-16 · 正式版

> ⚠️ 这一版**发布时没有写条目**（版本号与 lockfile 都升了，CHANGELOG 直接跳到 0.9.25）。补记在这里，避免审计轨迹缺一段。

- **跨模块冒烟的归属改成「运行时解析到一个唯一角色」，不写「协调者或验收者」。** 扁平并列的「或」在没人负责时永远落到「没人」——两个可选责任人互相等，失效还不可归因。现在的规则是：这一批有独立验收者，就由它验合并线；没有独立验收者（`self` 模式）才轮到协调者，且只能记 **self-verified**，不得记成独立通过。
- **端到端跨模块冒烟不进任何 worker 的验收项。** 单分支缺对端改动，那条命令要么跑不起来，要么跑起来也证明不了接缝。worker 仍然对自己的**接口契约**负责，端到端冒烟落在合并后的线上。
- **闭锁条款：没跑也不等于没事。** 冒烟失败阻断这一轮、不阻断 worker；但「根本没跑」也不是中性状态——集成未证实，就不能把组合报成可用。
- **给验收者补了合法通道。** 验收者简报原本写死「只跑简报里声明的那几条，不许自创替代检查」，所以协调者事后在板上说「请再跑一条接缝」，从验收者自己的指令看正是被禁止的行为，结局是被跳过或降级成「我同意」。现在简报与角色提示两处同时声明：协调者点名的合并线冒烟属于职责内，要报出所在 commit、回帖，且**不得把它记成对已通过 worker 的 `changes` 评审**。

## 0.9.23 · 2026-12-16 · 正式版

- **worktree 里的工作不提交，等于没交付。** 这是用户问出来的：「worker 干完有没有把文件提交到 git？」答案是**没有，而且没有任何一处要求它提交**。`enter_worktree` 会建分支、board 会告诉 worker 它在哪个分支上、协调者策略也写着「验收通过后把分支合并回主线」——但**分支上从来没人保证有 commit**。worker 把改动留在工作树里，分支仍等于 base，协调者去合并时没有东西可合。现在 worker 提示写死：在孤立 worktree 或自己的分支上工作时，`git add` + `commit` 之后才算交付，报告里要带上**分支名、commit 号、改了哪些文件**——**协调者合并的是分支，不是工作树**。
- **合并前要核对 commit 真的在分支上。** 协调者策略补一条：报告里点名了分支和 commit，还要确认那个 commit 确实在分支上；「工作树干净」不等于交付，「分支还停在 base」等于什么都没提交。
- **共享目录模式下由协调者负责最终提交。** 没有分支可分时，验收完的改动还躺在工作树里——现在明确由协调者收口前提交，否则整轮结束、改动未提交。
- **多个 worker 共享接口时，验收项里必须有跨模块冒烟。** 上一轮多文件任务实测暴露的：两个模块各自对自己的验收项全绿，拼起来仍然可以断（`csv` 若不 trim，`money` 的严格口径会直接 throw）。现在写进协调者策略：同一批里两个 worker 共享接口时，验收项必须含一条跨模块冒烟命令；**写不出这条命令，说明这个拆分没划清，不该并行**。
- 验证：`npm test` **379 项 350 通过 / 0 失败 / 29 跳过**；`npm run release:check` 三道全过（guard 基线 `v0.9.21`、**BROWSER PASS 43 条真 Edge**、lockfile）；新增 3 条回归分别锁住「提交才算交付」「合并前核对 commit」「共享目录由协调者提交」与「跨模块冒烟必填」。

## 0.9.22 · 2026-12-16 · 正式版

- **规格正文与可执行验收项冲突时，以验收项为准，且必须上报——不许静默选一个。** 来源是一次真实小任务：简报正文写「求和后按分四舍五入」（1.005+2.675=3.680 → 3.68），而验收项写的是 **3.69**（逐行舍入 1.01+2.68）。两个都是我自己写的，自相矛盾。当时那个 worker 做对了——按可执行的那条实现、在文件头写明口径、在报告里要求裁决——但这个行为是靠它自觉，协议里没有任何一条要求它这么做。
- 现在写进两处：worker 角色提示里「当简报正文与它声明的验收项不一致时，**验收项才是契约**：按它实现，并在报告里说明你这么做以及冲突在哪，绝不悄悄选一个」；协调者策略里「正文和验收项是同一份契约的两种描述，冲突时你要么修简报要么裁决，别让 worker 去猜——并且记住真正会被执行的是验收项」。
- 这条和 0.9.20 的 `revise` 是一对：发现冲突要么改简报（含验收项），要么改实现，不能两头都改一半。
- 验证：`npm test` **376 项 347 通过 / 0 失败 / 29 跳过**；新增回归同时锁住 worker 与协调者两侧的措辞。

## 0.9.21 · 2026-12-15 · 正式版

- **真机冒烟跑出来的缺口：`verify: 'self'` 时首版验收项在板上看不见。** 验收项原本只被摊进「验收者简报」，而 self 模式根本不建验收者——于是它只躺在成员的 `acceptance` 字段里，板上没有任何一处显示。**协调者代验时恰恰最需要看到它**，等于自己给自己发了一份看不见的验收标准。
- 现在 `plan()` 在 self 模式且声明了 `acceptance` 时，额外发一条给协调者的 `Acceptance for @x (coordinator verifies this one)` 帖，逐条列出 `命令 → 期望输出`；有独立验收员时不发（那时验收项走验收者简报）。
- 冒烟还顺带确认了这些能力在真实宿主上确实成立：self 模式不建验收员、`reviewer` 指向协调者、`revise` 替换验收项并发出「旧命令作废」通知、签收必须带残余风险、签收后才允许收队。
- 验证：`npm test` **375 项 346 通过 / 0 失败 / 29 跳过**；`npm run release:check` 三道全过（guard 基线 `v0.9.19`、**BROWSER PASS 43 条真 Edge**、lockfile）；新增回归同时断言「self 模式必须发、separate 模式必须不发」。

## 0.9.20 · 2026-12-15 · 正式版

- **改判终于能换验收项和文件归属了。** 之前 `revise()` 只写 `brief`/`briefNo`，`acceptance` 和 `owns` 原封不动——于是「验收标准变了 → 用 revise 改」这条路上，验收者手里跑的还是**上一版命令**，协调者以为门关上了，实际是旧标准在放行。这是评审点出的 M2，一直挂着。
- 现在 `swarm_manage` 的 `revise` 接受可选的 `owns` 和 `acceptance`：给了就整体替换，不给就保持原样（不静默清空）。换归属仍然走同一套重叠检查，**但会排除这个成员自己的旧声明**（否则换自己的文件必然撞到自己）。
- **改验收项时必须通知验收者**：`revise` 会在 brief 之外额外发一条给该成员的验收者，写明「旧命令作废，按这些重新验」，并把新的 `命令 → 期望输出` 逐条列出来；只改归属时也会通知新的范围。没有改动就**不发**这条通知，避免噪音。
- 验证：`npm test` **374 项 345 通过 / 0 失败 / 29 跳过**；`npm run release:check` 三道全过（guard 基线 `v0.9.18`、**BROWSER PASS 43 条真 Edge**、lockfile）；新增 3 条回归：改判替换验收项并发出作废通知、换归属撞别人被拒但换自己可以、不带 patch 时保持原样且不发通知。
- 说明：`acceptance` 的替换是**整体替换**而不是追加——验收标准是「这一版要跑什么」，追加只会让验收者跑一堆过期命令。

## 0.9.18 · 2026-12-15 · 正式版

- **真实浏览器用例进了发版闸门，不再默认 skip。** 那 29 条真 Edge 用例只有 `SWARM_PREVIEW_BROWSER_TEST=1` 才跑，默认全被跳过——也就是说默认门禁里**一条真实浏览器行为都没有**，而 0.9.8 那个发帖框偏上的 bug 恰恰是单测全绿、真实渲染错的形态。新增 `tools/browser-check.mjs`（`npm run test:browser`）并串进 `release:check`：默认必须真跑那 29 条，**跳过只能显式**（`SWARM_SKIP_BROWSER=1`），且会打印 `BROWSER: SKIPPED (explicit …)`——不允许用「默认 skip」冒充通过。实测这一步 68.5 秒、43 条全过。
- **签收必须自带「你没有覆盖的那一条风险」。** `swarm_review` 新增必填 `residualRisk`（至少 8 字符），它同时写进帖子正文和结构事实；`finish()` 额外门禁：结构化签收若没有记录残余风险，直接拒绝收队。此前 `evidence: "ok"` + `pass` 就能收队——验收退化成盖章。旧板的纯文本 review（没有 fact）豁免这条，否则历史回放会永远结束不了。
- 这是 Astra 对照分析里那条 80/20：把「轻量但诚实」从提示词希望变成结构上做不到。
- 验证：`npm test` **371 项 342 通过 / 0 失败 / 29 跳过**；`npm run release:check` = guard（基线 `v0.9.16`，有真实 diff）+ **BROWSER PASS（43 条真 Edge）** + lockfile 三道全过；新增 3 条回归（残余风险必填并落到两处、浏览器闸门跳过必须说出来、闸门确实接上了）。
- 已知边界：`revise` 仍不会更新 `acceptance`/`owns`（改了验收标准，验收者还跑旧命令）——这条留到下一版，因为要改协议字段而不是加校验。

## 0.9.17 · 2026-12-15 · 正式版

- **`verify: 'self'` 之前是死开关，现在真的能用。** 0.9.15 交付时它一条测试都没有，只有默认路径被覆盖。这次补测才暴露出根本问题：`facts.js` 的 `signedByReviewer()` 把签收人**硬编码成必须 `role === 'verifier'`**，所以协调者代验时那票永远被判定为无效 → `finish()` 一直报 `Independent verification pending`。也就是说这个「省掉一个 agent」的开关从发出去那天起就走不通。
- 修法：允许协调者作为签收人，**但只在它就是这个成员被指派的验收者时**（`worker.reviewer === 'coordinator'`）；有独立验收员时协调者仍然不能代签。语义没变——协调者不是作者本人，独立签收的约束保留。
- 补三条端到端回归：①`verify: 'self'` 不建验收员、reviewer 指向协调者、两个 worker 都走完「报告 → 协调者签收」后 `finish()` 能过；②有独立验收员时协调者代签仍被拒；③`auto` 目前等同 `separate`（按人数自动分级还没开启，用例把这个事实钉住，避免有人以为已经生效）。
- **关于「按人数自动分级」的更正**：我此前说它会让 1–2 人批次「卡死」，那个判断不准确。实测（`--test-timeout=15000`）显示：改动后是 7 个 runtime 用例和 8 个 board 用例**断言失败**（它们编码了「派工必有验收员」），其中一条断言失败后留下了未兑现的 promise，把整个测试文件拖住才看起来像挂死——**产品侧没有死锁**。真正不能工作的是上面那个 `signedByReviewer` 硬编码。这一版把堵塞点修掉了，但**默认分级仍没有开启**：开启要改约 15 处用例的预期，属于单独一版的事，且要先想清楚「1 个 worker 时没有独立验收」是不是真的可接受。
- 验证：`npm test` **368 项 339 通过 / 0 失败 / 29 跳过**；`npm run release:check` = guard（默认基线 `v0.9.15`，有真实 diff）+ lockfile 双 PASS；`lib/client.js` 已按 `tools/sync-wire.mjs --write` 与 `src/facts.js` 重新同步（这份内联副本有契约测试守着）。

## 0.9.16 · 2026-12-15 · 正式版

- **只改一句发版数字，因为那是发版面。** 0.9.15 的验证行写的是 `365 项` 之外的另一组数字（`364/335`）——那是在加完「真实 git 驱动改名判定」那条用例**之前**取的数，加完没重跑就照旧写进了 CHANGELOG。独立验收者用**精确的 +1/+1 差**当场抓到（它自己跑出 `365/336`）。
- 更正为 **365 项 336 通过 / 0 失败 / 29 跳过**（本次发版在干净树上重跑确定），并在原文里标明「发布时写的是 364/335、事后未复核」，不抹掉这笔账。
- 这一条本身没有任何代码改动。修它的理由和修 0.9.14 那句假声明一样：**发布说明可以写错，但不能明知写错还留着**——用户会拿它当验收依据。
- 顺带把这次抓错的方式记下来：+1/+1 的精确差不可能是随机波动，只能是「数字取自另一个快照」。以后凡是要写进 CHANGELOG 的数字，必须在**最终那次提交的树上**重跑，而不是沿用开发过程中的某次结果。

## 0.9.15 · 2026-12-15 · 正式版

- **帖子要短，引用帖号。** 角色提示补上 Astra 通用成员模板里那句原话的含义：引用早前帖子用 `#12` 而不是复述，原始日志留在本地只摘关键那一行——**每条帖子全队都要为它付上下文**。
- **验收要覆盖「接缝」。** 验收简报补一句：改动触及共享模块或其调用方时，要查模块之间那一道缝——**每个模块各自绿、合在一起仍然可以错**（跨页勾选三笔、导出只剩一笔就是这个形状）。
- **`swarm_assign` 新增 `verify`：`auto | self | separate`。** `self` 让小队伍不另派验收员，由协调者以验收者身份签收，**省掉一整个 agent**；`separate` 与旧行为一致（每四人一个验收员）。**`auto` 目前与 `separate` 同义**——把「按人数自动分级」做成默认这件事我试过并撤回：改完 8 个 board 用例失败、`runtime.test.js` 直接挂住（1–2 人批次走协调者验收时会卡死），在没有查清那个挂起之前不拿默认行为冒险。默认分级留到单独一版。
- **护栏补了四个真洞，其中三个是「写法上以为自己修了」。**
  - **纯 100% 改名**：`git mv test/foo.test.js src/foo.js` 时 git **只输出四行**（`diff` / `similarity` / `rename from` / `rename to`），既没有 `deleted file mode` 也没有 `--- a/`——0.9.14 只解析 `--- a/`，于是整条记录被丢掉，纯改名照样 PASS。现在直接解析 `rename from/to`。
  - **子目录改名**：`test/sub/foo.test.js`、`test/visual/foo.test.js` 名字仍像测试，但 test 脚本的 `test/*.test.js` 是单层 glob，它们已经不在套件里。现在从 `package.json` 的 test 脚本**推导真实 glob** 判断「是否仍被收集」，而不是看名字。这条同时消掉一类误报：`test/notes.md → src/notes.md` 这种非收集文件改名不再被当成搬走测试。
  - **护栏对自己失明**：0.9.14 的夹具豁免是整文件级的，`test/guard.test.mjs` 里断言真被削弱反而放行。现在只对「字形检测」豁免，断言计数照算。
  - **空转不失败**：`GUARD VACUOUS` 原本 exit 0，`guard && release-check` 链照样放行。新增 `--require-diff`（`release:check` 已接线），空 diff 直接断链。
- **回归夹具不再手写 diff 形状。** 0.9.14 漏掉纯改名的根因是夹具里手写了真实 git 从不产出的 `--- a/` 行——用例绿了、现实漏了。现在有一条用例**在临时仓库里真跑 `git init` + `git mv`，用 git 实际产出的 diff 驱动判定**，并先断言「真实 git 在这里不给 `--- a/`」。
- 验证（只列真正跑过的）：`npm test` **365 项 336 通过 / 0 失败 / 29 跳过**（⚠️ 0.9.15 发布时这里写的是 364/335，是加完真实 git 驱动用例之前取的数字，事后未复核——被验收者以 +1/+1 的精确差当场抓到，0.9.16 更正）；`npm run guard` 默认基线解析到 `v0.9.13` 并 PASS；护栏单测 **19/19**；五个独立 `git init` 探针仓库端到端跑 `node <guard> --base HEAD`：纯改名 → FAIL、改 `.md` → FAIL、搬到 `srcs/` → FAIL、搬到 `test/sub/` → FAIL、合法搬动 `test/old.test.mjs → test/visual/new.test.mjs` → PASS。
- 已知边界（下次别当成已修）：`package.json` 读不到 glob 时会退回名字启发式并在 stderr 打 `GUARD WARN`，此时子目录改名仍会漏；`**` 段目前按单层 `*` 近似；护栏仍是 diff 启发式，读不懂「实现里硬编码期望值」这类语义捷径。

## 0.9.14 · 2026-12-15 · 正式版

- **修护栏自己身上的三个洞——它们是独立评审实测出来的，不是推测。** 上一版把「走捷径」做成硬护栏，但 `@reviewer-5` 在真机 git 探针里发现护栏本身可以被绕过、可以误伤、还可以空转：
- **① 改名绕过（最严重）。** `git mv test/foo.test.js src/foo.js` 时 git 只给 `rename from/to`，既没有 `deleted file mode`，也没有 `+++` 内容行；而 `parseDiff` 只认新路径 `+++ b/`，于是整条记录被丢掉 → **GUARD PASS**。现在记录 `--- a/` 的旧路径，**测试文件被改名/搬到非测试路径视同删除**；rename 到另一个测试路径仍然放行（不误伤）。
  ⚠️ **更正（0.9.15）**：本条在 0.9.14 只修好了一半。当时只解析 `--- a/`，而**纯 100% 改名时 git 根本不输出 `--- a/`/`+++ b/` 这两行**（只有 `diff`/`similarity`/`rename from`/`rename to` 四行），所以纯改名仍然整条漏掉。0.9.14 的回归用例还手写了 git 从不产出的 `--- a/` 行，于是用例绿了、现实漏了——这正是它要防的那种「自述 vs 现实」缺口。真正的修复在 0.9.15。
- **② 发布时刻必然空转。** 默认基线是 `origin/master`，而发布时 `origin/master == HEAD` 且树干净 → 空 diff → 打印一个信息量为零的 `GUARD PASS`。也就是说我在 0.9.11/0.9.13 里写的「guard PASS（对比 origin/master）」在推送前不可能成立、推送后是空 diff，两种情况都证明不了任何事。现在默认改成**上一个发布 tag**（自动跳过指向 HEAD 的 tag），并且空 diff 一律打印 `GUARD VACUOUS` 而不是 PASS——**假 PASS 是护栏失效最隐蔽的形态**。
- **③ 在自己的 diff 上误伤。** CHANGELOG 里描述规则时写的 `assert.ok(true)`、以及护栏自身夹具里故意写的 `test.skip(...)` 字符串，都会被当成真实捷径 → 护栏在引入它的那个 diff 区间上必红，维护者只能学会忽略红护栏（那正好导致 ②）。现在豁免 `.md` 文档、护栏自身夹具、以及**代码注释行**。
- 验证：`npm run guard` 默认基线自动选到 `v0.9.12`（跳过指向 HEAD 的 `v0.9.13`）并 PASS；`npm test` **360 项 331 通过 / 0 失败 / 29 跳过**；护栏用例 10 → 14，新增四条：rename 到非测试路径被拦、rename 到另一个测试路径放行、注释/文档里的规则原文不算捷径、自身夹具不算捷径。
- 仍未修（评审同时点出，按风险留到后续）：`swarm_review` 的 `residualRisk` 还没进 schema（Astra 的 80/20）；`revise` 无法更新 `acceptance`/`owns`；强度检查只在「断言总数不变」分支做，`1 条 assert.equal → 2 条 assert.ok`（净增）仍放行；`expect().toBeTruthy()` 这类 matcher 弱化未识别。

## 0.9.13 · 2026-12-15 · 正式版

- **首条消息里简报正文不再重复一遍。** 子代理开工时拿到的第一条消息是 `Swarm objective → 你的公开简报 → 讨论板`，而讨论板里本来就有那条公开简报帖——同一段正文出现两次。512 字符的简报就是白付一遍上下文，而**每个成员每次开工都要付**。现在只有当简报正文确实已在将送达的文本里时才省略 `Your public brief` 段，其余情况逐字节保持原样；`Use swarm_report with brief: N` 提示仍然保留。定位来自用户的 Antigravity 对照分析，属「纯浪费、零判断风险」项。
- **护栏补三个真实可用的捷径（由 `@debugger-2` 实现，我评审后合入）。** 上一版 `npm run guard` 只认「脚本被删除」，实测这三类仍然全绿通过：① `npm test` 从全量套件改成只跑单个文件（脚本被**改弱**而非删除）；② `npm test` 改成 `echo tests passed` 这种永远成功的东西；③ `assert.equal(actual, expected)` 改成 `assert.ok(actual)`（断言总数不变，但强度掉了一档）。现在分别拦：解析 `"test"` 脚本的实际值，新脚本必须**保留原命令**（相等，或以原命令为前缀再 `&&` 追加），否则报「无法证明测试范围没有缩小」；新增强断言净减少检测（等值/异常/匹配类断言被真值断言替换）。JSON 解析失败 fail-closed。
- 护栏用例从 6 条增到 10 条，其中两条是**防误报**的：保留原命令并追加检查应放行、`echo` 里出现原命令不能当成执行了原测试。
- 验证：`npm test` **356 项 327 通过 / 0 失败 / 29 跳过**；`node tools/guard-shortcuts.mjs --base 7a3551c` 对本次改动 PASS（本次没有走捷径）；定向 `test/guard.test.mjs` 10/10；首条消息去重有专门回归（断言同一段简报只出现一次、且不再出现 `Your public brief`）。
- 一处协调失误记在这里：我在派 `@guard-1` 时没先看工作树里已有的未提交改动，把这两个文件又分了一次，导致 `@debugger-2` 的实现差点被覆盖。根因是**机制缺口**——`owns` 只比对还活着的成员的声明，自动建队进来的成员没有 `owns`，它已写进工作树的东西对后来者完全不可见。已列为后续改进项，本版不改。

## 0.9.12 · 2026-12-15 · 正式版

- **证据必须可复核：命令 + cwd/repo + HEAD，三件套缺一不可。** 起因是实测出的一个矛盾：两个验收者对着同一个 HEAD 报出 **342/313/0/29** 和 **301/300/1** 两个互斥数字，差异只能来自 cwd、测试子集与快照没说清——也就是说「复用 worker 的证据」在这一刻根本不可能，因为证据本身不可复核。现在验收者角色提示写死：引用任何结果都要给出**确切命令、它运行的 cwd/repo、以及运行时的 HEAD**，并明说「没有这三样的数字谁也没法复用」。
- **验收命令必须带绝对仓库路径。** `D:\pi` 不是 git 仓库（`git -C D:\pi rev-parse` 直接 `fatal: not a git repository`），而子代理的默认 cwd 往往就是那里。所以协调者策略与 `acceptance.command` 的参数说明都补上：命令要写绝对 repo 路径，必要时写 `git -C <repo> …`，结果依赖提交时还要注明期望的 commit。
- 验证：`npm run release:check` = guard + lockfile 双 PASS；默认套件 **351 项 322 通过 / 0 失败 / 29 跳过**；新增一条回归同时锁住验收者的三件套措辞与协调者的「绝对 repo 路径」要求。
- 说明：这仍然是**提示词层**约束。硬校验（`acceptance` 里 cwd 缺失即拒绝派工）需要解析命令本身，容易误伤（`node -e`、相对路径脚本都合法），本版没做。

## 0.9.11 · 2026-12-15 · 正式版

- **并行施工靠协议，不靠口头约定。** `swarm_assign` 的 worker 新增 `owns`（文件归属）：`src/board.js` / `test/board.test.js` 这样写，**归属重叠会被直接拒绝**，前缀关系也算重叠（`src` 覆盖 `src/tools.js`），并做归一化（反斜杠、`./`、大小写、尾斜杠）。两个 subagent 改同一行然后合并冲突的根源是"没人声明过谁的文件"，现在声明是强制的。
- **验收项必须可执行。** worker 新增 `acceptance: [{ command, expect }]`：验收简报会把它们摊开成「`命令` → `期望输出`」，并写明 *Run exactly these declared acceptance commands and compare their actual output*；跑不了就说明原因，**不许自创替代检查**。这是把「验收靠判断」改成「验收靠比对」的载体——之前 brief 是自由文本，验收者没有可执行的抓手，只能复算哈希、重跑全套。
- **验收简报改为 diff 优先。** 明确要求先读 diff 再看摘要：查改动是否越出 `owns`、是否真的实现了 brief 要的东西、有没有把断言削弱或删掉来让测试变绿；并补上证据绑定——worker 的测试输出只有在写明同一 base/head 时才可复用，快照一动证据作废。
- **走捷径进 CI 硬护栏。** 新增 `tools/guard-shortcuts.mjs`（`npm run guard`），把审查里真实抓到过、且当时全量测试全绿的三类捷径固化为阻塞项：①测试里断言净减少；②新增 `skip` / `only` / `todo`；③删除测试文件或移除 `npm test` 脚本。另拦 `assert.ok(true)` 这类永远为真的断言。`release:check` 现在串上 `guard`，默认对比 `origin/master`（可 `--base` / `GUARD_BASE` 覆盖）。**审查发现的问题写进护栏，而不是靠下一次审查再抓一次。**
- **协调者策略同步**：写清 `owns` 不得重叠、并行走 `isolated` worktree、**验收通过后主代理才合并回主线**、抓到捷径要落成 CI 护栏。
- 验证：`npm run guard` PASS（对比 `origin/master`）；`npm run release:check` = guard + lockfile 双 PASS；默认套件 **350 项 321 通过 / 0 失败 / 29 跳过**；新增 4 条归属/验收项回归 + 6 条护栏回归（含"正常新增测试不误伤""删旧断言补等价断言放行"两个防误报用例）。护栏本身用一段人造坏 diff 实测：5 类捷径全部被拦。
- 已知边界：`guard` 只覆盖测试侧捷径（断言、跳过、删文件、改脚本），不覆盖"实现里硬编码期望值"这类语义走捷径——那需要能读懂代码的检查，本版没做。另外 `owns` 是路径前缀匹配，不做 glob 展开。

## 0.9.10 · 2026-12-15 · 正式版

- **验收收窄：只核「结论所依赖的主张」，不再把整件事重做一遍。** 用户反馈验收反复去验不存在的问题——比如把作者已经给出证据的版本号、文件哈希、安装路径再算一遍，或者为确认一个数字重跑整轮测试；线性烧时间和 token，却几乎不提高置信度。
- 根因是验收者 brief 的原文：`Independently verify … exercise the stated acceptance criteria`。`exercise` 这个词把「判断」变成了「重演」，于是验收者照着作者的路径再走一遍，还会顺着自己的猜测扩到 brief 之外的范围。现在 brief 明确写死边界：读交付物、**只复算报告未证明或结论真正依赖的部分**、默认跳过已确立且无争议的事实（版本串 / 文件哈希 / 安装路径 / 第二次全量测试）；一次 verdict 一条消息，`pass` 必须附「未覆盖的残余风险」，`changes` 必须给 `file:line` + 观察到的行为 + 期望行为。
- 同步收窄了验收者角色提示（`agy-swarm:role`）：从「inspect … reproduce checks」改成「判断，而不是重演」。另外给协调者加了一句：写验收标准时只写真正能证明工作的那几个行为，**把产物自带的事实（版本、哈希）写成验收项，等于命令验收者去重做**。
- **顺手治了源头：团队模板里的三个默认简报同样是「全量审计」口吻。** `src/options.js` 里 tester / reviewer / security 的默认 brief 原本是「覆盖正常、边界和失败路径」「检查需求覆盖、兼容性、安全与测试证据」「检查输入边界、鉴权、数据暴露」，用模板建队时它们直接变成 worker/tester 的 brief，验收自然照着做全套。现在改成：tester 只跑本次改动的最小必要用例且不重跑已通过的全量套件；reviewer 只评审改动、只报可定位可复现的缺陷（`file:line` + 观察行为）、建议标非阻塞、不复核无关哈希与版本；security 只审改动触及的面、沿用已有结论、非本次引入的问题单独标注不作阻塞。developer 的默认简报也从「运行相关检查」收紧到「只运行本次改动相关的检查」。
- 验证：`npm run check` exit 0；`npm run release:check` PASS（0.9.10 与 lockfile 同步）；默认套件 **342 项 313 通过 / 0 失败 / 29 跳过**；新增回归锁住新 brief 的六个特征（judgement 而非 replay、只核 verdict 依赖的主张、默认跳过已确立事实、每份报告一次验收、`pass` 必须给一行理由 + 未覆盖风险、`changes` 必须给 `file:line` 与实测/预期），并做了一次 `src/` 全量源码扫描，断言旧文案（`exercise the stated acceptance criteria` / `Independently inspect each assigned report` / `reproduce checks`）不得回流；同时断言 worker 简报、协调者策略、完成门禁没有被这次改动带偏。
- 说明：这是**提示词层面的收窄**，不是硬性拦截——验收者真的想复算哈希也不会被拒绝。要硬拦截就得加「验收者不得执行 X」的白名单，那属于另一件事，本版没做。

## 0.9.9 · 2026-12-15 · 正式版

- **会话面板里的整块鲸群讨论板收成一行状态条。** 用户反馈主会话右侧「会话面板」里再显示一遍鲸群没有必要。查下来比"多余"更糟：那个位置（`conversation.session.panel.section`）和子代理头部 footer（`conversation.session.header.actions.subagent.footer`）挂的都是 `LivePanel → BoardPanel → LegacyBoard`，也就是 **0.5.0 之前那套旧界面**——三页签（讨论板/成员/关系图）+ 成员筛选 + 完整消息流 + 回放，被原样塞进只有几百像素高的 section 里，和「鲸群」视图、右栏标签是三份不同的实现。
- 现在两处都只画**一行**：`鲸群 · 进行中 · 3/5 完成 · 1 个待处理 ›`。点一下开右栏鲸群标签；宿主没给 `sessionId` 的槽位用 `sidebarRight.mounted` 兜底，仍然拿不到就渲染成不可点的纯展示，**不渲染死按钮**；没有鲸群时返回 `null`，完全不留空壳。
- 数据仍然读同一个 `agySwarm` 投影、复用同一个 `boardStats()`，没有新增 RPC；「待处理」= 状态为 `paused` 的成员数。
- `LegacyBoard` 组件保留，`/swarm` 命令回显（`CommandView`）里它仍然是对的——那里要看完整历史。
- 验证：`npm run check` exit 0；`npm run release:check` PASS（0.9.9 与 lockfile 同步）；默认套件 **333 项 304 通过 / 0 失败 / 29 跳过**；新增用例断言「渲染结果是单行 button、className 含 `agy-strip`、不再出现 ≥3 项的页签栏、点击开 `overview` 标签、`resolveSessionId` 兜底可用、无会话时 `disabled`、无鲸群时返回 null」。
- 已知边界：状态条只回答「还在跑吗 / 几条线几条完成 / 有没有要人处理」，想看消息流仍要进「鲸群」视图或右栏标签——这是有意的取舍，不是能力缺失。

## 0.9.8 · 2026-12-15 · 正式版

- **修右栏发帖框「侧栏拉宽后停在中间、下不来」。** 用户反馈：右栏一开始开得很窄，之后拉宽，发帖框就停在中间不再贴底。真机（Edge）实测确认有两个独立成因，必须一起治：
- **① 宿主把 `--dsh-composer-height` 注册成带 152px 初始值的 `@property`。** 宿主 `dsh-client-ui-conversation` 的 `ConversationRoot.module.css` 里有 `@property --dsh-composer-height{syntax:'<length>';inherits:true;initial-value:152px}`；注册过的自定义属性**永远拿不到 `var(..., 0px)` 那个兜底**，因为初始值本身就是合法值。而主会话只有自己的滚动容器会把真实座位高度写进去，右栏不是它的后代——于是右栏读到的是 152px，`position:sticky; bottom:152px` 把发帖框实打实吊在半空。实测：修复前 `bottom` 计算值为 `152px`，距滚动盒底 **168px**。
- **② 滚动盒到讨论板之间没有传递剩余高度，末端也没有 `margin-top:auto`。** 发帖框长在滚动盒内容末尾，`sticky` 只能把元素往上顶、**永远不能往下推**；内容比滚动盒矮时，它就停在正常流的位置（中间）。另外那个 `.agy-session-scroll` 原本是块容器，光给 `.agy-session-inner` 写 `flex` 根本不生效。实测（视口 560×3200，内容 3155px 矮于滚动盒）：修复前发帖框距底 **437px**。
- 修法：右栏形态下把 `--dsh-composer-height` 的偏移钉回 `bottom:0`（右栏里没有宿主输入栏需要避让），并把 `滚动盒 → inner → content → 讨论板` 整条链改成可伸展的 flex 列，末端用 `margin-top:auto` 吃掉剩余空间。内容够高时 `auto` 退化成 0，行为与改动前一致；主区形态（宿主滚动 + 宿主输入栏）完全不动。实测修复后：两种内容高度下距底均为 **17px**（= 滚动盒 `padding-bottom` 16px + 1px 取整），`margin-top:auto` 在内容变矮时吃掉 419.78px 余量。
- 验证：`npm run check` exit 0；`npm run release:check` PASS（0.9.8 与 lockfile 同步）；默认套件 **332 项 303 通过 / 0 失败 / 29 跳过**；真实 Edge 同一份渲染做 A/B（把旧规则用 `!important` 盖回去再测）复现并确认修复，420×1400 / 420×3200 / 560×3200 三种尺寸均通过。新增 4 条样式回归锁住「滚动盒是 flex 列」「三段可伸展」「末端 margin-top:auto」「右栏 bottom:0」，防止以后被同优先级的旧规则反超。
- 已知边界：本修复只覆盖右栏形态；主区形态仍依赖宿主发布真实座位高度，若宿主某天不再发布该变量（例如归档会话没有输入栏），主区发帖框同样会吃到 152px 的注册初始值。这条没有在本版改动，属于宿主契约变化的风险。

## 0.9.7 · 2026-12-14 · 正式版

- **补 0.9.6 没收口的两条绕过。** 0.9.6 把授权名单改成实时读 Host 服务后，还有两个入口没走新名单，安全审查用生产 `SwarmRuntime` 直接复现出来了：
- **① 退员产生的替补验收者会丢掉「来源」。** `retire()` 复制了原验收者的 `route`，却没复制 0.9.6 新加的 `routeOrigin`。结果替补节点的来源变成未知，而来源未知时的失败闭合推断是「路由 ≠ 协调者模型才算显式」——一旦被撤销的显式路由**恰好等于协调者模型**，就会被误判成继承而放行。现在 `retire()` 连 `routeOrigin` 一起继承，显式就是显式，撤销后替补照样激活不了。
- **② 冷恢复的 `pendingRoute` 只查了插件黑名单。** `restore()` 在把挂起的换模应用回去之前，只跑 `assertRouteAllowed`（鲸群自己的 `blockedModels`），没查 Host 名单。于是「切到 Kimi → Host 撤销 Kimi → 进程冷恢复」这条链上，仍然会 `model.select(Kimi)` 并把 `pendingRoute` 清掉，等于撤销失效。现在改成走 `assertMemberRouteAllowed`（黑名单 + 实时名单 + 来源判定一起），被拒就暂停该成员并**保留** `pendingRoute`，等策略变化后还能重试。
- 这两处都是「读名单的地方漏了一处」，不是模型设计问题；但正因为漏在边角路径上，不主动构造场景测不出来。
- 验证：`npm run check` exit 0；`npm run release:check` PASS（0.9.7 与 lockfile 同步）；默认套件 **332 项 303 通过 / 0 失败 / 29 跳过**。新增两条回归都按安全审查给的复现构造：①显式路由=协调者模型 + 只授权别的模型 + 退员 → 替补 `routeOrigin` 仍为 `explicit` 且激活被拒；②`pendingRoute` 指向已被撤销的显式路由 → 冷恢复 `select` 调用次数为 0、成员暂停、`pendingRoute` 保持 `true`。宿主矩阵（`release:check --channel rc`）本轮仍 SKIP，原因同 0.9.6：本机没有可指向的 DSH 运行时目录。

## 0.9.6 · 2026-12-14 · 正式版

- **修掉一个把自己锁死的授权门 bug（用户报的「恶性」）。** 鲸群一直从 Session 事件投影 `subagent/model-selection-policy` 读「允许的子代理模型名单」，但当前 DSH 已经把这个事件降级成仅日志的遗留记录——`@deepseek-ai/dsh-tool-subagent` 的 `src/model-selection-state.ts` 原文写着「Current releases neither append nor read it: delegation reads the Host setting at each call」。于是新会话里那个投影**恒为 `null`**，鲸群一律走「只能继承协调者模型」分支：用户明明在设置页勾了 `lingji/moma/kimi-k3.1-pro`，`swarm_assign` 照样报 `no authorized DSH child model route`。以前没被发现，是因为「协调者=目标模型」这条路径本来就不需要授权，把 bug 完全遮住了；连报错都还在劝用户「再去设置里勾一次」。
- 现在名单唯一来源是 DSH 的 Host 服务 `ctx.get('subagentModelSelection').allowedRoutes()`，**每次委派实时采样**；只有服务缺失（老 DSH）才回退旧投影。名单里的模型直接放行，不再要求与协调者同模型。
- **`human` 授权通道整个删掉。** 原来 `/swarm model` 带 `human=true` 可以绕过名单，但在当前 DSH 下绕过也没用——DSH 自己会在 spawn 阶段拒；留着就是一条看着能走、实际走不通的第二条路。现在设置页是唯一权威，人类命令同样受限（`/swarm model` 本身保留，它只管换模，不再兼「授权」）。按「如无必要，勿增实体」删掉，不留兼容分支。
- **规则建队的默认路由改为真正读 Host `defaultModel`。** 上一个修复里 `omittedRouteText()` 承诺「不传 route 就用 DSH 默认子模型」，但 `plan()` 与激活路径仍用协调者模型，文案与实际不符。新增 `resolveDefaultRoute()`：有 Host 默认就用它（并做黑名单、模型目录、并发变更三重预检），没有才继承协调者；新增 `routeOrigin`（`explicit` / `default` / `inherited`）写进成员投影，让「这个模型是谁选的」变成可判定的事实而不是猜测。
- **补三条授权绕过。** ① 已启动成员的显式路由在每次激活与投递前按实时名单重校（原来只在建队时校验一次，Host 撤销后仍能继续用）；② 替补验收者补写 `routeOrigin`，老看板没有该字段时按「与协调者不同即显式」失败闭合，不会被误判成继承而放行；③ 冷恢复应用 `pendingRoute` 前先按当前策略校验，被撤销就不应用。
- 已知限制：Host 撤销某模型后，**已经 spawn 出去的成员**不会跟着换模型——撤回等于杀进程，DSH 自己也只在 spawn 阶段把关。这条写在这里而不是假装能处理。
- 验证：`npm run check` exit 0；`npm run release:check` PASS（0.9.6 与 lockfile 同步）；默认套件 **330 项 301 通过 / 0 失败 / 29 跳过**（0.9.5 是 325 项）。新增用例覆盖：Host 实时授权放行（无遗留事件）、Host 撤销后拒绝、Host 抛 `INVALID_MODEL_SELECTION_SETTINGS` 原样传播且不回退、Host 默认子模型文案与**实际传给激活的 agentOptions.route** 一致（自动建队与手工 `swarm_assign` 各一条）、遗留投影只作为无服务时的回退且人类命令无法借它放行。宿主矩阵（`release:check --channel rc`）本轮 SKIP：本机没有可指向的 DSH 运行时目录，该项从未通过不等于通过。

## 0.9.5 · 2026-12-14 · 正式版

- **报错补上免授权出口，别再让人去点菜单。** 0.9.3 的文案只说「停下来让用户运行 `/swarm model`」，但**不传 `route` 就会继承协调者模型，本来不需要任何授权**（`board.js:201` 用 `spec.route ?? defaultRoute`，而授权校验只针对显式传入的 route）。于是一个只想干活的模型被自己的报错卡住。现在文案先给这条零成本路径并点名协调者当前模型，再给需要用户动手的那条。
- **自动建队失败不再只写日志。** 0.9.4 之前，规则钉死未授权模型时，自动建队失败只进 `logger.warn`，界面表现为「开了鲸群但没有队伍」，用户以为插件坏了，接着手动 `swarm_assign` 指定模型 → 撞上授权拒绝。现在这类失败会在板上留一张 `phase: 'stopped'` 的终局板 + 一条系统公告，写清被拒的 provider/model、两个出口，并可被 `swarm_board` 读到。终局板不参与 `boardIsLive` 判定，不影响下一轮开班，同一失败也不会重复刷屏。
- 只对「没有已授权子模型路由」这一类失败写公告；模型目录缺失、被黑名单禁用、以及取消/停止/换轮这类竞态仍然只记日志、不建板——避免每次被打断的启动都留下一张空板。
- 验证：`npm run check` exit 0；默认套件 **321 项 292 通过 / 0 失败 / 29 跳过**；真实 Edge **321/321/0/0**；新增用例做了反向变异（把公告接线去掉，断言立刻变红）。

## 0.9.4 · 2026-12-14 · 正式版

- **修「没配模型的成员被画成无关模型角色」的谎报头像。** 没配 `route` 的成员是常态（规则建队与手动派活默认都「继承协调者模型」），但 `Avatar` 在拿不到 `model` 时会走 `avatarSeedOf(name)` 把名字哈希成 0–10，落到任意模型立绘上。实算一批真实成员名：`verifier→Sonnet`、`verifier-2→GLM`、`verifier-3→Fable`、`verifier-4→Sol`、`audit-cloud→Astra`、`audit-policy→Fable`、`audit-messaging→Kimi`、`tester→MiMo`——它们实际跑的都是协调者的模型，头像却在谎报另一个模型。
- 现在头像语义是「这个成员实际跑的模型」：有 `route` 用它，没有则回退到**协调者当前模型**；悬停提示同时改为「继承协调者模型（<model>）」，中英都有。`monitor`（注视的眼睛）、`user`（火柴人）、`coordinator`（固定 0 号）三个特例的优先级保持不变、仍在模型判定之前。
- 副作用是**有意的**：同模型的多名成员现在长得一样——它们确实跑同一个模型，个体靠旁边的别名区分。
- 验证：`npm run check` exit 0；默认套件 **318 项 289 通过 / 0 失败 / 29 跳过**；真实 Edge **318/318/0/0**；验收者用像素级对比确认前后差异**只落在两个原本错画头像的圆内**（21852 px），并做了反向变异（删掉回退后旧行为复现、断言变红）。

## 0.9.3 · 2026-12-14 · 正式版

- **修「未授权子模型」的报错让模型自己绕圈。** 原文案是并列句：`Select an authorized DSH child model route, or ask the user to use /swarm model.` 读起来像「两个可选方案」，于是模型会去试「在 `swarm_assign` 里显式传 `route`」这条死路——而那道门检查的正是这个值，工具调用又走 `human = false`（`src/runtime.js:224-231`），**传参永远不可能自我授权**，否则模型就能给自己开任意模型。现在改成只有一个出口的祈使句：*「本会话没有已授权的子代理模型路由。停下来让用户运行 `/swarm model` 选择模型；给 `swarm_assign` 传 route 不能授予这个授权。」*
- 起因：其他会话里 AI 反复在「试 route / 猜是不是插件没配子模型 / 要不要问用户」之间循环。真正的机制是：会话投影里的 `allowedRoutes` 来自客户端模型菜单（`src/board.js:63` 监听 `subagent/model-selection-policy`），没有授权过就是 `null`，此时子代理只能沿用协调者当前模型；规则里钉死的其他模型一律被拒。
- 测试加强：`test/runtime.test.js` 现在断言新文案同时包含「没有已授权路由」「让用户运行 /swarm model」「传 route 不能授权」三个要素，并做了变异验证（把文案改回旧句，该断言立即变红）。
- 验证：`npm run check` exit 0；默认套件 **318 项 289 通过 / 0 失败 / 29 跳过**；真实 Edge **318/318/0/0**。

## 0.9.2 · 2026-12-13 · 正式版

- **概览时间线区块改成原生那种「数据列表」，不再是卡片堆叠。** 0.9.1 里每个任务是一张大圆角卡片，一屏只放得下 6 条；现在改成 52px 扁平行 + 细分隔线，一屏能看十几条。逐行补上：状态图标（完成=绿勾、进行中=蓝点、待处理=灰点、受阻=警示色）、彩色状态词、右侧 40×4px 细分条与百分比、子任务缩进体现层级。`打开 Timeline` 从居中独占一行移到标题区右上。
- **顶部加进度摘要**：绿色已完成段 + 蓝色剩余段的进度条、大号 `x/y`、以及「叶任务完成单元 x/y（非官方进度）」。
- **故意不显示总体百分比。** 原生 Timeline 的百分比是按 `timeShare` 加权归一算出来的（`dsh-timeline/src/tasks.ts:297-336`，`records.ts:76` 定义字段），同样的树会出现 `20/26` 却显示 `81.82%`；我们只有叶任务 `task.done` 二元组，自己除会与原生数字打架。**逐行百分比照常显示**（`done[0]/done[1]`，与原生同源），总体只给 `x/y` 并标注非官方。
- 无障碍：状态图标 `aria-hidden`，逐行进度条带完整 ARIA，长标题 `overflow-wrap:anywhere`；420px 窄栏无横向溢出。
- 验证：`npm run check` exit 0；默认套件 **318 项 289 通过 / 0 失败 / 29 跳过**；真实 Edge **318/318/0/0**；420px 下 `horizontalOverflow: false`。

## 0.9.1 · 2026-12-13 · 正式版

- **新增：概览页内嵌「时间线」区块。** 只读展示当前会话的 DSH Timeline：活动树标题、树数量、叶任务完成单元、任务层级与官方状态；点击任务或「打开 Timeline」调宿主 `sidebarRight.openTabIn(sessionId,'timeline')` 切到原生右栏页。数据直接读宿主投影 `useProjection('timeline')`（key 见 `dsh-timeline/src/projection.ts:90`），**不新增 RPC、不复制官方加权进度算法、不写死树数据**；仅在概览页挂载，切走即卸载。计数是对叶任务 `task.done` 元组的求和，文案明确标注「非官方进度」，官方进度仍在原生 Timeline 面板内。
- **「未启用」与「空树」拆成两种状态。** 宿主 `projection-store` 里 `undefined` 同时代表「插件未挂载」与「首帧未到」，所以给首帧 250ms 确认窗口：窗口内显示「正在确认 Timeline 是否可用…」，超时仍无投影才显示「Timeline 不可用」并给出启用路径；有投影但无树显示独立空态。此前未启用 Timeline 的用户会永久停在加载态。
- **`isolated` 缺 `cwd` 时给出可执行提示，而不是硬拒绝。** 会话 cwd 本身是 checkout 时不传 `cwd` 也能成功，所以只在 `swarm_assign` 返回串与 guard 文案上补「隔离树基于会话 cwd，若它不是 Git 仓库请带 `cwd=<checkout>` 重新指派」，工具缺失分支的报错保持原样。
- **`revise` 后的 `cursor` 拒绝文案给出行动指令。** 原先只报「Submit against the numbered brief you received…」，调用者读完不知道该结束回合还是换号。现在拆成三种成因分别给指令：非法号保留原文；引用了旧号但 `cursor` 已到 → 直接按当前号重交（**不要求结束回合**，否则白丢一轮）；引用了当前号但 `cursor` 落后 → 明确「结束本回合以接收最新 brief」。
- **HANDOFF 沉淀「编排与审计的十一条教训」**（`docs/HANDOFF.zh.md`）：含自动建队 brief 不带范围、先退休导致报告永久无法签收、全量测试不能在剥掉 `.git` 的副本里跑，以及协调者三次「把局部观测当全局事实」的实例与对策。
- 验证：`npm run check` 通过；默认套件 **318 项 289 通过 / 0 失败 / 29 项 Edge 条件跳过**；真实 Edge（`SWARM_PREVIEW_BROWSER_TEST=1`）**11/11**，含右栏 420/600px 四页无横向溢出；`lib/client.js` +235/−9、`src/tools.js` 与 `src/board.js` 为提示与文案层改动，`engines.dsh` 仍为 `^0.3.0-rc.1`。

## 0.9.0 · 2026-12-13 · 正式版 · 适配 DSH 0.3.0

- **兼容范围改为 `^0.3.0-rc.1`。** 之前声明的 `0.2.2-rc.5 || 0.2.3-alpha.4` 让 DSH 0.3.0-rc.1 以 `incompatible-version` 整包拒绝、插件在启动时被禁用。现在声明 0.3.x 全系列（含 0.3.0 的预发布版本）；0.2.x 宿主不再由本线支持，会明确被拒而不是半可用，0.2.x 用户改走同日的 0.8.15 `legacy` 线（下一条）。四个 `@deepseek-ai/dsh-*` peer 依赖同步到 `^0.3.0-rc.1`。
- **按升级指南迁移 `create_worktree`。** DSH 自 0.2.2-rc.4 起把这个模型工具并入 `enter_worktree`（既建又进），插件的隔离工作树提示、`beforeCheckout` 白名单与 `swarm_assign` 的能力探测仍指向旧名，导致 isolated worker 永远被挡在「先建工作树」这一步。现在统一改为 `enter_worktree`。
- 核对了其余被用到的接口在 0.3.0 上仍然成立：`ctx.sessionProjections.register` 的投影定义形状（key/stateVersion/stateSchema/init/apply/wire）、`ctx.tools` 的 `defineTool`/`guard`/`get`、`appendPluginRecord` 与 `SessionStore.flush`（后者已迁到 `@deepseek-ai/dsh-session-store`）、`ctx.subagents.startActivation` 的 `childId` 契约、以及 Client 侧的 `settings.section`、`settings.section.icon`、`sidebar.right.pane.tab` 与 `sidebarRightTabs` 服务。
- 发布检查收敛为单一 `rc` 通道（0.3.0-rc.1），并把 `@deepseek-ai/dsh-session-store` 纳入固定的依赖身份校验。
- 验证：默认 310 项 281 通过 / 0 失败 / 29 项 Edge 条件跳过；真实 Edge 310/310/0/0；本机 desktop profile 安装 0.9.0 后在 DSH 0.3.0-rc.1 上重启，`include:agy-swarm` 的 `fiberPhase` 为 `active`（此前是被 `incompatible-version` 禁用的空行）。

## 0.8.15 · 2026-12-13 · 0.2.x 兼容线（`legacy` 通道，发布晚于 0.9.0）

从 `v0.8.14` 起的分支 `legacy/0.2`，运行时只改一处；主线不受影响。发布位是 npm `legacy` dist-tag 与 GitHub `v0.8.15`（非 Latest），`latest` 仍是 0.9.0。

- **修 isolated worker 在 0.2.x 上开不了工。** `create_worktree` 在 DSH `0.2.2-rc.4` 并入 `enter_worktree`，旧代码仍按旧名探测，于是本包自己声明的 `0.2.2-rc.5` / `0.2.3-alpha.4` 上，`swarm_assign` 带 `isolated: true` 会直接报“Enable DSH's worktree bundle”而不肯开工。现在按宿主实际存在的名字探测（`enter_worktree` 优先，退回 `create_worktree`），工具描述、成员初始提示、`beforeCheckout` 白名单与 guard 文案都跟随解析结果。补两条单测覆盖「只有新名 / 只有旧名 / 两个都有 / 两个都没有」四种宿主。
- **放宽 `engines.dsh`，下界有据可依。** 从两个精确版号 `0.2.2-rc.5 || 0.2.3-alpha.4` 改为 `^0.2.2-rc.2 || ^0.2.3-alpha.4`：worker 启动路径要调 `ctx.subagents.rootOf()` 与 `ctx.subagents.resolveName()`，逐个下发 `@deepseek-ai/dsh-subagent` 比对后确认这两处在 `0.2.2-rc.1` 不存在、`0.2.2-rc.2` 才出现（`sessionProjections`、`defineTool`、`appendPluginRecord` 在 rc.1 已具备，不是卡点）。同步放宽四个 `@deepseek-ai/dsh-*` peer。
- 验证：默认 312 项 283 通过 / 0 失败 / 29 项 Edge 条件跳过；真实 Edge 312/312/0/0；npm 回读 tarball 与本地逐字节一致（1,068,136 B，`sha256 c111d724…`）。**以上均为「源码级 + 离线 harness + 真实 Edge 渲染」的结果，不含 0.2.x 真宿主验收**；`legacy/0.2` 冻结在 `a6c170c`，后续补丁另起 `0.8.16`，不改写已发布提交。

## 0.8.14 · 2026-12-13 · 正式版

- **文档修正（无运行时改动）。** README 的安装段落仍停在交付包时代的 0.8.7-rc.1 本地 tgz，改为 npm `@latest` 通用安装，并补上镜像滞后时的官方源写法；TESTING 的放行条件标题与安装命令去掉候选版号；ARCHITECTURE 的「适用版本」改成随 CHANGELOG 走的正式版表述。
- 验证：默认 310 项 281 通过 / 0 失败 / 29 项 Edge 条件跳过（本轮未改代码）。

## 0.8.13 · 2026-12-13 · 正式版

- **监控者不再借用模型立绘。** 监控者是结构角色（不跑模型），此前按名字哈希落到了 Sonnet 的角色上，看起来像「监控者用了 Claude」。现在与人类用户一样使用中性图形：监控者是一枚「注视的眼睛」，右上角带高光；中英文读屏「监控者（只观察，不跑模型）」。
- 协调者仍是 DeepSeek 鲸鱼娘（品牌位），模型成员按 \`route.model\` 取角色。
- 验证：默认 310 项 281 通过 / 0 失败 / 29 项 Edge 条件跳过；真实 Edge 310/310/0/0。

## 0.8.12 · 2026-12-12 · 正式版

- **修掉「设置里头像不跟模型」的真因。** `Avatar` 之前把名字预先哈希成数字种子再交给 `avatarSvg`，而 `normalizeSeed` 对数字种子直接返回、不会走模型映射——所以 0.8.10/0.8.11 的「按模型选角色」在界面上从未生效。现在传原始名字，模型映射先执行，认不出才退回名字哈希。
- 验证：默认 309 项 280 通过 / 0 失败 / 29 项 Edge 条件跳过；真实 Edge 309/309/0/0；预览探针确认同模型的两名成员头像 SVG 字节一致。

## 0.8.11 · 2026-12-12 · 正式版

- **用户头像换成手绘火柴人。** 上一版借用 15px 的 UI 人形图标，放大后发虚、和成员立绘风格也不搭；现在用 64×64 栅格、圆头圆角笔画自绘（`userAvatarSvg`），任意尺寸都清晰，仍用主题 token 上色。
- 验证：默认 309 项 280 通过 / 0 失败 / 29 项 Edge 条件跳过；真实 Edge 309/309/0/0。

## 0.8.10 · 2026-12-12 · 正式版

- **人类用户不再借用模型立绘。** DSH 没有把登录用户的头像暴露成客户端或宿主服务（客户端只有 layout/locale/sessions/slots/theme/timer/uiWorkspace/workspaces，宿主也没有 account/profile），所以 `user` 现在渲染为中性人形徽标（中英文 `avatar.user` 读屏），不再随机落到某个模型角色上。
- **设置页头像跟随所选模型。** 成员行的头像预览现在传 `worker.model`，改模型时预览同步换脸；角色名（无模型）仍按名字稳定取脸。
- 验证：默认 309 项 280 通过 / 0 失败 / 29 项 Edge 条件跳过；真实 Edge 309/309/0/0。

## 0.8.9 · 2026-12-12 · 正式版

- **头像按模型对应，不再随机。** 这些头像在上游本来就是「一个模型一个角色」（`assets/avatars/NOTICE.md` 记了出处：deepseek 鲸鱼娘 / kimi / glm / qwen / doubao / opus / sonnet / astra / fable / mimo / sol）。现在成员优先按自己的 `route.model` 选角色：同一模型在任何别名下都是同一张脸，协作者换模型后头像也跟着换；认不出的模型才退回按名字哈希。协调者固定 0 号（鲸鱼娘），即使它跑在别的模型上。
- 匹配按词元而不是裸子串：`qwen3-max` 命中 qwen、`claude-opus-4-1` 命中 opus，而 `solution-9` 不会误命中 sol。
- **未做（宿主能力缺口）：** 清理历史子智能体不可行——`sessions` 没有删除方法，`agents` 没有移除方法，`subagents` 只有 `interrupt` 与整棵树 teardown 的 `drainDescendants`，客户端也没有子智能体行列表的排序槽位（只有 `conversation.session.header.actions.subagent.footer`）。因此「开新一轮时删掉旧子智能体」和「原生入口倒序」都需要 DSH 核心提供删除/排序能力。
- 验证：默认 308 项 279 通过 / 0 失败 / 29 项 Edge 条件跳过；真实 Edge 308/308/0/0。

## 0.8.8 · 2026-12-12 · 正式版

**关系图连线上的交互时序。** 每条真实交互的连线上有一枚帖号徽标，点击/Enter/空格直接跳到该帖在讨论板的位置（复用现有原帖定位链路，不会顺手把通信筛成某个成员）。

- 徽标显示**绝对帖号**（如 `#12`），不是重排的 1..N：帖号天然有序，并与讨论板、导出、日志里的 `#编号` 对应。
- 同一对成员多次交互只显示首次帖号，完整帖序与次数进悬停提示与读屏文案（`#12 → #18 → #21`）。
- 提及图按真实 `from → to`；协作图的结构边回退到建立它的事实帖（执行者取简报帖、评审虚线取对应评审帖、监控边取 monitor 帖）。**找不到事实帖的边不显示徽标**，不硬编号。
- 回放拖动游标时徽标随窗口重算：早期交互退出窗口后徽标消失，不出现「未来的帖号」。
- 密集图不再重叠：徽标先沿自己的曲线选位，再以锚点做环形偏移（带细引导线），两轮都无零碰撞位置时**隐藏徽标**——绝不画已知重叠。被隐藏的边仍可在连线 tooltip 里读到首个相关帖、完整帖序与次数，图例也写明这一降级。
- 结构边 tooltip 用「首个相关帖」而不是「首次交互」，避免标称 A→B 却点开 B→A 的帖。

**验证**：默认 307 项 278 通过 / 0 失败 / 29 项 Edge 条件跳过；真实 Edge 307/307/0/0。密集板（9 成员 / 72 条有向边）在 1100 主区、1100 全屏、800×520 全屏、380 侧栏均 0 碰撞；1100 全屏可见徽标 56.9%、800×520 全屏 83.3%，其余两档 100%，隐藏策略已写入图例。3 人反向板与 8 人密集板两条新用例都用「剥掉修复」的副本验证过会变红。

## 0.8.7 · 2026-12-12 · 正式版

在 0.8.6 基础上并入第三方 0.8.7-rc.1 审查修复包，并由本仓修复其审查发现的阻断缺陷、补齐验收者显示名。rc.1 → rc.2 → rc.3 的完整过程见下方三个候选条目的记录；正式版与 rc.3 内容一致，仅在真机验收通过后改版本号。

**宿主协作语义**
- 恢复投递改为按收件游标判定（新增第 13 个 Remote `recoverMember`），回执区分排队/已接纳/暂停，并按轮次、成员、简报、报告、结论、游标做票据校验。
- 新增成员级调度器：同一成员换模与投递串行，其他成员照常；任务按根对象隔离，旧任务不会吞掉重开会话的新任务。
- **选择失败也会释放投递队列**（rc.2 修复）：此前「已有 capacity/closing 积压 → 换模失败 → 期间无新帖」会让积压留在板上却不再自动投递。
- 事实链区分「当前负责」与「实际签字人」：换验收员后旧签收不会记到接任者名下，多份待审按验收员聚合，返工归执行者。
- 配置允许整组或单人继承协调者模型（Provider/模型同时留空），只填一项会明确报错。

**界面**
- 讨论板证据按精确帖号定位，聚焦不再被新消息挤走，旧卡片 `#2` 不再匹配 `#200`。
- 「最新 ↓」移到输入区上方，不再遮挡发送按钮（380/420/900/1100 实测）。
- 大队伍关系图 1–32 执行者 × 四档窗口无重叠、无越界，可滚动。
- **验收者带显示名**（rc.3）：自动创建的验收者默认「验收 · 本组执行者显示名」，`swarm_assign` 支持 `verifier_display_name`；旧板退回角色名「验收者」。

**质量**
- 新增 `docs/Review&Debug.md`、`docs/功能TODO.md`、`docs/功能TODO-落地计划.md` 与 `TESTING.md` 异机验收清单。
- 默认 299 项 272 通过 / 0 失败 / 27 项 Edge 条件跳过；真实 Edge 299/299/0/0。
- 边界：自动化全部运行在本仓离线 harness（Host 为受控替身）与真实 Edge 客户端；真实 DSH 宿主/提供商/模型的验收以当次真机结果为准。
- 已知边界：工作树绝对路径与宿主错误文本会进入公开板与验收单导出，外发前需脱敏。

## 0.8.7-rc.3 · 2026-12-12 · 审查候选

- **验收者也有显示名。** 验收者由运行时自动创建，以前只有 `@别名`，在关系图与成员卡上和带显示名的执行者混在一起时会显得格格不入。现在默认显示名是「验收 · 本组第一个执行者的显示名」（无显示名时用别名）；`swarm_assign` 新增可选 `verifier_display_name`，显式传入时原样使用；替补验收者沿用原验收者的显示名。
- **旧板回退。** 对没有显示名的旧板（或历史记录），关系图节点退回角色名「验收者」，与协调者/监控者的标签风格一致，不再单独露出 `@别名`；`@别名` 仍是协议标识，`aria-label`/`title` 保留。
- 验证：默认 299 项 272 通过 / 0 失败 / 27 项 Edge 条件跳过；真实 Edge 299/299/0/0。

## 0.8.7-rc.2 · 2026-12-12 · 审查候选

- **换模失败也会释放投递队列。** rc.1 里，如果成员已有 capacity/closing 积压，用户再换模、原生选择失败，且期间没有新帖，调度任务结束后积压会留在板上却不再自动投递，只能等外部事件或手动恢复。根因是 `src/tools.js` 的 `switchModel` 只在选择成功后调用 `deliver`。现在无论选择成功、失败还是被取消，都会释放一次 outbox；失败仍原样抛出。新增回归：回退该释放即变红。
- **测试可信度修正。** `test/remote.test.js` 的端点委派用例改为按真实端点表 `ENDPOINTS` 构造，少委派一个 Remote 就会红；新增「恢复在 await 期间成员被退员」的回归（回退 `src/runtime.js` await 后的复查即变红）；真实 Edge 的恢复回执用例改名为「client」，并在注释里写明假 Remote 自己写游标，**不能**用来证明 Host 侧已接纳语义。
- **已知边界（本版未改行为，只写清风险）：** 工作树绝对路径会写进公开板 notice 并随报告进入验收单导出；宿主错误文本截断后进入 `fault`。把验收单外发前需要自行脱敏，后续版本再考虑白名单。
- 验证：默认 297 项 270 通过 / 0 失败 / 27 项 Edge 条件跳过；真实 Edge 297/297。

## 0.8.7-rc.1 · 2026-12-12 · 审查候选

- 宿主新增 `recoverMember`。恢复时核对轮次、成员与版本，只重试目标成员，回执区分排队、暂停和收件进度。已有公开及私信接口保持兼容。
- 新增按成员协调模型切换和投递的调度器。取消、退员、关闭与重开会话时隔离新旧任务。工具可退出共享建队等待。
- 统一收件、签收、别名及配置规则。允许整组和单个执行者继承模型。交接列表区分返工、待签和缺证，历史详情保留实际签字者。
- 修正讨论板证据焦点、旧帖定位、最新按钮与输入栏遮挡、大队伍全屏布局。统一当前板的证据索引。
- 增强验收快照容错、迁移前校验、锁文件一致性与临时目录清理。新增 [异机验收清单](TESTING.md)。本候选尚未完成 RC、Alpha 真实宿主及模型验证。

## 历史版本

- 0.8.6（基于 0.8.5，仅客户端）
  - 讨论板筛选栏按一个规格对齐：`--agy-control-h:40px` 同时管住搜索框、成员下拉与筛选图标；删掉早期 `align-items:flex-end` 时代留下的两处 `padding-bottom:9px` 基线补偿（栏早已居中，它把「N 条通信」顶高了约 4.8px）。窄屏换行后下拉吃满该行、计数靠右。380 侧栏 / 560 / 700 / 1100 四档实测：文字中心差 −4.8px→−0.3px，控件高度差 0.7px→0，计数右缘与栏内容右缘差 0。
  - 成员页头像可直接打开子代理会话：目录与旧网格两处都复用讨论板那套头像按钮（鼠标与键盘 Enter 一致），协调者/监控者保持静态头像，未启动与已退出成员保持禁用。顺带修掉旧网格的父会话缺陷——`parentSessionId` 原先取 `board.sessionId ?? board.id`，但正式 projection 没有 `sessionId` 字段，`board.id` 是随机 UUID，真实环境会把板子 UUID 当父会话；现在改取协调者 `member.id`（即 root session id），回归测试改用真实 `openBoard()` 输出，不再人为注入生产里不存在的字段。
  - 关系图补上验收者：新增 `verifier` 节点（已退出的不画），并画「协调者→验收者」与「被验收 worker→验收者」的评审虚线（按节点对去重）；提及图映射包含验收者，其收发的消息能落到自己的节点上。非全屏首行由既有节点的真实 bottomMost（含标签）推出，全屏复用同一批网格槽位，四个视口与全屏下圆两两不相交、标签不被裁切。
  - 图例新增「验收关系 / Review relationship」：此前评审虚线是蓝色虚线，而图例只有绿实线、蓝实线、灰虚线三项，等于画了线却不解释；现在图例色与 `.kind-review` 边一致，等待项的样式与提示文案未改。
  - 验证：默认 267 项 245 通过 / 0 失败 / 22 项 Edge 条件跳过；`SWARM_PREVIEW_BROWSER_TEST=1` 为 267/267/0/0（含四条 LegacyBoard 真实导航路径与四档筛选几何的 Edge 断言）。
- 0.8.5（基于 0.8.4，仅客户端）
  - 修正 0.8.4 的成员等待卡：协调者与 monitor 不再显示并不适用的「子代理等待/恢复」卡（它们的公开收件游标不代表工作队列）。
  - 验收员自己的等待文案改为「待你签收 @worker 的报告 #N」，不再错把 worker 写成签收人；中英文与 420px 右栏均已用真实 Edge 探针复核。
  - 其余行为与 0.8.4 相同；默认 258 项 240 通过、真实 Edge 258/258。
- 0.8.4（基于 0.8.3）
  - 右侧栏鲸群面板改为自己吃滚动：宿主右栏 tabBody 是定高 `overflow:hidden`，侧栏形态现在建立内部滚动区（`overflow-y:auto` + `scrollbar-gutter:stable`），讨论板/成员/关系图都能正常滚到底；主区形态仍交宿主文档滚动。
  - 讨论板头像可点：除协调者/监控者外，点任意成员头像（或键盘 Enter）直接用 `uiWorkspace.openSession({parentSessionId, childSessionId, mode})` 打开该子代理的会话页，可查看其思考与工具细节。
  - 完成 Astra TODO 的 P1 两项：成员行显示当前等待原因、最后已接纳帖号、待投递数，并提供单次「恢复投递」；成员卡增加「简报 / 交付 / 签收」定位链，点击跳到对应原帖，缺失时明确标出；复制摘要与导出验收单同源。
  - 新增「交接与恢复」摘要：只按已有事件列出未接纳投递、未签收报告与最后操作，打开面板不触发模型请求。
  - 仍未做：大板分页/传输性能、跨轮实际用量与费用、运行前配置诊断、跨进程投递恢复、运行中配置热更新（见 `docs/功能TODO.md`）。
  - 验证：默认 258 项 240 通过、18 项 Edge 条件跳过；`SWARM_PREVIEW_BROWSER_TEST=1` 为 258/258 全绿。
- 0.8.3（正式发布，基于 0.8.2）
  - 指派、简报、报告、评审和成员交接写入可选结构化记录。宿主、时间线回放、验收单使用同一套证据规则；旧记录保留原文，无法佐证时标为待核实。
  - 面板操作固定轮次与成员。收件人离开后保留草稿并等待重新选择；区分成员私信与协调者公开定向。重复发送有操作 ID，晚到回执不会清除下一条草稿。
  - 自动建队可随模式关闭或实例销毁取消，首笔写入前复核策略；满载时保留排队任务，已追平的收件游标直接跳过。RC 和 Alpha 使用各自公开的角色工具选择接口。
  - 迁移助手按 YAML 条目更新包名，安装由目标机包管理器同步依赖和锁。补齐 Alpha peer 范围，集中维护十二个 RPC 的身份与描述符。
  - 保留 0.8.2 的 README、界面截图、原有命令、工具名和页签。文档补齐普通消息真实模型验收、Remote 写参数、发布门禁入口和包内容边界。
  - 本版验收：RC 真机完成普通消息自动组队（7 worker + 2 verifier）与真实模型调用；默认 253 项 238 通过、真实 Edge 253/253；`release-check --strict` 双通道 exit 0。Alpha 0.2.3-alpha.4 仍只有契约与依赖门禁证据，未跑真宿主，不能宣称 Alpha 通过。
- 0.8.2：README 重写为面向使用者的短文档 + 5 张真实界面截图。
  - 结构：一句话 → 安装（npm / 本地 tgz）→ 两种开局 → 四页导览（配图）→ 设置页（配图）→ 命令速查 → 已知边界 → 文档。
  - 移出：0.2.1–0.6.3 的历史变更段落、实现与官方接口对照表、头像来源长文、组队预演与验收单的详细说明；这些内容分别在 CHANGELOG 更早条目、ARCHITECTURE、docs/ 与 git 历史里。
  - 新增 docs/images/ 5 张图（概览 / 讨论板 / 成员 / 关系图 / 设置页），由 tools/preview/render.mjs 用真实 Edge 渲染真实组件（演示数据），并裁掉预览壳。包内 files 增加 docs/images 与 CHANGELOG.md，保证 npm 页面能显示图片。
  - 运行时零改动。
- 0.8.1：**修复 0.8.0 的致命注册错误**（`typert: invalid invocation namespace "@tigaly/dsh-whale-pod"`，导致设置页读不到鲸群配置、DSH 启动即崩，只能禁用插件）。
  - 根因：Typert 的 namespace / Cordis service key 只接受 `[A-Za-z0-9_$.-]`，0.8.0 把带 `@` 与 `/` 的 npm 包名直接当 RPC 标识使用，违反宿主校验。
  - 修法：拆成两个身份。`PACKAGE = @tigaly/dsh-whale-pod` 只用于 npm 包名与 Web ModuleLoader id；`SERVICE = dsh-whale-pod` 用于 Cordis service key、Typert serviceKey/namespace、Remote namespace 与 `remote.<namespace>` 访问器；descriptor id 按官方格式 `<package>#<namespace>/<method>`。
  - 新增契约测试：`SERVICE` 必须匹配 Typert 段语法，且 descriptor 的 service/namespace 一律取 `SERVICE`，防止再次把包名当 RPC 标识。
  - 其余行为与 0.7.13 一致；**0.8.0 不要使用**，请直接装 0.8.1。
- 0.8.0：分发包改名为 **`@tigaly/dsh-whale-pod`**。
  - 改名动机：npm 上的 `dsh-agy-swarm@0.4.0` 是 higekibaka 维护的无关同名项目。为避免网络故障、registry 回退或手工搜索时误装另一套代码，鲸群从 0.8.0 起只使用 `@tigaly/dsh-whale-pod` 作为 npm 分发名。
  - 本次只改变分发/装载身份，不改变协作协议。冻结项包括：Loader `id: agy-swarm`；Session 记录键 `plugin:dsh-agy-swarm/change` 与 `plugin:dsh-agy-swarm/mode`；投影键 `agySwarm` / `agySwarmMode`；`/swarm` 命令；七个 `swarm_*` 工具；右侧栏 `id: dsh-agy-swarm` / `kind: agy-swarm`；设置页 `settings.section` 与 `settings.section.icon` 的 `id: agy-swarm`；命令 `definitionId: dsh-agy-swarm`。这些含旧字符串的值都是 legacy 协议/界面标识，不是 npm 包名。
  - 从 0.7.13 迁移（先备份 profile manifest 与已有的 `cordis.patch.yml`；desktop 将 `web` 换成 `desktop`）：
    ```sh
    dsh plugin --profile web remove dsh-agy-swarm
    dsh plugin --profile web add ./tigaly-dsh-whale-pod-0.8.0.tgz
    # 已有 override 时，先按 HANDOFF 1.1 更新其与 id 同级的顶层 name。
    dsh --profile web --dump-config
    ```
    第一条命令只用于移除旧分发包。配置中应只剩一个鲸群条目，且为 `id: agy-swarm` / `name: @tigaly/dsh-whale-pod`；同时不得出现 `name mismatch` / `skipping`，有效配置值也不得回落为默认值。重开原主会话后旧 board 仍在，因为 Session 记录键和投影键均未改变。
  - npm 发布前置条件与 `next` 先行流程见 [HANDOFF.zh.md](https://github.com/tigaly/dsh-agy-swarm/blob/master/docs/HANDOFF.zh.md)；在发布完成前，只能使用经过核对的本地 tgz，不要把 npm 安装命令当作当前可用入口。
- 0.7.13：修复右侧栏入口在真机上不出现。0.7.12 在 `apply` 里一次性探测 `sidebarRight`/`sidebarRightTabs`，而插件装配顺序晚于右栏 → 行/菜单入口被永久跳过（正文插槽却已注册，所以只看到半个功能）。现在整组「类型 + 正文 + 行/菜单入口」由 `ctx.inject(['sidebarRight','sidebarRightTabs'], …)` 在服务就绪时安装，`ctx.inject` 不可用时退化为 50ms×40 有界重试并告警；注册后 `tabs.get(kind)` 读回校验；re-inject/热重载幂等。验证：`npm test` 221/206/0/15，`SWARM_PREVIEW_BROWSER_TEST=1 npm test` 221/221/0/0。
- 0.7.12：把会话直达改成**右侧栏标签**（按用户实机反馈重做 F2），并按 0.7.11 增量评审修掉一批真问题。
  - F2 重做：`sidebarRightTabs.register` 注册「鲸群」标签类型 + `sidebar.right.pane.tab` 注册正文 + `sidebarRight.openTab` 打开；会话行图标/行菜单改为在**右栏**展开概览/讨论板/成员/关系图，正文复用同一棵 `SessionPage`（窄栏版式）。删掉了 0.7.11 里那套主区 View 切换（`viewBridges`/`selectView`/`activateWhale`/header 插槽注册）与 `#whale-pod/...` fragment 深链——前者在宿主里是空操作，后者桌面版没有地址栏。`sidebarRightTabs` 不存在时不注册入口，避免死按钮；冷会话按 `mounted` + `store adopt` 轮询重试，失败只提示不反向导航。
  - 设置保存不再清掉新策略：旧设置页提交时，未包含的字段取最新实时配置（显式 `[]` 仍可清空 `blockedModels`）。
  - 协调者唤醒补最后一道准入：`await publish` 之后、`root.followup` 之前再校验，命中黑名单则暂停协调者、零 followup 并留可见 notice。
  - 退员前校验替补路由：验收员路由被拉黑时拒绝退员并保留原指派，不再先写板后暂停。
  - 预演/验收单 CLI 输入保护：新增 `tools/file-identity.mjs`（`realpath` + `dev/ino`），两个 CLI 写前拒绝「`--out` 与输入同文件」的所有别名（大小写、8.3 短名、硬链接、符号链接），失败路径不写 out；预演识别内联 `- id:`、去 BOM、`disabled: true` 不再当启用预演。
  - 验收单不再丢报告：成员表外的报告进「无法归属」段；围栏内容不进命令结果；无证据的 `[pass]` 不算最终通过；退役验收者的历史签收仍有效。
  - 发布检查：拒绝用插件源码入口冒充宿主身份（改名「依赖身份」），新增 `--strict`（缺通道即非零）。
  - 建队顺序：候选板先在内存 plan+校验，通过才提交，超限不再先 append 再 close。
  - `package.json` 补 `@deepseek-ai/cordis`、`@deepseek-ai/schemastery` 的 optional peer 声明。
  - 验证：`npm test` 216 tests / 202 pass / 0 fail / 14 skipped；未能实测的项（暖会话切主区、真实右栏视觉、Alpha 通道）在文档中明确标注。
- 0.7.11：模型准入、会话直达入口与可复现交付链（F1 + F2 + R7 + R8 + R9 同树交付）。
  - F1 模型黑名单：新增 `blockedModels: string[]`（最多 64 条），一行一条 `provider/model`；按第一个 `/` 分隔并 trim 两段，model 内可继续含 `/`，大小写敏感精确匹配，不支持 provider-only 或通配。规则保存在归一化阶段拒绝命中项；手动/自动建队、首次/恢复激活、已启动成员续投递、Web `tell`、`/swarm tell`、插件换模和冷恢复选模均检查有效路由（含继承协调者路由），投影与 live 路由任一命中即拒，不静默替换模型。异步模型校验后按最新配置复检，公开投递在 flush 后使用同一份 fresh 成员快照，关闭校验期间改配置与新旧快照混用的 TOCTOU 绕过。
  - F1 运行边界：`running` 的公开当前回合不 retroactively 打断，不投递、不推进 cursor、不发新帖，下一次投递/激活才拦；新的 `tell` 私信无论 waiting/running 都先过策略。原生 `model/selection` 写入仅记录偏好、本身不拦，不宣称覆盖宿主原生所有即时切模路径。
  - F1 每轮人数上限：新增 `maxWorkersPerRound`（整数 1–32，默认 8），统计未移除 worker 与本批新增 worker；超限整批拒绝且不会先启动半支队伍。设置页提供黑名单与上限输入、校验及 Host 错误提示。
  - F2 会话直达：工作区侧边栏的会话行图标和会话菜单均可直接打开「鲸群概览」或「鲸群讨论板」；新增 `#whale-pod/<tab>/<sessionId>` fragment 深链，支持 `overview/messages/members/graph` 及 `board/discussion` 别名。每个会话用 `localStorage` 的 `agy-swarm:tab:<sessionId>` 恢复上次页签，坏值回退概览；未改投影协议或 Remote 端点。
  - R7 可复现检查：提交 npm `package-lock.json`；测试 loader 优先使用锁定的本地 devDependencies，并支持显式 RC/Alpha runtime 入口，移除个人临时路径依赖。新增 `npm run release:check` 通道身份检查与 RC/Alpha 矩阵，未提供 runtime 的通道明确 `SKIP`，不伪装通过；干净验收使用含 `.git` 的 clone/worktree。真实 Edge 的「回到最新」统一等待滚动稳定且确实到底，取代固定 sleep。
  - R8 组队预演：`tools/simulate-team.mjs` 改为只读 CLI，支持 JSON/YAML 配置、默认 desktop profile、`--text`、`--json`、`--out`、`--dsh-home` 与协调者路由覆盖；复用生产匹配和 plan，零 Host/模型调用，稳定输出不含 UUID/时间戳。超限保留完整名单并标记 `overLimit` / `limit.overflowWorkers`，未命中正常输出 followup；worker 与协调者黑名单都复用生产校验，root 命中时与真实建队一致拒绝。
  - R9 PR 验收单：新增 `tools/acceptance.mjs`、`test/acceptance.test.mjs` 与 `docs/ACCEPTANCE.zh.md`。从一轮 board JSON 或 `{ "board": ... }` 导出稳定 Markdown，包含目标、轮次时间、成员路由、逐成员报告、命令结果、指定 verifier 的返工/最终 pass、风险与数据缺口；支持 `--demo`、`--print-schema` 和 `--out`，不连接 Host 或重跑证据命令。
  - 集成验证：2026-12-10 最终工作树 `npm test` 为 **192 tests / 178 pass / 0 fail / 14 skipped**；`SWARM_PREVIEW_BROWSER_TEST=1 npm test` 为 **192 tests / 192 pass / 0 fail / 0 skipped**。RC 包通道已实测，Alpha 未实测，不声称 RC/Alpha 真宿主矩阵已全部执行。
- 0.7.10：按 0.7.8 外部评审修掉 3 个 P1 与 3 个 P2（清单见 `docs/REVIEW-ACTIONS.md`）。
  - P1 定向消息：宿主 `subagents.prompt(request, signal)` 的第二个参数是 `AbortSignal`，原先漏传，真实宿主抛 `TypeError`、收件数 0。现在传入一次性 controller 的信号，并把宿主返回的 `messageId` 透出。
  - P1 跨轮次停止：`post`/`tell`/`revise`/`removeMember`/`stop` 增加可选 `boardId`（客户端自动带上当前面板显示的轮次），与当前轮不一致直接拒绝——旧面板再也停不掉新一轮。
  - P1 停止后仍投递旧任务：`startConfigured` 在等待投递结束后复核轮次，已被停止/替换就不再给协调者补旧任务提示。
  - P2 重交报告仍显示「已通过」：工作线的评审必须绑定它所评的报告号（`@name #N`），旧评审自动失效。
  - P2 等待并发名额被换轮：`boardIsLive()` 增加「在途投递」判据（`runtime.busy()`），有 inflight 的一轮不算停摆。
  - P2 并发发帖回执错：`post`/`tell` 返回本帖编号，客户端按编号取帖生成回执。
  - 版本与验收：`package.json` 0.7.10；147 项测试全绿（含 18 项真实 Edge）。
- 0.7.9：头像出处与致谢口径修正（纯文档/注释，无运行时行为变化）。
  - `README.md` 头像段落改为致谢 `chen-006/meow-ai-arena` 与项目作者、说明用它的 11 张立绘作为界面角色头像；不再保留旧版对素材许可的推断式表述，也不再提及与本插件无关的另一个仓库。
  - 明确边界：上游该目录的 `NOTICE.md` 声明这些往期形象**不适用**其仓库级 MIT（大部分形象来自 B 站 ZipZipPipe），本插件只作界面内头像展示、不另行授权；新增随包分发 `assets/avatars/NOTICE.md`（上游中英文原文 + 派生说明）。
  - `docs/avatars-zh.md` 第二节由「用户授权」重写为「来源与使用边界」；`docs/HANDOFF.zh.md` 第 6 条与 C1/C9 同步。
  - 清掉随包发布的残留授权断言：`lib/avatar.js` / `lib/client.js` 头部注释、`CHANGELOG.md` 0.5.0 条目、`tools/preview/avatar-sheet.mjs` 标题。
  - `test/avatar.test.mjs` 的素材目录白名单扩为「11 张 WebP + `NOTICE.md`」，仍用精确 `deepEqual` 拒收任何多余文件。
  - 版本与验收：`package.json` 0.7.9；143 项测试全绿（14 项真实 Edge 按既有条件跳过）。
- 0.7.8：概览顶部不再把同一段话印两遍。
  - 修复：`board.title` 是 `objective` 首行前 90 字，短目标两者完全相同，概览的大标题与下面那行「目标」正文就成了「一大一小一模一样的字」。现在只在目标真的比标题多出信息时才显示：相等 → 不显示；标题是截断 → 只补 `…剩余部分`；自定义标题（`swarm_assign` 的 title）→ 仍完整显示目标。展开按钮的阈值也改按实际显示的那行算。
  - 版本与验收：`package.json` 0.7.8；143 项测试全绿（含 18 项真实 Edge）。
- 0.7.7：讨论板 = 人的异步指挥通道。
  - 新增：**定向消息可以选协调者**。协调者没有私有通道（它读的就是这块板），所以给它的定向留言会落成板上的定向帖（发起者 `user`、`to: [coordinator]`），由正常投递链异步交给它，其余成员也能在时间线上看到。
  - 新增：**公开发言的投递回执**。发完立刻显示「已投递给 @coordinator（异步送达…）」「已写入讨论板，但没有人被 @，成员不会收到通知」或「已私下发给 @x，不写入公开时间线」——此前不 @ 任何人就等于没送达，很容易让人以为发失败了。
  - 文案：公开发言的占位符直接写明「写 @lead 就是交给协调者」。
  - 预览：假 Remote 现在会真的解析 `@提及`（含 `@lead → 协调者`）并把这条写进假 board，UI 回执可以端到端验证。
  - 版本与验收：`package.json` 0.7.7；142 项测试全绿（含 18 项真实 Edge）。
- 0.7.6：没有 worker 的 board 不再「提醒」。
  - 修复：监控者在「全员安静」时发的 `All members are quiet while the swarm is open…` 会在**只有协调者和监控者**的 board 上反复触发，并作为一条 user 消息插进会话（真机反馈）。现在没有 worker 的 board（命令回退、等协调者派工）不再提醒——这种 board 根本没有「缺报告/缺评审」可言。
  - 保留原有去重：同一状态最多一条提醒，提醒本身不会重新拉起已结束的子会话（测试断言起点数量不变）。
  - 版本与验收：`package.json` 0.7.6；141 项测试全绿（含 18 项真实 Edge）。
- 0.7.5：自动轮次仍然插队（第三次真机复现）。
  - 修复：**没有规则命中时的自动轮次仍会注入 `Swarm objective: …`**。0.7.3 只堵住了「命中规则」那条分支，而 `startConfigured` 在无命中时会回退到 `start()`，那条路径照样 `root.followup` 一条 user 消息。现在 `startConfigured`/`start` 增加 `delivery` 参数：自动路径传 `prompt`（只写系统提示，绝不进会话记录），命令路径 `/swarm <任务>` 仍传 `followup`（命令文本不进模型上下文，必须显式交接）。
  - 无命中时的系统提示会说明「本轮只有协调者和监控者，请用 `swarm_assign` 自己派工」，避免协调者不知道该建队。
  - 契约测试补齐三条：自动+无命中不插队、自动+命中不插队、命令路径必须插队。
  - 版本与验收：`package.json` 0.7.5；140 项测试全绿（含 18 项真实 Edge）。
- 0.7.4：两处排版微调（真机反馈）。
  - 讨论板：头像下方的角色名 10px → **12px**（标签盒同步加宽 14px，四字名不再折行）；发件人 `@A → @B` 之前不同高——旧版 `.agy-post-recipients` 自带 `margin-top:5px` + `font-size:11px`，把收件人压成小字并下沉半行，现在收件人/箭头与发件人同为 14px 且按基线对齐。
  - 关系图：名称与头像之间的空白从约 36px 收到 **7px**。做法是把节点「脸块」高度从整个节点圆收到「圆心 + 头像半径」，头像贴住脸块底部（仍精确落在圆心），名称紧随其后；回归断言改成「名称不得压住头像，且与头像间距 ≤ 24px」。
  - 版本与验收：`package.json` 0.7.4；138 项测试全绿（含 18 项真实 Edge）。
- 0.7.3：鲸群模式「开着却不建队」与自动注入「插队消息」两个真机缺陷。
  - 修复：**停摆的 active board 会把后续消息永久挡掉**。0.7.2 及之前只要 `phase === 'active'` 就拒绝新一轮，而一轮没收尾（协调者忘了 `swarm_finish`、会话被压缩、用户直接关掉）就会永远 active —— 表现为「模式开着，上两轮也没建队」。现在只有真正在跑的一轮才拦（非协调者成员 `working`，或最近 `max(2 分钟, quietMs)` 内有帖子）；停摆的一轮让位给新一轮，`open()` 用同一判据，手动 `/swarm` 不再被卡死。
  - 修复：**自动建队不再插一条 user 消息**。原来会 `root.followup` 一条「`Swarm objective: … Assignments were created automatically by rules: …`」，在会话里排在用户消息后面等着插队；现在改为 `systemPrompt.section('agy-swarm:role')` 的协调者分支下发同样的信息（规则名、成员已有简报、不要重复建队），不写进会话记录。手动 `/swarm <任务>` 仍用 followup（命令文本不进模型上下文）。
  - 配置：把 `refactor` 别名对齐为 `refactorer`（重构工程师），让旧舰队里的 `@refactorer` 也能取到中文显示名。
  - 版本与验收：`package.json` 0.7.3；138 项测试全绿（含 18 项真实 Edge）。
- 0.7.2：真机反馈两处收口（显示名补齐 + 关系图进度）。
  - 修复：**验收通过的 review 帖发给协调者**（只有返工才发给执行者），而工作线判定只看收件人 → 通过的执行者在关系图里永远停在 2/4、协调者节点「已完成 0/5」，概览却按 `verdict` 显示 4/4。现在「已评审/已通过」按正文 `@别名 #报告号` 归属，并支持回放（放到第 N 帖时只算前 N 帖）。
  - 修复：概览与关系图改为**同一份工作线判定**（都按 posts 推进），概览的「已完成 N/M」、完成明细与团队卡统计全部改用该结果，读数不再两套。
  - 修复：消息头像下方的标签补上角色兜底（显示名 → 实时配置 → 协调者/监控者/验收者/执行者），不再出现「有的有名字有的空着」；`role.worker` / `role.monitor` 原本是英文 Worker / Monitor，现已中文化。
  - 修复：关系图里监控者节点主标签改为「监控者」（原本显示 `@monitor`），进度行显示状态而不是重复角色名。
  - 修复：单段简报不再把整段重复印成工作线第二行（`acceptance` 只取简报的第二段）。
  - 预览夹具加入监控者节点与一条 monitor 帖子，覆盖监控者的图形与标签。
  - 版本与验收：`package.json` 0.7.2；134 项测试全绿（含 18 项真实 Edge）。
- 0.7.1：显示名真正落地 + 三处版式收口。
  - 根因：`src/board.js` 的 `memberSchema` 没有声明 `displayName`，zod 在投影 `apply` 与 `wire` 两处把 `plan()` 写入的显示名胜静默剥掉——0.7.0 的显示名因此从未出现在任何界面上，所有成员只剩 `@别名`。现在 schema 显式声明该字段，并有回放/wire 两条回归测试。
  - 修复：`src/config.js` 的 `resolveAutoAssignment()` 补上 `displayName`，按规则自动建队不再丢显示名（此前只有显式 `swarm_assign` 能带）。
  - 新增：从角色创建成员时自动填角色标签作为显示名（重构工程师 / 测试工程师…）；切换角色会跟着换，手填的名字不会被覆盖；「重置角色」恢复角色名。
  - 新增：设置页「已配置团队」右上角「补齐显示名」按钮，按角色名给空显示名的成员补一个可读标签（只补空值、只影响界面）。
  - 新增：会话页读取实时配置里的 `alias → displayName`，给「建队时还没有显示名」的老舰队兜底；用户在设置里补名字后，重新进入「鲸群」页签即可看到（快照 → 实时配置 → `@别名`）。
  - 修复：工作线卡片原本两行都在印同一段简报（标题 = 简报首行，第二行在单段简报时回退成整段），身份信息被挤掉；现在首行固定为「@别名 · 显示名」，第二行是任务摘要，只有简报确实有第二段时才追加一行。
  - 修复：讨论板发帖框比消息卡宽 40px——它原本挂在 stage 上，宽度按整块面板算；现在长在讨论板内部，宽度由同一套内边距决定（实测 420/600/768/1000/1200 宽度下与消息卡的左右边界误差均为 0），并去掉讨论板尾部空白，滚动到底时不再和宿主输入栏露出空隙。
  - 新增：消息卡头像正下方显示成员显示名（最多两行，别名仍在正文首行），解决「只知道 @别名，不知道是谁」。
  - 修复：面板关系图上方的 300px 空白——任务行被「监控带」整体下推、协调者仍按旧公式居中导致错位；现在行位置由 `ROW_TOP`/`ROW_GAP` 直接推出，协调者取首末行中点，画布高度仍由最底部节点反推（实测顶部留白 18–24px）。
  - 版本与验收：`package.json` 0.7.1；测试 129 项全绿（含 14 项真实 Edge 检查）。
- 0.7.0：新增成员显示名 `displayName`（可选，可中文）——成员卡、关系图主标签、消息作者按显示名展示，协议标识 `@alias` 与提及/验收匹配不变；设置页与 `swarm_assign` 均可填；控制字符清理 + 24 字上限，未填回退 `@别名`。
- 0.6.5：仅文档与预览夹具——安装示例统一到当前版本、交接文档基线刷新（含 lockfile 同步提醒与 C1–C10 清理清单）、`tools/preview/fixtures.mjs` 去掉 0.3.0 旧语义（版本号、像素头像、11 端点、kind=message）。运行时零改动。
- 0.6.4：仅文档变更——补齐 CHANGELOG 0.5.0–0.6.3、新增 ARCHITECTURE / HANDOFF 两份文档、校正 README「测试随包提供」与安装版本示例、修正 TESTING 的 `--layout host` 拼写、旧 UI 文档加历史横幅。运行时零改动。
- 0.6.3：关系图去掉节点外框（一圈一人后外环只是噪声），悬停改为头像外发光、协调者淡色描边；画布高度按「所有节点最低点 + 24px」贴合内容；监控者节点不再留空标题行。
- 0.6.2：监控者从协调者节点拆出独立成圈——非全屏排在协调者下方并把任务整体下移（无监控者不留带），全屏占用正式网格槽位；监控者不再自指「验收 @monitor」、不再显示 `undefined/0`；画布不再留大片空白。
- 0.6.1：留言板改卡片式，与消息卡同宽并吸底常驻（按 `--dsh-composer-height` 避开宿主输入栏）；375 窄屏压缩高度（输入行横排、隐藏底部提示行、提及行横向滚动），高度 310px → 163px。
- 0.6.0：留言板吸底不再随滚动消失；关系图一圈一人（验收者只作文字标签）；角色名字号 13px → 17px，「最新 ↓」上移避免压住发送按钮。
- 0.5.7：修全屏底行节点标签被画布裁切（超出 31px、进度行不可见），全屏排布改为在「画布高 − 标签高」内居中；新增逐子项与边界断言，并用变异测试确认可抓回归。
- 0.5.6：修全屏标签被压扁（labelHeight 60→84）、任务标题硬截 14 字改由 CSS 省略号、紧凑首行下移、多余头像显示 `+N`。
- 0.5.5：修「验收 @ @name」双 @、带验收者的节点丢失任务标题、协调者自指验收三个标签回归；行距容纳标签。
- 0.5.4：关系图文案与图形对齐圆形（协作图），「验收 @name」对比度提升至正文级 token，新增「不得写死色值」与「文案不得出现旧形状名」两条回归。
- 0.5.2：关系图节点由正六边形改为圆形（用户要求，圆形只有「圆心距 + 半径 ≤ R」一条判定）；圆内头像留 3px 边距、放不下显示 `+N` 而非越界。
- 0.5.0：头像换成 11 张真实角色立绘（256px WebP 内联，全套约 150KB；出处与限制见 `assets/avatars/NOTICE.md`），协调者固定 DeepSeek、按名字哈希稳定分配、退出成员灰度。
- 0.4.2：会话面板改为「宿主滚动 + 吸顶页签」，修掉真机讨论板滚轮失效（根因 `overflow:auto + overscroll-behavior:contain` 吞掉链式滚动）；自动滚底兼容面板/宿主祖先/window 三种滚动器，「最新 ↓」固定到视口并按 `--dsh-composer-height` 避让输入栏；关系图节点改回正六边形（`rx = ry·2/√3`，原 1.45 宽高比导致压扁；0.5.2 起已改为圆形）；离线 harness 复刻真机 DOM 链并新增 2 项回归用例。
- 0.3.1：字号/圆角对齐 DSH token。
