import { defineTool } from '@deepseek-ai/dsh-tools'
import { LEAD, boardText, byName, finish, message, note, plan, report, review, revise } from './board.js'
import { waitWithSignal } from './abort.js'
import { repositoryOf, resolveSeamRepo, rewritesSince, verifySeamCommit } from './seam.js'

const string = (description, required = false) => ({ type: 'string', description, ...(required && { required }) })
/**
 * 协调者会话的工作目录。workingDirectory 服务给的是权威值；取不到时退回宿主进程 cwd，
 * 因为「判断这一轮有没有版本控制」错判成有仓库，比多要一句说明更糟。
 */
function workingDirectoryOf(scope, root) {
  try {
    const service = scope.get?.('workingDirectory')
    if (service && typeof service.get === 'function' && root?.session) return service.get(root.session)
  } catch { /* 服务缺失或该会话没有目录：退回进程 cwd */ }
  return process.cwd()
}

const route = { type: 'object',
  description: 'Optional DSH provider/model for this worker. It must be one of the routes DSH authorizes for child agents (DSH Settings → 允许 Agent 为子智能体选择模型); call list_subagent_models to list them. Omit to use the configured child default or inherit the coordinator.',
  additionalProperties: false, properties: {
  provider: string('DSH provider id.', true), model: string('Exact model id.', true),
  reasoningEffort: string('Optional effort supported by the selected model.'),
} }
const output = { schema: { type: 'string' }, render: (_, text) => [{ type: 'text', text }] }
const lead = ['coordinator'], allRoles = ['coordinator', 'worker', 'verifier']

const coordinatorPolicy = `You coordinate this Whale Pod in the current conversation. Use swarm_assign to name independent workers and publish one self-contained brief per worker. Each brief defines ownership, exclusions, deliverables and acceptance checks. Declare each worker's files with owns: ownership may not overlap a live member, and the batch is rejected if it does, so parallel workers never edit the same file. Keep acceptance checks to the few behaviours that actually prove the work: a check that restates facts the artifact already carries (version strings, file hashes) only makes the verifier redo work. When two workers share an interface, an end-to-end cross-module smoke cannot be satisfied from one branch, so it does not belong in any worker's acceptance checks — keep the per-worker check to its own interface contract instead, and place the smoke on the merged line. The duty resolves to exactly one role at run time: if this batch has a verifier, merge first and then ask it on the board for the smoke on the merge commit, waiting for its finding — it posts the result itself and never files it as a changes review against a worker whose own checks passed, because the integration, not the worker, is what failed; with no separate verifier you run it yourself and record it as self-verified in your finish summary — never as an independent pass. Name the merge commit you ran it on. Give it a large-magnitude or boundary case: on tame inputs two different implementations often agree and the smoke proves nothing. Failing it blocks the round, not the worker: a worker whose own checks passed stays verified — it is the integration that is not done, and you may not report the combination as working. Not running it is not a neutral state either: an unrun smoke leaves the integration unproven, so you may not report the combination as working while it is missing. The duty needs someone alive to answer, so retire members only after the merged check is done and its merge commit is on the board — a retired member cannot be asked, and a review signed before retirement does not count. Write each acceptance command with the absolute repo path it must run in (a bare "git diff" fails when the session cwd is not a repository) and, when the result depends on it, the commit you expect. Every worker and verifier you start runs in a fresh context and never sees this conversation, so its brief must carry everything it needs. When the work seems to need what this conversation already knows, summarize that into the brief instead of forking the context — you know what you left out, and a fork hands over your own reasoning along with your mistakes. Never treat an opinion from a forked context as independent verification: it read your thinking, not only the artifacts. Your prose and your acceptance checks are two descriptions of one contract: when they disagree, fix the brief or rule on the conflict — never leave a worker to guess which one you meant, and treat the checks as what will actually be run. Parallel work runs in isolated worktrees (isolated: true); you merge each branch into the main line only after its verifier passes. Require the worker's report to name its branch and commit, and check that commit is actually on that branch before merging — a clean working tree is not delivery, and a branch still sitting on its base commit means nothing was committed. In a shared directory (no branch per worker) you commit the verified work yourself before finishing, otherwise the round ends with every change still uncommitted; that commit is also the merged line the cross-module smoke runs on, so name it when you ask for or run the smoke. When you commit there, stage only the paths those workers own and never git add -A; never --amend, git reset, rebase or checkout -- either — in a shared tree those rewrite history other agents are standing on, and a reset can silently erase a commit whose author does not know it is gone. Use git show --stat <sha> to state a scope, never base..HEAD. That commit is also why a round that creates or changes files needs a repository before it starts: run git init (and make the first commit) first, because without one nothing this pod relies on — per-worker commits, the merged-line smoke, ownership conflicts — can apply. A round that finishes in a directory with no repository must say why it needed none. When a review catches a shortcut — a weakened assertion, a skipped test, evidence that no longer matches the snapshot — write it into the repository's CI as a hard guard rather than fixing only that one instance.
The runtime assigns independent verifiers. Route questions through swarm_post; use the revise action of swarm_manage when acceptance criteria change. End your turn between reports so the user can steer. When idle, do not poll. Use swarm_finish only after every retained worker has a current pass. Tell the user what was verified, what was retired and what remains uncertain. The user can inspect /swarm board.`

