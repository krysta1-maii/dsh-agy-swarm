#!/usr/bin/env node
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createPreviewData } from './fixtures.mjs';
import { buildPreviewHtml, instrumentClient } from './html.mjs';
import { capturePreview, findEdge, findReactUmd } from './edge.mjs';

const help = `Whale Pod / agy-swarm static browser preview

Usage:
  node tools/preview/render.mjs --page settings --viewport 800x800 --out .artifacts/preview/settings-800x800.png
  node tools/preview/render.mjs --page session --tab graph --viewport 560x720 --out .artifacts/preview/graph-560x720.png
  node tools/preview/render.mjs --page settings --mode unsupported --viewport 800x800 --out .artifacts/preview/unsupported.png
  node tools/preview/render.mjs --page settings --mode timeout --viewport 800x800 --out .artifacts/preview/timeout.png

Options:
  --page settings|session|graph   Component to render (graph is session + graph tab)
  --viewport WIDTHxHEIGHT         Browser viewport, for example 800x800, 560x720, 1200x760
  --out FILE.png                  Required screenshot destination
  --mode normal|unsupported|timeout  Normal data, missing host endpoints, or hung options request (default: normal)
  --timeout-ms N                  Timeout used by --mode timeout (default: 15000; lower values help tests)
  --tab overview|messages|members|graph  Session tab (default: overview)
  --focus none|task|save          Keyboard-focus evidence on normal settings (default: none)
  --scroll auto|top|bottom|latest  Session auto keeps latest; latest exercises scroll-up and return (default: auto)
  --layout internal|page          Fixed slot scrolling or unconstrained Host/page scrolling (default: internal)
  --locale zh|en                  UI locale (default: zh)
  --metrics FILE.json             Also save layout, overflow, focus and remote-call evidence
  --deps DIRECTORY                React dependency prefix or node_modules directory
  --edge FILE                     Explicit msedge.exe path
  -h, --help                      Show this help

React is auto-detected in the repository, DSH profile, or N:\\pi-tmp\\swarm-preview-deps.
No DSH host, server, puppeteer, or playwright is required. Temporary browser files are removed.
`;

