import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createPreviewData } from '../../tools/preview/fixtures.mjs';
import { openBoard } from '../../src/board.js';
import { normalizeConfig } from '../../src/config.js';
import { buildPreviewHtml, instrumentClient, resolveScrollerSource } from '../../tools/preview/html.mjs';
import { parseArgs } from '../../tools/preview/render.mjs';
import { findEdge, findReactUmd } from '../../tools/preview/edge.mjs';
import { capturePreview } from '../preview-browser.mjs';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

// 会话面板不再自己滚动：真正吃滚轮的是宿主容器（真机 .scrollBody）或 window。
// 所有滚动断言都通过这一个解析器拿到「当前真实滚动器」，不再假设 .agy-session-scroll 能滚。
const scroller = `(() => { const found = ${resolveScrollerSource}; return found; })()`;
const scrollTopOf = `(() => { const element = ${scroller}; if (!element) return 0; return Math.round(element === document.scrollingElement ? document.scrollingElement.scrollTop : element.scrollTop); })()`;
const scrollToTopOf = (top) => `(() => {
  const element = ${scroller};
  if (!element) return false;
  if (element === document.scrollingElement) { window.scrollTo({ top: ${top}, behavior: 'instant' }); return true; }
  element.scrollTo({ top: ${top}, behavior: 'instant' });
  return true;
})()`;

const filterGeometrySource = String.raw`(() => {
  const bar = document.querySelector('.agy-filterbar');
  const search = bar.querySelector('.agy-search input');
  const select = bar.querySelector('.agy-member-filter select');
  const icon = bar.querySelector('.agy-filter-icon');
  const count = bar.querySelector('.agy-filter-count');
  const rect = element => { const value = element.getBoundingClientRect(); return { x: value.x, y: value.y, width: value.width, height: value.height, right: value.right, bottom: value.bottom, cy: value.y + value.height / 2 }; };
  const range = document.createRange();
  range.selectNodeContents(count);
  const text = range.getBoundingClientRect();
  const barBox = rect(bar), searchBox = rect(search), selectBox = rect(select), iconBox = rect(icon), countBox = rect(count);
  const barStyle = getComputedStyle(bar);
  const contentRight = barBox.right - parseFloat(barStyle.paddingRight) - parseFloat(barStyle.borderRightWidth);
  return window.__previewProbe = {
    bar: barBox, search: searchBox, select: selectBox, icon: iconBox, count: countBox,
    countTextCy: text.y + text.height / 2,
    contentRight,
    countPaddingBottom: getComputedStyle(count).paddingBottom,
    controlBoxSizing: [search, select, icon].map(element => getComputedStyle(element).boxSizing),
    barOverflow: bar.scrollWidth > bar.clientWidth + 1,
  };
})()`;

const graphGeometrySource = String.raw`(() => {
  const svg = document.querySelector('.agy-honeycomb');
  const nodes = [...document.querySelectorAll('.agy-graph-node')].map(element => {
    const circle = element.querySelector('.agy-hex-shape');
    const label = element.querySelector('.agy-hex-foreign');
    return {
      id: element.dataset.nodeId, kind: element.dataset.role, state: element.dataset.state,
      x: Number(circle.getAttribute('cx')), y: Number(circle.getAttribute('cy')), r: Number(circle.getAttribute('r')),
      bottom: Number(label.getAttribute('y')) + Number(label.getAttribute('height')),
    };
  });
  const edges = [...document.querySelectorAll('.agy-graph-edge')].map(edge => ({
    from: edge.dataset.edgeFrom, to: edge.dataset.edgeTo, kind: edge.classList.contains('kind-review') ? 'review' : 'other',
    dashed: getComputedStyle(edge).strokeDasharray !== 'none', title: edge.querySelector('title')?.textContent || '',
  }));
  return window.__previewProbe = {
    width: svg.viewBox.baseVal.width, height: svg.viewBox.baseVal.height, nodes, edges,
    horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  };
})()`;

function addGraphVerifiers(data) {
  const verifier = (name, displayName, state = 'working') => ({
    id: `agent-${name}`, name, displayName, role: 'verifier', state,
    started: `2026-12-08T08:05:00.000Z`, brief: `${displayName}：独立验收并给出结论。`, report: 0, verdict: null,
    route: { provider: 'moma', model: 'moma/kimi-k3.1-pro', reasoningEffort: 'max' },
  });
  const insertAt = data.board.members.findIndex(member => member.state === 'killed');
  data.board.members.splice(insertAt, 0,
    verifier('ux-verifier', '体验验收'), verifier('docs-verifier', '文档验收', 'waiting'), verifier('old-verifier', '已退出验收', 'killed'));
  data.board.members.find(member => member.name === 'ui-designer').reviewer = 'ux-verifier';
  data.board.members.find(member => member.name === 'ui-implementer').reviewer = 'docs-verifier';
  data.board.posts.push(
    { no: 16, from: 'ux-verifier', to: ['ui-designer'], kind: 'review', text: '@ui-designer [changes] 请修正对齐。', at: '2026-12-08T08:25:00.000Z' },
    { no: 17, from: 'docs-verifier', to: ['coordinator'], kind: 'review', text: '@ui-implementer [pass] 文档检查完成。', at: '2026-12-08T08:26:00.000Z' },
    { no: 18, from: 'coordinator', to: ['ux-verifier'], kind: 'post', text: '@ux-verifier 请复核最新截图。', at: '2026-12-08T08:27:00.000Z' },
  );
}

test('fixtures satisfy the real component config, catalog and board contracts', () => {
  const { config, options, board, timeline } = createPreviewData();
  assert.equal(config.rules.length, 2);
  assert.deepEqual(config.rules.map((rule) => rule.workers.length), [3, 3]);
  assert.equal(config.rules.some((rule) => 'workerNames' in rule), false);
  assert.ok(config.rules.flatMap((rule) => rule.workers).every((worker) => worker.name && worker.brief && worker.provider && worker.model));
  assert.deepEqual(options.providers.map((provider) => provider.id), ['gateway', 'moma']);
  assert.equal(options.providerModels.gateway.provider, 'gateway');
  assert.ok(options.providerModels.gateway.models.every((model) => model.id && model.name));
  assert.ok(board.id && board.title && board.objective && board.phase);
  assert.equal(board.members.length, 9);
  assert.equal(board.posts.length, 15);
  assert.equal(timeline.trees.length, 3);
  assert.equal(timeline.activeTreeId, 'tree-ui-release');
  assert.deepEqual(timeline.annotations, []);
  assert.deepEqual(timeline.reports, []);
  assert.equal(timeline.error, null);
  const activeTree = timeline.trees.find(tree => tree.id === timeline.activeTreeId);
  const leaves = activeTree.tasks.filter(task => !activeTree.tasks.some(candidate => candidate.parent === task.id));
  assert.equal(leaves.length, 7);
  assert.deepEqual([...new Set(leaves.map(task => task.status))].sort(), ['active', 'blocked', 'done', 'pending']);
  assert.ok(activeTree.tasks.every(task => Array.isArray(task.done) && task.done.length === 2));
});

test('client instrumentation is in memory and does not modify the checked-in file', async () => {
  const path = new URL('../../lib/client.js', import.meta.url);
  const before = await readFile(path, 'utf8');
  const result = instrumentClient(before);
  const after = await readFile(path, 'utf8');
  assert.equal(sha256(after), sha256(before));
  assert.equal(sha256(after), result.sha256);
  assert.match(result.source, /window\.__swarmPreview = \{ createComponents, zh, en \};/);
});

test('HTML uses real remote endpoints and serializes fixture text safely', async () => {
  const source = await readFile(new URL('../../lib/client.js', import.meta.url), 'utf8');
  const html = buildPreviewHtml({
    clientSource: instrumentClient(source).source,
    reactSource: 'window.React = {};',
    reactDomSource: 'window.ReactDOM = {};',
    data: createPreviewData(),
    page: 'settings', locale: 'zh', mode: 'normal', timeoutMs: 15000,
  });
  assert.match(html, /name === 'config'/);
  assert.match(html, /name === 'options'/);
  assert.match(html, /name === 'models'/);
  assert.doesNotMatch(html, /config\/get|options\/get/);
  assert.match(html, /definition\.id === '@tigaly\/dsh-whale-pod'/);
});

test('CLI validates dimensions, graph alias and failure-mode scope', () => {
  const graph = parseArgs(['--page', 'graph', '--viewport', '560x720', '--out', 'graph.png']);
  assert.equal(graph.page, 'session');
  assert.equal(graph.tab, 'graph');
  assert.deepEqual(graph.viewport, { width: 560, height: 720 });
  assert.equal(parseArgs(['--scroll', 'bottom', '--out', 'bottom.png']).scroll, 'bottom');
  assert.equal(parseArgs(['--page', 'session', '--layout', 'page', '--out', 'page.png']).layout, 'page');
  assert.throws(() => parseArgs(['--layout', 'page', '--out', 'x.png']), /--layout/);
  assert.throws(() => parseArgs(['--page', 'session', '--layout', 'other', '--out', 'x.png']), /--layout/);
  assert.throws(() => parseArgs(['--scroll', 'middle', '--out', 'x.png']), /--scroll/);
  assert.throws(() => parseArgs(['--page', 'settings']), /--out/);
  assert.throws(() => parseArgs(['--viewport', '12x20', '--out', 'x.png']), /viewport/i);
  assert.throws(() => parseArgs(['--page', 'session', '--mode', 'timeout', '--out', 'x.png']), /only applicable/);
  assert.equal(parseArgs(['--help']).help, true);
});

async function browserHtml(mode = 'normal', timeoutMs = 15000, page = 'settings', constrainSession = true, sidePanel = false, mutate = null, exposeLegacy = false) {
  const client = await readFile(new URL('../../lib/client.js', import.meta.url), 'utf8');
  const deps = findReactUmd();
  const [reactSource, reactDomSource] = await Promise.all([
    readFile(deps.react, 'utf8'), readFile(deps.reactDom, 'utf8'),
  ]);
  const data = createPreviewData();
  mutate?.(data);
  const instrumented = instrumentClient(client).source;
  // The production module does not export LegacyBoard; the legacy-grid preview needs it.
  // Inject it before the closing brace instead of matching one exact component list, so
  // adding a component to that return statement cannot silently turn this into a no-op.
  const exportMarker = /\n(\s*)return \{ SettingsPage, [^}]*\}/;
  const clientSource = exposeLegacy ? instrumented.replace(exportMarker, (whole, indent) =>
    whole.replace(/\}$/, `, LegacyBoard }`).replace(/\n\s*return/, `\n${indent}return`)) : instrumented;
  if (exposeLegacy) assert.match(clientSource, /return \{ SettingsPage, [^}]*\bLegacyBoard\b[^}]*\}/);
  return buildPreviewHtml({
    clientSource, reactSource, reactDomSource,
    data, page, locale: 'zh', mode, timeoutMs, constrainSession, sidePanel,
  });
}

async function browserLegacyHtml() {
  const html = await browserHtml('normal', 15000, 'session', true, false, data => {
    const board = openBoard({ id: 'root-session-id', model: { current: () => null } }, 'Verify legacy production member navigation');
    const child = (id, name, role) => ({ id, name, role, brief: `${name} assignment`, started: true,
      state: 'waiting', cursor: 0, report: 0, verdict: 'pending' });
    board.members.push(child('worker-session-id', 'frontend', 'worker'), child('verifier-session-id', 'verifier-frontend', 'verifier'));
    const brief = board.members.find(member => member.name === 'frontend').brief;
    const at = board.posts[0].at;
    board.posts.push({ no: 2, from: 'coordinator', to: ['frontend'], at, kind: 'brief', text: brief });
    for (let no = 3; no <= 305; no++) {
      board.posts.push({ no, from: 'frontend', to: [], at, kind: 'post', text: 'Progress #' + no });
    }
    data.board = board;
  }, true);
  const appMarker = "const App = page === 'settings' ? components.SettingsPage : components.SessionPage;";
  const propsMarker = "const props = page === 'settings' ? {} : { sessionId: slots.current.sessionId, useProjection, sidePanel: false };";
  const transformed = html.replace(appMarker, "const App = page === 'settings' ? components.SettingsPage : components.LegacyBoard;")
    .replace(propsMarker, "const props = page === 'settings' ? {} : { board: copy(data.board), names: {} }; window.__previewLegacyBoard = { id: data.board.id, hasSessionId: Object.hasOwn(data.board, 'sessionId'), rootSessionId: data.board.members.find(member => member.role === 'coordinator')?.id };");
  assert.notEqual(transformed, html, 'the preview must mount LegacyBoard, not SessionPage');
  assert.match(transformed, /components\.LegacyBoard/);
  assert.match(transformed, /board: copy\(data\.board\)/);
  return transformed;
}

