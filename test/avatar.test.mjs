import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { AVATAR_BITMAPS, AVATAR_PALETTES, AVATAR_VARIANTS, avatarSeedOf, avatarSvg, monitorAvatarSvg, userAvatarSvg } from '../lib/avatar.js';

const SEEDS = AVATAR_VARIANTS.map((_, index) => index);
const MEMBER_SEEDS = SEEDS.slice(1);
const ASSET_DIR = new URL('../assets/avatars/', import.meta.url);

/** 每个变体的内联 WebP（base64），没有位图时返回 null。 */
function bitmapOf(svg) {
  const match = /<image href="data:image\/webp;base64,([A-Za-z0-9+/=]+)"/.exec(svg);
  return match ? match[1] : null;
}

/** 取 <svg> 上的内联 style，检查兼容变量时不该被 base64 内容干扰。 */
function styleAttrOf(svg) {
  return /^<svg [^>]*style="([^"]*)"/.exec(svg)?.[1] ?? '';
}

/** 解析 WebP 头：返回画布尺寸，用来确认内联的是 256×256 的真 WebP。 */
function webpSize(buffer) {
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP') return null;
  const chunk = buffer.toString('ascii', 12, 16);
  if (chunk === 'VP8X') {
    return {
      width: 1 + buffer.readUIntLE(24, 3),
      height: 1 + buffer.readUIntLE(27, 3),
    };
  }
  if (chunk === 'VP8 ') {
    return {
      width: buffer.readUInt16LE(26) & 0x3fff,
      height: buffer.readUInt16LE(28) & 0x3fff,
    };
  }
  if (chunk === 'VP8L') {
    const bits = buffer.readUInt32LE(21);
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >>> 14) & 0x3fff) + 1,
    };
  }
  return null;
}

/**
 * 把 SVG 路径解析成绝对坐标点（支持大写/小写命令与隐式重复参数）。
 * 相对命令的增量不是坐标，必须累计后才能判断是否真的越界。
 */
function absolutePoints(d) {
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+/g) || [];
  const points = [];
  let index = 0;
  let x = 0;
  let y = 0;
  let command = '';
  const num = () => Number(tokens[index++]);
  const push = (nx, ny) => {
    x = nx;
    y = ny;
    points.push([x, y]);
  };
  while (index < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[index])) command = tokens[index++];
    if (!command) break;
    const upper = command.toUpperCase();
    const relative = command !== upper;
    const baseX = relative ? x : 0;
    const baseY = relative ? y : 0;
    if (upper === 'Z') { command = ''; continue; }
    if (upper === 'H') { push(baseX + num(), y); continue; }
    if (upper === 'V') { push(x, baseY + num()); continue; }
    if (upper === 'M' || upper === 'L') {
      push(baseX + num(), baseY + num());
      // M 之后的隐式坐标按 L 处理
      command = relative ? 'l' : 'L';
      continue;
    }
    const groups = { C: 3, S: 2, Q: 2, T: 1, A: 1 }[upper];
    if (groups === undefined) { index += 1; continue; }
    if (upper === 'A') {
      // rx ry rotation large-arc sweep x y —— 只有最后两个数是终点
      index += 5;
      push(baseX + num(), baseY + num());
      continue;
    }
    for (let group = 0; group < groups; group += 1) {
      const px = baseX + num();
      const py = baseY + num();
      if (group === groups - 1) push(px, py);
      else points.push([px, py]);
    }
  }
  return points;
}

test('变体：0 号是协调者，成员至少 10 种，位图两两不同', () => {
  assert.equal(AVATAR_VARIANTS[0].key, 'deepseek', '协调者必须固定用 DeepSeek 鲸鱼娘');
  assert.ok(AVATAR_VARIANTS.length - 1 >= 10, `成员变体只有 ${AVATAR_VARIANTS.length - 1} 种，至少要 10 种`);
  assert.equal(new Set(AVATAR_VARIANTS.map((variant) => variant.key)).size, AVATAR_VARIANTS.length, '变体 key 不能重复');
  for (const variant of AVATAR_VARIANTS) {
    assert.equal(typeof variant.model, 'string');
    assert.ok(variant.model.length > 0);
    assert.ok(Number.isInteger(variant.pal) && variant.pal >= 0 && variant.pal < AVATAR_PALETTES.length, `${variant.key} 的兜底调色板越界`);
  }
  const bitmaps = SEEDS.map((seed) => bitmapOf(avatarSvg(seed, { size: 32 })));
  assert.ok(bitmaps.every(Boolean), '每个变体都必须有内联位图');
  assert.equal(new Set(bitmaps).size, SEEDS.length, '每个变体的位图必须互不相同');
  const svgs = SEEDS.map((seed) => avatarSvg(seed, { size: 32 }));
  assert.equal(new Set(svgs).size, SEEDS.length, '每个变体渲染出的 SVG 必须互不相同');
});

