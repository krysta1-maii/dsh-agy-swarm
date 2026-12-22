const workers = [
  {
    name: 'ui-designer', displayName: '界面设计', role: 'designer', group: 'product', cwd: 'D:\\pi\\wt-ui',
    brief: '审查桌面设置页的信息层级、间距、响应式布局与键盘可访问性，并给出可验收的设计建议。',
    provider: 'gateway', model: 'moma/kimi-k3.1-pro', reasoningEffort: 'max',
  },
  {
    name: 'ui-implementer', displayName: '前端实现', role: 'frontend', group: 'product', cwd: 'D:\\pi\\wt-ui',
    brief: '实现 React 客户端布局，覆盖 560px 窄屏、加载失败、保存反馈和 focus-visible 状态。',
    provider: 'gateway', model: 'moma/kimi-k3.1-pro', reasoningEffort: 'max',
  },
  {
    name: 'ui-verifier', displayName: '独立验收', role: 'reviewer', group: 'product', cwd: 'D:\\pi\\wt-preview',
    brief: '独立复核 UI 变更，运行截图与交互检查，逐条给出通过或返工结论。',
    provider: 'moma', model: 'moma/deepseek-latest-flash', reasoningEffort: 'high',
  },
  {
    name: 'api-builder', displayName: '接口实现', role: 'backend', group: 'engine', cwd: 'D:\\pi\\wt-api',
    brief: '实现并验证远端接口、错误边界和 15 秒超时降级，保持向后兼容。',
    provider: 'gateway', model: 'moma/kimi-k3.1-pro', reasoningEffort: 'max',
  },
  {
    name: 'quality-reviewer', displayName: '质量复核', role: 'reviewer', group: 'engine', cwd: 'D:\\pi\\wt-audit',
    brief: '审查配置归一化与团队路由，执行回归测试并记录可复现证据。',
    provider: 'moma', model: 'moma/deepseek-latest-flash', reasoningEffort: 'max',
  },
  {
    name: 'docs-publisher', displayName: '文档发布', role: 'docs', group: 'release', cwd: 'D:\\pi\\wt-docs',
    brief: '整理中文交付文档，核对截图、命令和提交哈希，准备 Confluence 发布材料。',
    provider: 'moma', model: 'moma/deepseek-latest-flash', reasoningEffort: 'high',
  },
];

const roles = [
  // label 作为中文 displayName 注入成员，用于验证「显示名只影响 UI」。
  ['designer', 'ui-designer', '界面设计', '审查设置页和会话页的布局与可访问性。'],
  ['frontend', 'ui-implementer', '前端实现', '实现 React 布局、交互和响应式样式。'],
  ['reviewer', 'quality-reviewer', '独立验收', '运行测试与截图检查，给出独立 verdict。'],
  ['backend', 'api-builder', '接口实现', '实现宿主接口、异常处理和兼容性降级。'],
  ['docs', 'docs-publisher', '文档发布', '编写交付文档并准备发布材料。'],
].map(([id, alias, label, brief]) => ({ id, alias, label, brief }));

const providerModels = Object.fromEntries(['gateway', 'moma'].map((provider) => [provider, {
  provider,
  models: [
    { id: 'moma/kimi-k3.1-pro', name: 'Kimi K3.1 Pro', description: '复杂协作、设计与多步验收' },
    { id: 'moma/deepseek-latest-flash', name: 'DeepSeek Latest Flash', description: '独立验证、检索与轻量任务' },
  ],
}]));

export function createOptions() {
  return {
    taskTypes: [
      { id: 'frontend', label: '前端与体验', keywords: ['前端', '界面', '按钮', '样式', '截图', '可访问性'] },
      { id: 'release', label: '接口与发布', keywords: ['接口', '测试', '配置', '文档', '发布', 'Confluence'] },
    ],
    roles,
    teamTemplates: [
      { id: 'ui', label: '界面交付三人组', taskTypes: ['frontend'], roles: ['designer', 'frontend', 'reviewer'] },
      { id: 'ship', label: '接口发布三人组', taskTypes: ['release'], roles: ['backend', 'reviewer', 'docs'] },
    ],
    providers: [{ id: 'gateway', name: '网关' }, { id: 'moma', name: '移动云' }],
    currentSettings: { provider: 'gateway', model: 'moma/kimi-k3.1-pro', reasoningEffort: 'max' },
    providerModels,
    reasoningEfforts: ['low', 'medium', 'high', 'max'],
    pluginVersion: '0.6.4',
  };
}