test('real Edge renders populated settings without document overflow', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 30000,
}, async () => {
  const result = await capturePreview({
    html: await browserHtml(), viewport: { width: 800, height: 800 }, page: 'settings', edgePath: findEdge(),
  });
  assert.equal(result.png.subarray(1, 4).toString(), 'PNG');
  assert.ok(result.metrics.settings.form, JSON.stringify({ bodyText: result.metrics.bodyText, previewError: result.metrics.previewError, remoteEvents: result.metrics.remoteEvents }));
  assert.equal(result.metrics.document.horizontalOverflow, false);
  assert.equal(result.metrics.settings.headerActions, 0);
  // 干净态不渲染保存条：没有可保存的东西就不占位挡内容。padding-bottom 归零，
  // 让脏态的 sticky 保存条在滚到文档底时仍能贴住视口底（原先 88px 会把条顶离视口底）。
  assert.equal(result.metrics.settings.savebar, null);
  assert.equal(result.metrics.settings.savebarActions, 0);
  assert.equal(result.metrics.settings.settingsPaddingBottom, '0px');
});

test('real Edge bottom capture keeps the narrow sticky savebar in view', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 30000,
}, async () => {
  // 干净态不再渲染保存条，所以先 focus:'save' 致脏，再滚到文档底验证它贴住视口底。
  const result = await capturePreview({
    html: await browserHtml(), viewport: { width: 560, height: 720 }, page: 'settings',
    focus: 'save', scroll: 'bottom', edgePath: findEdge(),
  });
  const { savebar, savebarPosition, savebarBottom, settingsPaddingBottom } = result.metrics.settings;
  assert.equal(savebarPosition, 'sticky');
  // 0.9.39 起保存条改成贴底通栏（P0-4：原先浮起 8px + 16px 圆角，浮在内容上会把卡片切断）。
  // 断言从 '8px' 改为 '0px' 是跟随刻意变更的行为，不是放宽检查。
  assert.equal(savebarBottom, '0px');
  // padding-bottom 归零后，滚到文档底时条不再被顶离视口底（原先 140px 会留出 87px 空白）。
  assert.equal(settingsPaddingBottom, '0px');
  assert.equal(result.metrics.document.horizontalOverflow, false);
  assert.equal(savebar.y + savebar.height, 720);
});

test('real Edge options loading does not block the resolved config form', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 30000,
}, async () => {
  const result = await capturePreview({
    html: await browserHtml('timeout', 100), viewport: { width: 800, height: 800 },
    page: 'settings', mode: 'timeout', timeoutMs: 100, edgePath: findEdge(),
  });
  assert.deepEqual(result.metrics.pendingRemoteCalls, ['options']);
  assert.ok(result.metrics.elapsedFromFirstRemoteCallMs >= 100);
  assert.ok(result.metrics.settings.form);
  assert.equal(result.metrics.settings.optionsLoading, true);
  assert.equal(result.metrics.settings.optionsRetry, false);
  assert.ok(result.metrics.settings.configControls.length > 0);
  assert.ok(result.metrics.settings.configControls.every((control) => !control.disabled));
  assert.match(result.metrics.bodyText, /正在加载任务类型/);
  assert.ok(result.metrics.remoteEvents.some((event) => event.name === 'config' && event.type === 'resolved'));
});

test('real Edge options timeout exposes retry while config remains editable', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 35000,
}, async () => {
  const result = await capturePreview({
    html: await browserHtml('timeout', 20500), viewport: { width: 800, height: 800 },
    page: 'settings', mode: 'timeout', timeoutMs: 20500, edgePath: findEdge(),
  });
  assert.deepEqual(result.metrics.pendingRemoteCalls, ['options']);
  assert.ok(result.metrics.elapsedFromFirstRemoteCallMs >= 20000);
  assert.ok(result.metrics.settings.form);
  assert.equal(result.metrics.settings.optionsLoading, false);
  assert.equal(result.metrics.settings.optionsRetry, true);
  assert.ok(result.metrics.settings.configControls.length > 0);
  assert.ok(result.metrics.settings.configControls.every((control) => !control.disabled));
  assert.match(result.metrics.bodyText, /无法加载任务、角色或 Provider 目录/);
});

test('real Edge session IA renders pixel avatars and opens discussion at latest', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 30000,
}, async () => {
  const result = await capturePreview({
    html: await browserHtml('normal', 15000, 'session'), viewport: { width: 375, height: 800 },
    page: 'session', tab: 'messages', edgePath: findEdge(),
  });
  assert.equal(result.metrics.document.horizontalOverflow, false);
  assert.deepEqual(result.metrics.session.tabs.map(tab => tab.text), ['概览', '讨论板15', '成员9', '关系图']);
  assert.equal(result.metrics.session.posts, 15);
  // 成员是模型立绘（SVG 位图），人类用户是中性人形，两者合计才是讨论板上的头像数。
  assert.equal(result.metrics.session.avatars + result.metrics.session.roleAvatars, 15);
  assert.equal(result.metrics.session.scroll.atBottom, true, JSON.stringify(result.metrics.session));
  assert.equal(result.metrics.session.latestButton, false);
  // 吸顶的是包住页签行的 .agy-session-header，钉在宿主滚动盒的上沿（宿主页头下方）。
  const header = result.metrics.session.layout.find(region => region.selector === '.agy-session-header');
  assert.equal(header.position, 'sticky');
  assert.equal(result.metrics.session.scroll.selector, '.scrollBody');
  assert.equal(Math.round(header.rect.y), Math.round(result.metrics.session.host.scrollBody.y));
  // 面板自己不再创建滚动盒（0.4.1 的 overscroll-behavior:contain + overflow:auto 就是滚轮失效的根因）。
  assert.equal(result.metrics.session.host.anchor.overflowY, 'visible');
  assert.equal(result.metrics.session.host.anchor.scrolls, false);
  assert.equal(result.metrics.session.host.panel.overflowY, 'visible');
  // 面板高度由内容决定（getComputedStyle 返回已用像素值），所以「没有内部溢出」才是它的证据。
  assert.ok(Math.abs(result.metrics.session.host.panel.scrollHeight - result.metrics.session.host.panel.clientHeight) <= 1,
    `the panel must not clip or scroll its own content: ${JSON.stringify(result.metrics.session.host.panel)}`);
});

test('real Edge scrolling up reveals latest and clicking it returns to bottom', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 30000,
}, async () => {
  const result = await capturePreview({
    html: await browserHtml('normal', 15000, 'session'), viewport: { width: 375, height: 800 },
    page: 'session', tab: 'messages', scroll: 'latest', edgePath: findEdge(),
  });
  assert.equal(result.metrics.session.latestSeen, true);
  assert.equal(result.metrics.session.latestButton, false);
  assert.equal(result.metrics.session.unread, '0');
  assert.equal(result.metrics.session.scroll.atBottom, true, JSON.stringify(result.metrics.session));
});

test('real Edge new posts preserve scroll-back and unread until latest is clicked', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 30000,
}, async () => {
  const result = await capturePreview({
    html: await browserHtml('normal', 15000, 'session'), viewport: { width: 375, height: 800 },
    page: 'session', tab: 'messages', edgePath: findEdge(),
    probe: async ({ evaluate, waitUntil, waitForScroll }) => {
      assert.equal(await evaluate(`(${scrollTopOf}) > 0`), true);
      await evaluate(`(${scrollToTopOf(0)})`);
      await waitUntil(`Boolean(document.querySelector('.agy-latest-button'))`);
      assert.equal(await evaluate(`window.__previewAppendPost()`), 16);
      await waitUntil(`document.querySelector('.agy-unread-badge')?.textContent === '1'`);
      assert.equal(await evaluate(`[...document.querySelectorAll('.agy-post')].at(-1).getBoundingClientRect().top < innerHeight`), false);
      await evaluate(`document.querySelector('.agy-latest-button').click()`);
      await waitForScroll({ atBottom: true });
      await waitUntil(`[...document.querySelectorAll('.agy-post')].at(-1).getBoundingClientRect().bottom < innerHeight`);
      assert.equal(await evaluate(`Boolean(document.querySelector('.agy-latest-button'))`), false);
    },
  });
  assert.equal(result.metrics.session.posts, 16);
  assert.equal(result.metrics.session.unread, '0');
  assert.ok(result.metrics.session.visiblePosts.includes(16));
  assert.equal(result.metrics.session.scroll.atBottom, true);
});

test('real Edge unconstrained Host page follows document scrolling and unread', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 30000,
}, async () => {
  const result = await capturePreview({
    html: await browserHtml('normal', 15000, 'session', false), viewport: { width: 375, height: 800 },
    page: 'session', tab: 'messages', edgePath: findEdge(),
    probe: async ({ evaluate, waitUntil, waitForScroll }) => {
      assert.equal(await evaluate(`document.scrollingElement.scrollTop > 0`), true);
      await evaluate(`window.scrollTo({ top: 0, behavior: 'instant' })`);
      await waitUntil(`Boolean(document.querySelector('.agy-latest-button'))`);
      await evaluate(`window.__previewAppendPost()`);
      await waitUntil(`document.querySelector('.agy-unread-badge')?.textContent === '1'`);
      await evaluate(`document.querySelector('.agy-latest-button').click()`);
      await waitForScroll({ atBottom: true });
      await waitUntil(`[...document.querySelectorAll('.agy-post')].at(-1).getBoundingClientRect().bottom < innerHeight`);
    },
  });
  assert.equal(result.metrics.session.posts, 16);
  assert.equal(result.metrics.session.pageScroll.atBottom, true);
  assert.ok(result.metrics.session.visiblePosts.includes(16));
  assert.equal(result.metrics.session.latestButton, false);
});

