import { createHash } from 'node:crypto';

export function instrumentClient(source) {
  const marker = /return module\.exports;\r?\n\}\}\);/;
  if (!marker.test(source)) {
    throw new Error('Cannot instrument lib/client.js: factory return marker not found.');
  }
  const instrumented = source.replace(
    marker,
    'window.__swarmPreview = { createComponents, zh, en };\n    return module.exports;\n}});',
  );
  return {
    source: instrumented,
    sha256: createHash('sha256').update(source).digest('hex'),
  };
}

const themeCss = String.raw`
:root {
  color-scheme: light;
  --dsw-alias-font-family: "Segoe UI", "Microsoft YaHei", sans-serif;
  --dsw-alias-font-size: 14px;
  --dsw-alias-line-height: 22px;
  --dsw-alias-label-primary: #1f2329;
  --dsw-alias-label-secondary: #51565e;
  --dsw-alias-label-tertiary: #7b8088;
  --dsw-alias-label-on-color: #fff;
  --dsw-alias-label-primary-bluish: #1769e0;
  --dsw-alias-border-l1: #d7dbe2;
  --dsw-alias-border-l2: #c3c9d2;
  --dsw-alias-border-l3: #aeb5c0;
  --dsw-alias-bg-base: #f5f7fa;
  --dsw-alias-bg-module-platform: #fff;
  --dsw-alias-state-business-primary: #3478f6;
  --dsw-alias-state-success-primary: #34865f;
  --dsw-alias-state-error-primary: #d93843;
  --dsw-alias-interactive-bg-hover: #edf3fc;
  --dsw-alias-interactive-hover-solid: #e5ebf3;
  --dsw-alias-interactive-bg-hover-solid: #e5ebf3;
  --dsw-radius-md: 8px;
  --dsw-radius-lg: 12px;
  --dsw-alias-border-radius-lg: 12px;
  --dsw-alias-border-radius-md: 8px;
  --dsw-alias-border-radius-sm: 6px;
  /* primitives 的 Switch / 信息图标用到的 token：对照 ui-theme 的 design-platform.css 浅色值补齐，
     否则预览里开关会渲染成透明轨道（真实 DSH 由主题包提供，不依赖这里）。 */
  --dsw-alias-brand-primary: #0f1115;
  --dsw-alias-label-primary-foreground: #f9fafb;
  --dsw-alias-switch-thumb: #f9fafb;
  --dsw-alias-label-caption: #adb2b8;
  --dsw-alias-interactive-bg-active: rgba(38, 49, 72, 0.1);
  --dsw-radius-sm: 8px;
  --dsw-focus-ring-color: var(--dsw-alias-state-business-primary);
}
* { box-sizing: border-box; }
html, body { margin: 0; min-width: 0; background: var(--dsw-alias-bg-base); }
body { font-family: var(--dsw-alias-font-family); font-size: var(--dsw-alias-font-size); line-height: var(--dsw-alias-line-height); }
button, input, textarea, select { font: inherit; }
#app { min-height: 100vh; }
`;

const constrainedSessionCss = `
/* 会话 slot 在真机上的真实链路（抄自 app.asar 的
   @deepseek-ai/dsh-client-ui-conversation/src/client/skeleton/ConversationRoot.module.css，
   只保留影响布局的规则）：.root{display:flex;flex-direction:column;height:100%}
   → .body{flex:1;min-height:0} → .scrollBody{flex:1;min-height:0;overflow-y:auto}
   → div[data-slot=conversation.session]{display:contents} → .viewArea{flex:1 0 auto;min-height:auto}。
   0.4.1 的 harness 只给了「固定视口 + 内层滚动容器」，真机的 .scrollBody 根本不在里面，
   所以「滚轮被不可滚的 scroll container 吞掉」这类缺陷在离线永远测不出来。 */
body.preview-session { height: 100vh; overflow: hidden; }
body.preview-session #app { height: 100%; min-height: 0; }
body.preview-session #app > .dsw-plugin-shell { height: 100%; min-height: 0; }
body.preview-session .root { position: relative; display: flex; flex-direction: column; height: 100%; min-width: 0; background: var(--dsw-alias-bg-base); }
body.preview-session .root[data-phase='active'] { overflow: hidden; }
body.preview-session .hostHeader { display: grid; grid-template-columns: auto minmax(0, 1fr); flex: none; box-sizing: border-box; min-height: 76px; padding: 10px 28px 0 20px; border-bottom: .5px solid var(--dsw-alias-border-l3); }
body.preview-session .hostHeaderTitle { color: var(--dsw-alias-label-primary); font-weight: 600; }
body.preview-session .body { position: relative; display: flex; flex: 1; flex-direction: column; min-height: 0; }
body.preview-session .scrollBody { display: flex; flex: 1; flex-direction: column; min-height: 0; margin-right: 2px; overflow-y: auto; scrollbar-gutter: stable; }
body.preview-session .viewArea { display: flex; flex: 1 0 auto; flex-direction: column; min-height: auto; }
body.preview-session .composerSeat { position: sticky; bottom: 0; z-index: 9; display: flex; flex: none; flex-direction: column; margin-top: auto; will-change: transform; overflow-anchor: none; background: var(--dsw-alias-bg-base); }
body.preview-session .composerCard { display: flex; align-items: center; min-height: 88px; margin: 8px 24px 12px; padding: 0 16px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 14px; background: var(--dsw-alias-bg-module-platform); color: var(--dsw-alias-label-tertiary); }
`;

