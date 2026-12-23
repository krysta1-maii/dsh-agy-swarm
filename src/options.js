import { DEFAULT_MAX_WORKERS_PER_ROUND } from './config.js'

const locale = (zh, en) => Object.freeze({ zh, en })

export const TASK_TYPES = Object.freeze([
  { id: 'frontend', label: locale('前端', 'Frontend'), description: locale('界面布局、交互与响应式样式', 'Pages, interaction and responsive styling'),
    keywords: ['前端', 'frontend', 'UI', 'UE', 'UX', '界面', '页面', '配置页面', '设置页', '样式', '按钮', '布局', '错位', '配色', '间距', '交互', '响应式', '组件', 'CSS', '界面丑'] },
  { id: 'backend', label: locale('后端', 'Backend'), description: locale('接口、服务与数据处理', 'APIs, services and data logic'),
    keywords: ['后端', 'backend', 'API', '接口'] },
  { id: 'debug', label: locale('调试修复', 'Debugging'), description: locale('复现问题、定位原因并修复', 'Reproduce, diagnose and fix bugs'),
    keywords: ['调试', '修复', 'bug', 'debug'] },
  { id: 'refactor', label: locale('重构优化', 'Refactoring'), description: locale('整理结构与性能，保持行为不变', 'Clean up structure and performance safely'),
    keywords: ['重构', '优化', 'refactor', '性能'] },
  { id: 'testing', label: locale('测试验收', 'Testing'), description: locale('补充用例、回归检查与验收', 'Test coverage, regression and verification'),
    keywords: ['测试', '验收', 'test', '回归'] },
  { id: 'docs', label: locale('文档', 'Documentation'), description: locale('编写说明、教程与 README', 'Guides, tutorials and README docs'),
    keywords: ['文档', 'docs', 'README', '说明'] },
  { id: 'research', label: locale('调研', 'Research'), description: locale('搜集资料、对比方案与选型', 'Evidence gathering and option comparison'),
    keywords: ['调研', '研究', 'research', '选型'] },
  { id: 'security', label: locale('安全', 'Security'), description: locale('排查权限、输入边界与安全风险', 'Input boundaries, auth and risk checks'),
    keywords: ['安全', 'security', '漏洞', '审计'] },
].map(item => Object.freeze(item)))

