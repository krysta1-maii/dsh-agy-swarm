import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { avatarSeedOf, avatarSvg } from '../lib/avatar.js';
import { createPreviewData } from '../tools/preview/fixtures.mjs';
import { buildPreviewHtml, instrumentClient } from '../tools/preview/html.mjs';
import { findEdge, findReactUmd } from '../tools/preview/edge.mjs';
import { capturePreview } from './preview-browser.mjs';

const clientUrl = new URL('../lib/client.js', import.meta.url);

// These checks apply to both a checkout and the same sources delivered as a ZIP.
async function sourceFiles() {
  const root = new URL('../', import.meta.url)
  const tracked = spawnSync('git', ['ls-files', '-z', '--', '.'], { cwd: root, encoding: 'utf8' })
  if (tracked.status === 0 && tracked.stdout.split('\0').includes('lib/client.js')) return tracked.stdout.split('\0').filter(Boolean)
  const excluded = new Set(['.git', 'node_modules', 'dist', '.artifacts'])
  async function walk(prefix) {
    const files = []
    for (const entry of await readdir(new URL(prefix || '.', root), { withFileTypes: true })) {
      if (excluded.has(entry.name)) continue
      const relative = prefix + entry.name
      if (entry.isDirectory()) files.push(...await walk(relative + '/'))
      else if (entry.isFile() && !/\.(tgz|log)$/.test(entry.name)) files.push(relative)
    }
    return files
  }
  return walk('')
}


test('鲸群四页签 IA、计数徽标与设置父级顺序保持稳定', async () => {
  const source = await readFile(clientUrl, 'utf8');
  assert.match(source, /id: `overview`[\s\S]*id: `messages`[\s\S]*count: board\.posts\.length[\s\S]*id: `members`[\s\S]*count: board\.members\.length[\s\S]*id: `graph`/);
  assert.match(source, /name: `settings\.section`, id: `agy-swarm`, order: 12/);
  assert.match(source, /name: `settings\.section\.icon`, id: `agy-swarm`, order: 12/);
});

test('角色头像同会话稳定、协调者固定且成员变体覆盖十个角色', () => {
  assert.equal(avatarSeedOf('coordinator'), 0);
  assert.equal(avatarSeedOf(' Coordinator '), 0);
  const names = ['ui', 'api', 'tester', 'docs', 'reviewer', 'researcher', 'frontend', 'backend', 'security'];
  assert.ok(names.every(name => avatarSeedOf(name) === avatarSeedOf(name)));
  // FNV 落桶在 10 个桶里不保证 9 个名字全不同，但必须都在成员区间内且分散开
  const seeds = [...new Set(names.map(avatarSeedOf))].sort((left, right) => left - right);
  assert.ok(seeds.every(seed => seed >= 1 && seed <= 10), `种子越界: ${seeds}`);
  assert.ok(seeds.length >= 5, `变体分布过于集中: ${seeds}`);
  const svg = avatarSvg('ui', { size: 32 });
  assert.equal(svg, avatarSvg('ui', { size: 32 }));
  assert.match(svg, /viewBox="0 0 256 256"/);
  assert.match(svg, /shape-rendering:geometricPrecision/);
  assert.match(svg, /--agy-avatar-hair:/);
  // 真实素材：内联 WebP data URI，不再有手绘 path
  assert.match(svg, /<image href="data:image\/webp;base64,[A-Za-z0-9+/=]+"/);
  assert.doesNotMatch(svg, /<path /);
  assert.match(avatarSvg('ui', { exited: true }), /is-exited/);
  assert.equal(avatarSvg('ui', { coordinator: true }), avatarSvg(0));
});

test('讨论板正序滚底、上滚未读与回底清未读逻辑存在', async () => {
  const source = await readFile(clientUrl, 'utf8');
  assert.match(source, /followRef\.current = true; setShowLatest\(false\); setUnread\(0\)/);
  assert.match(source, /\[tab, board\?\.id, query, member\]/);
  assert.match(source, /if \(followRef\.current\) scrollToLatest\(\)/);
  assert.match(source, /else \{ setUnread\(value => value \+ matching\); setShowLatest\(true\) \}/);
  assert.match(source, /className: `agy-latest-button`.*scrollToLatest\(`smooth`\)/);
  assert.match(source, /followRef\.current = atBottom; setShowLatest\(!atBottom\)/);
});

