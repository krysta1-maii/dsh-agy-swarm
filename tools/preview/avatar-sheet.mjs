#!/usr/bin/env node
// 头像对照图：把 lib/avatar.js 的 11 种变体 × 24/32/48/64/96px × 深浅两种背景渲染成一张 PNG。
// 只用本地 Edge 的 headless 截图，不引入 puppeteer/playwright，也不写仓库临时文件。
//
//   node tools/preview/avatar-sheet.mjs
//   node tools/preview/avatar-sheet.mjs --out .artifacts/art/avatar-sheet.png --scale 2
//
// 说明：--scale 会把整页按 device scale factor 放大，用来检查 24px 是否糊边。
// 头像按应用内的样子裁切（.agy-avatar 的 border-radius + overflow:hidden）：
// 否则素材四角的透明像素和圆角效果看不到，对照图就不代表真实观感。

import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { AVATAR_VARIANTS, avatarSeedOf, avatarSvg } from '../../lib/avatar.js';

const SIZES = [24, 32, 48, 64, 96];
const DETAIL_SIZE = 96;
const HEX_SIZE = 64;
const EXITED_SIZE = 32;
// 应用里 .agy-avatar 的圆角是固定 7px（设置页 9px、帖子 12px），这里按最常用的 7px 先看。
const APP_RADIUS = 7;

const ROWS = AVATAR_VARIANTS.map((variant, index) => ({
  seed: index,
  key: variant.key,
  label: index === 0 ? `协调者 · ${variant.model}` : variant.model,
}));

function findEdge(explicitPath) {
  const candidates = [
    explicitPath,
    process.env.EDGE_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) throw new Error('找不到 Microsoft Edge，用 --edge <msedge.exe> 指定。');
  return found;
}

function parseArgs(argv) {
  const options = {
    out: '.artifacts/art/avatar-sheet.png',
    scale: 2,
    edge: undefined,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '-h' || argument === '--help') {
      console.log('用法: node tools/preview/avatar-sheet.mjs [--out FILE.png] [--scale N] [--edge msedge.exe]');
      process.exit(0);
    }
    const [flag, inline] = argument.split(/=(.*)/s, 2);
    const value = () => (inline !== undefined ? inline : argv[++index]);
    if (flag === '--out') options.out = value();
    else if (flag === '--scale') options.scale = Math.max(1, Math.min(4, Number(value()) || 1));
    else if (flag === '--edge') options.edge = value();
    else throw new Error(`未知参数: ${argument}`);
  }
  return options;
}

/** 应用里的头像容器：固定宽高 + 圆角 + overflow:hidden，SVG 铺满。 */
function avatarBox(seed, size, extra = {}) {
  const radius = extra.radius ?? APP_RADIUS;
  const svg = avatarSvg(seed, { size, exited: extra.exited, coordinator: extra.coordinator });
  return `<span class="box" style="--size:${size}px;--radius:${radius}px">${svg}</span>`;
}

/** 圆形节点裁切预览（0.5.2 起节点是圆）：把头像塞进节点圆 70% 的圆形头像里，验证不留白、不被切到五官。 */
function hexTile(seed, size) {
  const inner = Math.round(size * 0.7);
  return `<div class="hex" style="--hex:${size}px"><span class="hex-clip">${avatarBox(seed, inner, { radius: Math.round(inner / 2) })}</span></div>`;
}

function sizeCell(seed) {
  return SIZES.map((size) => `<div class="cell"><div class="slot">${avatarBox(seed, size)}</div><span class="px">${size}</span></div>`).join('');
}

function row(entry) {
  const exited = avatarSvg(entry.seed, { size: EXITED_SIZE, exited: true });
  return `<tr>
    <th><b>${entry.label}</b><code>${entry.key} · seed ${entry.seed}</code></th>
    <td>${sizeCell(entry.seed)}</td>
    <td class="hexcell">${hexTile(entry.seed, HEX_SIZE)}</td>
    <td class="exitedcell"><div class="cell"><div class="slot">${exited}</div><span class="px">退出</span></div></td>
  </tr>`;
}

function table(theme) {
  return `<table class="sheet ${theme}"><tbody>${ROWS.map(row).join('')}</tbody></table>`;
}