test('real Edge right sidebar scrolls its own pane and avatar keyboard opens the real child address', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 40000,
}, async () => {
  const result = await capturePreview({
    html: await browserHtml('normal', 15000, 'session', true, true), viewport: { width: 420, height: 720 },
    page: 'session', tab: 'messages', edgePath: findEdge(),
    probe: async ({ evaluate, waitUntil, waitForScroll, wheel, input }) => {
      assert.equal(await evaluate(`(${scroller}) === document.querySelector('.agy-session-scroll')`), true);
      assert.equal(await evaluate(`getComputedStyle(document.querySelector('.agy-session-scroll')).overflowY`), 'auto');
      assert.equal(await evaluate(`document.querySelector('.agy-session-scroll').scrollHeight > document.querySelector('.agy-session-scroll').clientHeight + 1`), true);
      assert.equal(await evaluate(`document.querySelector('.agy-session-scroll').scrollTop > 0`), true);
      assert.equal(await evaluate(`Boolean(document.querySelector('[data-member-session="coordinator"]'))`), false);
      await evaluate(`document.querySelector('[data-member-session="ui-designer"]').focus()`);
      assert.equal(await evaluate(`document.activeElement?.getAttribute('aria-label')`), '打开 @ui-designer 的子代理对话');
      await input('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
      await input('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
      await waitUntil(`window.__previewSessionOpens.length === 1`);
      assert.deepEqual(await evaluate(`window.__previewSessionOpens[0]`), {
        parentSessionId: 'session-preview', childSessionId: 'agent-ui-designer', mode: 'continuable',
      });
      const start = await evaluate(`(${scrollTopOf})`);
      for (let step = 0; step < 4; step += 1) await wheel({ x: 200, y: 360, deltaY: -320 });
      await waitUntil(`(${scrollTopOf}) < ${start - 100}`, 5000, 'right-sidebar wheel scroll');
      await waitForScroll();
      for (let step = 0; step < 18; step += 1) await wheel({ x: 200, y: 360, deltaY: 640 });
      await waitForScroll({ atBottom: true });
    },
  });
  assert.equal(result.metrics.session.scroll.selector, '.agy-session-scroll');
  assert.equal(result.metrics.session.scroll.atBottom, true, JSON.stringify(result.metrics.session.scroll));
  assert.equal(result.metrics.document.horizontalOverflow, false);
  assert.equal(result.metrics.previewError, '');
});

test('real Edge filter controls share height, center the count and stay right-aligned at four widths', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 90000,
}, async () => {
  const [mainHtml, sideHtml] = await Promise.all([
    browserHtml('normal', 15000, 'session'),
    browserHtml('normal', 15000, 'session', true, true),
  ]);
  for (const item of [
    { width: 380, height: 760, sidePanel: true },
    { width: 560, height: 720, sidePanel: false },
    { width: 700, height: 720, sidePanel: false },
    { width: 1100, height: 720, sidePanel: false },
  ]) {
    let geometry;
    const result = await capturePreview({
      html: item.sidePanel ? sideHtml : mainHtml,
      viewport: { width: item.width, height: item.height }, page: 'session', tab: 'messages', scroll: 'top', edgePath: findEdge(),
      probe: async ({ evaluate }) => { geometry = await evaluate(filterGeometrySource); },
    });
    const label = `${item.sidePanel ? 'side' : 'main'}-${item.width}`;
    assert.ok(Math.abs(geometry.countTextCy - geometry.select.cy) <= 1, `${label}: count text is centered on select`);
    assert.ok(Math.abs(geometry.select.height - geometry.search.height) <= 0.5, `${label}: select/search heights match`);
    assert.ok(Math.abs(geometry.icon.height - geometry.search.height) <= 0.5, `${label}: icon/search heights match`);
    assert.ok(Math.abs(geometry.contentRight - geometry.count.right) <= 1, `${label}: count touches the content-right edge`);
    assert.deepEqual(geometry.controlBoxSizing, ['border-box', 'border-box', 'border-box']);
    assert.equal(geometry.countPaddingBottom, '0px');
    assert.equal(geometry.barOverflow, false, `${label}: filter bar has no horizontal overflow`);
    assert.equal(result.metrics.document.horizontalOverflow, false, `${label}: document has no horizontal overflow`);
    if (item.width <= 700) {
      assert.ok(geometry.search.bottom <= geometry.select.y + 0.5, `${label}: search occupies its own first row`);
      const expectedSelectWidth = geometry.bar.width - geometry.icon.width - geometry.count.width - 16;
      assert.ok(Math.abs(geometry.select.width - expectedSelectWidth) <= 1, `${label}: select consumes the rest of the second row`);
    }
    assert.equal(result.metrics.previewError, '');
  }
});

test('real Edge member cards open child sessions by mouse and Enter without changing member actions', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 60000,
}, async () => {
  const result = await capturePreview({
    html: await browserHtml('normal', 15000, 'session', true, false, data => {
      addGraphVerifiers(data);
      data.board.members.find(member => member.name === 'ui-designer').started = false;
      data.board.members.find(member => member.name === 'quality-reviewer').state = 'killed';
    }),
    viewport: { width: 900, height: 800 }, page: 'session', tab: 'members', edgePath: findEdge(),
    probe: async ({ evaluate, waitUntil, input }) => {
      await evaluate(`window.__previewCard = name => [...document.querySelectorAll('.agy-member-card')].find(card => card.querySelector('.agy-member-name')?.getAttribute('title') === '@' + name)`);
      for (const name of ['coordinator', 'monitor']) {
        assert.deepEqual(await evaluate(`(() => { const card = window.__previewCard('${name}'); return { session: Boolean(card.querySelector('[data-member-session]')), button: Boolean(card.querySelector('.agy-post-avatar-button')) }; })()`), { session: false, button: false });
      }
      const worker = `.agy-member-card [data-member-session="ui-implementer"]`;
      assert.equal(await evaluate(`document.querySelectorAll('${worker}').length`), 1);
      await evaluate(`document.querySelector('${worker}').click()`);
      await waitUntil(`window.__previewSessionOpens.length === 1`);
      assert.deepEqual(await evaluate(`window.__previewSessionOpens[0]`), { parentSessionId: 'session-preview', childSessionId: 'agent-ui-implementer', mode: 'continuable' });
      await evaluate(`window.__previewSessionOpens.length = 0; document.querySelector('${worker}').focus()`);
      await input('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
      await input('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
      await waitUntil(`window.__previewSessionOpens.length === 1`);
      assert.deepEqual(await evaluate(`window.__previewSessionOpens[0]`), { parentSessionId: 'session-preview', childSessionId: 'agent-ui-implementer', mode: 'continuable' });
      await evaluate(`document.querySelector('.agy-member-card [data-member-session="ux-verifier"]').click()`);
      await waitUntil(`window.__previewSessionOpens.length === 2`);
      assert.deepEqual(await evaluate(`window.__previewSessionOpens[1]`), { parentSessionId: 'session-preview', childSessionId: 'agent-ux-verifier', mode: 'continuable' });
      for (const name of ['ui-designer', 'quality-reviewer']) {
        assert.deepEqual(await evaluate(`(() => { const button = window.__previewCard('${name}').querySelector('.agy-post-avatar-button'); return { disabled: button.getAttribute('aria-disabled'), session: button.getAttribute('data-member-session') }; })()`), { disabled: 'true', session: null });
        await evaluate(`window.__previewCard('${name}').querySelector('.agy-post-avatar-button').click()`);
      }
      assert.equal(await evaluate(`window.__previewSessionOpens.length`), 2, 'not-started and killed cards emit no open call');
      await evaluate(`window.__previewCard('ui-implementer').querySelector('.agy-member-expand').click()`);
      await waitUntil(`[...window.__previewCard('ui-implementer').querySelectorAll('button')].some(button => button.textContent === '查看通信')`);
      await evaluate(`[...window.__previewCard('ui-implementer').querySelectorAll('button')].find(button => button.textContent === '查看通信').click()`);
      await waitUntil(`document.querySelector('.agy-session').dataset.tab === 'messages'`);
      assert.equal(await evaluate(`document.querySelector('.agy-member-filter select').value`), 'ui-implementer');
      await evaluate(`document.querySelectorAll('.agy-session-toolbar [role="tab"]')[2].click()`);
      await waitUntil(`Boolean(window.__previewCard('ui-implementer')?.querySelector('.agy-member-expand'))`);
      await evaluate(`window.__previewCard('ui-implementer').querySelector('.agy-member-expand').click()`);
      await waitUntil(`[...window.__previewCard('ui-implementer').querySelectorAll('button')].some(button => button.textContent === '定向消息')`);
      await evaluate(`[...window.__previewCard('ui-implementer').querySelectorAll('button')].find(button => button.textContent === '定向消息').click()`);
      await waitUntil(`document.querySelector('.agy-session').dataset.tab === 'messages'`);
      assert.equal(await evaluate(`document.querySelector('.agy-target select').value`), 'agent-ui-implementer');
      assert.equal(await evaluate(`document.querySelector('.agy-composer .agy-segment[aria-pressed="true"]').textContent`), '定向消息');
      assert.equal(await evaluate(`window.__previewSessionOpens.length`), 2, 'existing member actions do not open child sessions');
    },
  });
  assert.equal(result.metrics.previewError, '');
  assert.equal(result.metrics.document.horizontalOverflow, false);
});

test('real Edge legacy grid uses the production coordinator root for worker and verifier mouse and Enter', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 60000,
}, async () => {
  const result = await capturePreview({
    html: await browserLegacyHtml(), viewport: { width: 900, height: 800 }, page: 'session', tab: 'overview', edgePath: findEdge(),
    probe: async ({ evaluate, waitUntil, input }) => {
      const board = await evaluate(`window.__previewLegacyBoard`);
      assert.equal(board.hasSessionId, false, 'production openBoard has no sessionId field');
      assert.equal(board.rootSessionId, 'root-session-id');
      assert.notEqual(board.id, board.rootSessionId, 'board UUID and root session ID are distinct');
      await evaluate(`document.querySelectorAll('.agy-compact .agy-tabs [role="tab"]')[1].click()`);
      await waitUntil(`document.querySelector('.agy-compact .agy-member-card [data-member-session="frontend"]')`);
      for (const [name, childSessionId] of [['frontend', 'worker-session-id'], ['verifier-frontend', 'verifier-session-id']]) {
        const selector = `.agy-member-card [data-member-session="${name}"]`;
        for (const method of ['mouse', 'Enter']) {
          await evaluate(`window.__previewSessionOpens.length = 0`);
          if (method === 'mouse') await evaluate(`document.querySelector('${selector}').click()`);
          else {
            await evaluate(`document.querySelector('${selector}').focus()`);
            await input('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
            await input('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
          }
          await waitUntil(`window.__previewSessionOpens.length === 1`);
          assert.deepEqual(await evaluate(`window.__previewSessionOpens`), [{ parentSessionId: 'root-session-id', childSessionId, mode: 'continuable' }], `${name} ${method} must use the root session, not the board UUID`);
        }
      }
      assert.equal(await evaluate(`Boolean(document.querySelector('.agy-member-card[data-role="coordinator"] [data-member-session]'))`), false);
      assert.equal(await evaluate(`Boolean(document.querySelector('.agy-member-card[data-role="monitor"] [data-member-session]'))`), false);
      await evaluate(`document.querySelector('.agy-delivery-chain[data-member="frontend"] .agy-delivery-link').click()`);
      await waitUntil(`document.activeElement?.dataset.postNo === '2'`);
      assert.equal(await evaluate(`document.querySelectorAll('.agy-post[data-highlight=true]').length`), 1);
      assert.equal(await evaluate(`document.querySelectorAll('.agy-post').length < 100`), true);
      assert.equal(await evaluate(`Boolean(document.querySelector('[data-post-no="200"]'))`), false);
      await evaluate(`document.querySelector('.agy-discussion-list .agy-show-more button').click()`);
      await waitUntil(`Boolean(document.querySelector('[data-post-no="100"]'))`);
    },
  });
  assert.equal(result.metrics.previewError, '');
  assert.equal(result.metrics.document.horizontalOverflow, false);
});

test('real Edge Latest and Send remain separately clickable in the right pane and main conversation', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST !== '1', timeout: 90000,
}, async () => {
  for (const width of [380, 420, 900, 1100]) {
    await capturePreview({
      html: await browserHtml('normal', 15000, 'session', true, width < 500),
      viewport: { width, height: 720 }, page: 'session', tab: 'messages', edgePath: findEdge(),
      probe: async ({ evaluate, waitUntil, input }) => {
        await evaluate(`(() => {
          const field = document.querySelector('.agy-composer textarea')
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, 'check delivery')
          field.dispatchEvent(new Event('input', { bubbles: true }))
        })()`)
        await waitUntil("document.querySelector('.agy-composer-send')?.disabled === false")
        await evaluate(scrollToTopOf(0))
        await waitUntil("Boolean(document.querySelector('.agy-latest-button'))")
        await evaluate("window.__previewAppendPost('a later post')")
        await waitUntil("Boolean(document.querySelector('.agy-unread-badge'))")
        const hits = await evaluate(`['.agy-composer-send', '.agy-latest-button'].map(selector => {
          const button = document.querySelector(selector)
          const box = button.getBoundingClientRect()
          const x = box.left + box.width / 2, y = box.top + box.height / 2
          return { x, y, top: box.top, bottom: box.bottom, reachable: button.contains(document.elementFromPoint(x, y)) }
        })`)
        assert.ok(hits.every(item => item.reachable), width + ': ' + JSON.stringify(hits))
        assert.ok(hits[1].bottom < hits[0].top, width + ': unread badge overlaps send')
        for (const type of ['mousePressed', 'mouseReleased']) {
          await input('Input.dispatchMouseEvent', { type, x: hits[0].x, y: hits[0].y, button: 'left', clickCount: 1 })
        }
        await waitUntil("window.__remoteEvents.filter(e => e.type === 'call' && e.name === 'post').length === 1")
      },
    })
  }
})

test('real Edge restores an old evidence post outside the latest page after filters change', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST !== '1', timeout: 35000,
}, async () => {
  const html = await browserHtml('normal', 15000, 'session', true, true, data => {
    for (let index = 0; index < 100; index++) {
      data.board.posts.push({ ...data.board.posts.at(-1), no: data.board.posts.length + 1, text: 'Extra update ' + index })
    }
  })
  await capturePreview({
    html, viewport: { width: 420, height: 750 }, page: 'session', tab: 'messages', edgePath: findEdge(),
    probe: async ({ evaluate, waitUntil }) => {
      await evaluate(`(() => {
        const select = document.querySelector('.agy-member-filter select')
        select.value = 'ui-implementer'
        select.dispatchEvent(new Event('change', { bubbles: true }))
      })()`)
      await waitUntil("document.querySelector('.agy-member-filter select').value === 'ui-implementer'")
      await evaluate("document.querySelector('.agy-session-toolbar .agy-tab').click()")
      await waitUntil("Boolean(document.querySelector('.agy-workline-card .agy-workline-expand'))")
      await evaluate("document.querySelector('[data-member=ui-designer].agy-workline-card .agy-workline-expand').click()")
      await waitUntil("Boolean(document.querySelector('[data-member=ui-designer] .agy-delivery-link'))")
      await evaluate("document.querySelector('[data-member=ui-designer] .agy-delivery-link').click()")
      await waitUntil("document.activeElement?.dataset.postNo === '2'")
      await waitUntil("Boolean(document.querySelector('.agy-latest-button'))")
      await evaluate("window.__previewAppendPost('new post while checking evidence')")
      assert.equal(await evaluate("document.activeElement?.dataset.postNo"), '2')
      await evaluate("document.querySelector('.agy-latest-button').click()")
      await waitUntil("!document.querySelector('.agy-latest-button') && document.querySelector('.agy-session-scroll').scrollTop > 0")
    },
  })
})