test('会话页改成宿主滚动 + 吸顶页签，面板自己不再是滚动容器', async () => {
  const source = await readFile(clientUrl, 'utf8');
  // 0.4.2 起：面板 height:auto / overflow:visible，页签行 sticky 吸顶，滚轮直接驱动宿主容器。
  assert.match(source, /\.agy-session\{[^}]*height:auto[^}]*overflow:visible\}/);
  assert.match(source, /\.agy-session-scroll\{[^}]*overflow:visible[^}]*overscroll-behavior:auto/);
  assert.match(source, /\.agy-session-header\{position:sticky;top:0;z-index:20/);
  assert.match(source, /\.agy-session-content\{flex:0 0 auto;overflow:visible\}/);
  // 吸顶祖先链上不能出现 transform/filter/will-change，否则 sticky 失效。
  for (const rule of ['.agy-session', '.agy-session-body', '.agy-session-stage', '.agy-session-scroll', '.agy-session-inner', '.agy-session-content']) {
    const block = new RegExp(`${rule.replace('.', '\\.')}\\{[^}]*\\}`).exec(source);
    assert.ok(block, `${rule} rule missing`);
    assert.doesNotMatch(block[0], /transform|filter|will-change|perspective|contain:/, `${rule} must stay free of transform/filter/will-change`);
    assert.doesNotMatch(block[0], /overflow:(auto|scroll|hidden)/, `${rule} must not create its own scrollport or clip box`);
  }
  // 面板自己不能再出现「内层滚动容器」的写法：overflow:auto + overscroll-behavior:contain 的组合
  // 在真机上会让滚轮被一个不可滚的 scroll container 吞掉。
  const mainScroll = /(?:^|\n)\s*\.agy-session-scroll\{[^}]*\}/.exec(source)?.[0];
  assert.ok(mainScroll, 'the unscoped main-session scroll rule exists');
  assert.doesNotMatch(mainScroll, /overscroll-behavior:contain/);
  // 「最新 ↓」要固定在视口上（面板随宿主滚动，absolute 会滚出屏幕），并抬到宿主 composer 之上。
  assert.match(source, /\.agy-latest-button\{position:fixed;right:24px;bottom:calc\(var\(--dsh-composer-height,152px\) \+ 176px\)/);
  // 吸顶过滤条排在页签行下面：偏移量走 --agy-sticky-tabs，且窄屏覆写必须写在基础值之后
  // （同优先级下源序靠后者才生效，写反了会在过滤条上方漏出一条 6px 的内容缝）。
  assert.match(source, /top:var\(--agy-sticky-tabs,58px\)/);
  const stickyBase = source.indexOf('--agy-sticky-tabs:58px');
  const stickyNarrow = source.lastIndexOf('--agy-sticky-tabs:52px');
  assert.ok(stickyBase > 0 && stickyNarrow > stickyBase, `narrow sticky offset must override the base one: ${stickyBase} / ${stickyNarrow}`);
  // smooth 只能出现在显式的「最新 ↓」点击里，不能挂在滚动容器上。
  assert.doesNotMatch(source, /\.agy-session-scroll\{[^}]*scroll-behavior:smooth/);
  assert.match(source, /className: `agy-latest-button`.*scrollToLatest\(`smooth`\)/);
  // 全屏关系图铺满视口。
  assert.match(source, /\.agy-graph-card\.is-fullscreen,\.agy-graph-card:fullscreen\{[^}]*width:100vw;height:100vh/);
  // 0.5.2 起节点是圆形：半径入口 rx === ry，节点用 <circle> 画（不再是 polygon）。
  assert.match(source, /const HEX_WIDE = 1\b/);
  assert.match(source, /function hexRadii\(ry\)/);
  assert.match(source, /let radiusX = hexRadii\(radiusY\)\.rx/);
  assert.match(source, /h\(`circle`, \{ className: `agy-hex-shape`, cx: node\.x, cy: node\.y, r: Math\.min\(node\.rx, node\.ry\) \}\)/);
  assert.doesNotMatch(source, /h\(`polygon`, \{ className: `agy-hex-shape`/);
  assert.doesNotMatch(source, /\* 1\.45|1\.45\)/);
  assert.match(source, /function hexAvatarLayout\(rx, ry, count\)/);
  // 1 人 70%、2 人并排约 46%（0.56 预算扣掉 3px 留白）、多人网格整体 78%，都不叠放。
  assert.match(source, /const budget = rows > 1 \? 0\.78 : columns > 1 \? 0\.56 : 0\.7;/);
  assert.match(source, /\.agy-hex-avatars \.agy-avatar\{[^}]*border-radius:50%/);
  assert.match(source, /\.agy-hex-label\{[^}]*padding-top:8px/);
  // 面板与全屏共用同一套「按宽度选列、节点取能放下且可读的最大直径」的网格：
  // box 不再只在全屏时传，否则 600px 面板会走 compact 单列、7 个节点竖排成 3000px。
  assert.match(source, /buildHoneycomb\(board, position, \{ compact, box: canvasBox \}\)/);
});