function buildHtml() {
  const names = ['coordinator', 'ui', 'api', 'tester', 'docs', 'reviewer', 'researcher', 'frontend'];
  const sampleSeeds = names.map(avatarSeedOf);
  return `<!doctype html>
<html lang="zh"><head><meta charset="utf-8"><title>鲸群头像对照</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 22px 24px 28px; background: #11101a; color: #efeaf6;
    font: 13px/1.45 "Segoe UI", "Microsoft YaHei UI", sans-serif; }
  h1 { font-size: 15px; margin: 0 0 4px; letter-spacing: .02em; }
  p.hint { margin: 0 0 16px; color: #a79fbd; font-size: 12px; }
  .sheet { width: 100%; border-collapse: separate; border-spacing: 0 8px; }
  .sheet th { text-align: left; font-weight: 500; width: 132px; padding-right: 12px; vertical-align: middle; }
  .sheet th b { display: block; font-size: 12.5px; color: #efeaf6; font-weight: 600; }
  .sheet th code { font-size: 11px; color: #8d84a8; }
  .sheet td { vertical-align: middle; }
  .cell { display: inline-flex; flex-direction: column; align-items: center; gap: 4px; width: 84px; }
  .slot { display: grid; place-items: center; min-width: 72px; min-height: 72px; border-radius: 14px;
    background: #ffffff14; box-shadow: inset 0 0 0 1px #ffffff1f; }
  .px { font-size: 10.5px; color: #8d84a8; letter-spacing: .04em; }
  /* 头像本体：跟 .agy-avatar 一致 —— 固定尺寸的圆角盒子，SVG 铺满并被裁切 */
  .box { display: block; width: var(--size); height: var(--size); border-radius: var(--radius);
    overflow: hidden; background: var(--dsw-alias-label-primary, #e6e3ef); }
  .box svg { display: block; width: 100%; height: 100%; }
  .hexcell { width: 84px; }
  /* .hex 是 0.4.x 的正六边形历史类名；节点几何自 0.5.2 起是圆，这里按圆预览。 */
  .hex { position: relative; width: var(--hex); height: var(--hex);
    display: grid; place-items: center; border-radius: 50%;
    background: #ffffff10; box-shadow: inset 0 0 0 1px #ffffff2a; }
  .hex-clip { display: grid; place-items: center; border-radius: 50%; overflow: hidden; }
  .exitedcell { width: 84px; }
  .sheet.light { background: #f6f3fb; padding: 12px 14px; border-radius: 14px; color: #241f36; }
  .sheet.light th b { color: #241f36; }
  .sheet.light th code, .sheet.light .px { color: #6d6488; }
  .sheet.light .slot { background: #e7e1f3; box-shadow: inset 0 0 0 1px #cfc6e2; }
  .sheet.light .hex { background: #e7e1f3; box-shadow: inset 0 0 0 1px #cfc6e2; }
  .sheet.light .box { background: #f0ecf7; }
  .bgwrap { padding: 14px; border-radius: 18px; background: linear-gradient(160deg, #1b1926, #0d0c14); }
  .legend { display: flex; gap: 14px; flex-wrap: wrap; font-size: 11.5px; color: #a79fbd; margin: 18px 0 6px; }
  .swatch { display: inline-flex; align-items: center; gap: 5px; }
</style></head>
<body>
  <h1>鲸群头像对照表 · chen-006/meow-ai-arena 角色立绘（出处与限制见 NOTICE）</h1>
  <p class="hint">每行一个角色；中间是 24 / 32 / 48 / 64 / 96px 五档实际尺寸、圆形节点内缩 70% 裁切与退出态（灰度 + 虚线）。上面深色、下面浅色；头像按应用内的圆角裁切显示。</p>
  <div class="bgwrap">${table('dark')}</div>
  ${table('light')}
  <div class="legend">
    <span class="swatch">协调者跟随主会话模型（认不出模型时兜底 0 号 DeepSeek 鲸鱼娘），其余 10 位成员按名字 FNV-1a 映射</span>
    <span>示例名字 → 变体号：${names.map((name, index) => `${name}=${sampleSeeds[index]}`).join('，')}</span>
  </div>
</body></html>`;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const edge = findEdge(options.edge);
  const outPath = resolve(options.out);
  await mkdir(dirname(outPath), { recursive: true });
  const tempRoot = process.env.SWARM_PREVIEW_TEMP || tmpdir();
  const runDir = await mkdtemp(join(tempRoot, 'avatar-sheet-'));
  const profileDir = join(runDir, 'profile');
  const htmlPath = join(runDir, 'sheet.html');
  try {
    await writeFile(htmlPath, buildHtml(), 'utf8');
    // Measure the full page so the last row survives at every scale.
    const width = 860;
    const probeOut = join(runDir, 'probe.png');
    await shoot(edge, htmlPath, profileDir, probeOut, width, 600, 1);
    const height = await measureHeight(edge, htmlPath, profileDir, width).catch(() => 2200);
    await shoot(edge, htmlPath, profileDir, outPath, width, Math.max(700, Math.ceil(height) + 8), options.scale);
  } finally {
    await rm(runDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
  console.log(`头像对照图：${outPath}`);
}

/** 用 CDP 拿 body 的完整高度；失败时由调用方兜底。 */
async function measureHeight(edge, htmlPath, profileDir, width) {
  const portFile = join(profileDir, 'DevToolsActivePort');
  const child = spawn(edge, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profileDir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--disable-background-networking', '--disable-component-update', '--disable-sync',
    '--mute-audio', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore'], windowsHide: true });
  try {
    let ws = '';
    for (let attempt = 0; attempt < 200 && !ws; attempt += 1) {
      try {
        const [port, path] = (await readFileSafe(portFile)).trim().split(/\r?\n/);
        if (port && path) ws = `ws://127.0.0.1:${port}${path}`;
      } catch (error) {
        if (!['ENOENT', 'EBUSY', 'EPERM'].includes(error.code)) throw error;
      }
      if (!ws) await sleep(50);
    }
    if (!ws) throw new Error('DevTools 未就绪');
    const socket = new WebSocket(ws);
    await new Promise((resolveOpen, reject) => {
      socket.addEventListener('open', resolveOpen, { once: true });
      socket.addEventListener('error', () => reject(new Error('CDP 连接失败')), { once: true });
    });
    let nextId = 0;
    const pending = new Map();
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data));
      const entry = pending.get(message.id);
      if (!entry) return;
      pending.delete(message.id);
      entry(message.result || {});
    });
    const send = (method, params = {}, sessionId) => new Promise((resolveSend) => {
      const id = ++nextId;
      pending.set(id, resolveSend);
      socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    await send('Emulation.setDeviceMetricsOverride', { width, height: 600, deviceScaleFactor: 1, mobile: false }, sessionId);
    await send('Page.navigate', { url: pathToFileURL(htmlPath).href }, sessionId);
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const response = await send('Runtime.evaluate', {
        expression: 'document.readyState === "complete" ? Math.ceil(document.documentElement.scrollHeight) : 0',
        returnByValue: true,
      }, sessionId);
      const value = response.result?.value;
      if (value > 0) { socket.close(); return value; }
      await sleep(50);
    }
    socket.close();
    throw new Error('页面高度测量超时');
  } finally {
    if (child.exitCode === null) {
      child.kill();
      await sleep(120);
    }
  }
}

async function readFileSafe(path) {
  const { readFile } = await import('node:fs/promises');
  return readFile(path, 'utf8');
}

function shoot(edge, htmlPath, profileDir, outPath, width, height, scale) {
  return new Promise((resolveShoot, rejectShoot) => {
    const args = [
      '--headless=new', '--disable-gpu', `--user-data-dir=${profileDir}`,
      '--no-first-run', '--no-default-browser-check', '--disable-extensions',
      '--disable-background-networking', '--disable-component-update', '--disable-sync',
      '--mute-audio', '--hide-scrollbars', `--force-device-scale-factor=${scale}`,
      `--screenshot=${outPath}`, `--window-size=${width},${height}`,
      pathToFileURL(htmlPath).href,
    ];
    const child = spawn(edge, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr = (stderr + String(chunk)).slice(-4000); });
    child.once('error', rejectShoot);
    child.once('exit', (code) => {
      if (existsSync(outPath)) resolveShoot(outPath);
      else rejectShoot(new Error(`Edge 截图失败（退出码 ${code}）\n${stderr}`));
    });
  });
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