// 客户端证据，不是 Host 语义证据：这里的假 Remote 自己写 cursor/status，所以即使回退
// src/runtime.js 的恢复实现，本用例仍会绿。Host 侧由 test/remote.test.js 的收件游标断言覆盖。
test('real Edge client shows in-flight and accepted recovery states and submits only once', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 40000,
}, async () => {
  const result = await capturePreview({
    html: await browserHtml('slow-post', 15000, 'session', true, true, data => {
      const member = data.board.members.find(item => item.name === 'ui-designer');
      Object.assign(member, { state: 'paused', started: true, cursor: 2, briefNo: 2, report: 0, verdict: 'pending', fault: 'ACTIVATION_LIMIT_REACHED' });
    }), viewport: { width: 460, height: 760 }, page: 'session', tab: 'members', edgePath: findEdge(),
    probe: async ({ evaluate, waitUntil }) => {
      const card = `document.querySelector('[data-member-session="ui-designer"]').closest('.agy-member-card')`;
      await evaluate(`${card}.querySelector('.agy-member-expand').click()`);
      await waitUntil(`Boolean(${card}.querySelector('.agy-member-block [data-reason]')) || Boolean(${card}.querySelector('.agy-member-block'))`);
      assert.match(await evaluate(`${card}.querySelector('.agy-member-block').textContent`), /ACTIVATION_LIMIT_REACHED/);
      const button = `${card}.querySelector('.agy-member-block .agy-btn')`;
      await evaluate(`${button}.click(); ${button}.click()`);
      await waitUntil(`Boolean(${card}.querySelector('.agy-recovery-status[data-state="sending"]'))`);
      await waitUntil(`Boolean(${card}.querySelector('.agy-recovery-status[data-state="accepted"]'))`, 5000, 'recovery accepted');
      assert.match(await evaluate(`${card}.querySelector('.agy-recovery-status').textContent`), /成员已接纳至 #10/);
      assert.equal(await evaluate(`Boolean(${button})`), false, 'no further retry is offered once accepted');
      const calls = await evaluate(`window.__remoteEvents.filter(event => event.name === 'recoverMember' && event.type === 'call')`);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].payload.expected.cursor, 2);
      assert.equal(calls[0].payload.expected.through, 10);
      assert.equal(calls[0].payload.memberId, 'agent-ui-designer');
      assert.equal(await evaluate(`window.__remoteEvents.some(event => event.name === 'post')`), false);
      assert.equal(calls[0].payload.boardId, 'session-preview');
    },
  });
  assert.equal(result.metrics.session.memberCards, 9);
  assert.equal(result.metrics.previewError, '');
});

test('real Edge delivery details navigate to evidence and copy matches the exported record', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 40000,
}, async () => {
  const result = await capturePreview({
    html: await browserHtml('normal', 15000, 'session'), viewport: { width: 800, height: 800 },
    page: 'session', tab: 'overview', edgePath: findEdge(),
    probe: async ({ evaluate, waitUntil }) => {
      const timelineText = await evaluate(`document.querySelector('.agy-timeline-tree')?.textContent || ''`);
      assert.match(timelineText, /鲸群插件 UI 与配置可靠性验收/);
      assert.match(timelineText, /叶任务完成单元 9\/14（非官方进度）/);
      assert.match(timelineText, /处理发布阻断项/);
      assert.doesNotMatch(timelineText, /Timeline 不可用|还没有可显示的 Timeline 任务树/);
      assert.equal(await evaluate(`document.querySelectorAll('.agy-timeline-tree [data-task-id]').length`), 9);
      assert.equal(await evaluate(`document.querySelectorAll('.agy-handoff-item').length > 0`), true);
      await evaluate(`document.querySelector('[data-member="ui-designer"].agy-workline-card .agy-workline-expand').click()`);
      await waitUntil(`document.querySelectorAll('[data-member="ui-designer"].agy-delivery-chain .agy-delivery-evidence').length === 3`);
      await evaluate(`Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { window.__copiedSummary = value; } } })`);
      await evaluate(`window.__downloadBlob = null; window.__downloadName = ''; URL.createObjectURL = blob => { window.__downloadBlob = blob; return 'blob:preview-acceptance'; }; URL.revokeObjectURL = () => {}; HTMLAnchorElement.prototype.click = function () { window.__downloadName = this.download; };`);
      await evaluate(`[...document.querySelectorAll('[data-member="ui-designer"].agy-delivery-chain .agy-delivery-actions button')].find(button => button.textContent === '复制摘要').click()`);
      await waitUntil(`Boolean(window.__copiedSummary)`);
      await evaluate(`[...document.querySelectorAll('[data-member="ui-designer"].agy-delivery-chain .agy-delivery-actions button')].find(button => button.textContent === '导出验收单').click()`);
      await waitUntil(`Boolean(window.__downloadBlob) && Boolean(window.__downloadName)`);
      const copied = await evaluate(`window.__copiedSummary`);
      const downloaded = await evaluate(`window.__downloadBlob.text()`, true);
      assert.equal(downloaded, copied, 'copy and exported Markdown are byte-for-byte identical');
      assert.match(copied, /Brief: #2/);
      assert.match(await evaluate(`window.__downloadName`), /acceptance\.md$/);
      await evaluate(`[...document.querySelectorAll('[data-member="ui-designer"].agy-delivery-chain .agy-delivery-link')][0].click()`);
      await waitUntil(`document.querySelector('[data-post-no="2"]')?.dataset.highlight === 'true'`);
      assert.equal(await evaluate(`document.querySelector('[data-post-no="2"]') === document.activeElement`), true);
    },
  });
  assert.equal(result.metrics.previewError, '');
  assert.equal(result.metrics.document.horizontalOverflow, false);
});

test('real Edge reverse mention badges never collide on a minimal board, fullscreen included', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 90000,
}, async () => {
  // 最小反向板：coordinator + alpha/beta，只有 #4 alpha→beta 与 #5 beta→alpha 两条消息边。
  // reviewer-2 与 verifier 都在这个形状上测到过 34x6px 的徽标重叠。
  const stamp = hour => `2026-12-08T00:00:${String(hour).padStart(2, '0')}Z`
  const board = {
    id: 'reverse-board', title: 'Reverse board', objective: 'Two workers talk both ways', phase: 'active',
    // 必须严格是 #25 的三人群（coordinator + alpha + beta）：多加一个 verifier 节点会改变
    // 全屏网格，未修复版本在那张板上恰好不重叠，用例就守不住缺陷（@verifier 实测确认）。
    members: [
      { id: 'c1', name: 'coordinator', role: 'coordinator', state: 'working', brief: 'Lead', started: true, cursor: 1, report: 0, verdict: 'pending' },
      { id: 'a1', name: 'alpha', role: 'worker', state: 'waiting', brief: 'Alpha task', started: true, cursor: 0, report: 0, verdict: 'pending', reviewer: '' },
      { id: 'b1', name: 'beta', role: 'worker', state: 'waiting', brief: 'Beta task', started: true, cursor: 0, report: 0, verdict: 'pending', reviewer: '' },
    ],
    posts: [
      { no: 1, at: stamp(1), from: 'user', to: ['coordinator'], kind: 'goal', text: 'Goal' },
      { no: 2, at: stamp(2), from: 'coordinator', to: ['alpha'], kind: 'brief', text: 'Alpha brief' },
      { no: 3, at: stamp(3), from: 'coordinator', to: ['beta'], kind: 'brief', text: 'Beta brief' },
      { no: 4, at: stamp(4), from: 'alpha', to: ['beta'], kind: 'post', text: 'Alpha to beta' },
      { no: 5, at: stamp(5), from: 'beta', to: ['alpha'], kind: 'post', text: 'Beta to alpha' },
    ],
  }
  const probe = `(() => {
    const rect = element => { const box = element.getBoundingClientRect(); return { left: box.left, right: box.right, top: box.top, bottom: box.bottom }; };
    const badges = [...document.querySelectorAll('.agy-graph-post-badge')].map(badge => ({ no: badge.dataset.postNo, text: badge.querySelector('.agy-graph-post-badge-number').textContent, box: rect(badge.querySelector('rect')) }));
    const overlaps = [];
    for (let first = 0; first < badges.length; first += 1) for (let second = first + 1; second < badges.length; second += 1) {
      const a = badges[first].box, b = badges[second].box;
      if (a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5) overlaps.push([badges[first].text, badges[second].text]);
    }
    return { nos: badges.map(badge => Number(badge.no)), texts: badges.map(badge => badge.text), overlaps,
      horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 };
  })()`
  const assertClean = (state, label) => {
    assert.deepEqual(state.nos.slice().sort((a, b) => a - b), [2, 3, 4, 5], `${label}: every directed pair keeps its own absolute post number`);
    assert.deepEqual(state.overlaps, [], `${label}: reverse badges overlap: ${JSON.stringify(state.overlaps)}`);
    assert.equal(state.horizontalOverflow, false, `${label}: no document overflow`);
  }
  await capturePreview({
    html: await browserHtml('normal', 15000, 'session', true, false, data => { data.board = board }),
    viewport: { width: 1100, height: 850 }, page: 'session', tab: 'graph', edgePath: findEdge(),
    probe: async ({ evaluate, waitUntil }) => {
      await waitUntil(`document.querySelectorAll('.agy-graph-modes button').length === 2`);
      await evaluate(`[...document.querySelectorAll('.agy-graph-modes button')].find(button => button.textContent === '提及图').click()`);
      await waitUntil(`[...document.querySelectorAll('.agy-graph-modes button')].at(-1).getAttribute('aria-pressed') === 'true'`);
      await waitUntil(`document.querySelectorAll('.agy-graph-post-badge').length === 4`);
      assertClean(await evaluate(probe), 'mentions-1100')
      await evaluate(`document.querySelector('[aria-label="全屏"]').click()`);
      await waitUntil(`document.querySelector('.agy-graph-card.is-fullscreen') || document.fullscreenElement`);
      await waitUntil(`document.querySelectorAll('.agy-graph-post-badge').length === 4`);
      assertClean(await evaluate(probe), 'mentions-1100-fullscreen')
      await evaluate(`document.querySelector('[aria-label="退出全屏"]').click()`);
      await waitUntil(`!document.querySelector('.agy-graph-card.is-fullscreen') && !document.fullscreenElement`);
    },
  })
})

