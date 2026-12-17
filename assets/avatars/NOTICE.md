# 头像出处（这些图片不适用 MIT）

> 来源：[chen-006/meow-ai-arena 的 `ctf/renderer/assets/avatars/NOTICE.md`](https://github.com/chen-006/meow-ai-arena/blob/main/ctf/renderer/assets/avatars/NOTICE.md)。以下收录中英文原文；指向 `art/` 的链接改为上游绝对地址。

这个目录里的头像是往期视频里用的角色形象，随渲染器原样附带，只为了能渲出和当时一样的画面。

- Opus、DeepSeek、Kimi、GLM、千问、Gemini、Grok 的形象来自 B 站博主 [ZipZipPipe](https://space.bilibili.com/4168597)。其中 DeepSeek 的鲸鱼娘是基于上善无形原创角色的二创（[原作来源](https://b23.tv/3dNz55h)）。
- 豆包用的是官方公开的形象。
- 其余由节目组制作；其中 Astra 的形象设计来自 B 站 小叶子XIYZ。

**这些图片不在本仓库的 MIT 许可范围内。** ZipZipPipe 不同意他的形象出现在带商业推广的视频里；要在别处使用，请先征得原作者同意。渲染器的代码仍然是 MIT。

从第 10 集起节目换了一套新形象，那一套在仓库顶层的 [`art/`](https://github.com/chen-006/meow-ai-arena/tree/main/art)，是 MIT 的，可以放心用。想换头像：把同名的 png 放进这个目录即可。

---

# Avatar credits (these images are NOT under MIT)

The avatars here are the character designs used in the earlier videos. They ship with the renderer only so that it can reproduce the original look.

- Opus, DeepSeek, Kimi, GLM, Qwen, Gemini and Grok are by Bilibili creator [ZipZipPipe](https://space.bilibili.com/4168597). The DeepSeek whale girl is a derivative of an original character by 上善无形 ([source](https://b23.tv/3dNz55h)).
- Doubao uses its official public character.
- The rest were made by the show; Astra's design is by 小叶子XIYZ (Bilibili).

**These images are not covered by the repository's MIT license.** ZipZipPipe does not allow his designs in videos that carry sponsorships; ask the original authors before using them elsewhere. The renderer code itself is MIT.

From episode 10 on the show uses a new set of characters, published under MIT in the top-level [`art/`](https://github.com/chen-006/meow-ai-arena/tree/main/art). To swap avatars, drop png files with the same names into this folder.

---

本目录 12 张 WebP 中，11 张由上述 PNG 等比取景压缩而来，仅用于本插件界面头像。

**`minimax.webp` 是例外，它的许可是 MIT。** 这张来自上游顶层 [`art/outfits/elevator/MiniMax/`](https://github.com/chen-006/meow-ai-arena/tree/main/art/outfits/elevator/MiniMax)（第 10 集起的新形象集，按上游说明「是 MIT 的，可以放心用」），源图为 `格子衫/01_常态.png`。处理方式是：取头肩方图 → 把连通的白色背景填充为与其余头像一致的深蓝 `rgb(17,34,56)`（只从四角漫水填充，不碰角色身上的白色）→ 256×256 WebP。

因此本目录里同时存在两种许可的素材：**旧的 11 张不在 MIT 范围内**，**`minimax.webp` 属于 MIT**。上游的 MIT 不适用于旧头像，本插件也不对旧头像另行授予 MIT；再分发时请分别对待。