// 非受限宿主：普通文档流（height:auto / overflow:visible），滚轮驱动 window。
const pageSessionCss = `
/* --layout page：宿主没有把视图放进固定高度容器，页面自己滚（height:auto / overflow:visible）。 */
body.preview-session.preview-page { min-height: 100vh; overflow: visible; }
body.preview-session.preview-page #app { min-height: 100vh; }
`;

// 真实右栏 SidebarRight.module.css 的 tabBody：固定高度、纵向 flex、min-height:0、overflow:hidden。
// 与主区 .scrollBody 完全不同，必须单独覆盖，才能防止测试只证明主区滚动而漏掉右栏裁切。
const sidePanelCss = `
body.preview-session.preview-side-panel { height: 100vh; overflow: hidden; }
body.preview-side-panel #app, body.preview-side-panel #app > .dsw-plugin-shell { height: 100%; min-height: 0; }
body.preview-side-panel .tabBody { display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 0; min-width: 0; overflow: hidden; }
`;

function serialize(value) {
  return JSON.stringify(value).replaceAll('<', '\\u003c');
}

export function buildPreviewHtml({ clientSource, reactSource, reactDomSource, data, page, locale, mode, timeoutMs, constrainSession = true, sidePanel = false, panelWidth = 0 }) {
  return `<!doctype html>
<html lang="${locale === 'en' ? 'en' : 'zh-CN'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Whale Pod preview: ${page} / ${mode}</title>
<style>${themeCss}${sidePanel ? sidePanelCss + (panelWidth > 0 ? `body.preview-side-panel .tabBody{width:${panelWidth}px;flex:0 0 ${panelWidth}px;max-width:100%;margin-left:auto}` : '') : constrainSession ? constrainedSessionCss : pageSessionCss}</style>
</head>
<body class="${page === 'session' ? 'preview-session' : 'preview-settings'}${page === 'session' && !constrainSession && !sidePanel ? ' preview-page' : ''}${page === 'session' && sidePanel ? ' preview-side-panel' : ''}">
<div id="app"></div>
<script>
window.__previewError = '';
window.__remoteEvents = [];
function recordPreviewError(error) {
  window.__previewError = String(error && (error.stack || error.message) || error);
  document.body.dataset.previewError = 'true';
}
window.addEventListener('error', (event) => recordPreviewError(event.error || event.message));
window.addEventListener('unhandledrejection', (event) => recordPreviewError(event.reason));
window.__ModuleLoader__ = {
  load(definition) {
    if (definition && definition.id === '@tigaly/dsh-whale-pod') definition.factory(() => window.React);
    else throw new Error('Unexpected preview module: ' + (definition && definition.id));
  },
};
</script>
<script>${reactSource}</script>
<script>${reactDomSource}</script>
<script>${clientSource}</script>
<script>
(() => {
  'use strict';
  const data = ${serialize(data)};
  const page = ${serialize(page)};
  const locale = ${serialize(locale)};
  const mode = ${serialize(mode)};
  const timeoutMs = ${serialize(timeoutMs)};
  const React = window.React;
  const copy = (value) => JSON.parse(JSON.stringify(value));
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function remoteCall(name, payload) {
    window.__remoteEvents.push({ name, type: 'call', at: Date.now(), payload: copy(payload) });
    if (name === 'config' || name === 'options') {
      if (mode === 'unsupported') {
        const error = new Error('404 Method not found: ' + name);
        error.code = 'METHOD_NOT_FOUND';
        window.__remoteEvents.push({ name, type: 'unsupported', at: Date.now() });
        throw error;
      }
      if (mode === 'timeout' && name === 'options') return new Promise(() => {});
      await delay(40);
    }
    if (mode === 'slow-post' && (name === 'post' || name === 'tell' || name === 'recoverMember')) await delay(180);
    let result;
    if (name === 'config') result = { config: copy(data.config) };
    else if (name === 'options') result = copy(data.options);
    else if (name === 'models') result = copy(data.options.providerModels[payload.provider] || { provider: payload.provider, models: [] });
    else if (name === 'modelInfo') result = { efforts: (data.options.reasoningEfforts || []).map((id) => ({ id, name: id, description: id })), defaultEffort: data.options.currentSettings.reasoningEffort };
    else if (name === 'saveConfig') result = { config: copy(payload.config) };
    else if (name === 'getBoard') result = copy(data.board);
    else if (name === 'recoverMember') {
      const member = data.board.members.find(item => item.id === payload.memberId && item.name === payload.name);
      if (!member || payload.boardId !== data.board.id) throw new Error('Stale member');
      const through = payload.expected.through || data.board.posts.length + 1;
      if (!payload.expected.through) {
        data.board.posts.push({ no: through, at: new Date().toISOString(), from: 'user', to: [member.name], kind: 'post', text: 'Resume this assignment.' });
      }
      const queued = mode === 'queued-recovery';
      const accept = () => Object.assign(member, { cursor: through, state: 'waiting', started: true, fault: '', deliveryHold: null });
      if (queued) {
        Object.assign(member, { state: 'waiting', deliveryHold: 'capacity', fault: '' });
        window.__previewAcceptRecovery = () => {
          accept();
          window.ReactDOM.flushSync(() => updatePreviewBoard(copy(data.board)));
        };
      } else accept();
      result = { boardId: data.board.id, memberId: member.id, through, cursor: member.cursor, status: queued ? 'queued' : 'accepted' };
    }
    else if (name === 'post' || name === 'tell') {
      // 真人发言：按 @提及 真的写进假 board（@lead 解析成协调者），供 UI 回执与时间线断言。
      // 注意：这段代码活在模板字符串里，正则里不能出现反斜杠转义（\b/\s 会被提前吃掉）。
      const body = String(payload.text ?? '');
      const tokens = (body.match(/@[a-z][a-z0-9-]*/gi) || []).map((token) => token.slice(1).toLowerCase());
      const members = (data.board.members || []).map((member) => member.name);
      let to = members.filter((memberName) => tokens.includes(memberName.toLowerCase()));
      if (tokens.includes('lead') && !to.includes('coordinator')) to.push('coordinator');
      if (name === 'tell') to = [String(payload.name ?? '')];
      if (name === 'tell' && payload.name !== 'coordinator') result = { ok: true, private: true, boardId: data.board.id, memberId: payload.memberId };
      else {
        const last = data.board.posts.at(-1);
        data.board = { ...data.board, posts: data.board.posts.concat({ no: last.no + 1, from: 'user', to, kind: 'post', text: body, at: new Date().toISOString() }) };
        result = { ok: true, boardId: data.board.id, post: last.no + 1, addressed: to };
      }
    }
    else if (name === 'comment' || name === 'startBoard' || name === 'assign') result = copy(data.board);
    else throw new Error('Unknown fake remote method: ' + name);
    window.__remoteEvents.push({ name, type: 'resolved', at: Date.now() });
    if ((name === 'post' || name === 'recoverMember' || (name === 'tell' && !result.private)) && updatePreviewBoard) window.ReactDOM.flushSync(() => updatePreviewBoard(copy(data.board)));
    return result;
  }

  const dictionary = window.__swarmPreview[locale] || window.__swarmPreview.zh;
  const t = (key, params = {}) => String(dictionary[key] || key).replace(/\\{([a-zA-Z]+)\\}/g, (_, name) => String(params[name] ?? ''));
  window.__previewSessionOpens = [];
  const openSession = (target) => { window.__previewSessionOpens.push(copy(target)); };
  const components = window.__swarmPreview.createComponents(React, t, remoteCall, openSession);
  const slots = { current: { sessionId: 'session-preview' } };
  let updatePreviewBoard = null;
  const useProjection = (key) => {
    const [board, setBoard] = React.useState(() => copy(data.board));
    if (key === 'agySwarm') {
      updatePreviewBoard = setBoard;
      return board;
    }
    if (key === 'timeline') return copy(data.timeline);
    return undefined;
  };
  const pushPost = (text = '预览新消息：自动跟随最新。') => {
    const last = data.board.posts.at(-1);
    const at = new Date(Date.parse(last.at) + 60000).toISOString();
    data.board = { ...data.board, posts: data.board.posts.concat({ no: last.no + 1, from: 'coordinator', to: ['ui-designer'], kind: 'message', text, at }) };
    window.ReactDOM.flushSync(() => updatePreviewBoard(copy(data.board)));
    return data.board.posts.length;
  };
  window.__previewAppendPost = pushPost;
  // 宿主投影在真机上会因为 live 游标/成员状态轮询反复重发同一个 board（新对象、内容不变）。
  // __previewChurn 用高频重投影复现「滚轮被自动滚底弹回」的场景。
  window.__previewChurnStart = (ms = 16) => {
    window.__previewChurnStop();
    window.__previewChurnTimer = setInterval(() => {
      data.board = { ...data.board };
      window.ReactDOM.flushSync(() => updatePreviewBoard(copy(data.board)));
    }, ms);
    return true;
  };
  window.__previewChurnStop = () => {
    if (window.__previewChurnTimer) clearInterval(window.__previewChurnTimer);
    window.__previewChurnTimer = undefined;
  };
  const hostFrame = (children) => React.createElement('div', { className: 'root', 'data-phase': 'active' },
    React.createElement('div', { className: 'hostHeader' }, React.createElement('span', { className: 'hostHeaderTitle' }, '宿主会话页头')),
    React.createElement('div', { className: 'body' },
      React.createElement('div', { className: 'scrollBody', 'data-conversation-scroll': '' },
        React.createElement('div', { 'data-slot': 'conversation.session', style: { display: 'contents' } },
          React.createElement('div', { className: 'viewArea' }, children)),
        React.createElement('div', { className: 'composerSeat', 'data-composer-seat': '' },
          React.createElement('div', { className: 'composerCard' }, '宿主会话输入栏（composerSeat）')))));
  const App = page === 'settings' ? components.SettingsPage : components.SessionPage;
  const rootClass = page === 'settings' ? 'dsw-plugin-shell agy-settings-shell' : 'dsw-plugin-shell';
  const props = page === 'settings' ? {} : { sessionId: slots.current.sessionId, useProjection, sidePanel: ${sidePanel ? 'true' : 'false'} };
  class PreviewBoundary extends React.Component {
    constructor(props) { super(props); this.state = { failed: false }; }
    static getDerivedStateFromError() { return { failed: true }; }
    componentDidCatch(error) { recordPreviewError(error); }
    render() { return this.state.failed ? null : this.props.children; }
  }
  window.__previewDebug = { page, appType: typeof App, appName: App && App.name, reactVersion: React.version };
  const root = window.ReactDOM.createRoot(document.getElementById('app'), {
    onCaughtError: recordPreviewError,
    onUncaughtError: recordPreviewError,
  });
  const renderedAt = Date.now();
  const constrain = ${constrainSession ? 'true' : 'false'};
  const app = React.createElement(PreviewBoundary, null, React.createElement(App, props));
  const content = page === 'session' && ${sidePanel ? 'true' : 'false'}
    ? React.createElement('div', { className: 'tabBody', 'data-sidebar-right-tab': 'preview-whale' }, app)
    : page === 'session' && constrain ? hostFrame(app) : app;
  window.ReactDOM.flushSync(() => root.render(React.createElement('div', { className: rootClass }, content)));
  // 宿主会把自己 composer 座位的高度发布成 --dsh-composer-height（ConversationContent 的
  // seatResizeRef）。浮动的「最新 ↓」按它抬到输入栏之上，这里同样发布。
  const seat = document.querySelector('[data-composer-seat]');
  const scrollport = document.querySelector('[data-conversation-scroll]');
  if (seat && scrollport) {
    const publish = () => scrollport.style.setProperty('--dsh-composer-height', seat.offsetHeight + 'px');
    publish();
    if (typeof ResizeObserver === 'function') new ResizeObserver(publish).observe(seat);
  }

  function ready() {
    if (page === 'settings') {
      if (mode === 'timeout') {
        const configReady = Boolean(document.querySelector('.agy-settings-stack'));
        const optionsSettledOrLoading = Boolean(document.querySelector('.agy-settings-inline-status, .agy-alert'));
        return configReady && optionsSettledOrLoading && Date.now() - renderedAt >= timeoutMs + 30;
      }
      return Boolean(document.querySelector('.agy-settings-stack, .agy-alert'));
    }
    return Boolean(document.querySelector('.agy-swarm'));
  }

  function pollUntilReady() {
    if (window.__previewError) return;
    if (!ready()) return setTimeout(pollUntilReady, 25);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      document.body.dataset.previewReady = 'true';
    }));
  }
  pollUntilReady();
})();
</script>
</body>
</html>`;
}