test('所有跟踪文件无旧中文产品名残留，命令和工具标识未被文案替换破坏', async () => {
  const legacyName = ['蜂', '群'].join('');
  for (const file of await sourceFiles()) {
    const data = await readFile(new URL('../' + file, import.meta.url))
    assert.ok(!data.includes(Buffer.from(legacyName)), file)
  }
  const [index, tools, remote, board] = await Promise.all([
    readFile(new URL('../index.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/tools.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/remote.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/board.js', import.meta.url), 'utf8'),
  ]);
  assert.match(index, /ctx\.commands\.register\(\{ name: 'swarm', definitionId: 'dsh-agy-swarm'/);
  assert.match(index, /export const name = 'agy-swarm'/);
  assert.doesNotMatch(index + tools, /\/Whale Pod|agy-Whale Pod/);
  assert.match(remote, /用户停止了本轮 Whale Pod/);
  assert.match(board, /Whale Pod stopped at an unreadable board record/);
  assert.doesNotMatch(remote + board, /用户停止了本轮 Swarm|Swarm stopped at an unreadable board record/);
  for (const name of ['swarm_assign', 'swarm_post', 'swarm_report', 'swarm_review', 'swarm_manage', 'swarm_finish']) {
    assert.match(tools, new RegExp(`register\\('${name}'`));
  }
});

// 右侧栏标签（v0.7.12）：正文复用主区的 SessionPage，只换外壳；窄栏版式必须自己把
// 按视口断点的双列规则改成单列，否则 1024/1440 下右栏会被撑出横向滚动。
test('右侧栏标签复用 SessionPage 窄栏形态并保持四页签与页签事件同步', async () => {
  const source = await readFile(clientUrl, 'utf8');
  // 两段式：类型 id 与正文插槽 key 必须一致，正文 component 就是 sidePanel 形态的 SessionPage。
  assert.match(source, /const WHALE_SIDE_TAB = Object\.freeze\(\{ id: `dsh-agy-swarm`, kind: `agy-swarm`, priority: `extension` \}\)/);
  assert.match(source, /scope\.slots\.inject\(`sidebar\.right\.pane\.tab`, \(\) => scope\.slots\.register\(\{[\s\S]{0,60}name: `sidebar\.right\.pane\.tab`, key: WHALE_SIDE_TAB\.id, order: 100[\s\S]{0,40}\}, SwarmPaneBody\)\)/);
  assert.match(source, /React\.createElement\(SessionPage, \{ sessionId, useProjection, useTabInfo, sidePanel: true \}\)/);
  // 同一棵树：只切外壳类名，四页签/筛选/发帖/页签记忆不复制实现。
  assert.match(source, /className: `agy-swarm agy-session\$\{sidePanel \? ` is-side-panel` : ``\}`/);
  assert.match(source, /'data-shape': sidePanel \? `side-panel` : `main`/);
  assert.match(source, /function SessionPage\(\{ sessionId, useProjection, sidePanel = false, useTabInfo \}\)/);
  // 主区与右栏都只读本地页签记忆；桌面版没有地址栏，URL/hash 深链层已删除。
  assert.match(source, /const \[tab, setTab\] = useState\(\(\) => readWhaleTab\(browserStorage\(\), sessionId\)\)/);
  assert.match(source, /setTab\(readWhaleTab\(browserStorage\(\), sessionId\)\)/);
  assert.doesNotMatch(source, /replaceState/, 'no history rewriting: the desktop shell has no address bar');
  assert.doesNotMatch(source, /hashchange/, 'no hash listener: a leftover fragment must never hijack navigation');
  assert.doesNotMatch(source, /#whale-pod/, 'the fragment deep-link form is gone');
  assert.doesNotMatch(source, /window\.location/, 'the client no longer reads the URL at all');
  // 回退：失败只上报 + 留偏好 + 行内提示，**不再导航**（用户刚点的会话必须留在原地）。
  assert.match(source, /const reportOpenFailure = \(sessionId, tab, reason\) => \{/);
  assert.match(source, /writeConversationViewPreference\(browserStorage\(\), sessionId\)/);
  assert.match(source, /dispatchWhaleEvent\(`agy-swarm:fallback`, \{ sessionId, tab, reason/);
  assert.match(source, /className: `agy-sidebar-hint`, role: `status`/);
  assert.match(source, /className: `agy-sidebar-menu-hint`, role: `status`/);
  const failureBlock = source.slice(source.indexOf('const reportOpenFailure ='), source.indexOf('const openSwarmSideTab ='));
  assert.doesNotMatch(failureBlock, /openSession/, 'a failed open must never navigate the user back');
  assert.doesNotMatch(source, /viewBridges|selectView/, 'no fallback through a parent selectView, which never reaches this slot');
  // 样式只在插件生命周期注入一次，行入口不再各自带 <style>。
  assert.match(source, /const SWARM_STYLE_ID = `agy-swarm-styles`/);
  assert.match(source, /const SWARM_STYLE_SELECTOR = `style\[data-agy-swarm-css\]`/);
  assert.match(source, /ctx\.effect\(\(\) => installGlobalStyles\(\), `agy-swarm: global styles`\)/);
  assert.match(source, /function Style\(\) \{ return null \}/);
  const rowAction = source.slice(source.indexOf('function SidebarAction('), source.indexOf('function SidebarMenuAction('));
  const menuAction = source.slice(source.indexOf('function SidebarMenuAction('), source.indexOf('return { SettingsPage'));
  assert.doesNotMatch(rowAction, /h\(Style\)/, 'the row entry renders no style node');
  assert.doesNotMatch(menuAction, /h\(Style\)/, 'the menu entry renders no style node');
  // 右栏整组（类型 + 正文 + 行/菜单入口）走 Cordis 服务等待：装配顺序变了也不会丢入口。
  assert.match(source, /ctx\.inject\(\[`sidebarRight`, `sidebarRightTabs`\], scope => \{/);
  assert.match(source, /const installSwarmSurfaces = scope => \{/);
  // 注册后立刻读回校验（反向验证宿主真的接住了这个 id）。
  assert.match(source, /const registered = tabs\.get\?\.\(WHALE_SIDE_TAB\.kind\)/);
  assert.match(source, /did not keep the "\$\{WHALE_SIDE_TAB\.kind\}" type/);
  // 没有 ctx.inject 的宿主有有界重试兜底，且失败会写日志。
  assert.match(source, /if \(typeof ctx\.inject === `function`\) \{/);
  assert.match(source, /else \{/);
  assert.match(source, /right sidebar services did not appear within 2s/);

  const block = (selector) => {
    const match = new RegExp(`${selector.replace(/\./g, '\\.')}\\{[^}]*\\}`).exec(source);
    assert.ok(match, `${selector} rule missing`);
    return match[0];
  };
  // 主区宽头部收紧成 44px 页签条，live 说明隐藏；横向不新建滚动盒（overflow:clip 不是 scrollport）。
  const root = block('.agy-session.is-side-panel');
  assert.match(root, /--agy-sticky-tabs:44px/);
  assert.match(root, /overflow-x:clip/);
  assert.match(root, /height:100%;min-height:0/);
  assert.match(root, /overflow:hidden/, 'the plugin clips only its root; the dedicated inner pane owns vertical scrolling');
  const sideScroll = /\.agy-session\.is-side-panel \.agy-session-scroll\{flex:1 1 auto[^}]*\}/.exec(source)?.[0];
  assert.ok(sideScroll, 'the right sidebar has a dedicated flex scrollport');
  assert.match(sideScroll, /min-height:0/);
  assert.match(sideScroll, /overflow-y:auto/);
  assert.match(sideScroll, /overscroll-behavior:contain/);
  assert.match(sideScroll, /scrollbar-gutter:stable/);
  assert.match(block('.agy-session.is-side-panel .agy-live-note'), /display:none/);
  // 按视口宽度的双列/六格在这些断点下不会生效，必须显式单列。
  assert.match(block('.agy-session.is-side-panel .agy-overview-grid'), /grid-template-columns:minmax\(0,1fr\)/);
  assert.match(block('.agy-session.is-side-panel .agy-member-grid'), /grid-template-columns:minmax\(0,1fr\)/);
  assert.match(block('.agy-session.is-side-panel .agy-stats'), /grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(block('.agy-session.is-side-panel .agy-session-scroll'), /padding:10px 12px 16px/);
  assert.match(block('.agy-start.is-side-panel'), /padding:14px 12px/);
  // 右栏贴底（用户反馈：侧栏先窄后宽，发帖框停在中间下不来）。两个成因各有一条硬约束：
  // ① 宿主把 --dsh-composer-height 注册成带 152px 初始值的 @property（inherits:true），
  //    var(...,0px) 的兜底永远不生效，右栏里没有宿主输入栏要避让，sticky 的 bottom 必须钉回 0；
  // ② 发帖框在滚动盒内容末尾，sticky 只能上顶不能下推，内容比滚动盒矮时会停在中间，
  //    所以滚动盒到讨论板整条链必须能伸展，末端用 margin-top:auto 吃掉剩余空间。
  assert.ok(/\.agy-session\.is-side-panel \.agy-session-scroll\{[^}]*display:flex;flex-direction:column[^}]*\}/
    .test(source), 'the side-panel scrollport must be a flex column so content can fill it')
  assert.match(block('.agy-session.is-side-panel .agy-discussion-panel>.agy-composer-wrap'),
    /margin-top:auto/, 'the composer must be pushed to the bottom when content is shorter than the scrollport')
  assert.match(block('.agy-session.is-side-panel .agy-discussion-panel>.agy-composer-wrap'),
    /bottom:0/, 'the registered 152px initial value must not lift the right-rail composer')
  for (const selector of ['.agy-session.is-side-panel .agy-session-inner',
    '.agy-session.is-side-panel .agy-session-content',
    '.agy-session.is-side-panel .agy-discussion-panel']) {
    assert.match(block(selector), /flex:1 0 auto/, `${selector} must stretch inside the scrollport`)
  }
  // 窄栏规则必须排在基础版式之后：同优先级下只有后者生效。
  const base = source.indexOf('.agy-session{--agy-sticky-tabs:58px');
  const narrow = source.indexOf('.agy-session.is-side-panel{--agy-sticky-tabs:44px');
  assert.ok(base > 0 && narrow > base, `narrow rail rules must follow the base layout: ${base} / ${narrow}`);
  // 侧栏作用域里不允许再出现固定像素下限（那是横向溢出的直接来源）。
  const scope = source.slice(narrow, source.indexOf('.agy-start.is-side-panel .agy-start-card'));
  assert.doesNotMatch(scope, /min-width:\s*\d+px|minmax\(\s*\d+px/, 'side panel layouts must not pin pixel minima');
});

// 真实 Edge 几何验收：右栏 420/600px 下四页都不能出现「内容撑破自己的盒子且没有合法横向滚动」
// 的元素，文档也不能出现横向滚动。默认 npm test 跳过（与仓库其它 Edge 用例同一开关），
// 复跑：SWARM_PREVIEW_BROWSER_TEST=1 node --test test/whale-ui.test.mjs
test('真实 Edge：右栏 420/600px 四页均无横向溢出', {
  skip: process.env.SWARM_PREVIEW_BROWSER_TEST === '1' ? false : 'Set SWARM_PREVIEW_BROWSER_TEST=1 to run real Edge checks.',
}, async () => {
  const source = await readFile(clientUrl, 'utf8');
  const { react, reactDom } = findReactUmd();
  const [reactSource, reactDomSource] = await Promise.all([readFile(react, 'utf8'), readFile(reactDom, 'utf8')]);
  const html = buildPreviewHtml({
    clientSource: instrumentClient(source).source,
    reactSource, reactDomSource,
    data: createPreviewData(),
    page: 'session', locale: 'zh', mode: 'normal', timeoutMs: 15000, constrainSession: true, sidePanel: true,
  });
  assert.match(html, /sidePanel: true/, 'the preview must mount the side-panel shape');
  const measure = `(() => {
    const page = document.documentElement;
    const offenders = [...document.querySelectorAll('#app *')].filter((element) => {
      const overflowX = getComputedStyle(element).overflowX;
      if (overflowX === 'auto' || overflowX === 'scroll' || overflowX === 'clip' || overflowX === 'hidden') return false;
      return element.scrollWidth > element.clientWidth + 1;
    }).map((element) => element.tagName + '.' + (typeof element.className === 'string' ? element.className : '') + ':' + element.scrollWidth + '>' + element.clientWidth).slice(0, 6);
    return JSON.stringify({
      tab: document.querySelector('.agy-session')?.getAttribute('data-tab'),
      panelShaped: document.querySelector('.agy-session')?.getAttribute('data-shape'),
      page: page.scrollWidth - page.clientWidth,
      width: innerWidth,
      offenders,
    });
  })()`;
  for (const width of [420, 600]) {
    const measurements = [];
    await capturePreview({
      html, viewport: { width, height: 820 }, page: 'session', edgePath: findEdge(),
      probe: async ({ evaluate }) => {
        for (let index = 0; index < 4; index += 1) {
          if (index > 0) {
            await evaluate(`document.querySelectorAll('.agy-session-toolbar .agy-tabs [role="tab"]')[${index}].click()`);
            await evaluate('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))', true);
          }
          measurements.push(JSON.parse(await evaluate(measure)));
          if (index === 3) {
            const avatars = JSON.parse(await evaluate(`(() => {
              const avatar = name => [...document.querySelectorAll('.agy-graph-node .agy-avatar')].find(node => node.title?.startsWith('@' + name));
              const inherited = avatar('ui-verifier');
              const explicit = avatar('ui-designer');
              return JSON.stringify({
                inheritedTitle: inherited?.title || '',
                inheritedSvg: inherited?.innerHTML || '',
                explicitSvg: explicit?.innerHTML || '',
                explicitTitle: explicit?.title || '',
              });
            })()`));
            assert.equal(avatars.inheritedTitle, '@ui-verifier · 继承协调者模型（moma/kimi-k3.1-pro）');
            assert.equal(avatars.explicitTitle, '@ui-designer · moma/kimi-k3.1-pro');
            assert.ok(avatars.inheritedSvg.length > 0);
            assert.equal(avatars.inheritedSvg, avatars.explicitSvg,
              'an inherited avatar is byte-identical to an explicit route using the coordinator model');
            assert.notEqual(avatars.inheritedSvg, avatarSvg('ui-verifier', { size: 70 }),
              'the old name-hash Sol character must not survive in the graph');
          }
          if (index === 0) {
            const timeline = JSON.parse(await evaluate(`(() => {
              const summary = document.querySelector('.agy-timeline-tree-card');
              const rows = [...document.querySelectorAll('.agy-timeline-task')];
              const firstTitle = document.querySelector('.agy-timeline-task-title');
              return JSON.stringify({
                summary: summary?.textContent || '',
                rows: rows.length,
                cards: document.querySelectorAll('.agy-timeline-task.agy-handoff-item').length,
                icons: document.querySelectorAll('.agy-timeline-task-status[aria-hidden="true"]').length,
                tracks: document.querySelectorAll('.agy-timeline-task-progress-track[role="progressbar"]').length,
                flat: rows.every(row => getComputedStyle(row).borderRadius === '0px'),
                wrap: firstTitle ? getComputedStyle(firstTitle).overflowWrap : '',
              });
            })()`));
            assert.equal(timeline.rows, 9, `${width}px overview renders every fixture task`);
            assert.equal(timeline.cards, 0, `${width}px tasks no longer reuse large handoff cards`);
            assert.equal(timeline.icons, 9, `${width}px every task has a decorative status icon`);
            assert.equal(timeline.tracks, 9, `${width}px every task exposes its own progressbar`);
            assert.equal(timeline.flat, true, `${width}px task rows stay flat`);
            assert.equal(timeline.wrap, 'anywhere', `${width}px long titles retain emergency wrapping`);
            assert.doesNotMatch(timeline.summary, /%/, `${width}px summary has no invented overall percentage`);
            assert.match(timeline.summary, /9\/14/, `${width}px summary retains raw leaf units`);
          }
        }
      },
    });
    assert.equal(measurements.length, 4);
    for (const item of measurements) {
      assert.equal(item.panelShaped, 'side-panel', `${width}px ${item.tab} must render the side-panel shape`);
      assert.deepEqual(item.offenders, [], `${width}px ${item.tab} has horizontally overflowing elements`);
      assert.ok(item.page <= 0, `${width}px ${item.tab} overflows the document by ${item.page}px`);
    }
  }
});

// ---- 文案与图形一致性（0.5.2 起节点是圆形，不是正六边形） ------------------------

// 用户可见文案里不允许再出现「六边形 / 蜂巢 / hexagon」。
// 白名单只有两类，且都必须自带出处：
//   1. 代码注释（说明「为什么改名」的历史沿革，不等于现状描述）；
//   2. 同一行明确写了 `0.5.2` 或 `历史` 的发布记录 / 测试边界说明。
// 变量名与 CSS 类名（agy-hex-*、hexRadii、buildHoneycomb）是历史命名，保留不改。
test('用户可见文案不再出现六边形/蜂巢/hexagon（历史注释与 0.5.2 记录除外）', async () => {
  // 断言串拼出来，避免测试自身命中同一规则（同「旧产品名」用例的写法）。
  const english = ['hexa', 'gon'].join('');
  const termLabel = [['六', '边形'].join(''), ['蜂', '巢'].join(''), english].join(' / ');
  const terms = new RegExp([['六', '边形'].join(''), ['蜂', '巢'].join(''), english].join('|'), 'i');
  const files = (await sourceFiles()).filter(file => /\.(m?js|md)$/.test(file))
  assert.ok(files.includes('lib/client.js'), 'the source inventory includes the shipped client')

  const stripBlockComments = text => text.replace(/\/\*[\s\S]*?\*\//g, '');
  const isCode = file => /\.m?js$/.test(file);
  const violations = [];
  for (const file of files) {
    const source = stripBlockComments(await readFile(new URL(`../${file}`, import.meta.url), 'utf8'));
    for (const [index, line] of source.split('\n').entries()) {
      // 整行代码注释（// ...）是允许保留的历史说明，不进入扫描。
      if (isCode(file) && line.trim().startsWith('//')) continue;
      // 行尾注释按「// 前面是空白」剥离，避免误伤 http:// 这类字符串。
      const code = isCode(file) ? line.replace(/(^|\s)\/\/.*$/, '$1') : line;
      if (!terms.test(code)) continue;
      if (/0\.5\.2|历史/.test(code)) continue;
      violations.push(`${file}:${index + 1}: ${code.trim()}`);
    }
  }
  assert.deepEqual(violations, [], `用户可见文案仍把节点说成 ${termLabel}，请改成「圆形 / 协作图」：\n${violations.join('\n')}`);
});

// 节点主标签（@name）与「验收 @name」只用主题 token 上色，不写死色值；
// 圆内小字号文字靠 token 在深色/浅色主题下各自保证对比度，验收行不得退回 tertiary。
test('节点主标签与验收行只用主题 token 上色，且不使用字面色值', async () => {
  const source = await readFile(clientUrl, 'utf8');
  const rule = (selector) => {
    const match = new RegExp(`${selector.replace('.', '\\.')}\\{[^}]*\\}`).exec(source);
    assert.ok(match, `${selector} rule missing`);
    return match[0];
  };
  const alias = rule('.agy-hex-alias');
  const reviewer = rule('.agy-hex-reviewer');
  assert.match(alias, /color:var\(--dsw-alias-label-primary\)/, '节点主标签必须用 label-primary token');
  assert.match(reviewer, /color:var\(--dsw-alias-label-secondary\)/, '验收行必须用正文级 label-secondary token');
  assert.doesNotMatch(reviewer, /label-tertiary/, '验收行不能退回 tertiary（小字号对比度不足）');
  for (const [name, block] of [['alias', alias], ['reviewer', reviewer]]) {
    assert.doesNotMatch(block, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i, `${name} 不得写死色值`);
    assert.match(block, /color:var\(--dsw-alias-label-[a-z-]+\)/, `${name} 必须用 label token`);
  }
  // 0.6.2 起节点不再画外框（头像本身就是圆的）：形状层必须透明，页面不能靠写死底色撑观感。
  const shape = rule('.agy-hex-shape');
  assert.match(shape, /fill:none/, '节点形状层必须透明（不再画外框）');
  assert.doesNotMatch(shape, /stroke:(?!none)/, '节点形状层不得再画描边');
});

test('消息头像下方的身份标签对所有真实成员都有回退（含协调者/监控者/验收者）', async () => {
  const source = await readFile(clientUrl, 'utf8');
  // 显示名 → 实时配置 → 结构角色名；每个成员都有标签，不再出现空着的位置
  assert.match(source, /const label = member \? memberLabel\(member, names\) \|\| t\(`role\.\$\{member\.role\}`\) : ``/);
  assert.match(source, /className: `agy-post-alias`, title: `@\$\{post\.from\} · \$\{label\}`/);
  // 角色名必须是中文：执行者 / 监控者（英文 Worker / Monitor 曾出现在成员徽标与监控节点上）
  assert.match(source, /'role\.worker': `执行者`/);
  assert.match(source, /'role\.monitor': `监控者`/);
});

test('概览与关系图使用与服务端、导出器相同的验收事实读取器', async () => {
  const source = await readFile(clientUrl, 'utf8');
  const facts = await readFile(new URL('../src/facts.js', clientUrl), 'utf8');
  const embedded = source.split('// __AGY_FACTS_START__')[1].split('// __AGY_FACTS_END__')[0];
  assert.equal(embedded.trim().replace(/\r\n/g, '\n'), facts.split('export {')[0].trim().replace(/\r\n/g, '\n'));
  // Rendering may reuse an indexed view, but every count is still produced by the shared decision reader.
  assert.ok(source.includes('const line = worklineFor(member, board.posts, board.members, history.forMember(member))'));
  assert.ok(source.includes('worklineFor(item, board.posts, board.members, history.forMember(item))'));
  assert.ok(source.includes('currentPass(member, history.forMember(member))'));
  assert.ok(source.includes('const passedCount = stats.passed'));
});