test('real Edge replay controls, live cursor, mentions, zoom and fullscreen work', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 35000,
}, async () => {
  const result = await capturePreview({
    html: await browserHtml('normal', 15000, 'session'), viewport: { width: 800, height: 800 },
    page: 'session', tab: 'graph', edgePath: findEdge(),
    probe: async ({ evaluate, waitUntil }) => {
      assert.match(await evaluate(`document.querySelector('.agy-replay-status').textContent`), /^15 of 15/);
      await evaluate(`document.querySelector('[aria-label="上一条"]').click()`);
      await waitUntil(`document.querySelector('.agy-replay-status').textContent.startsWith('14 of 15')`);
      await evaluate(`window.__previewAppendPost()`);
      await waitUntil(`document.querySelector('.agy-replay-status').textContent.startsWith('14 of 16')`);
      assert.equal(await evaluate(`document.querySelector('.agy-replay-player>.agy-live-note').textContent`), '已结束');
      await evaluate(`document.querySelector('[aria-label="末条"]').click()`);
      await waitUntil(`document.querySelector('.agy-replay-status').textContent.startsWith('16 of 16')`);
      await evaluate(`[...document.querySelectorAll('.agy-graph-modes button')].find(button => button.textContent === '提及图').click()`);
      await waitUntil(`[...document.querySelectorAll('.agy-graph-modes button')].at(-1).getAttribute('aria-pressed') === 'true'`);
      assert.equal(await evaluate(`document.querySelectorAll('.agy-graph-edge').length > 0`), true);
      await evaluate(`document.querySelector('[aria-label="放大"]').click()`);
      await waitUntil(`document.querySelector('.agy-honeycomb').style.width === '110%'`);
      await evaluate(`document.querySelector('[aria-label="全屏"]').click()`);
      await waitUntil(`(document.fullscreenElement || document.querySelector('.agy-graph-card.is-fullscreen')) && document.querySelector('[aria-label="退出全屏"]')?.getClientRects().length > 0`);
      await evaluate(`document.querySelector('[aria-label="退出全屏"]').click()`);
      await waitUntil(`!document.fullscreenElement && !document.querySelector('.agy-graph-card.is-fullscreen') && document.querySelector('[aria-label="全屏"]')?.getClientRects().length > 0`);
      await evaluate(`document.querySelector('[aria-label="首条"]').click()`);
      await waitUntil(`document.querySelector('.agy-replay-status').textContent.startsWith('0 of 16')`);
      await evaluate(`document.querySelector('.agy-replay-play').click()`);
      await waitUntil(`Number(document.querySelector('.agy-replay-status').textContent.split(' ')[0]) >= 1`);
      await evaluate(`document.querySelector('.agy-replay-play').click()`);
      await evaluate(`(() => { const input = document.querySelector('.agy-replay-range'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(input, '5'); input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await waitUntil(`document.querySelector('.agy-replay-status').textContent.startsWith('5 of 16')`);
    },
  });
  assert.equal(result.metrics.session.replayControls.length, 5);
  assert.deepEqual(result.metrics.session.graphModes.map(item => item.disabled), [false, false]);
  assert.equal(result.metrics.session.graphModes[1].pressed, 'true');
  assert.match(result.metrics.session.replayStatus, /^5 of 16/);
  assert.equal(result.metrics.document.horizontalOverflow, false);
});
test('real Edge absolute post badges follow replay, avoid nodes and open the focused source post', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 90000,
}, async () => {
  const geometrySource = `(() => {
    const rect = element => { const box = element.getBoundingClientRect(); return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height }; };
    const badges = [...document.querySelectorAll('.agy-graph-post-badge')].map(badge => ({ badge, box: rect(badge.querySelector('rect')), text: badge.querySelector('.agy-graph-post-badge-number').textContent }));
    const nodes = [...document.querySelectorAll('.agy-graph-node')].flatMap(node => {
      const circle = node.querySelector('.agy-hex-shape');
      const label = node.querySelector('.agy-hex-label');
      return [{ id: node.dataset.nodeId + ':circle', box: rect(circle) }, ...(label ? [{ id: node.dataset.nodeId + ':label', box: rect(label) }] : [])];
    });
    const collisions = [];
    for (const item of badges) for (const node of nodes) {
      if (item.box.left < node.box.right - 0.5 && item.box.right > node.box.left + 0.5
        && item.box.top < node.box.bottom - 0.5 && item.box.bottom > node.box.top + 0.5) collisions.push([item.text, node.id]);
    }
    // 徽标彼此也不能重叠：旧套件只查「徽标 vs 节点」，反向边在全屏下会叠成 34x6px。
    const badgeCollisions = [];
    for (let first = 0; first < badges.length; first += 1) for (let second = first + 1; second < badges.length; second += 1) {
      const a = badges[first].box, b = badges[second].box;
      if (a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5) badgeCollisions.push([badges[first].text, badges[second].text]);
    }
    // 徽标被隐藏时，连线本身仍必须带着帖序信息（title 里出现 #N）。
    const hiddenWithoutPostInfo = [...document.querySelectorAll('.agy-graph-edge')]
      .filter(path => path.dataset.postNos && !(path.querySelector('title')?.textContent || '').includes('#'))
      .map(path => path.dataset.edgeFrom + '->' + path.dataset.edgeTo);
    const svgBox = rect(document.querySelector('.agy-honeycomb'));
    const clippedItems = badges.filter(item => item.box.left < svgBox.left - 1 || item.box.right > svgBox.right + 1
      || item.box.top < svgBox.top - 1 || item.box.bottom > svgBox.bottom + 1);
    const clipped = clippedItems.map(item => item.text);
    const clippedDetails = clippedItems.map(item => ({ text: item.text, box: item.box, svgBox }));
    return {
      nos: badges.map(item => Number(item.badge.dataset.postNo)),
      texts: badges.map(item => item.text),
      keyboard: badges.every(item => item.badge.getAttribute('role') === 'button' && item.badge.tabIndex === 0),
      graphRole: document.querySelector('.agy-honeycomb')?.getAttribute('role'),
      collisions, badgeCollisions, hiddenWithoutPostInfo, clipped, clippedDetails,
      horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    };
  })()`;
  const assertGeometry = (geometry, label) => {
    assert.equal(geometry.texts.every(text => /^#\d+$/.test(text)), true, `${label}: every badge is an absolute #post`);
    assert.equal(geometry.keyboard, true, `${label}: every badge is an independent keyboard button`);
    assert.equal(geometry.graphRole, 'group', `${label}: interactive SVG children stay exposed to assistive technology`);
    assert.deepEqual(geometry.collisions, [], `${label}: badges avoid every node circle and label box`);
    assert.deepEqual(geometry.badgeCollisions, [], `${label}: badges avoid each other`);
    assert.deepEqual(geometry.hiddenWithoutPostInfo, [], `${label}: hidden badges keep their post order in the edge tooltip`);
    assert.deepEqual(geometry.clipped, [], `${label}: badges stay inside the SVG: ${JSON.stringify(geometry.clippedDetails)}`);
    assert.equal(geometry.horizontalOverflow, false, `${label}: no document overflow`);
  };
  for (const item of [{ width: 380, sidePanel: true }, { width: 1100, sidePanel: false }]) {
    const result = await capturePreview({
      html: await browserHtml('normal', 15000, 'session', true, item.sidePanel), viewport: { width: item.width, height: 850 },
      page: 'session', tab: 'graph', edgePath: findEdge(),
      probe: async ({ evaluate, waitUntil }) => {
        const label = `${item.width}${item.sidePanel ? '-sidebar' : '-main'}`;
        await waitUntil(`document.querySelectorAll('.agy-graph-post-badge').length === 5`);
        const initial = await evaluate(geometrySource);
        assert.deepEqual(initial.nos.slice().sort((a, b) => a - b), [2, 3, 4, 5, 15], `${label}: collaboration facts are brief and monitor posts`);
        assertGeometry(initial, `${label}-collaboration`);
        const zoomTo = async target => {
          for (let guard = 0; guard < 20; guard += 1) {
            const current = await evaluate(`Number(document.querySelector('.agy-honeycomb').style.width.replace('%', '')) / 100`);
            if (Math.abs(current - target) < 0.01) return;
            const next = Math.round((current + (current > target ? -0.1 : 0.1)) * 10) / 10;
            const action = current > target ? '缩小' : '放大';
            await evaluate(`document.querySelector('[aria-label="${action}"]').click()`);
            await waitUntil(`document.querySelector('.agy-honeycomb').style.width === '${Math.round(next * 100)}%'`);
          }
          throw new Error(`${label}: zoom did not reach ${target}`);
        };
        await zoomTo(0.7); assertGeometry(await evaluate(geometrySource), `${label}-zoom-0.7`);
        await zoomTo(1.8); assertGeometry(await evaluate(geometrySource), `${label}-zoom-1.8`);
        await zoomTo(1);
        if (!item.sidePanel) {
          await evaluate(`document.querySelector('[aria-label="全屏"]').click()`);
          await waitUntil(`document.querySelector('[aria-label="退出全屏"]')?.getClientRects().length > 0`);
          await evaluate(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 120))))`, true);
          assertGeometry(await evaluate(geometrySource), `${label}-fullscreen`);
          await evaluate(`document.querySelector('[aria-label="退出全屏"]').click()`);
          await waitUntil(`!document.fullscreenElement && !document.querySelector('.agy-graph-card.is-fullscreen')`);
        }
        await evaluate(`window.__badgeNodeClicks = 0; document.querySelectorAll('.agy-graph-node').forEach(node => node.addEventListener('click', () => { window.__badgeNodeClicks += 1; }));`);
        if (item.sidePanel) await evaluate(`(() => { const badge = document.querySelector('.agy-graph-post-badge[data-post-no="2"]'); badge.focus(); badge.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })); })()`);
        else await evaluate(`document.querySelector('.agy-graph-post-badge[data-post-no="2"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))`);
        await waitUntil(`document.querySelector('.agy-post[data-post-no="2"]')?.dataset.highlight === 'true'`);
        assert.equal(await evaluate(`document.querySelector('.agy-post[data-post-no="2"]') === document.activeElement`), true, `${label}: click/Space focuses the original post`);
        assert.equal(await evaluate(`window.__badgeNodeClicks`), 0, `${label}: badge activation never selects a member node`);
        assert.equal(await evaluate(`document.querySelector('.agy-member-filter select').value`), '', `${label}: opening a post does not add a member filter`);
        await evaluate(`[...document.querySelectorAll('.agy-session-toolbar .agy-tab')].find(button => button.textContent.includes('关系图')).click()`);
        await waitUntil(`document.querySelectorAll('.agy-graph-modes button').length === 2`);
        await evaluate(`[...document.querySelectorAll('.agy-graph-modes button')].find(button => button.textContent === '提及图').click()`);
        await waitUntil(`document.querySelectorAll('.agy-graph-post-badge').length === 9`);
        const mentions = await evaluate(geometrySource);
        assert.deepEqual(mentions.nos.slice().sort((a, b) => a - b), [2, 3, 4, 5, 7, 8, 9, 13, 15], `${label}: one first-post badge per directed member pair`);
        assertGeometry(mentions, `${label}-mentions`);
        const fullTitle = await evaluate(`document.querySelector('.agy-graph-post-badge[data-post-no="2"][data-edge-to="ui-designer"] title').textContent`);
        assert.match(fullTitle, /#2 → #10/); assert.match(fullTitle, /2 次/);
        await evaluate(`(() => { const input = document.querySelector('.agy-replay-range'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(input, '5'); input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); })()`);
        await waitUntil(`document.querySelector('.agy-replay-status').textContent.startsWith('5 of 15')`);
        const replay = await evaluate(geometrySource);
        assert.deepEqual(replay.nos.slice().sort((a, b) => a - b), [2, 3, 4, 5], `${label}: replay retains absolute post numbers and drops future edges`);
        await evaluate(`window.__badgeNodeClicks = 0; document.querySelectorAll('.agy-graph-node').forEach(node => node.addEventListener('click', () => { window.__badgeNodeClicks += 1; }));`);
        await evaluate(`(() => { const badge = document.querySelector('.agy-graph-post-badge[data-post-no="2"]'); badge.focus(); badge.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); })()`);
        await waitUntil(`document.querySelector('.agy-post[data-post-no="2"]')?.dataset.highlight === 'true'`);
        assert.equal(await evaluate(`document.querySelector('.agy-post[data-post-no="2"]') === document.activeElement`), true, `${label}: Enter focuses the original post`);
        assert.equal(await evaluate(`window.__badgeNodeClicks`), 0, `${label}: Enter does not bubble into node selection`);
      },
    });
    assert.equal(result.metrics.previewError, '');
    assert.equal(result.metrics.document.horizontalOverflow, false);
  }
});