test('种子：协调者固定 0 号，其余按名字稳定映射到 1..10', () => {
  assert.equal(avatarSeedOf('coordinator'), 0);
  assert.equal(avatarSeedOf(' Coordinator '), 0);
  assert.equal(avatarSeedOf('COORDINATOR'), 0);
  const names = ['ui', 'api', 'tester', 'docs', 'reviewer', 'researcher', 'frontend', 'backend', 'security'];
  for (const name of names) {
    assert.equal(avatarSeedOf(name), avatarSeedOf(name), `${name} 必须稳定`);
    assert.ok(avatarSeedOf(name) >= 1 && avatarSeedOf(name) <= MEMBER_SEEDS.length, `${name} 必须落在成员区间`);
  }
  // FNV 落桶不保证 9 个名字全不同（10 个桶），但至少要分散开，不能挤在同一个变体上
  assert.ok(new Set(names.map(avatarSeedOf)).size >= 5, '示例名字的变体分布过于集中');
  // 空值与非字符串输入不能抛出，也不能越界
  for (const weird of [null, undefined, '', 42, {}, []]) {
    const seed = avatarSeedOf(weird);
    assert.ok(seed >= 0 && seed <= MEMBER_SEEDS.length, `异常输入 ${String(weird)} 的种子越界`);
  }
});

// 上游头像是「一个模型一个角色」：成员应按 route.model 取角色，而不是碰运气按名字哈希。
// 结构角色不是模型角色：监控者、人类用户都不该借用模型立绘。
test('structural roles render neutral glyphs instead of model portraits', () => {
  const eye = monitorAvatarSvg(64);
  assert.ok(eye.includes('agy-avatar-monitor-svg'));
  assert.equal(eye.includes('data:image/webp'), false, 'the monitor must not borrow a model portrait');
  const stick = userAvatarSvg(64);
  assert.ok(stick.includes('agy-avatar-user-svg'));
  assert.equal(stick.includes('data:image/webp'), false);
  // 两个中性图形彼此不同，也和 11 个模型角色都不同。
  assert.notEqual(eye, stick);
  for (let index = 0; index < AVATAR_VARIANTS.length; index += 1) {
    assert.notEqual(eye, avatarSvg(index, { size: 64 }));
    assert.notEqual(stick, avatarSvg(index, { size: 64 }));
  }
  // 尺寸跟随传入值，避免小图标被拉糊。
  assert.ok(monitorAvatarSvg(32).includes('width="32"') && monitorAvatarSvg(32).includes('height="32"'));
  assert.ok(userAvatarSvg(48).includes('width="48"'));
})