// 会话面板的滚动器解析（与 lib/client.js 的 timelineScroller 同一套判定）：
// 面板自身可滚就滚自己，否则最近的可滚祖先，最后是文档滚动元素。供 preview 指标、
// edge 的 --scroll 与浏览器测试共同使用，避免三处各写一份站不住的分支。
export const resolveScrollerSource = String.raw`(() => {
  const scrollsItself = (element) => Boolean(element) && element.scrollHeight > element.clientHeight + 1;
  const anchor = document.querySelector('.agy-session-scroll');
  if (!anchor) return null;
  if (scrollsItself(anchor)) return anchor;
  let current = anchor.parentElement;
  while (current && current !== document.documentElement) {
    const style = getComputedStyle(current);
    if (['auto', 'scroll', 'overlay'].includes(style.overflowY) && scrollsItself(current)) return current;
    current = current.parentElement;
  }
  return scrollsItself(document.scrollingElement) ? document.scrollingElement : null;
})()`;

export const metricsExpression = String.raw`(() => {
  const rect = (element) => {
    if (!element) return null;
    const box = element.getBoundingClientRect();
    return { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) };
  };
  const all = [...document.querySelectorAll('*')];
  const visible = (element) => {
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && box.width > 0 && box.height > 0;
  };
  const active = document.activeElement;
  const activeStyle = active ? getComputedStyle(active) : null;
  const remoteEvents = window.__remoteEvents;
  const remoteNames = [...new Set(remoteEvents.map((event) => event.name))];
  const pendingRemoteCalls = remoteNames.filter((name) => {
    const events = remoteEvents.filter((event) => event.name === name);
    return events.filter((event) => event.type === 'call').length > events.filter((event) => event.type === 'resolved' || event.type === 'unsupported').length;
  });
  const firstRemoteCall = remoteEvents.find((event) => event.type === 'call');
  const graph = document.querySelector('.agy-graph-scroll');
  const scrollsItself = (element) => Boolean(element) && element.scrollHeight > element.clientHeight + 1;
  // 与 lib/client.js 的 timelineScroller 同源：面板自身 → 最近的可滚祖先 → 文档。
  const resolveScroller = (element) => {
    if (!element) return null;
    if (scrollsItself(element)) return element;
    let current = element.parentElement;
    while (current && current !== document.documentElement) {
      const style = getComputedStyle(current);
      if (['auto', 'scroll', 'overlay'].includes(style.overflowY) && scrollsItself(current)) return current;
      current = current.parentElement;
    }
    const page = document.scrollingElement;
    return scrollsItself(page) ? page : null;
  };
  const scrollAnchor = document.querySelector('.agy-session-scroll');
  const scroller = resolveScroller(scrollAnchor);
  const scrollerName = !scroller ? null
    : scroller === document.scrollingElement || scroller === document.documentElement ? 'document'
      : '.' + (String(scroller.className).split(/\\s+/).filter(Boolean)[0] || scroller.tagName.toLowerCase());
  const pageScroll = document.scrollingElement;
  const postElements = [...document.querySelectorAll('.agy-post')];
  const graphSvg = document.querySelector('.agy-honeycomb');
  const latestButton = document.querySelector('.agy-latest-button');
  const settings = document.querySelector('.agy-settings');
  const form = document.querySelector('.agy-settings-stack');
  const savebar = document.querySelector('.agy-savebar');
  const builder = document.querySelector('.agy-builder');
  const firstRule = document.querySelector('.agy-rule');
  return {
    probe: window.__previewProbe || null,
    viewport: { width: innerWidth, height: innerHeight },
    document: {
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      clientHeight: document.documentElement.clientHeight,
      scrollHeight: document.documentElement.scrollHeight,
      horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    },
    bodyText: document.body.innerText.slice(0, 1600),
    settings: {
      form: rect(form),
      settingsPaddingBottom: settings ? getComputedStyle(settings).paddingBottom : null,
      formPaddingRight: form ? getComputedStyle(form).paddingRight : null,
      formPaddingBottom: form ? getComputedStyle(form).paddingBottom : null,
      savebar: rect(savebar),
      savebarPosition: savebar ? getComputedStyle(savebar).position : null,
      savebarBottom: savebar ? getComputedStyle(savebar).bottom : null,
      builder: rect(builder),
      firstRule: rect(firstRule),
      headerActions: document.querySelectorAll('.agy-settings-head .agy-settings-actions').length,
      savebarActions: document.querySelectorAll('.agy-savebar .agy-settings-actions').length,
      optionsLoading: Boolean(document.querySelector('.agy-settings-inline-status')),
      optionsRetry: [...document.querySelectorAll('.agy-alert button')].some((button) => /重试|Retry/.test(button.textContent)),
      configControls: [...document.querySelectorAll('.agy-general button, .agy-general input, .agy-general select, .agy-general textarea')].map((control) => ({ tag: control.tagName, disabled: Boolean(control.disabled) })),
      saveButtons: [...document.querySelectorAll('.agy-savebar .agy-settings-actions .agy-btn')].map((button) => ({ text: button.textContent, disabled: button.disabled, rect: rect(button) })),
      choices: [...document.querySelectorAll('.agy-choice-card')].map((element) => ({ text: element.textContent.trim(), rect: rect(element) })),
      alerts: [...document.querySelectorAll('.agy-alert')].map((element) => element.textContent.trim()),
    },
    session: {
      tabs: [...document.querySelectorAll('.agy-session-toolbar .agy-tabs [role="tab"]')].map((element) => ({ text: element.textContent, selected: element.getAttribute('aria-selected'), tabIndex: element.tabIndex })),
      memberCards: document.querySelectorAll('.agy-member-card').length,
      posts: document.querySelectorAll('.agy-post').length,
      graphNodes: document.querySelectorAll('.agy-graph-node').length,
      avatars: document.querySelectorAll('.agy-avatar-svg').length,
      userAvatars: document.querySelectorAll('.agy-avatar-user').length,
      roleAvatars: document.querySelectorAll('.agy-avatar-user, .agy-avatar-monitor').length,
      latestButton: Boolean(latestButton),
      latestSeen: Boolean(window.__previewLatestSeen),
      unread: latestButton?.querySelector('.agy-unread-badge')?.textContent || '0',
      scroll: scroller ? { selector: scrollerName, top: Math.round(scroller.scrollTop), height: scroller.scrollHeight, clientHeight: scroller.clientHeight, atBottom: scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 24 } : null,
      pageScroll: pageScroll ? { top: Math.round(pageScroll.scrollTop), height: pageScroll.scrollHeight, clientHeight: pageScroll.clientHeight, atBottom: pageScroll.scrollHeight - pageScroll.clientHeight - pageScroll.scrollTop < 24 } : null,
      // 宿主链路证据：面板是否自己滚动、页签是否吸顶、宿主的滚动盒到底是谁。
      host: {
        scrollBody: (() => { const element = document.querySelector('[data-conversation-scroll]'); return element ? { ...rect(element), overflowY: getComputedStyle(element).overflowY, scrollHeight: element.scrollHeight, clientHeight: element.clientHeight, scrollTop: Math.round(element.scrollTop) } : null; })(),
        viewArea: (() => { const element = document.querySelector('.viewArea'); return element ? { ...rect(element), display: getComputedStyle(element).display, flex: getComputedStyle(element).flex } : null; })(),
        panel: (() => { const element = document.querySelector('.agy-session'); if (!element) return null; const style = getComputedStyle(element); const box = element.getBoundingClientRect(); return { ...rect(element), heightStyle: style.height, overflowY: style.overflowY, display: style.display, scrollHeight: element.scrollHeight, clientHeight: element.clientHeight }; })(),
        anchor: (() => { const element = scrollAnchor; if (!element) return null; const style = getComputedStyle(element); return { ...rect(element), overflowY: style.overflowY, overscrollBehaviorY: style.overscrollBehaviorY, scrollHeight: element.scrollHeight, clientHeight: element.clientHeight, scrolls: scrollsItself(element) }; })(),
        toolbar: (() => { const element = document.querySelector('.agy-session-toolbar'); if (!element) return null; return { ...rect(element), position: getComputedStyle(element).position, offsetTop: Math.round(element.getBoundingClientRect().top) }; })(),
      },
      // 0.8.3 起帖子元素改用 data-post-no（不再生成 id），两代都要能读。
      visiblePosts: postElements.filter(element => { const box = element.getBoundingClientRect(); return box.bottom > 0 && box.top < innerHeight; }).map(element => Number(element.dataset.postNo ?? element.id.split('-').at(-1))),
      replayControls: [...document.querySelectorAll('.agy-replay-buttons button')].map(button => ({ label: button.getAttribute('aria-label'), disabled: button.disabled })),
      graphModes: [...document.querySelectorAll('.agy-graph-modes button')].map(button => ({ text: button.textContent, pressed: button.getAttribute('aria-pressed'), disabled: button.disabled })),
      graphEdges: document.querySelectorAll('.agy-graph-edge').length,
      graphTransform: graphSvg?.style.width || null,
      replayStatus: document.querySelector('.agy-replay-status')?.textContent || null,
      graphControls: [...document.querySelectorAll('.agy-graph-tools button')].map(button => ({ label: button.getAttribute('aria-label'), disabled: button.disabled })),
      graphNodeRects: [...document.querySelectorAll('.agy-hex-shape')].map(element => rect(element)),
      graph: graph ? { rect: rect(graph), clientWidth: graph.clientWidth, scrollWidth: graph.scrollWidth, overflowX: getComputedStyle(graph).overflowX } : null,
      // 0.7.1：发帖框必须与消息列同宽；头像下方的显示名、工作线的身份行也要能被断言。
      spot: {
        composer: rect(document.querySelector('.agy-composer-wrap')),
        discussion: rect(document.querySelector('.agy-discussion-panel')),
        post: rect(document.querySelector('.agy-post')),
        postAvatar: rect(document.querySelector('.agy-post-avatar')),
        postAlias: document.querySelector('.agy-post-alias')?.textContent || null,
        postAliases: [...document.querySelectorAll('.agy-post-alias')].map(element => element.textContent),
        worklineName: document.querySelector('.agy-workline-name')?.textContent || null,
        nodeLabels: [...document.querySelectorAll('.agy-hex-alias')].map(element => element.textContent),
        inner: rect(document.querySelector('.agy-session-inner')),
      },
      layout: ['.agy-session-header', '.agy-session-toolbar', '.agy-session-content', '.agy-member-directory', '.agy-member-searchbar', '.agy-member-card', '.agy-member-head', '.agy-member-identity', '.agy-member-name', '.agy-member-summary', '.agy-member-side'].map(selector => { const element = document.querySelector(selector); return element ? { selector, parent: element.parentElement?.className, rect: rect(element), display: getComputedStyle(element).display, position: getComputedStyle(element).position, margin: getComputedStyle(element).margin, padding: getComputedStyle(element).padding } : { selector }; }),
    },
    focus: active ? {
      tag: active.tagName,
      className: String(active.className),
      text: (active.textContent || '').trim().slice(0, 120),
      focusVisible: active.matches(':focus-visible'),
      outline: activeStyle.outline,
      outlineWidth: activeStyle.outlineWidth,
      outlineStyle: activeStyle.outlineStyle,
      outlineColor: activeStyle.outlineColor,
      rect: rect(active),
    } : null,
    overflowingElements: all.filter((element) => visible(element) && element.scrollWidth > element.clientWidth + 1).slice(0, 20).map((element) => ({
      tag: element.tagName,
      className: String(element.className),
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
      overflowX: getComputedStyle(element).overflowX,
      rect: rect(element),
    })),
    remoteEvents,
    observedAt: Date.now(),
    elapsedFromFirstRemoteCallMs: firstRemoteCall ? Date.now() - firstRemoteCall.at : 0,
    pendingRemoteCalls,
    previewError: window.__previewError,
  };
})()`;