export const ROLES = Object.freeze([
  { id: 'developer', alias: 'developer', label: locale('通用开发', 'Developer'), description: locale('完成明确功能并自检', 'Implement a focused task and self-check'),
    brief: locale('负责分配给你的实现任务。先确认范围和约束，只修改职责内的文件；完成后只运行本次改动相关的检查，交付变更摘要、文件路径和实际验证结果。', 'Own the assigned implementation. Confirm scope and constraints, change only files within your responsibility, run only the checks this change needs, and deliver a summary with file paths and actual verification results.') },
  { id: 'frontend', alias: 'frontend', label: locale('前端工程师', 'Frontend engineer'), description: locale('负责页面、交互与无障碍体验', 'Build UI, interaction and accessibility'),
    brief: locale('负责前端界面与交互实现，覆盖响应式、键盘操作和可访问性。只修改职责内的前端文件，交付变更说明、涉及路径以及实际运行的构建或测试结果。', 'Own frontend UI and interaction, including responsive layout, keyboard operation and accessibility. Change only assigned client files and deliver changes, paths and the build or test results you actually ran.') },
  { id: 'backend', alias: 'backend', label: locale('后端工程师', 'Backend engineer'), description: locale('负责接口、服务与数据逻辑', 'Build APIs, services and data logic'),
    brief: locale('负责后端接口、业务逻辑与数据处理。明确边界条件和错误处理，只修改职责内的文件；交付接口或行为变化、涉及路径及实际验证结果。', 'Own backend APIs, business logic and data handling. Cover boundary conditions and errors, change only assigned files, and deliver behavior changes, paths and actual verification results.') },
  { id: 'debugger', alias: 'debugger', label: locale('调试专家', 'Debugger'), description: locale('复现问题并定位根因', 'Reproduce bugs and pinpoint root causes'),
    brief: locale('负责复现和定位问题，先给出可验证的根因证据，再做最小修复并补充回归检查。交付复现步骤、根因、修复路径和测试结果。', 'Reproduce and diagnose the issue. Establish evidence for the root cause before making a minimal fix and adding regression coverage. Deliver reproduction steps, root cause, changed paths and test results.') },
  { id: 'refactorer', alias: 'refactorer', label: locale('重构工程师', 'Refactoring engineer'), description: locale('整理结构并保持原有行为', 'Improve structure without changing behavior'),
    brief: locale('负责在保持既有行为和兼容性的前提下改善结构或性能。先识别约束与回归风险，交付重构说明、涉及路径以及对比或回归验证结果。', 'Improve structure or performance without changing existing behavior or compatibility. Identify constraints and regression risks first; deliver the rationale, paths and comparison or regression results.') },
  { id: 'tester', alias: 'tester', label: locale('测试工程师', 'Test engineer'), description: locale('补充边界与回归测试', 'Run focused boundary and regression tests'),
    brief: locale('只针对本次改动设计并运行最小必要用例，覆盖正常、边界和失败路径；不重跑已通过的全量套件，除非简报明确要求。不修改生产实现迎合用例；交付用例、命令、结果与未覆盖风险。', 'Design and run only the minimum tests this change needs: normal, boundary and failure paths. Do not repeat an already-green full suite unless the brief asks for it. Never weaken production code to fit a test. Deliver cases, commands, results and uncovered risks.') },
  { id: 'reviewer', alias: 'reviewer', label: locale('代码评审', 'Code reviewer'), description: locale('核对改动范围、兼容性与证据', 'Check scope, compatibility and test evidence'),
    brief: locale('只评审本次改动：对照简报验收项检查覆盖与兼容性，复核实际测试证据。只报能定位、可复现的缺陷（文件:行号 + 观察到的行为），建议标为非阻塞；不复核无关的历史事实（哈希、版本号、整包重装）。没有问题时写明已检查范围与残余风险。', 'Review only this change against its brief’s acceptance checks. Report only locatable, reproducible defects (file:line plus observed behaviour); mark suggestions non-blocking. Do not re-check unrelated facts such as hashes, version strings or reinstalls. If nothing is wrong, state the inspected scope and residual risk.') },
  { id: 'docs', alias: 'docs', label: locale('文档工程师', 'Documentation writer'), description: locale('编写与实现一致的说明文档', 'Write accurate user and developer docs'),
    brief: locale('负责与实现一致的用户或开发文档，核对入口、参数、示例和限制。只修改分配的文档，交付变更路径、内容摘要和事实核对结果。', 'Write user or developer documentation that matches the implementation. Verify entry points, parameters, examples and limitations. Change only assigned docs and deliver paths, a summary and fact-check results.') },
  { id: 'researcher', alias: 'researcher', label: locale('调研员', 'Researcher'), description: locale('查证资料并对比可选方案', 'Gather sources and compare options'),
    brief: locale('负责调研和方案对比，优先使用权威来源并记录日期与链接。区分事实、推断和建议，交付结论、关键证据、权衡及未解决问题。', 'Research and compare options using authoritative, dated and linked sources. Separate facts, inference and recommendations; deliver conclusions, evidence, tradeoffs and open questions.') },
  { id: 'security', alias: 'security', label: locale('安全工程师', 'Security engineer'), description: locale('检查鉴权、输入边界与风险', 'Check auth, input boundaries and risks'),
    brief: locale('只审查本次改动触及的输入边界、鉴权、数据暴露和滥用路径，沿用已有结论，不重做全量审计。只报可复现、能说明影响的问题并给出分级；不执行破坏性验证。没有真实发现时写明未发现与残余风险。', 'Review only the input boundaries, authorization, data exposure and abuse paths this change touches; build on existing conclusions instead of re-running a full audit. Report only reproducible issues with stated impact and severity; never run destructive tests. If nothing real is found, say so and give the residual risk.') },
].map(item => Object.freeze(item)))

export const TEAM_TEMPLATES = Object.freeze([
  { id: 'lean', label: locale('精简协作', 'Lean delivery'), description: locale('1 名开发 + 1 名测试，适合明确的小任务', 'One developer and one tester for a small task'), roles: ['developer', 'tester'], taskTypes: ['debug'] },
  { id: 'fullstack', label: locale('前后端协同', 'Full-stack team'), description: locale('前端、后端、测试与评审同步推进', 'Frontend, backend, testing and review'), roles: ['frontend', 'backend', 'tester', 'reviewer'], taskTypes: ['frontend', 'backend'] },
  { id: 'frontend', label: locale('前端体验', 'Frontend experience'), description: locale('页面实现、交互测试与代码评审', 'UI work, UX testing and code review'), roles: ['frontend', 'tester', 'reviewer'], taskTypes: ['frontend'] },
  { id: 'quality', label: locale('质量交付', 'Quality delivery'), description: locale('开发实现 + 测试、评审与安全核查', 'Implementation with test, review and security checks'), roles: ['developer', 'tester', 'reviewer', 'security'], taskTypes: ['testing', 'security'] },
  { id: 'docs-research', label: locale('文档调研', 'Docs and research'), description: locale('先查证对比，再成稿并复核事实', 'Research, documentation and fact review'), roles: ['researcher', 'docs', 'reviewer'], taskTypes: ['docs', 'research'] },
  { id: 'maintenance', label: locale('维护优化', 'Maintenance'), description: locale('定位问题、整理代码并做回归验证', 'Diagnosis, refactoring, regression and review'), roles: ['debugger', 'refactorer', 'tester', 'reviewer'], taskTypes: ['debug', 'refactor'] },
].map(item => Object.freeze(item)))

export function configurationOptions(config = {}) {
  return structuredClone({ version: 1, taskTypes: TASK_TYPES, roles: ROLES, teamTemplates: TEAM_TEMPLATES,
    blockedModels: config.blockedModels ?? [], maxWorkersPerRound: config.maxWorkersPerRound ?? DEFAULT_MAX_WORKERS_PER_ROUND })
}