test('real Edge verifier nodes fit four viewports, mention routes, review edges and fullscreen geometry', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 120000,
}, async () => {
  const htmlFor = sidePanel => browserHtml('normal', 15000, 'session', true, sidePanel, addGraphVerifiers);
  const [mainHtml, sideHtml] = await Promise.all([htmlFor(false), htmlFor(true)]);
  const assertGeometry = (geometry, label) => {
    const ids = geometry.nodes.map(node => node.id);
    assert.ok(ids.includes('ux-verifier') && ids.includes('docs-verifier'), `${label}: every live verifier has a node`);
    assert.equal(ids.includes('old-verifier'), false, `${label}: killed verifier is absent`);
    assert.equal(geometry.nodes.find(node => node.id === 'ux-verifier')?.kind, 'verifier');
    assert.equal(geometry.nodes.find(node => node.id === 'docs-verifier')?.state, 'waiting');
    for (const node of geometry.nodes) assert.ok(node.bottom <= geometry.height + 0.01, `${label}: ${node.id} label fits the SVG canvas`);
    for (let a = 0; a < geometry.nodes.length; a += 1) for (let b = a + 1; b < geometry.nodes.length; b += 1) {
      const first = geometry.nodes[a], second = geometry.nodes[b];
      const distance = Math.hypot(first.x - second.x, first.y - second.y);
      assert.ok(distance >= first.r + second.r - 0.01, `${label}: ${first.id} intersects ${second.id}: ${distance} < ${first.r + second.r}`);
    }
    for (const [from, to] of [['coordinator', 'ux-verifier'], ['coordinator', 'docs-verifier'], ['ui-designer', 'ux-verifier'], ['ui-implementer', 'docs-verifier']]) {
      const matches = geometry.edges.filter(edge => edge.from === from && edge.to === to && edge.kind === 'review');
      assert.equal(matches.length, 1, `${label}: one review edge ${from} -> ${to}`);
      assert.equal(matches[0].dashed, true, `${label}: review edge uses the dashed style`);
    }
    assert.equal(geometry.horizontalOverflow, false, `${label}: no document overflow`);
  };
  for (const item of [
    { width: 380, height: 760, sidePanel: true },
    { width: 560, height: 720, sidePanel: false },
    { width: 700, height: 720, sidePanel: false },
    { width: 1100, height: 720, sidePanel: false },
  ]) {
    const result = await capturePreview({
      html: item.sidePanel ? sideHtml : mainHtml,
      viewport: { width: item.width, height: item.height }, page: 'session', tab: 'graph', edgePath: findEdge(),
      probe: async ({ evaluate, waitUntil }) => {
        await evaluate(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`, true);
        assertGeometry(await evaluate(graphGeometrySource), `${item.sidePanel ? 'side' : 'main'}-${item.width}`);
        if (item.width !== 1100) return;
        const legend = await evaluate(`(() => {
          const review = document.querySelector('.agy-graph-legend .review');
          const waiting = document.querySelector('.agy-graph-legend .waiting');
          const reviewEdge = document.querySelector('.agy-hex-edge.kind-review');
          return {
            reviewText: review?.textContent,
            reviewColor: getComputedStyle(review).color,
            reviewEdgeColor: getComputedStyle(reviewEdge).stroke,
            waitingText: waiting?.textContent,
            waitingColor: getComputedStyle(waiting).color,
          };
        })()`);
        assert.equal(legend.reviewText, '---→ 验收关系');
        assert.equal(legend.reviewColor, legend.reviewEdgeColor, 'review legend and review edge use the same computed business color');
        assert.equal(legend.waitingText, '---→ 等待对象');
        assert.notEqual(legend.waitingColor, legend.reviewColor, 'waiting remains gray rather than borrowing the review blue');
        await evaluate(`[...document.querySelectorAll('.agy-graph-modes button')].find(button => button.textContent === '提及图').click()`);
        await waitUntil(`[...document.querySelectorAll('.agy-graph-modes button')].at(-1).getAttribute('aria-pressed') === 'true'`);
        const mentions = await evaluate(graphGeometrySource);
        assert.ok(mentions.edges.some(edge => edge.from === 'ux-verifier' && edge.to === 'ui-designer'), 'mention source maps to the verifier node');
        assert.ok(mentions.edges.some(edge => edge.from === 'coordinator' && edge.to === 'ux-verifier'), 'mention target maps to the verifier node');
        assert.ok(mentions.edges.some(edge => edge.from === 'docs-verifier' && edge.to === 'coordinator'), 'second verifier can send mentions');
        await evaluate(`[...document.querySelectorAll('.agy-graph-modes button')].find(button => button.textContent === '协作图').click()`);
        await waitUntil(`[...document.querySelectorAll('.agy-graph-modes button')][0].getAttribute('aria-pressed') === 'true'`);
        await evaluate(`document.querySelector('[aria-label="全屏"]').click()`);
        await waitUntil(`document.querySelector('[aria-label="退出全屏"]')?.getClientRects().length > 0`);
        await evaluate(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 120))))`, true);
        assertGeometry(await evaluate(graphGeometrySource), 'fullscreen-box');
        await evaluate(`document.querySelector('[aria-label="退出全屏"]').click()`);
        await waitUntil(`!document.fullscreenElement && !document.querySelector('.agy-graph-card.is-fullscreen')`);
      },
    });
    assert.equal(result.metrics.previewError, '');
    assert.equal(result.metrics.document.horizontalOverflow, false);
  }
});

test('real Edge compact graph has finite replay time and non-overlapping nodes', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 30000,
}, async () => {
  const result = await capturePreview({
    html: await browserHtml('normal', 15000, 'session'), viewport: { width: 375, height: 800 },
    page: 'session', tab: 'graph', edgePath: findEdge(),
  });
  assert.equal(result.metrics.document.horizontalOverflow, false);
  assert.equal(result.metrics.session.graphNodes, 7);
  assert.ok(result.metrics.session.avatars >= 6);
  assert.doesNotMatch(result.metrics.session.replayStatus, /NaN/);
  assert.equal(result.metrics.session.graphControls.length, 3);
  assert.equal(result.metrics.session.graphControls.filter(control => !control.disabled).length, 3);
  const rects = result.metrics.session.graphNodeRects;
  for (let a = 0; a < rects.length; a += 1) for (let b = a + 1; b < rects.length; b += 1) {
    const first = rects[a]; const second = rects[b];
    const separated = first.x + first.width <= second.x || second.x + second.width <= first.x
      || first.y + first.height <= second.y || second.y + second.height <= first.y;
    assert.ok(separated, `graph node ${a} overlaps ${b}: ${JSON.stringify({ first, second })}`);
  }
});

// 真实滚轮（真机 DSH 链路：.root → .body → .scrollBody{overflow-y:auto} → .viewArea → 面板）：
// 用 CDP Input.dispatchMouseEvent(mouseWheel) 发事件，断言滚轮真的滚动了宿主、页签钉住、
// 并且「宿主高频重投影」不会把用户滚出去的位置抢回底部。
test('real Edge mouse wheel scrolls the board, keeps tabs pinned and never snaps back', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 40000,
}, async () => {
  let parkedAfterWheel = null;
  const result = await capturePreview({
    html: await browserHtml('normal', 15000, 'session'), viewport: { width: 800, height: 800 },
    page: 'session', tab: 'messages', edgePath: findEdge(),
    probe: async ({ evaluate, waitUntil, waitForScroll, wheel }) => {
      // 0.4.1 的回归点：面板内部的 .agy-session-scroll 不可滚，却带着 overscroll-behavior:contain，
      // Chromium 会把滚轮整个吞掉。这里先确认它就是不可滚的普通盒子。
      assert.equal(await evaluate(`(() => { const element = document.querySelector('.agy-session-scroll'); return element.scrollHeight <= element.clientHeight + 1; })()`), true);
      assert.equal(await evaluate(`getComputedStyle(document.querySelector('.agy-session-scroll')).overscrollBehaviorY`), 'auto');
      const anchor = await evaluate(`(() => {
        const element = ${scroller};
        const box = document.querySelector('.agy-session-scroll').getBoundingClientRect();
        // 只取「面板在视口里可见的那一段」，避开宿主页头与底部 composer 座位，
        // 否则面板已经滚到底时 box.top 是负的，wheel 会落在视口外面。
        const visibleTop = Math.max(box.top, 120);
        const visibleBottom = Math.min(box.bottom, innerHeight - 150);
        return {
          x: Math.round(box.left + Math.min(box.width, innerWidth) / 2),
          y: Math.round((visibleTop + visibleBottom) / 2),
          start: element === document.scrollingElement ? Math.round(document.scrollingElement.scrollTop) : Math.round(element.scrollTop),
          selector: element === document.scrollingElement ? 'document' : '.' + String(element.className).split(/\\s+/)[0],
          pinnedAt: Math.round(document.querySelector('.agy-session-header').getBoundingClientRect().top),
        };
      })()`);
      assert.equal(anchor.selector, '.scrollBody', 'the real DSH scrollport must be the element that scrolls');
      assert.ok(anchor.start > 200, `expected the board to start scrolled to the latest post, got ${anchor.start}`);
      for (let step = 0; step < 4; step += 1) await wheel({ x: anchor.x, y: anchor.y, deltaY: -320 });
      await waitUntil(`(${scrollTopOf}) < ${anchor.start - 120}`, 5000, 'wheel scroll up');
      assert.equal(await evaluate(`Math.round(document.querySelector('.agy-session-header').getBoundingClientRect().top)`), anchor.pinnedAt, 'tab strip must stay pinned while the wheel scrolls the board');
      await waitUntil(`Boolean(document.querySelector('.agy-latest-button'))`, 3000, 'latest button after wheel up');
      // 滚轮滚动是带惯性的动画：共用等待按真实滚动器连续采样，稳定后再记录位置。
      parkedAfterWheel = (await waitForScroll()).top;
      assert.ok(parkedAfterWheel < anchor.start - 120, `the wheel must really move the board: ${anchor.start} -> ${parkedAfterWheel}`);
      // 宿主投影高频重发（真机上每次 live 游标/成员状态轮询都会重发 board）+ 新消息到达，
      // 用户已经往上滚了，就绝不能被自动滚底抢回去。
      await evaluate(`window.__previewChurnStart(16)`);
      await evaluate(`window.__previewAppendPost()`);
      await waitUntil(`document.querySelector('.agy-unread-badge')?.textContent === '1'`, 5000, 'unread badge after a new post');
      await waitForScroll();
      await evaluate(`window.__previewChurnStop()`);
      const afterWheel = await evaluate(`(${scrollTopOf})`);
      assert.ok(Math.abs(afterWheel - parkedAfterWheel) <= 8, `a new post must not move a wheel-scrolled board (${parkedAfterWheel} -> ${afterWheel})`);
      assert.equal(await evaluate(`Math.round(document.querySelector('.agy-session-header').getBoundingClientRect().top)`), anchor.pinnedAt);
      for (let step = 0; step < 18; step += 1) await wheel({ x: anchor.x, y: anchor.y, deltaY: 640 });
      await waitForScroll({ atBottom: true });
      await waitUntil(`!document.querySelector('.agy-latest-button')`, 3000, 'latest button cleared at the bottom');
    },
  });
  assert.equal(result.metrics.session.posts, 16);
  assert.equal(result.metrics.session.scroll.atBottom, true, JSON.stringify(result.metrics.session.scroll));
  assert.equal(result.metrics.session.latestButton, false);
  assert.ok(parkedAfterWheel !== null);
});