test('模型决定角色：同一模型总得到同一头像，且不受成员别名影响', () => {
  const cases = [
    ['moma/deepseek-latest-flash', 'deepseek'],
    ['moma/kimi-k3.1-pro', 'kimi'],
    ['claude-opus-4-1', 'opus'],
    ['claude-sonnet-4-5', 'sonnet'],
    ['glm-4.6', 'glm'],
    ['qwen3-max', 'qwen'],
    ['doubao-seed-1.6', 'doubao'],
    ['astra-large', 'astra'],
    ['fable-1', 'fable'],
    ['mimo-7b', 'mimo'],
    ['sol-large', 'sol'],
  ];
  for (const [model, key] of cases) {
    const expected = AVATAR_VARIANTS.findIndex(variant => variant.key === key);
    const first = avatarSvg('worker-alpha', { model, size: 32 });
    const second = avatarSvg('worker-beta', { model, size: 32 });
    assert.equal(first, second, `${model}: two members on the same model share one character`);
    assert.equal(first, avatarSvg(expected, { size: 32 }), `${model}: resolves to the ${key} character`);
  }
  // 协调者跟随主会话模型：它跑在哪个模型上就用哪个角色（曾经的 bug 是硬压成 0 号 DeepSeek）。
  const coordinatorKimi = avatarSvg('coordinator', { coordinator: true, model: 'moma/kimi-k3.1-pro', size: 32 });
  assert.equal(coordinatorKimi, avatarSvg('any-other-member', { model: 'moma/kimi-k3.1-pro', size: 32 }),
    '协调者和普通成员跑同一个模型时必须是同一个角色');
  assert.notEqual(coordinatorKimi, avatarSvg(0, { size: 32 }), '主会话是 kimi 时协调者不能还是 DeepSeek');
  // minimax 只通过模型匹配命中（不在名字哈希的 1..10 里），协调者也要能选到它。
  assert.equal(avatarSvg('coordinator', { coordinator: true, model: 'moma/minimax-m4', size: 32 }),
    avatarSvg('any-other-member', { model: 'moma/minimax-m4', size: 32 }));
  // 认不出模型时才兜底 0 号。
  assert.equal(avatarSvg('coordinator', { coordinator: true, model: 'unknown-model-1', size: 32 }), avatarSvg(0, { size: 32 }));
  // 认不出的模型退回按名字哈希，保持稳定。
  assert.equal(avatarSvg('worker-alpha', { model: 'unknown-model-1', size: 32 }), avatarSvg(avatarSeedOf('worker-alpha'), { size: 32 }));
  // 词元匹配：避免 sol/gpt 这类短词在长 id 里误命中。
  assert.equal(avatarSvg('worker-alpha', { model: 'solution-9', size: 32 }), avatarSvg(avatarSeedOf('worker-alpha'), { size: 32 }));
})

test('无模型时协调者落到 0 号：名字、种子、coordinator 选项都指向同一个 SVG', () => {
  assert.equal(avatarSvg('ui', { coordinator: true }), avatarSvg(0));
  assert.equal(avatarSvg('coordinator'), avatarSvg(0));
  // 数字种子按变体数循环取模，负数与超界值都能落回 0..10
  assert.equal(avatarSvg(AVATAR_VARIANTS.length), avatarSvg(0));
  assert.equal(avatarSvg(-1), avatarSvg(AVATAR_VARIANTS.length - 1));
  assert.equal(avatarSvg(1.9), avatarSvg(1), '小数种子向下取整');
});