export function parseArgs(argv) {
  const options = {
    page: 'settings', viewport: { width: 800, height: 800 }, mode: 'normal', timeoutMs: 15000,
    tab: 'overview', focus: 'none', locale: 'zh', scroll: 'auto', layout: 'internal', side: false,
    panel: 0,
  };
  const valueFlags = new Set(['page', 'viewport', 'out', 'mode', 'timeout-ms', 'tab', 'focus', 'locale', 'scroll', 'layout', 'metrics', 'deps', 'edge', 'panel']);
  const booleanFlags = new Set(['side']);
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '-h' || argument === '--help') return { help: true };
    if (!argument.startsWith('--')) throw new Error(`Unexpected argument: ${argument}`);
    const equal = argument.indexOf('=');
    const flag = equal === -1 ? argument.slice(2) : argument.slice(2, equal);
    if (booleanFlags.has(flag)) {
      // 开关型参数：--side 或 --side=false，不吃掉后面的值。
      options[flag] = equal === -1 ? true : argument.slice(equal + 1) !== 'false';
      continue;
    }
    if (!valueFlags.has(flag)) throw new Error(`Unknown option: --${flag}`);
    const value = equal === -1 ? argv[++index] : argument.slice(equal + 1);
    if (!value || value.startsWith('--')) throw new Error(`Option --${flag} requires a value.`);
    if (flag === 'viewport') {
      const match = /^(\d{2,4})x(\d{2,4})$/.exec(value);
      if (!match) throw new Error('--viewport must look like 800x800.');
      const width = Number(match[1]);
      const height = Number(match[2]);
      if (width < 320 || width > 4096 || height < 240 || height > 4096) throw new Error('Viewport dimensions must be between 320x240 and 4096x4096.');
      options.viewport = { width, height };
    } else if (flag === 'panel') {
      // 侧栏宽度（CSS px）。配合 --side 使用：视口保持真实窗口宽度、面板固定宽度，
      // 这样 @media (max-width:700px) 不会因为「视口=面板宽」而误触发——真机是 1282 窗口里 600 面板。
      const px = Number(value);
      if (!Number.isInteger(px) || px < 320 || px > 4096) throw new Error('--panel must be an integer from 320 to 4096.');
      options.panel = px;
    } else if (flag === 'timeout-ms') {
      options.timeoutMs = Number(value);
      if (!Number.isInteger(options.timeoutMs) || options.timeoutMs < 50 || options.timeoutMs > 60000) throw new Error('--timeout-ms must be an integer from 50 to 60000.');
    } else {
      const property = { 'timeout-ms': 'timeoutMs' }[flag] || flag;
      options[property] = value;
    }
  }
  if (options.page === 'graph') { options.page = 'session'; options.tab = 'graph'; }
  if (!['settings', 'session'].includes(options.page)) throw new Error('--page must be settings, session, or graph.');
  if (!['normal', 'unsupported', 'timeout'].includes(options.mode)) throw new Error('--mode must be normal, unsupported, or timeout.');
  if (options.mode !== 'normal' && options.page !== 'settings') throw new Error('--mode unsupported/timeout is only applicable to the settings page.');
  if (!['overview', 'messages', 'members', 'graph'].includes(options.tab)) throw new Error('--tab must be overview, messages, members, or graph.');
  if (options.page === 'settings' && options.tab !== 'overview') throw new Error('--tab is only applicable to session or graph.');
  if (!['none', 'task', 'save'].includes(options.focus)) throw new Error('--focus must be none, task, or save.');
  if (!['auto', 'top', 'bottom', 'latest'].includes(options.scroll)) throw new Error('--scroll must be auto, top, bottom, or latest.');
  if (options.scroll === 'latest' && options.tab !== 'messages') throw new Error('--scroll latest is only applicable to the messages tab.');
  if (!['internal', 'page'].includes(options.layout)) throw new Error('--layout must be internal or page.');
  if (options.layout === 'page' && options.page !== 'session') throw new Error('--layout page is only applicable to the session page.');
  if (options.side && options.page !== 'session') throw new Error('--side is only applicable to the session page.');
  if (options.panel && !options.side) throw new Error('--panel requires --side.');
  if (!['zh', 'en'].includes(options.locale)) throw new Error('--locale must be zh or en.');
  if (!options.help && !options.out) throw new Error('--out <file.png> is required.');
  if (options.out && extname(options.out).toLowerCase() !== '.png') throw new Error('--out must end in .png.');
  if (options.metrics && extname(options.metrics).toLowerCase() !== '.json') throw new Error('--metrics must end in .json.');
  return options;
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  if (options.help) {
    process.stdout.write(help);
    return null;
  }
  const clientPath = resolve('lib/client.js');
  const deps = findReactUmd(options.deps);
  const edge = findEdge(options.edge);
  const [client, reactSource, reactDomSource] = await Promise.all([
    readFile(clientPath, 'utf8'), readFile(deps.react, 'utf8'), readFile(deps.reactDom, 'utf8'),
  ]);
  const instrumented = instrumentClient(client);
  const data = createPreviewData();
  const html = buildPreviewHtml({
    clientSource: instrumented.source, reactSource, reactDomSource, data,
    page: options.page, locale: options.locale, mode: options.mode, timeoutMs: options.timeoutMs, constrainSession: options.layout !== 'page',
    sidePanel: options.side,
    panelWidth: options.panel,
  });
  const result = await capturePreview({
    html, viewport: options.viewport, page: options.page, tab: options.tab,
    focus: options.focus, mode: options.mode, timeoutMs: options.timeoutMs, edgePath: edge, scroll: options.scroll,
  });
  const out = resolve(options.out);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, result.png);
  const record = {
    generatedAt: new Date().toISOString(),
    page: options.page,
    tab: options.tab,
    mode: options.mode,
    timeoutMs: options.timeoutMs,
    locale: options.locale,
    scroll: options.scroll,
    layout: options.layout,
    side: options.side,
    panel: options.panel,
    viewport: options.viewport,
    out,
    screenshotBytes: result.png.length,
    client: clientPath,
    clientSha256: instrumented.sha256,
    reactRoot: deps.root,
    edge: result.edge,
    metrics: result.metrics,
  };
  let metricsPath = null;
  if (options.metrics) {
    metricsPath = resolve(options.metrics);
    await mkdir(dirname(metricsPath), { recursive: true });
    await writeFile(metricsPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  const summary = {
    out,
    screenshotBytes: result.png.length,
    page: options.page,
    tab: options.tab,
    mode: options.mode,
    viewport: options.viewport,
    horizontalOverflow: result.metrics.document.horizontalOverflow,
    headerActionGroups: result.metrics.settings.headerActions,
    savebarActionGroups: result.metrics.settings.savebarActions,
    pendingRemoteCalls: result.metrics.pendingRemoteCalls,
    elapsedFromFirstRemoteCallMs: result.metrics.elapsedFromFirstRemoteCallMs,
    focus: result.metrics.focus,
    metrics: metricsPath,
    clientSha256: instrumented.sha256,
  };
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  return record;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    process.stderr.write(`${error.stack || error.message || error}\n`);
    process.exitCode = 1;
  });
}
