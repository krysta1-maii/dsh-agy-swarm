# 鲸群头像：角色立绘来源与处理（内联 WebP）

本文记录 `lib/avatar.js` 这套头像的素材来源、使用边界、处理流水线与体积约束。
目标是解决用户反馈「icon 头像太丑了」：之前那版是手绘矢量 chibi，虽然自包含但一眼就是「自己画的」；
现在使用 [chen-006/meow-ai-arena](https://github.com/chen-006/meow-ai-arena) 的角色立绘。

## 一、结论先看

| 项 | 值 |
|---|---|
| 变体数 | 12（1 个协调者 + 11 个成员槽位；第 12 项 `minimax` 只按模型匹配命中，不参与名字哈希） |
| 素材来源 | 11 张来自 `chen-006/meow-ai-arena` → `ctf/renderer/assets/avatars/*.png`；`minimax` 来自上游顶层 `art/outfits/elevator/MiniMax/`（MIT） |
| 使用边界 | 旧 11 张不适用 MIT（见第二节）；**`minimax` 属于 MIT**。两种许可并存，再分发时分别对待 |
| 落盘 | `assets/avatars/<key>.webp`，256×256 WebP q80，合计 **170,742 字节**（约 167KB） |
| 单张 | 7,802 – 17,834 字节（都 ≤ 25KB） |
| 内联 | `lib/avatar.js` 里的 base64 表，共 227,676 字符（约 223KB） |
| 运行期 | 零网络请求、零文件读取、零依赖：`avatarSvg()` 返回的 SVG 自包含 |

## 二、来源与使用边界

### 2.1 上游出处与 NOTICE 原文

感谢 [chen-006/meow-ai-arena](https://github.com/chen-006/meow-ai-arena) 及项目作者分享角色立绘。本插件使用的 11 张源图全部来自上游 `ctf/renderer/assets/avatars/`，压缩为 WebP 后作为界面角色头像；角色与源文件对应关系见下表。

上游 [ctf/renderer/assets/avatars/NOTICE.md](https://github.com/chen-006/meow-ai-arena/blob/main/ctf/renderer/assets/avatars/NOTICE.md) 的中文原文如下（2026-12-10 回读）：

> # 头像出处（这些图片不适用 MIT）
>
> 这个目录里的头像是往期视频里用的角色形象，随渲染器原样附带，只为了能渲出和当时一样的画面。
>
> - Opus、DeepSeek、Kimi、GLM、千问、Gemini、Grok 的形象来自 B 站博主 [ZipZipPipe](https://space.bilibili.com/4168597)。其中 DeepSeek 的鲸鱼娘是基于上善无形原创角色的二创（[原作来源](https://b23.tv/3dNz55h)）。
> - 豆包用的是官方公开的形象。
> - 其余由节目组制作；其中 Astra 的形象设计来自 B 站 小叶子XIYZ。
>
> **这些图片不在本仓库的 MIT 许可范围内。** ZipZipPipe 不同意他的形象出现在带商业推广的视频里；要在别处使用，请先征得原作者同意。渲染器的代码仍然是 MIT。
>
> 从第 10 集起节目换了一套新形象，那一套在仓库顶层的 [art/](https://github.com/chen-006/meow-ai-arena/tree/main/art)，是 MIT 的，可以放心用。想换头像：把同名的 png 放进这个目录即可。

上述限制适用于本插件使用的旧 11 张头像。上游顶层 `art/` 新形象的 MIT 许可不能反向覆盖旧目录，本插件也不对这 11 张头像另行授予 MIT 许可。**唯一的例外是 `minimax.webp`**：它取自 `art/` 新形象集，按上游说明属于 MIT。再分发时必须保留真实出处与使用限制，并遵守上游 NOTICE 中各原作者的要求；随包副本见 [assets/avatars/NOTICE.md](../assets/avatars/NOTICE.md)。

### 2.2 角色清单

| # | key | 角色 | 源文件 | 落盘字节 | 兜底调色板 |
|---|---|---|---|---|---|
| 0 | `deepseek` | DeepSeek 鲸鱼娘（协调者无模型时的兜底） | `DeepSeek.png` | 14,152 | 0 号：白金发 + 金冠 |
| 1 | `astra` | Astra | `Astra.png` | 14,796 | 绿 |
| 2 | `fable` | Fable | `Fable.png` | 12,184 | 粉 |
| 3 | `glm` | GLM | `GLM.png` | 15,588 | 紫 |
| 4 | `kimi` | Kimi | `Kimi.png` | 15,780 | 青 |
| 5 | `mimo` | MiMo | `MiMo.png` | 15,502 | 黄 |
| 6 | `opus` | Opus | `Opus.png` | 17,650 | 粉 |
| 7 | `sol` | Sol | `Sol.png` | 11,996 | 绿 |
| 8 | `sonnet` | Sonnet | `Sonnet.png` | 11,374 | 黄 |
| 9 | `qwen` | 千问 | `千问.png` | 16,084 | 蓝 |
| 10 | `doubao` | 豆包 | `豆包.png` | 7,802 | 紫 |

「兜底调色板」只在位图缺失时用（见第六节），按角色主色相近似分配，不影响正常显示。

## 三、处理流水线（可复现）

源图特点（逐张核过）：256×256 RGBA，主体是**半径约 123px 的圆形构图**，外面套一圈 5–6px 的浅青描边，
圆心在 (127.5, 127.5)，圆外四角透明。

直接把整圆缩到 24px，人物只剩中间一小团（实测 24px 下像「深色底上的一个点」），因此做了两步：

1. **取景 1.6 倍**：裁原图中心 160×160 再放大到 256×256。
   取景窗四角到圆心的距离是 128×√2÷1.6 ≈ **113px**，小于描边内缘的 **117px**，所以四角不会带出浅青描边残留；
   同时比 1.0 倍取景（人物只占画面 65%）更接近常见头像构图。
   > 备选方案记录：按「圆的内接正方形」取 √2≈1.414 倍时，四角正好落在描边圆上，会在四个角留下浅青弧；
   > 取 1.6 倍才彻底避开描边。保留整圆（1.0 倍）在 48px 以上像「徽章」，在 24–36px 偏小，故不采用。
2. **补满 alpha**：`千问`/`豆包` 的源图在圆内还有少量透明缺口（分别 3.9% / 7.9%），用 8 邻域向外扩散把
   透明像素按邻近色填满，最终每张全部 `alpha=255`，不留任何透明像素（否则头像框的底色会透出来）。

然后编码为 256×256 WebP（q80, method=6），再 base64 内联进 `lib/avatar.js` 的 `AVATAR_BITMAPS` 表。
源 PNG 只留在临时目录，**不进仓库、不进包**；`assets/avatars/*.webp` 与内联数据逐字节一致（有测试守着）。

重建素材的参考脚本（Python + Pillow，不需要装别的依赖）：

```python
from PIL import Image
import numpy as np

Z = 1.6  # 取景倍数

def shift(a, dy, dx):
    h, w = a.shape[:2]
    return a[np.ix_(np.clip(np.arange(h) - dy, 0, h - 1), np.clip(np.arange(w) - dx, 0, w - 1))]

def fill_outward(rgba, max_iter=160):
    img = np.array(rgba).astype(np.float32)
    known = img[:, :, 3] >= 250
    colour = img.copy(); colour[~known] = 0
    offsets = [(dy, dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if (dy, dx) != (0, 0)]
    for _ in range(max_iter):
        if known.all():
            break
        acc = np.zeros_like(colour); cnt = np.zeros(known.shape, np.float32)
        for dy, dx in offsets:
            k = shift(known, dy, dx)
            acc += shift(colour, dy, dx) * k[:, :, None]; cnt += k
        grow = (~known) & (cnt > 0)
        colour[grow] = acc[grow] / cnt[grow][:, None]; known |= grow
    colour[:, :, 3] = 255
    return Image.fromarray(np.clip(colour, 0, 255).astype(np.uint8), 'RGBA')

def crop(im, z=Z):
    w, h = im.size
    big = im.resize((int(round(w * z)), int(round(h * z))), Image.LANCZOS)
    ox = (big.size[0] - w) // 2; oy = (big.size[1] - h) // 2
    return big.crop((ox, oy, ox + w, oy + h))

tile = fill_outward(crop(Image.open('DeepSeek.png').convert('RGBA')))
tile.save('assets/avatars/deepseek.webp', 'WEBP', quality=80, method=6)
```

下载用 GitHub blobs API（`raw.githubusercontent.com` 在本机网络上会被重置，`api.github.com` 正常）：

```bash
curl -sSL -H "Accept: application/vnd.github.raw" \
  -o DeepSeek.png \
  https://api.github.com/repos/chen-006/meow-ai-arena/git/blobs/0c7e69feef72fae777905a16fd2e1fe66ce24738
```

## 四、运行期实现

- `avatarSvg(seed, { size, exited, coordinator, fallback })` 仍然返回一个 SVG 字符串，签名与老版一致：
  ```html
  <svg xmlns="..." class="agy-avatar-svg" width="24" height="24" viewBox="0 0 256 256" aria-hidden="true"
       focusable="false" style="--agy-avatar-bg:#1b1740;…;shape-rendering:geometricPrecision">
    <g><image href="data:image/webp;base64,…" x="0" y="0" width="256" height="256"
              preserveAspectRatio="xMidYMid slice"/></g>
  </svg>
  ```
- **协调者跟随主会话模型**：`src/board.js` 的 `openBoard` 用 `root.model.current()` 把主会话当前模型写进协调者的 `route`，头像就按它选角色；只有认不出模型（或没有模型）时才兜底到 0 号（DeepSeek 鲸鱼娘），此时 `avatarSeedOf('coordinator') === 0`、`opts.coordinator` 也指向 0 号。
- **成员 1..10**：名字做 FNV-1a 哈希后取模，稳定且跨会话一致（`ui`/`api` 这类同名 worker 永远同一个头像）。
- **退出成员**：`is-exited` 类 + 每变体独立的 `feColorMatrix saturate(0)` 滤镜 + 一圈虚线；
  与 `lib/client.js` 里的 `.agy-avatar.is-exited{filter:grayscale(1)}` 叠加也不会出问题（灰度是幂等的）。
- **不改渲染逻辑**：`lib/client.js` 只通过 `avatarSeedOf` / `avatarSvg` 调用，头像实现按老办法用
  `node tools/sync-avatar.mjs --write` 从 `lib/avatar.js` 同步进标记区（`__AGY_AVATAR_START__/END__`）。
- **CSS 变量仍保留**：`--agy-avatar-*` 一套还在 style 上（兜底矢量用得到），外部主题覆盖照旧生效。

## 五、体积与打包

- 12 张 WebP 合计 **170,742 字节**；单张最大 17,834 字节（`minimax`），最小 7,802 字节（`doubao`）。
- base64 后 203,896 字符；`lib/avatar.js` 总大小 218,884 字节，`lib/client.js` 同步后 481,287 字节。
- `package.json` 的 `files[]` 增加了 `"assets"`，否则装包后 `assets/avatars/*.webp` 不会进包。
- 包里只有这 12 张已使用的 WebP，没有源 PNG、没有中间产物（`test/avatar.test.mjs` 会比对目录清单）。

## 六、兜底：位图缺失时退回矢量 chibi

`AVATAR_PALETTES` 保留了原来那 7 套手绘 chibi 调色板与全部绘制代码，按以下条件启用：

- 某个变体的 `AVATAR_BITMAPS[key]` 为空/缺失（例如素材没打进包）；
- 显式传 `opts.fallback: true`（测试与调试用）。

兜底分支在 64×64 栅格上绘制、绘制时以 `scale(4)` 放进同一个 256×256 viewBox，几何不变。
data URI 本身不会加载失败（不依赖网络和磁盘），所以正常路径永远是位图；这条路径的意义是「素材丢了也不至于白屏」。

## 七、预览与自检

```bash
node tools/preview/avatar-sheet.mjs --out .artifacts/art/avatar-sheet.png
```

输出一张对照图：12 个角色 × 24/32/48/64/96px 五档实际尺寸 + 圆形节点内缩 70% 裁切 + 退出态（灰度虚线），
深色与浅色两种背景，头像按应用内的圆角裁切显示（`.agy-avatar` 的 7px 圆角 + `overflow:hidden`）。

自检标准（本轮逐张看过）：

- 24px 下靠发色 + 脸型仍能分辨是谁，没有糊成一团；
- 四角没有浅青描边残留、没有透明像素漏出底色；
- 48px 以上五官清晰，96px 没有明显 WebP 压缩块；
- 圆形裁切里人物不被切到眼睛。