test('SVG 合法、自包含、无外部引用', () => {
  for (const seed of SEEDS) {
    const svg = avatarSvg(seed, { size: 40 });
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" /);
    assert.match(svg, /viewBox="0 0 256 256"/);
    assert.match(svg, /aria-hidden="true"/);
    assert.match(svg, /style="[^"]*shape-rendering:geometricPrecision"/, '必须显式声明抗锯齿，避免被外部 crispEdges 规则打回锯齿');
    assert.doesNotMatch(svg, /crispEdges/);
    // 位图必须是 WebP data URI：头像会被内联进会话面板，不能依赖网络或磁盘
    assert.match(svg, /<image href="data:image\/webp;base64,[A-Za-z0-9+/=]+" x="0" y="0" width="256" height="256"/);
    assert.equal(svg.match(/<image /g).length, 1, '每个头像只内联一张位图');
    // 外部引用 / 脚本一律不允许；xmlns 是唯一的合法 URL
    assert.doesNotMatch(svg.replace('http://www.w3.org/2000/svg', ''), /https?:\/\//i);
    assert.doesNotMatch(svg, /<script|<use|xlink:|url\((?!#)/i);
    // 所有 url(#id) 必须能在同一份 SVG 里找到定义
    for (const reference of svg.matchAll(/url\(#([^)]+)\)/g)) {
      assert.match(svg, new RegExp(`id="${reference[1]}"`), `缺少 id=${reference[1]} 的定义`);
    }
    assert.equal((svg.match(/<g[ >]/g) || []).length, (svg.match(/<\/g>/g) || []).length, '<g> 必须成对闭合');
    assert.equal((svg.match(/<svg/g) || []).length, (svg.match(/<\/svg>/g) || []).length);
    // base64 里可能偶然出现 "null"/"NaN" 字样，所以只查 style 属性本身
    assert.doesNotMatch(styleAttrOf(svg), /undefined|NaN|null/, '变量表不能带 undefined/NaN');
  }
});

test('内联位图是真 256×256 WebP，单张 ≤25KB、合计 ≤300KB', () => {
  let total = 0;
  for (const seed of SEEDS) {
    const base64 = bitmapOf(avatarSvg(seed, { size: 32 }));
    const buffer = Buffer.from(base64, 'base64');
    assert.equal(buffer.toString('base64'), base64, 'base64 必须可逆解码');
    const size = webpSize(buffer);
    assert.ok(size, `${AVATAR_VARIANTS[seed].key} 不是合法 WebP`);
    assert.deepEqual(size, { width: 256, height: 256 }, `${AVATAR_VARIANTS[seed].key} 尺寸应为 256×256`);
    assert.ok(buffer.length <= 25 * 1024, `${AVATAR_VARIANTS[seed].key} 单张 ${buffer.length} 字节，超过 25KB`);
    total += buffer.length;
  }
  assert.ok(total <= 300 * 1024, `位图合计 ${total} 字节，超过 300KB`);
});

test('assets/avatars 与内联位图逐字节一致，且没有多余素材', async () => {
  const files = (await readdir(ASSET_DIR)).sort();
  const expectedFiles = ['NOTICE.md', ...AVATAR_VARIANTS.map((variant) => `${variant.key}.webp`)].sort();
  assert.deepEqual(files, expectedFiles, 'assets 里只能有正在使用的 11 张图和随包 NOTICE.md');
  for (const variant of AVATAR_VARIANTS) {
    const onDisk = await readFile(new URL(`${variant.key}.webp`, ASSET_DIR));
    const inline = Buffer.from(AVATAR_BITMAPS[variant.key], 'base64');
    assert.ok(onDisk.equals(inline), `${variant.key}.webp 与 lib/avatar.js 内联数据不一致，跑一遍素材重建`);
  }
});

test('退出成员：类名 + 灰度滤镜 + 虚线边框，且滤镜 id 按变体唯一', () => {
  const alive = avatarSvg(2, { size: 32 });
  const exited = avatarSvg(2, { size: 32, exited: true });
  assert.match(exited, /class="agy-avatar-svg is-exited"/);
  assert.doesNotMatch(alive, /is-exited/);
  assert.match(exited, /<filter id="agy-avatar-gray-2"/);
  assert.match(exited, /<feColorMatrix type="saturate" values="0"\/>/);
  assert.match(exited, /filter="url\(#agy-avatar-gray-2\)"/);
  assert.match(exited, /stroke-dasharray="22 16"/, '退出成员要有一圈虚线');
  assert.doesNotMatch(alive, /<filter|stroke-dasharray/);
  const ids = new Set(SEEDS.map((seed) => /id="agy-avatar-gray-(\d+)"/.exec(avatarSvg(seed, { exited: true }))?.[1]));
  assert.equal(ids.size, SEEDS.length, '不同变体的滤镜 id 不能重复，否则同页内联会互相覆盖');
});

test('兜底：位图缺失或显式 fallback 时退回矢量 chibi，仍然自包含', () => {
  for (const seed of [0, 3, 9]) {
    const svg = avatarSvg(seed, { size: 48, fallback: true });
    assert.equal(bitmapOf(svg), null, '兜底分支不能残留位图');
    assert.match(svg, /<g transform="scale\(4\)">/, '兜底栅格是 64×64，绘制时放大 4 倍');
    assert.match(svg, /<rect width="64" height="64" fill="var\(--agy-avatar-bg\)"\/>/, '整块背景必须存在');
    assert.doesNotMatch(svg.replace('http://www.w3.org/2000/svg', ''), /https?:\/\//i);
    // 兜底图形不能超出 64×64 栅格（±3 容差），否则会顶出画布
    const points = [];
    for (const match of svg.matchAll(/\sd="([^"]+)"/g)) points.push(...absolutePoints(match[1]));
    assert.ok(points.length > 0, '兜底分支必须画点了');
    const xs = points.map(([px]) => px);
    const ys = points.map(([, py]) => py);
    assert.ok(Math.min(...xs) >= -3 && Math.max(...xs) <= 67, `横向越界：${Math.min(...xs)}..${Math.max(...xs)}`);
    assert.ok(Math.min(...ys) >= -3 && Math.max(...ys) <= 67, `纵向越界：${Math.min(...ys)}..${Math.max(...ys)}`);
  }
  // 兜底调色板按变体区分，不能所有变体退化成同一张图
  const fallbacks = SEEDS.map((seed) => avatarSvg(seed, { size: 32, fallback: true }));
  assert.ok(new Set(fallbacks).size >= AVATAR_PALETTES.length, '兜底配色至少要覆盖全部调色板');
});

test('尺寸参数有边界，且不改变返回类型', () => {
  const svgSizeOf = (svg) => /^<svg [^>]*width="(\d+)" height="(\d+)"/.exec(svg)?.slice(1, 3).map(Number);
  assert.deepEqual(svgSizeOf(avatarSvg(1)), [24, 24], '默认 24px');
  assert.deepEqual(svgSizeOf(avatarSvg(1, { size: 33.7 })), [33, 33], '小数向下取整');
  assert.deepEqual(svgSizeOf(avatarSvg(1, { size: 999 })), [256, 256], '上限 256');
  assert.deepEqual(svgSizeOf(avatarSvg(1, { size: 1 })), [8, 8], '下限 8');
  assert.deepEqual(svgSizeOf(avatarSvg(1, { size: Number.NaN })), [24, 24], '非法尺寸回退默认值');
  assert.equal(typeof avatarSvg('ui'), 'string');
  assert.equal(avatarSvg('ui'), avatarSvg('ui'), '同输入必须逐字节稳定');
});

test('名字内容不会被拼进 SVG（无注入面）', () => {
  const nasty = '"><script>alert(1)</script><image href="http://evil.example/x.png">';
  const svg = avatarSvg(nasty, { size: 32 });
  assert.doesNotMatch(svg, /<script|evil\.example/i);
  assert.match(svg, /^<svg /);
  // 位图数量不能被注入内容篡改
  assert.equal(svg.match(/<image /g).length, 1);
});

test('保留旧版 CSS 变量名，外部主题覆盖仍然生效', () => {
  const svg = avatarSvg(1, { size: 32 });
  for (const name of ['bg', 'hair', 'dress', 'accent', 'whale', 'ink', 'skin', 'lace', 'mouth']) {
    assert.match(svg, new RegExp(`--agy-avatar-${name}:#?[0-9a-z]`), `缺少兼容变量 --agy-avatar-${name}`);
  }
  assert.doesNotMatch(styleAttrOf(svg), /undefined|NaN/, '变量表不能带 undefined/NaN');
});

// MiniMax 是第 12 个角色，但它不该改变既有成员的分配：名字哈希的模数必须钉在 10。
// 若有人把 MEMBER_COUNT 改回 AVATAR_VARIANTS.length - 1，这条会立刻红。
test('MiniMax 用自己的立绘，且没有打乱既有的名字哈希分配', () => {
  const index = AVATAR_VARIANTS.findIndex(variant => variant.key === 'minimax')
  assert.ok(index >= 0, 'minimax 变体必须存在')
  assert.equal(index, AVATAR_VARIANTS.length - 1, 'minimax 追加在末尾，便于按模型匹配命中')
  assert.equal(AVATAR_VARIANTS.length, 12)
  assert.ok(AVATAR_BITMAPS.minimax.length > 0, 'minimax 位图不能是空的')

  // 模型匹配优先：minimax 的模型必须拿到 minimax 的立绘
  assert.equal(avatarSvg('developer-2', { model: 'moma/minimax-m4' }), avatarSvg(index),
    'minimax-m4 必须用 minimax 立绘')
  // 不带模型时退回名字哈希，且绝不能落到 minimax（它是模型专属，不参与哈希）
  assert.notEqual(avatarSvg('developer-2'), avatarSvg(index), '不带模型时不应命中 minimax')
  for (const name of ['developer-2', 'tester-6', 'reviewer-8', 'security-2', 'debugger', 'refactorer']) {
    const seed = avatarSeedOf(name)
    assert.ok(seed >= 1 && seed <= 10, `${name} 的哈希种子必须落在 1..10，实际 ${seed}`)
  }
})