export function createConfig() {
  return {
    autoAssign: true,
    quietMs: 250,
    blockedModels: ['gateway/moma/deepseek-latest-flash'],
    maxWorkersPerRound: 8,
    rules: [
      {
        id: 'rule-frontend-ui', name: '前端体验交付', keywords: ['界面', '按钮', '截图'],
        taskTypes: ['frontend'], workers: ['ui-designer', 'ui-implementer', 'quality-reviewer']
          .map((name) => ({ ...workers.find((worker) => worker.name === name) })),
      },
      {
        id: 'rule-release-docs', name: '接口、质量与发布', keywords: ['接口', '测试', '发布'],
        taskTypes: ['release'], workers: ['api-builder', 'quality-reviewer', 'docs-publisher']
          .map((name) => ({ ...workers.find((worker) => worker.name === name) })),
      },
    ],
    workers: workers.map((worker) => ({ ...worker })),
  };
}

export function createBoard() {
  // 五条真实形态的工作线，覆盖通过、待评审、进行中和已退出成员。
  const activeWorkers = workers.slice(0, 5).map((worker, index) => {
    const member = {
      id: `agent-${worker.name}`, name: worker.name, role: 'worker', displayName: worker.displayName,
      state: index === 4 ? 'working' : 'waiting', started: `2026-12-08T08:0${index + 1}:00.000Z`,
      brief: worker.brief, report: [7, 8, 9, 13, 0][index], verdict: ['pass', 'pass', 'pass', 'pending', null][index],
      reviewer: 'coordinator', route: { provider: worker.provider, model: worker.model, reasoningEffort: worker.reasoningEffort },
      group: worker.group, cwd: worker.cwd,
    };
    // 覆盖常见的继承路径：这两个成员实际运行协调者模型，不能按名字借其他模型立绘。
    if (['ui-verifier', 'quality-reviewer'].includes(worker.name)) delete member.route;
    return member;
  });
  const exited = ['former-designer', 'former-docs'].map((name, index) => ({
    id: `agent-${name}`, name, role: 'worker', state: 'killed', report: 0, verdict: null,
    brief: index ? '早期文档草稿已归档，由文档工作线接管。' : '早期视觉探索已完成并退出当前工作线。',
    route: { provider: 'moma', model: 'moma/deepseek-latest-flash', reasoningEffort: 'high' },
  }));
  return {
    version: 3, id: 'session-preview', sessionId: 'session-preview',
    title: '鲸群插件 UI 与配置可靠性验收',
    objective: '以静态数据复核概览、讨论板、成员目录、圆形关系图回放和设置页；不连接真实 DSH，覆盖窄屏与宽屏布局。',
    phase: 'active',
    members: [{
      displayName: '协调者',
      id: 'agent-coordinator', name: 'coordinator', role: 'coordinator', state: 'working',
      started: '2026-12-08T08:00:00.000Z', brief: '拆解目标、协调团队并整合最终交付。',
      route: { provider: 'gateway', model: 'moma/kimi-k3.1-pro', reasoningEffort: 'max' },
      group: 'product', cwd: 'D:\\pi\\wt-preview',
    },
    // 监控者故意不填 displayName：预览同时验证「没有显示名时回退到角色名（监控者）」。
    {
      id: 'agent-monitor', name: 'monitor', role: 'monitor', state: 'waiting',
      started: '2026-12-08T08:00:30.000Z', brief: '全员空闲且目标未完成时提醒协调者。',
      route: { provider: 'moma', model: 'moma/deepseek-latest-flash', reasoningEffort: 'high' },
    }, ...activeWorkers, ...exited],
    posts: [
      { no: 1, from: 'user', to: ['coordinator'], kind: 'goal', text: '完成鲸群会话面板重构，并给出可复现的测试与截图。', at: '2026-12-08T08:10:00.000Z' },
      { no: 2, from: 'coordinator', to: ['ui-designer'], kind: 'brief', text: '[task] 设计四页签信息架构\n验收：375/800/1200 宽度均无横向溢出。', at: '2026-12-08T08:11:00.000Z' },
      { no: 3, from: 'coordinator', to: ['ui-implementer'], kind: 'brief', text: '[task] 实现角色头像与讨论板卡片\n验收：头像清晰，消息保留 #编号定位。', at: '2026-12-08T08:12:00.000Z' },
      { no: 4, from: 'coordinator', to: ['api-builder'], kind: 'brief', text: '[task] 核对 Remote 契约与设置入口\n验收：不改端点，入口 order 为 12。', at: '2026-12-08T08:13:00.000Z' },
      { no: 5, from: 'coordinator', to: ['quality-reviewer'], kind: 'brief', text: '[task] 独立运行测试与浏览器截图。', at: '2026-12-08T08:14:00.000Z' },
      { no: 6, from: 'coordinator', to: ['docs-publisher'], kind: 'brief', text: '[task] 编写中文结构、头像和验证说明。', at: '2026-12-08T08:15:00.000Z' },
      { no: 7, from: 'ui-designer', to: ['coordinator'], kind: 'report', text: '[done] 信息架构已交付\n> 白底卡片与浅米色页面底色\n页签使用 `aria-selected` 标识当前页。', at: '2026-12-08T08:16:00.000Z' },
      { no: 8, from: 'ui-implementer', to: ['coordinator'], kind: 'report', text: '[done] 角色立绘头像已接入\n• 协调者跟随主会话模型\n• 成员按名称稳定哈希', at: '2026-12-08T08:17:00.000Z' },
      { no: 9, from: 'api-builder', to: ['coordinator'], kind: 'report', text: '[done] 十二个 Remote endpoint 描述符保持不变。', at: '2026-12-08T08:18:00.000Z' },
      { no: 10, from: 'coordinator', to: ['ui-designer'], kind: 'review', text: '[pass] 三档宽度布局检查通过。', at: '2026-12-08T08:19:00.000Z' },
      { no: 11, from: 'coordinator', to: ['ui-implementer'], kind: 'review', text: '[pass] 头像、消息卡片与定位检查通过。', at: '2026-12-08T08:20:00.000Z' },
      { no: 12, from: 'coordinator', to: ['api-builder'], kind: 'review', text: '[pass] 契约与入口检查通过。', at: '2026-12-08T08:21:00.000Z' },
      { no: 13, from: 'quality-reviewer', to: ['coordinator'], kind: 'report', text: '[done] 测试与截图已生成，等待最终独立复核。', at: '2026-12-08T08:22:00.000Z' },
      { no: 14, from: 'docs-publisher', to: ['coordinator'], kind: 'post', text: '正在核对文档中的文件清单和验证命令。', at: '2026-12-08T08:23:00.000Z' },
      { no: 15, from: 'monitor', to: ['coordinator'], kind: 'monitor', text: 'All members are quiet while the swarm is open. Inspect the board, follow up on missing reports and reviews.', at: '2026-12-08T08:24:00.000Z' },
    ],
  };
}