export function registerSwarmTools(ctx, rt, { mode, auto } = {}) {
  // DSH assembles the first tool set and system prompt before recording user/message.
  const firstStep = new Set(['swarm_board', 'swarm_assign'])
  const definitions = new Map()
  const available = (agent, name, roles) => {
    if (!agent?.session || rt.closed || ctx.agents.get(agent.id) !== agent) return false
    const found = rt.locate(agent)
    if (found?.board.phase === 'active') return found.member.state !== 'killed' && roles.includes(found.member.role)
    return firstStep.has(name) && agent.session.header.origin !== 'subagent' && mode?.enabled(agent.session) === true
  }
  function register(name, description, roles, parameters, execute) {
    const tool = defineTool({ name, description, parameters, output,
      async execute(args, exec) {
        exec.signal.throwIfAborted()
        const pending = auto?.waitForStart(exec.agent)
        if (pending) {
          const opened = await waitWithSignal(exec.signal, () => pending)
          if (!opened?.board || !rt.current(exec.agent, opened.board.id)) throw new Error('The requested Whale Pod round changed. Read the board again.')
        }
        exec.signal.throwIfAborted()
        return execute(args, rt.require(exec.agent, roles), exec.signal)
      },
    })
    const visible = agent => available(agent, name, roles)
    definitions.set(name, { tool, visible })
    if (typeof ctx.tools.include !== 'function') ctx.tools.register(tool, { when: ({ agent }) => visible(agent) })
  }

  register('swarm_assign', 'Publish a batch of named, disjoint assignments and start their workers in parallel. An independent verifier is assigned per group of up to four workers.',
    lead, {
      title: string('Short public title of the Whale Pod.'),
      workers: { type: 'array', required: true, items: { type: 'object', additionalProperties: false, properties: {
        name: string('Unique lowercase handle, e.g. docs or fix-1.', true),
        displayName: string('Optional human label shown in the UI, e.g. 文档发布. Does not affect @mentions.'),
        brief: string('Self-contained task, allowed scope, exclusions and acceptance criteria.', true),
        group: string('Optional shared handle, e.g. fixes.'), cwd: string('Optional existing checkout directory.'),
        isolated: { type: 'boolean', description: 'Have this worker create or enter a dedicated Git worktree with the native enter_worktree tool before working.' },
        owns: { type: 'array', items: { type: 'string' },
          description: 'Files or directories this worker owns, e.g. ["src/board.js","test/board.test.js"]. Ownership must not overlap any other live member: the batch is rejected, so parallel workers never edit the same file. A path covers everything under it.' },
        acceptance: { type: 'array', items: { type: 'object', additionalProperties: false, properties: {
          command: string('Exact command the verifier can run, including the absolute repo path (git -C <repo> … when relevant) and, if the result depends on it, the commit it is expected at.', true),
          expect: string('The output or exit condition that proves it, e.g. "gap: 17" or "exit 0".', true),
        } }, description: 'Executable acceptance checks. The verifier runs exactly these and compares output instead of inventing its own checks. Name the repo path explicitly: a bare "git diff" fails when the session cwd is not a repository. Prefer one or two that prove the behaviour; do not restate version strings or hashes.' },
        route,
      } } },
      verifier_route: { ...route, description: 'Optional DSH provider/model for the independent verifier. It must be one of the routes DSH authorizes for child agents (DSH Settings → 允许 Agent 为子智能体选择模型); call list_subagent_models to list them. Omit to use the configured child default or inherit the coordinator.' },
      verifier_display_name: string('Optional human label for the auto-assigned verifier, e.g. 体验验收. Defaults to "验收 · <first worker label>". Does not affect @mentions.'),
      verify: { type: 'string', enum: ['auto', 'self', 'separate'],
        description: 'Who verifies. auto (default) assigns an independent verifier only from three workers up, and otherwise has the coordinator review the report itself; self always has the coordinator review and saves a whole agent; separate always assigns one independent verifier per four workers.' },
      no_repo_reason: string('Required when the session working directory is not a git repository: why this round needs no version control. Recorded on the board.'),
    }, async (args, { root, board }, signal) => {
      if (args.workers.some(w => w.isolated) && !ctx.tools.get('enter_worktree', root)) {
        throw new Error('Enable DSH’s worktree bundle or assign an existing isolated checkout with cwd.')
      }
      // 派活时就检查，而不是等到收队：一整夜的项目开发可以在没有版本控制的目录里跑完，
      // 事后没有 diff、回滚或提交可查（真实发生过）。这里不猜「像不像写代码」，
      // 而是要求拿不到仓库时显式交代——派活前正是协调者唯一知道「这轮会不会落文件」的时刻。
      const workdir = workingDirectoryOf(ctx, root)
      const repoReason = String(args.no_repo_reason ?? '').trim()
      if (!repositoryOf(workdir) && repoReason.length < 8) {
        throw new Error(workdir + ' is not a git repository. Everything this pod relies on — per-worker commits, '
          + 'the merged-line smoke, ownership conflict checks — is built on one, and a round that writes files without it '
          + 'leaves nothing to review or roll back. Run git init and make the first commit before assigning, '
          + 'or pass no_repo_reason (at least 8 characters) saying why this round needs none.')
      }
      // worker 的 cwd 可以指到协调者目录之外：那等于在没有版本控制的地方干活，
      // 而协调者那一侧的检查会显得一切正常。派活时就把它挡掉。
      const strays = args.workers.filter(worker => worker.cwd && !repositoryOf(worker.cwd))
      if (strays.length) {
        throw new Error('These workers would work outside any git repository: '
          + strays.map(worker => worker.name + ' -> ' + worker.cwd).join(', ')
          + '. Their output would be unversioned; give them a cwd inside a repository, or initialize one there first.')
      }
      const routes = [args.verifier_route, ...args.workers.map(w => w.route)].filter(Boolean)
      const unique = new Map(routes.map(r => [JSON.stringify([r.provider, r.model, r.reasoningEffort]), r]))
      await Promise.all([...unique.values()].map(r => rt.validateRoute(root, r, signal)))
      const needsDefault = !args.verifier_route || args.workers.some(worker => !worker.route)
      const defaultSelection = needsDefault ? await rt.resolveDefaultRoute(root, signal) : { origin: 'inherited' }
      signal.throwIfAborted()
      const current = rt.current(root, board.id)
      if (!current) throw new Error('The Whale Pod changed while preparing the assignments.')
      // Default-route preflight is another await: close the explicit-route authorization window.
      for (const route of unique.values()) rt.assertRouteAuthorized(root, route)
      const delta = plan(current, args, defaultSelection.route, defaultSelection.origin)
      // plan() stays pure; reject the complete batch before the first board write or activation.
      rt.validateAssignments(current, delta)
      await rt.publish(root, board.id, delta)
      return 'Assigned ' + delta.add.map(m => '@' + m.name).join(', ') + '. End the turn while waiting for mentions.'
        + (args.workers.some(w => w.isolated && !w.cwd)
          ? ' Isolated worktrees are based on the session cwd. If the session cwd is not a Git repository, reassign with cwd=<checkout path>.' : '')
    })

  register('swarm_board', 'Read the public roster, review status and ordered posts. Use after to continue a page.',
    allRoles, { after: { type: 'integer', description: 'Read posts after this number, starting at 0.' },
      member: string('Optional member filter, without @.') },
    (args, { board }) => boardText(board, args))

  register('swarm_post', 'Post publicly. @name, @group and @all wake recipients. Set to explicitly when the message quotes a literal @handle.',
    allRoles, { text: string('Public message.', true), to: { type: 'array', items: { type: 'string' },
      description: 'Explicit handles. An empty array publishes without waking anyone.' } },
    async (args, { root, board, member }) => {
      const n = board.posts.length + 1
      await rt.publish(root, board.id, message(board, member.name, args.text, args.to))
      return 'Posted #' + n
    })

  register('swarm_report', 'Submit work completed for the exact numbered assignment you received. After a revision, complete the replacement brief before reporting.',
    ['worker'], { brief: { type: 'integer', description: 'Required for new assignments and every revision. Use the post number of the assignment you completed.' },
      evidence: string('Result and reproducible verification evidence.', true) },
    async (args, { root, board, member }) => {
      const n = board.posts.length + 1
      await rt.publish(root, board.id, report(board, member, args.evidence, args.brief))
      return `Report #${n} submitted to @${member.reviewer}. End this turn to wait for feedback.`
    })

  register('swarm_review', 'Record your independent check of one exact report. changes wakes the author; pass updates the coordinator.',
      ['verifier', 'coordinator'], { worker: string('Worker handle without @.', true), report: { type: 'integer', required: true,
      description: 'Current numbered report checked.' }, verdict: { type: 'string', enum: ['changes', 'pass'], required: true },
      evidence: string('What you inspected or ran, actual outcome, and specific defects if any. A verdict with no substance ("ok", "done") cannot be told apart from a rubber stamp.', true),
      residualRisk: string('Required. The one risk you did NOT cover — what a reader should still doubt after your pass. Naming it is what keeps a pass honest.', true) },
      async (args, { root, board, member }) => {
      await rt.publish(root, board.id, review(board, member, args))
      return 'Recorded ' + args.verdict + ' for #' + args.report
    })

  register('swarm_manage', 'Replace a worker’s brief (revise invalidates prior approval), retire a member, or change a waiting member’s authorized DSH model.',
    lead, { action: { type: 'string', enum: ['revise', 'remove', 'model'], required: true }, member: string('Member handle without @.', true),
      brief: string('Complete replacement brief for revise.'),
      owns: { type: 'array', items: { type: 'string' },
        description: 'For revise: replace this worker’s file ownership. Rejected when it collides with another live member. Omit to keep the current ownership.' },
      acceptance: { type: 'array', items: { type: 'object', additionalProperties: false, properties: {
        command: string('Exact command the verifier can run, including the absolute repo path.', true),
        expect: string('The output or exit condition that proves it.', true),
      } }, description: 'For revise: replace the executable acceptance checks. The verifier is told the previous commands are void. Omit to keep the current checks.' },
      void_reports: { type: 'boolean',
        description: 'For remove: retire even though this worker still has an unreviewed report. The report is voided explicitly and recorded on the board — review it first when you can.' },
      route },
    async (args, { root, board }, signal) => {
      if (args.action === 'revise') {
        await rt.publish(root, board.id, revise(board, LEAD, byName(board, args.member), args.brief, undefined,
          { owns: args.owns, acceptance: args.acceptance }))
      }
      else if (args.action === 'remove') await rt.remove(root, board, args.member, { voidReports: args.void_reports === true })
      else await switchModel(rt, root, board, args.member, args.route, signal, false)
      return 'Updated @' + args.member
    })

  register('swarm_finish', 'Close the Whale Pod after independent verification of each current worker report. Then present the result to the user.',
    lead, {
      summary: string('Verified outcome and any remaining limitations.', true),
      seam_commit: string('For multi-worker rounds: the merge commit the cross-module smoke ran on (7-40 hex).'),
      seam_command: string('For multi-worker rounds: the exact smoke command that was run.'),
      seam_output: string('For multi-worker rounds: its actual output.'),
      seam_self_verified: { type: 'boolean',
        description: 'Set when no separate verifier existed and you ran the smoke yourself, so it is recorded as self-verified rather than an independent pass.' },
      seam_skip_reason: string('Only when no cross-module seam applies at all: why. Recorded on the board.'),
      seam_repo: string('Absolute path of the repository the merge commit lives in. Needed when the round happened outside the session cwd; the commit is checked against it.'),
      no_repo_reason: string('Required when the session working directory is not a git repository: why this round needs no version control. Recorded on the board.'),
      rewrite_reason: string('Required when this round reset or amended commits: why that was deliberate. Recorded on the board.'),
    }, (args, { root, board }) => {
      // 没有仓库时，「worker 必须提交」「合并线冒烟」「owns 冲突检测」全都无处落地——
      // 一整夜的项目开发可以就这么裸奔过去（真实发生过）。这里不猜「像不像项目开发」，
      // 而是要求显式交代：工作目录不是 git 仓库时，收队必须说明为什么不需要版本控制，
      // 理由进板史。研究类回合只需一句话；真在写代码的回合就必须仓促撒谎，而那会被记下来。
      const cwd = workingDirectoryOf(ctx, root)
      const repo = repositoryOf(cwd)
      const noRepoReason = String(args.no_repo_reason ?? '').trim()
      if (!repo && !noRepoReason) {
        throw new Error(`This round worked in ${cwd}, which is not a git repository. Nothing this round changed is versioned: `
          + 'no diff to review, no rollback, and the commit discipline the pod relies on cannot apply. '
          + 'Run git init (and make the first commit) before finishing if this round created or changed files; '
          + 'if it genuinely needed no version control, say so with no_repo_reason and that statement is recorded on the board.')
      }
      if (!repo && noRepoReason.length < 8) {
        throw new Error('Explain why this round needed no repository, in at least 8 characters.')
      }
      // 协调者的目录是仓库，不代表干活的地方也是：worker 的 cwd 可以指到仓库外。
      // 那种情况下「有版本控制」只是协调者那一侧的表象，实际产物依然无处落地。
      const strayCwds = board.members
        .filter(member => member.role === 'worker' && member.state !== 'killed' && member.cwd)
        .filter(member => !repositoryOf(member.cwd))
        .map(member => '@' + member.name + ' -> ' + member.cwd)
      if (strayCwds.length) {
        throw new Error('These workers were working outside any git repository: ' + strayCwds.join(', ')
          + '. Their output is unversioned even though the session directory may be a repository; '
          + 'give them a cwd inside it, or initialize a repository there and make the first commit.')
      }
      // reflog 里出现 reset / amend，就是「有人改写了别人脚下的历史」的形状——
      // 真实事故里，一个 worker 的提交被抹掉而作者并不知道。只读检查，不装 hook。
      const roundStart = board.posts?.[0]?.at
      const rewrites = repo ? rewritesSince(repo, roundStart) : []
      const rewriteReason = String(args.rewrite_reason ?? '').trim()
      if (rewrites.length && rewriteReason.length < 8) {
        throw new Error('This round rewrote history in ' + repo + ': '
          + rewrites.map(item => item.sha + ' ' + item.action).join('; ')
          + '. In a shared tree that can erase a commit whose author does not know it is gone. '
          + 'Say why with rewrite_reason (at least 8 characters) if those rewrites were deliberate, '
          + 'or restore the erased commits before finishing.')
      }
      const seam = verifySeamCommit({
        commit: args.seam_commit, command: args.seam_command, output: args.seam_output,
        selfVerified: args.seam_self_verified === true, skipReason: args.seam_skip_reason,
        repo: args.seam_repo, ...(noRepoReason ? { noRepoReason } : {}),
        ...(rewriteReason ? { rewriteReason } : {}),
      }, resolveSeamRepo(board.members, args.seam_repo))
      rt.close(root, board, finish(board, args.summary, seam))
      return 'Whale Pod complete. Deliver the verified summary to the user.'
    })

  // Alpha routes lookups through an included registry. Unscoped catalog reads see all
  // names, scoped reads see only this live agent's tools, including on the first turn.
  if (typeof ctx.tools.include === 'function') ctx.tools.include({
    get(name, agent) {
      const item = definitions.get(name)
      return item && (agent === undefined || item.visible(agent)) ? item.tool : undefined
    },
    getAll(agent) {
      return [...definitions.values()].filter(item => agent === undefined || item.visible(agent)).map(item => item.tool)
    },
  })
  ctx.systemPrompt.section({ name: 'agy-swarm:role', order: ctx.systemPrompt.getSectionOrder('TEAM_POLICY'),
    text: ({ agent }) => {
      const f = rt.locate(agent)
      if (!f || f.board.phase !== 'active') return available(agent, 'swarm_board', lead)
        ? 'Whale Pod mode is enabled. On a direct user task, read swarm_board first. A matching rule may already have staffed the round. If there are no workers, use swarm_assign. Do not repeat the user message.'
        : ''
      if (f.member.state === 'killed') return ''
      if (f.member.role === 'coordinator') {
        // 自动建队那一轮的说明随系统提示下发：不再用 followup 插一条 user 消息。
        const note = rt.roundNote(f.root)
        return note ? `${coordinatorPolicy}\n${note}` : coordinatorPolicy
      }
      const job = f.member.role === 'worker'
        ? 'Own only your assigned scope. Submit artifacts and checks with swarm_report. If a verifier requests changes, fix the issue and submit a new report. When the brief text and its declared acceptance checks disagree, the checks are the contract: implement those, and say in the report that you did and why they conflicted — never quietly pick one. When you work in an isolated worktree or on your own branch, your work is not delivered until it is committed: stage only the exact paths you own (never git add -A and never git add .), commit with a clear message, then report the branch, the commit hash and the files you touched. The coordinator merges branches, not working trees. In a shared working tree several agents share one index and one branch, so never rewrite history there: no --amend, no git reset in any form, no rebase, no checkout -- . To unstage, use git restore --staged <path>; when a commit is wrong, make another one that explains the fix. Check your scope with git show --stat <sha> rather than base..HEAD, because base..HEAD also contains the commits of every other agent.'
        : 'Judge each assigned report against its brief. Read the delivered artifacts and check only the claims the verdict depends on; skip what the report already proved (file hashes, version strings, a second full-suite run) unless that exact fact is in dispute. When you quote a result, name the three things that make it reproducible: the exact command, the cwd or repo it ran in, and the HEAD it ran at — a number without them cannot be reused by anyone. Send swarm_review with the report post number: pass with one line of reasoning plus the residual risk you did not cover, or changes with file:line and observed versus expected behaviour. Do not re-derive the whole change. If the coordinator asks on the board for one cross-module smoke on the merged commit, that is inside your mandate — it is declared as a post-merge check, not an invented substitute for the ones in your brief; run it on the commit you are given and report that commit on the board rather than filing it as a changes review against a worker whose own checks passed.'
      const setup = f.member.isolated && !f.member.checkout
        ? ' First call enter_worktree to create or enter your isolated checkout. If unavailable, tell @coordinator on the board.' : ''
      // 每条帖子全队都要为它付上下文（Astra 的通用成员模板原话：Keep posts short, every agent
      // pays for every message in context）。所以把「短、用帖号引用、日志留本地」写进角色提示。
      return `You are @${f.member.name}, a Whale Pod ${f.member.role}.${setup} ${job} Keep posts short: cite earlier posts by number (#12) instead of restating them, keep raw logs and long output local and quote only the line that matters. Every member pays for every post in context. Use swarm_board to read public briefs and swarm_post for coordination. End the turn when waiting. A mention opens the next turn in this same conversation.`
    } })

  // Team members have one public communication channel. Host user messaging stays available.
  const bypass = new Set(['send_message', 'subagent', 'subagent_fork', 'wait_agent', 'interrupt_agent'])
  const beforeCheckout = new Set(['enter_worktree', 'swarm_board', 'swarm_post', 'run_code'])
  ctx.tools.guard(exec => {
    const f = rt.locate(exec.agent)
    if (f?.board.phase !== 'active' || f.member.state === 'killed') return
    if (f.member.isolated && !f.member.checkout && !beforeCheckout.has(exec.name))
      return 'Create or enter your assigned worktree with enter_worktree first. Isolated worktrees are based on the session cwd; if the current session cwd is not a Git repository, report this to @coordinator and request reassignment with cwd=<checkout path>.'
    if (bypass.has(exec.name))
      return 'Use the Whale Pod board for delegation and messages. End the turn when waiting for a mention.'
  })
}

