# 鲸群会话 UI（0.3.0）

> **历史文档（0.3.0）**：本文记录 0.3.0 的会话 UI 结构与头像方案，其中「24×24 `<rect>` 像素头像」「`src/host.js`」「11 个 Remote 端点」均已被后续版本取代；当前实现见 [ARCHITECTURE.zh.md](ARCHITECTURE.zh.md)。保留本文仅为追溯当时的决策与验收记录。

## 结构

- 会话视图调整为「概览 / 讨论板 / 成员 / 关系图」。概览合并原工作台：目标、完成折叠条、工作线进度与团队卡；讨论板与成员页签显示实时计数。
- 讨论板使用消息卡而不是气泡，保留关键词、成员筛选和 `#编号` 定位。时间线保持正序；进入页签、变更筛选或跟随状态下收到新消息会滚到底部。内部 slot 与非受限页面两种滚动容器都适用。用户上滚后出现「最新 ↓」与未读数，新消息不打断阅读；点击回底并清零。
- 关系图按真实 board 生成协调者与工作线的**圆形节点（圆内头像）**，支持首条/末条、播放/暂停、前后步进、拖动和倍速；实时游标会随新消息前进，历史回看不被新消息打断。右上角提供缩放与全屏，窄屏自动使用紧凑布局。「协作图」按任务组织连线，「提及图」按当前游标内消息的真实 `from/to` 聚合有向关系。
- 设置仍注册为顶级 `settings.section`；`settings.section` 和 `settings.section.icon` 的 `order` 都是 **12**，位于「模型」(10) 与「内置插件」(15) 之间。

## 像素头像

`lib/avatar.js` 导出 `avatarSvg(seed, opts)` 与 `avatarSeedOf(name)`；`lib/client.js` 内嵌同一纯函数实现供浏览器 ModuleLoader 使用。头像由 24×24 内联 SVG `<rect>` 网格构成，使用 `shape-rendering="crispEdges"`，无新增图片或运行时依赖。

协调者跟随主会话当前模型选角色——`src/board.js` 用 `root.model.current()` 把该模型写进协调者的 `route`；认不出模型时才兜底到 0 号（皇冠、发带和深紫底）。其他名字经 FNV-1a 哈希稳定映射到十个成员变体。成员目录、讨论板、工作线与关系图共用该组件；已退出成员使用灰度和虚线边。配色通过 `--agy-avatar-*` CSS 变量注入，可缩放到 24/32/48px。

## 验证

```bash
npm test
SWARM_PREVIEW_BROWSER_TEST=1 npm test

# 四个页签与设置页；preview.mjs 兼容 --width/--height 和直接页签名
node tools/preview/preview.mjs --page overview --width 375 --height 800 --out .artifacts/whale/overview-375.png
node tools/preview/preview.mjs --page messages --width 800 --height 800 --out .artifacts/whale/messages-800.png
node tools/preview/preview.mjs --page members --width 1200 --height 800 --out .artifacts/whale/members-1200.png
node tools/preview/preview.mjs --page graph --width 800 --height 800 --out .artifacts/whale/graph-800.png
node tools/preview/preview.mjs --page settings --width 375 --height 800 --out .artifacts/whale/settings-375.png
# 非受限 Host/页面容器：验证 document 级滚底、上滚未读和回底
node tools/preview/preview.mjs --page session --tab messages --layout page --width 375 --height 800 --out .artifacts/whale/messages-page-375.png
```

预览使用 `tools/preview/fixtures.mjs` 的 8 名成员、5 条工作线、14 条通信，不连接 Host。专项测试覆盖页签 IA、头像稳定性、滚底/最新按钮、鲸群命名零残留，以及 `/swarm`、`swarm_*` 标识不变。真实 Edge 测试还会追加第 15 条消息，验证内部/页面滚动、未读、播放控制、实时游标、提及图、缩放和全屏。Host 的 `src/host.js`、`src/service.js` 与 11 个 Remote endpoint 契约未改。