// 非受限文档：宿主没有把视图放进固定高度容器（height:auto / overflow:visible），
// 滚轮驱动 window，页签相对视口吸顶，新消息到底/上滚不抢。
test('real Edge unconstrained document scrolling drives the wheel, keeps tabs pinned at the viewport top', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 40000,
}, async () => {
  let parkedAbove = null;
  let start = 0;
  const result = await capturePreview({
    html: await browserHtml('normal', 15000, 'session', false), viewport: { width: 375, height: 800 },
    page: 'session', tab: 'messages', edgePath: findEdge(),
    probe: async ({ evaluate, waitUntil, waitForScroll, wheel }) => {
      // ① 非受限文档里没有任何 overflow 祖先：面板 height:auto、overflow visible，滚动器就是文档。
      assert.equal(await evaluate(`(${scroller}) === document.scrollingElement`), true);
      // 面板高度跟着内容走（height:auto 的已用值 = 内容高），且自己不形成裁剪盒。
      assert.equal(await evaluate(`(() => { const element = document.querySelector('.agy-session'); return Math.abs(element.scrollHeight - element.clientHeight) <= 1; })()`), true);
      assert.equal(await evaluate(`getComputedStyle(document.querySelector('.agy-session')).overflowY`), 'visible');
      assert.equal(await evaluate(`document.documentElement.scrollHeight > innerHeight + 1`), true);
      // ② 发 wheel，document.scrollingElement.scrollTop 必须真的变大（0.4.1 在这里是 0）。
      start = await evaluate(`Math.round(document.scrollingElement.scrollTop)`);
      for (let step = 0; step < 4; step += 1) await wheel({ x: 180, y: 500, deltaY: -320 });
      await waitUntil(`document.scrollingElement.scrollTop < ${start - 80}`, 5000, 'wheel scroll up in the document');
      // ③ 页签在滚动后的 top 仍贴着视口顶部附近（sticky 生效）。
      const pinned = await evaluate(`Math.round(document.querySelector('.agy-session-header').getBoundingClientRect().top)`);
      assert.ok(pinned >= -1 && pinned <= 1, `sticky tab strip must sit at the viewport top after scrolling, got ${pinned}`);
      parkedAbove = (await waitForScroll()).top;
      assert.ok(parkedAbove < start - 80, `wheel did not move the document: ${start} -> ${parkedAbove}`);
      // ④ 新消息到达时用户已经上滚：不能抢回底部，只加未读数。
      await evaluate(`window.__previewAppendPost()`);
      await waitUntil(`document.querySelector('.agy-unread-badge')?.textContent === '1'`, 5000, 'unread badge in the document flow');
      await waitForScroll();
      const afterAppend = await evaluate(`Math.round(document.scrollingElement.scrollTop)`);
      assert.ok(Math.abs(afterAppend - parkedAbove) <= 8, `a new post must not move a document-scrolled board (${parkedAbove} -> ${afterAppend})`);
      // 点「最新 ↓」回到最底。
      await evaluate(`document.querySelector('.agy-latest-button').click()`);
      await waitForScroll({ atBottom: true });
      await waitUntil(`!document.querySelector('.agy-latest-button')`, 3000, 'latest button cleared');
    },
  });
  assert.equal(result.metrics.session.posts, 16);
  assert.equal(result.metrics.session.scroll.selector, 'document');
  assert.equal(result.metrics.session.scroll.atBottom, true, JSON.stringify(result.metrics.session.scroll));
  assert.ok(parkedAbove !== null);
});

// 全屏关系图必须撑满视口：容器、画布与圆形节点网格都按视口重新计算，退出后恢复卡片尺寸。
test('real Edge fullscreen graph fills the viewport and restores the card', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 40000,
}, async () => {
  let fill = null;
  let overlay = null;
  let card = null;
  const result = await capturePreview({
    html: await browserHtml('normal', 15000, 'session'), viewport: { width: 1200, height: 800 },
    page: 'session', tab: 'graph', edgePath: findEdge(),
    probe: async ({ evaluate, waitUntil, input }) => {
      card = await evaluate(`(() => { const box = document.querySelector('.agy-graph-card').getBoundingClientRect(); return { width: Math.round(box.width), height: Math.round(box.height) }; })()`);
      await evaluate(`document.querySelector('[aria-label="全屏"]').click()`);
      await waitUntil(`document.querySelector('[aria-label="退出全屏"]')?.getClientRects().length > 0`, 5000, 'fullscreen graph');
      await evaluate(`new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 120))))`, true);
      fill = await evaluate(`(() => {
        const box = (element) => { const value = element.getBoundingClientRect(); return { x: Math.round(value.x), y: Math.round(value.y), width: Math.round(value.width), height: Math.round(value.height) }; };
        const card = document.querySelector('.agy-graph-card.is-fullscreen') || document.fullscreenElement;
        const canvas = document.querySelector('.agy-graph-canvas');
        const svg = document.querySelector('.agy-honeycomb');
        const nodes = [...document.querySelectorAll('.agy-hex-shape')].map(box);
        const union = nodes.reduce((total, node) => ({
          left: Math.min(total.left, node.x), top: Math.min(total.top, node.y),
          right: Math.max(total.right, node.x + node.width), bottom: Math.max(total.bottom, node.y + node.height),
        }), { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });
        // 标签是否被 SVG 视口裁掉：底行节点的 label.bottom 不能超过画布底边。
        const labels = [...document.querySelectorAll('.agy-hex-node')].map((element) => {
          const label = element.querySelector('.agy-hex-label');
          if (!label) return null;
          const rect = label.getBoundingClientRect();
          const children = [...label.children].map((child) => ({ scroll: child.scrollHeight, client: child.clientHeight, className: child.className }));
          return { bottom: Math.round(rect.bottom), scroll: label.scrollHeight, client: label.clientHeight, children };
        }).filter(Boolean);
        return { card: box(card), canvas: box(canvas), svg: box(svg), union, nodes, labels, viewport: { width: innerWidth, height: innerHeight } };
      })()`);
      await evaluate(`document.querySelector('[aria-label="退出全屏"]').click()`);
      await waitUntil(`!document.querySelector('.agy-graph-card.is-fullscreen') && !document.fullscreenElement && document.querySelector('[aria-label="全屏"]')?.getClientRects().length > 0`, 5000, 'fullscreen exit');
      // 原生全屏被宿主禁用时的 CSS 覆盖层 + Esc 也必须同步按钮状态。
      await evaluate(`document.querySelector('.agy-graph-card').requestFullscreen = undefined`);
      await evaluate(`document.querySelector('[aria-label="全屏"]').click()`);
      await waitUntil(`Boolean(document.querySelector('.agy-graph-card.is-fullscreen')) && document.querySelector('[aria-label="退出全屏"]')?.getClientRects().length > 0`, 5000, 'css fullscreen overlay');
      await evaluate(`new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))`, true);
      overlay = await evaluate(`(() => { const box = document.querySelector('.agy-graph-card.is-fullscreen').getBoundingClientRect(); return { width: Math.round(box.width), height: Math.round(box.height), viewport: { width: innerWidth, height: innerHeight } }; })()`);
      await input('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await input('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await waitUntil(`!document.querySelector('.agy-graph-card.is-fullscreen') && document.querySelector('[aria-label="全屏"]')?.getClientRects().length > 0`, 5000, 'escape closes the css overlay');
    },
  });
  assert.ok(fill, 'fullscreen measurement missing');
  assert.ok(Math.abs(fill.card.width - fill.viewport.width) <= 1, `fullscreen width ${fill.card.width} vs viewport ${fill.viewport.width}`);
  assert.ok(Math.abs(fill.card.height - fill.viewport.height) <= 1, `fullscreen height ${fill.card.height} vs viewport ${fill.viewport.height}`);
  assert.ok(fill.canvas.width >= fill.viewport.width - 2, `canvas ${fill.canvas.width} narrower than the viewport`);
  assert.ok(fill.canvas.height >= fill.viewport.height * 0.55, `canvas ${fill.canvas.height} too short for ${fill.viewport.height}`);
  assert.ok(fill.svg.width >= fill.canvas.width - 2 && fill.svg.height >= fill.canvas.height - 2, `svg ${JSON.stringify(fill.svg)} does not fill ${JSON.stringify(fill.canvas)}`);
  assert.ok((fill.union.right - fill.union.left) / fill.canvas.width >= 0.75, `node grid spans ${fill.union.right - fill.union.left} of ${fill.canvas.width}`);
  for (const node of fill.nodes) {
    assert.ok(node.x >= fill.canvas.x - 1 && node.x + node.width <= fill.canvas.x + fill.canvas.width + 1, `node ${JSON.stringify(node)} clipped horizontally by ${JSON.stringify(fill.canvas)}`);
    assert.ok(node.y >= fill.canvas.y - 1 && node.y + node.height <= fill.canvas.y + fill.canvas.height + 1, `node ${JSON.stringify(node)} clipped vertically by ${JSON.stringify(fill.canvas)}`);
  }
  // 全屏下标签既不能被容器压扁，也不能被 SVG 视口裁掉（0.5.6 底行曾裁掉 31px）。
  for (const label of fill.labels) {
    assert.ok(label.scroll <= label.client + 1, `fullscreen label squashed: scroll=${label.scroll} client=${label.client}`);
    for (const child of label.children) {
      assert.ok(child.scroll <= child.client + 1, `fullscreen label child squashed: ${child.className} scroll=${child.scroll} client=${child.client}`);
    }
    assert.ok(label.bottom <= fill.canvas.y + fill.canvas.height + 1,
      `fullscreen label is clipped by the canvas: label.bottom=${label.bottom} canvas.bottom=${fill.canvas.y + fill.canvas.height}`);
  }
  assert.ok(overlay, 'css overlay measurement missing');
  assert.ok(Math.abs(overlay.width - overlay.viewport.width) <= 1 && Math.abs(overlay.height - overlay.viewport.height) <= 1, `css overlay must cover the viewport: ${JSON.stringify(overlay)}`);
  // 页签行仍然钉在宿主滚动盒的上沿（宿主页头之下），不会被退出全屏打乱。
  assert.equal(result.metrics.session.layout.find(region => region.selector === '.agy-session-header').rect.y, result.metrics.session.host.scrollBody.y);
  assert.equal(result.metrics.document.horizontalOverflow, false);
  const restored = result.metrics.session.graphNodeRects.length;
  assert.equal(restored, 7);
});