export async function switchModel(rt, root, board, name, route, signal, human) {
  if (!route?.provider || !route.model) throw new Error('Supply the DSH provider and model ids.')
  const target = byName(board, name)
  const lifetime = AbortSignal.any([signal, rt.lifetime.signal])
  let failure = null
  try {
    await rt.scheduler.select(root, board.id, target.id, async cancelled => {
      const selection = AbortSignal.any([lifetime, cancelled])
      await rt.validateRoute(root, route, selection)
      selection.throwIfAborted()
      await selectMemberRoute(rt, root, board, target, route, selection, human)
    })
  } catch (error) {
    failure = error
  }
  // A rejected or cancelled model change must still release the durable outbox. A capacity or
  // closing hold leaves those posts pending with no active job, so without this pass they wait
  // for an unrelated end edge or a manual recovery. Releasing is safe when nothing is pending.
  if (!rt.closed) {
    try { await rt.deliver(root, board.id) } catch (error) { rt.ctx.logger.warn('Swarm: ' + (error?.message ?? error)) }
  }
  if (failure) throw failure
}

async function selectMemberRoute(rt, root, board, target, route, signal, human) {
  const current = rt.current(root, board.id)
  if (!current) throw new Error('Whale Pod is no longer active.')
  const m = byName(current, target.name)
  if (m.id !== target.id || !['worker', 'verifier'].includes(m.role) || !['waiting', 'paused'].includes(m.state))
    throw new Error('Select a waiting or paused worker or verifier.')
  const live = rt.ctx.agents.get(m.id)
  if (live?.status === 'running') throw new Error('Member is running.')
  // Close the validation-to-selection window with the latest synchronous policy snapshot.
  rt.assertRouteAuthorized(root, route)
  let pendingRoute = false
  if (m.started && typeof rt.ctx.subagents.selectModel === 'function') {
    await rt.ctx.subagents.selectModel(m.id, route, { kind: 'ancestor', agent: root }, signal)
    signal.throwIfAborted()
  } else if (live) live.model.select(route)
  else pendingRoute = m.started
  // RC cold children apply their pending selection during agent/created, before their first step.
  const latest = rt.current(root, board.id)?.members.find(item => item.id === m.id)
  if (!latest || latest.state === 'killed') throw new Error('The member or round changed while switching model.')
  // A lifecycle edge can arrive during native selection. Never overwrite a running turn.
  // The public note wakes a paused member, and the next delivery rechecks live policy.
  rt.change(root, board.id, { update: [{ id: m.id, route, routeOrigin: 'explicit', pendingRoute }],
    posts: [note(human ? 'user' : LEAD, [m.name], 'post', `Use DSH model ${route.provider}/${route.model} for your pending work.`)] })
}