export function createTimeline() {
  const createdAt = Date.parse('2026-12-08T08:10:00.000Z');
  const task = (id, parent, title, status, done) => ({
    id, parent, title, description: `${title}的演示任务。`, status, done,
    timeShare: 1, remaining: status === 'done' ? 0 : done[1] - done[0], mode: 'serial',
    note: '', details: '', priority: null, createdAt, updatedAt: createdAt + 60000, history: [],
  });
  return {
    trees: [
      {
        id: 'tree-ui-release', title: '鲸群插件 UI 与配置可靠性验收',
        description: '概览、交互、兼容性与发布证据的当前任务树。', createdAt,
        tasks: [
          task('ui-root', null, '界面与交互验收', 'active', [5, 8]),
          task('ui-hierarchy', 'ui-root', '信息层级与导航', 'done', [1, 1]),
          task('ui-responsive', 'ui-root', '窄屏布局与溢出巡检', 'active', [2, 3]),
          task('ui-keyboard', 'ui-root', '键盘操作与焦点顺序', 'done', [2, 2]),
          task('ui-empty', 'ui-root', '加载、空态与错误反馈', 'pending', [0, 2]),
          task('release-root', null, '发布与回归', 'active', [4, 6]),
          task('release-contract', 'release-root', 'Host 接口契约核对', 'done', [3, 3]),
          task('release-browser', 'release-root', '真实浏览器截图复核', 'active', [1, 2]),
          task('release-blocker', 'release-root', '处理发布阻断项', 'blocked', [0, 1]),
        ],
      },
      {
        id: 'tree-legacy-audit', title: '旧版兼容性巡检',
        description: '已完成的历史兼容性检查。', createdAt: createdAt - 86400000,
        tasks: [
          task('legacy-layout', null, '旧版布局回归', 'done', [3, 3]),
          task('legacy-navigation', null, '旧版导航回归', 'done', [2, 2]),
        ],
      },
      {
        id: 'tree-next-release', title: '下一版发布候选',
        description: '尚未开始的后续发布检查。', createdAt: createdAt + 86400000,
        tasks: [task('next-smoke', null, '安装与升级冒烟测试', 'pending', [0, 3])],
      },
    ],
    annotations: [], activeTreeId: 'tree-ui-release', reports: [], error: null,
  };
}

export function createPreviewData() {
  return { config: createConfig(), options: createOptions(), board: createBoard(), timeline: createTimeline() };
}