// 圆形节点里的头像：头像本身是圆、互不遮挡、全部落在节点圆内（0.5.2 起节点几何为圆形），文字与边线留 4px。
test('real Edge circular node avatars are non-overlapping and inside the node', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 40000,
}, async () => {
  for (const viewport of [{ width: 800, height: 800 }, { width: 375, height: 800 }]) {
    const result = await capturePreview({
      html: await browserHtml('normal', 15000, 'session'), viewport,
      page: 'session', tab: 'graph', edgePath: findEdge(),
      probe: async ({ evaluate }) => {
        const nodes = await evaluate(`[...document.querySelectorAll('.agy-hex-node')].map((node) => {
          const box = (element) => { const value = element.getBoundingClientRect(); return { left: value.left, top: value.top, right: value.right, bottom: value.bottom, width: value.width, height: value.height }; };
          const hex = box(node.querySelector('.agy-hex-shape'));
          const block = box(node.querySelector('.agy-hex-avatars'));
          const circles = [...node.querySelectorAll('.agy-avatar')].map((element) => {
            const value = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            return { cx: value.left + value.width / 2, cy: value.top + value.height / 2, width: value.width, height: value.height, radius: style.borderRadius, overflow: style.overflow };
          });
          // 主标签现在是成员名（.agy-hex-alias），任务标题降为副行（.agy-hex-title）。
          const labelElement = node.querySelector('.agy-hex-label');
          const title = node.querySelector('.agy-hex-alias');
          return { hex, block, circles, titleTop: title ? title.getBoundingClientRect().top : null,
            label: labelElement ? { scroll: labelElement.scrollHeight, client: labelElement.clientHeight,
              children: [...labelElement.children].map((child) => ({ className: child.className, scroll: child.scrollHeight, client: child.clientHeight })) } : null };
        })`);
        assert.equal(nodes.length, 7);
        for (const node of nodes) {
          node.__labelFit = node.label;
          const rx = node.hex.width / 2;
          const ry = node.hex.height / 2;
          const centerX = node.hex.left + rx;
          const centerY = node.hex.top + ry;
          // 0.5.2 起节点是圆形：外接盒必须是正方形（宽高相等）。
          assert.ok(Math.abs(node.hex.width - node.hex.height) <= 1,
            `node is not circular: ${JSON.stringify({ width: node.hex.width, height: node.hex.height })}`);
          const nodeRadius = Math.min(rx, ry);
          const ratio = node.block.height / (nodeRadius * 2);
          // 单人 70%；两人并排在圆内还要扣掉 3px 留白，实际约 0.46。
          assert.ok(ratio >= 0.44 && ratio <= 0.75, `avatar block ratio ${ratio.toFixed(3)} outside 0.44-0.75: ${JSON.stringify(node)}`);
          // 圆形：不能用圆角方块直接压描边。
          for (const circle of node.circles) {
            assert.equal(circle.radius, '50%', `avatar is not circular: ${JSON.stringify(circle)}`);
            assert.ok(Math.abs(circle.width - circle.height) <= 1, `avatar is not square: ${JSON.stringify(circle)}`);
            // 圆内判定的 360 点采样：每个头像的边界都要落在节点圆内（再留 1px 渲染容差）。
            const radius = circle.width / 2;
            for (let k = 0; k < 360; k += 1) {
              const angle = (k / 360) * Math.PI * 2;
              const x = circle.cx + Math.cos(angle) * radius;
              const y = circle.cy + Math.sin(angle) * radius;
              const distance = Math.hypot(x - centerX, y - centerY);
              assert.ok(distance <= nodeRadius + 1,
                `avatar pokes out of the circular node: ${JSON.stringify({ distance: Math.round(distance), nodeRadius: Math.round(nodeRadius), circle })}`);
            }
          }
          // 同一节点内的头像绝不互相叠压。
          for (let a = 0; a < node.circles.length; a += 1) for (let b = a + 1; b < node.circles.length; b += 1) {
            const first = node.circles[a];
            const second = node.circles[b];
            const distance = Math.hypot(first.cx - second.cx, first.cy - second.cy);
            assert.ok(distance >= first.width / 2 + second.width / 2 - 1, `avatars overlap: ${JSON.stringify({ first, second })}`);
          }
          // 标签区不得压扁内容：三行 + 进度行的自然高度必须被容器容纳（0.5.5 全屏曾被压到 0.666×）。
          // 标签内容不得被压扁：容器与每个子项都要 scrollHeight ≤ clientHeight + 1。
          const fit = node.__labelFit;
          assert.ok(fit === null || fit.scroll <= fit.client + 1, `label content is clipped: scrollHeight=${fit?.scroll} clientHeight=${fit?.client}`);
          for (const child of fit?.children ?? []) {
            assert.ok(child.scroll <= child.client + 1, `label child clipped: ${child.className} scroll=${child.scroll} client=${child.client}`);
          }
          // 名称必须紧跟在头像下方（>= 4px 间距、且不再隔着头像外那半个节点的空白）。
          // 节点圆本身无描边，视觉边界就是头像本身，所以和头像底边比，不和外接盒比。
          assert.ok(node.titleTop !== null && node.block && node.titleTop >= node.block.bottom + 4,
            `title text overlaps the avatar: ${JSON.stringify({ titleTop: node.titleTop, block: node.block })}`);
          assert.ok(node.titleTop !== null && node.block && node.titleTop - node.block.bottom <= 24,
            `avatar and name are too far apart (${Math.round(node.titleTop - node.block.bottom)}px): ${JSON.stringify({ titleTop: node.titleTop, block: node.block })}`);
          assert.ok(node.circles.length >= 1 && node.circles[0].width >= 55, `avatar rendered only ${node.circles[0]?.width}px wide in a ${node.hex.width}px node`);
        }
      },
    });
    assert.equal(result.metrics.session.graphNodes, 7);
    assert.equal(result.metrics.document.horizontalOverflow, false);
  }
});

test('real Edge large fullscreen board has a scrollable last row and no overlapping node labels', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST !== '1', timeout: 45000,
}, async () => {
  const html = await browserHtml('normal', 15000, 'session', true, false, data => {
    const board = openBoard({ id: 'session-preview', model: { current: () => null } }, 'Check large team')
    for (let n = 0; n < 32; n++) {
      const reviewer = 'verifier-' + Math.floor(n / 4)
      const fields = { id: 'child-' + n, state: 'waiting', started: true, brief: 'Test the board', report: 0, verdict: 'pending' }
      if (n % 4 === 0) board.members.push({ ...fields, id: reviewer, name: reviewer, role: 'verifier' })
      board.members.push({ ...fields, name: 'task-' + n, role: 'worker', reviewer })
    }
    data.board = board
  })
  await capturePreview({
    html, viewport: { width: 800, height: 620 }, page: 'session', tab: 'graph', edgePath: findEdge(),
    probe: async ({ evaluate, waitUntil }) => {
      await evaluate(`document.querySelector('[aria-label="全屏"]').click()`)
      await waitUntil(`Boolean(document.querySelector('[aria-label="退出全屏"]'))`)
      await waitUntil(`document.querySelector('.agy-graph-canvas').scrollHeight > innerHeight`)
      await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))', true)
      const bounds = await evaluate(`[...document.querySelectorAll('.agy-hex-foreign')].map(node => node.getBoundingClientRect().toJSON())`)
      assert.equal(bounds.length, 42)
      for (const [index, rect] of bounds.entries()) {
        for (const other of bounds.slice(index + 1)) {
          const overlap = rect.left < other.right && rect.right > other.left && rect.bottom > other.top && rect.top < other.bottom
          assert.equal(overlap, false, 'two avatar and label boxes overlap')
        }
      }
      await evaluate(`(() => {
        const canvas = document.querySelector('.agy-graph-canvas')
        canvas.scrollTop = canvas.scrollHeight
      })()`)
      await waitUntil(`(() => {
        const bottom = document.querySelector('.agy-graph-canvas').getBoundingClientRect().bottom
        const last = Math.max(...[...document.querySelectorAll('.agy-hex-foreign')].map(node => node.getBoundingClientRect().bottom))
        return last <= bottom + 1 && last > bottom - 100
      })()`, 5000, 'last row and label reachable')
    },
  })
})

test('real Edge client replaces a queued recovery receipt when the projection cursor advances', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 40000,
}, async () => {
  const result = await capturePreview({
    html: await browserHtml('queued-recovery', 15000, 'session', true, true, data => {
      const member = data.board.members.find(item => item.name === 'ui-designer');
      Object.assign(member, { state: 'waiting', started: true, cursor: 2, briefNo: 2, report: 0, verdict: 'pending', deliveryHold: 'capacity' });
    }), viewport: { width: 420, height: 760 }, page: 'session', tab: 'members', edgePath: findEdge(),
    probe: async ({ evaluate, waitUntil }) => {
      const card = `document.querySelector('[data-member-session="ui-designer"]').closest('.agy-member-card')`;
      const retry = `${card}.querySelector('.agy-member-block .agy-btn')`;
      const status = `${card}.querySelector('.agy-recovery-status')`;
      await evaluate(`${card}.querySelector('.agy-member-expand').click()`);
      await waitUntil(`Boolean(${retry})`);
      await evaluate(`${retry}.click()`);
      await waitUntil(`${status}?.dataset.state === 'queued'`);
      assert.match(await evaluate(`${status}.textContent`), /#10 仍在排队/);
      await evaluate('window.__previewAcceptRecovery()');
      await waitUntil(`${status}?.dataset.state === 'accepted'`);
      assert.match(await evaluate(`${status}.textContent`), /成员已接纳至 #10/);
      assert.equal(await evaluate(`Boolean(${retry})`), false);
      assert.equal(await evaluate("window.__remoteEvents.filter(event => event.type === 'call' && event.name === 'recoverMember').length"), 1);
      await evaluate('window.__previewAppendPost()');
      await waitUntil(`!${status} && Boolean(${retry})`);
    },
  });
  assert.equal(result.metrics.previewError, '');
});

test('real Edge creates, saves and reopens an inherited team with no Provider selected', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
  timeout: 60000,
}, async () => {
  let stored = normalizeConfig()
  for (const reopen of [false, true]) {
    const result = await capturePreview({
      html: await browserHtml('normal', 15000, 'settings', true, false, data => {
        data.config = stored;
        data.options.providers = [];
      }),
      edgePath: findEdge(), viewport: { width: 880, height: 780 }, page: 'settings',
      probe: async ({ evaluate, waitUntil }) => {
        await waitUntil("Boolean(document.querySelector('.agy-builder .agy-choice-card'))");
        const save = "document.querySelector('.agy-savebar .agy-btn.primary')";
        if (!reopen) {
          await evaluate("document.querySelector('.agy-builder .agy-choice-card[aria-pressed]').click()");
          await evaluate("document.querySelector('.agy-builder .agy-choice-card[role=radio]').click()");
          const add = "document.querySelector('.agy-builder-footer button')";
          await waitUntil('!' + add + '.disabled');
          await evaluate(add + '.click()');
          await waitUntil('!' + save + '.disabled');
          await evaluate(save + '.click()');
          await waitUntil("window.__remoteEvents.some(event => event.name === 'saveConfig' && event.type === 'resolved')");
          const config = await evaluate("window.__remoteEvents.find(event => event.name === 'saveConfig' && event.type === 'call').payload.config");
          stored = normalizeConfig(config);
          assert.equal(stored.rules.length, 1);
          assert.ok(stored.rules[0].workers.every(worker => !worker.provider && !worker.model && !worker.reasoningEffort));
          // 保存条在保存成功后被移除，焦点必须交还给「已保存」状态而不是退回 BODY。
          await evaluate("new Promise(resolve => setTimeout(resolve, 200))");
          assert.equal(await evaluate("document.activeElement?.className"), "agy-status");
        }
        await waitUntil("document.querySelectorAll('.agy-rule .agy-worker-model').length === 3");
        assert.equal(await evaluate("[...document.querySelectorAll('.agy-rule .agy-worker-model')].every(node => node.textContent.includes('继承协调者模型'))"), true);
        assert.equal(await evaluate("window.__remoteEvents.some(event => ['models', 'modelInfo'].includes(event.name))"), false);
        // 干净态不渲染保存条：保存后、以及重新打开时，条都不该在。
        await waitUntil("!document.querySelector('.agy-savebar')");
      },
    });
    assert.equal(result.metrics.previewError, '');
  }
});
