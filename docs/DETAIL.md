![A coordinator dispatches role-specific tasks to parallel workers on a shared board, with independent verification before final delivery.](preview.svg)

### 1. Two ways to start

- **On-demand `/swarm` command**: Send `/swarm <task>` in chat (use `/swarm start <task>` if your task begins with a subcommand keyword like `board`, `status`, or `stop`; attach files or images directly to that message), or launch from the empty **Whale Pod** session tab. When your task matches an enabled team preset with automatic staffing turned on, Whale Pod staffs and dispatches that lineup immediately; otherwise, the coordinator breaks down the goal and plans the team.
- **Persistent toggle in the model selector**: Open the **model selector** below the composer and turn on **Enable Whale Pod cooperation**. New tasks open a board automatically—matching presets recommend a candidate team lineup to the coordinator so it can staff on demand, while everyday questions or short follow-ups like “continue” on an active board will not open redundant rounds. Turning the toggle off does not interrupt a running round.

### 2. Distinct roles and verification loop

1. **Coordinator** (`@coordinator`): Owns goal decomposition and final wrap-up. It assigns clear responsibility boundaries and non-overlapping file paths to each worker, then runs cross-module checks and summarizes results once every assignment passes review.
2. **Workers** (`@frontend`, `@backend`, `@debugger`, `@tester`, `@docs`, etc.): Execute their assigned scopes in parallel in isolated contexts and publish numbered `#reports` to the shared board (reports arriving close together coalesce briefly before waking the coordinator).
3. **Independent verifiers** (`@verifier-*`): Check worker reports against acceptance criteria and record **pass** or **changes requested**; the round cannot close until every active assignment passes verification.

### 3. Configuring task presets, models, and reasoning effort

Open **Settings → Whale Pod** to tailor your multi-agent workflow:

- **Built-in and custom task presets**: Choose from six ready-made templates—**Lean delivery** (dev + test), **Full-stack team** (frontend + backend + test + review), **Frontend experience**, **Quality delivery** (with security review), **Docs and research**, and **Maintenance** (debug + refactor + test + review)—or build custom rules from 10 specialist roles matched by task types and trigger keywords.
- **Per-role models and reasoning effort**: Set a shared team model or assign a dedicated **provider, model, and reasoning effort** to specific roles—for instance, pairing root-cause debugging or code review with a deep-reasoning model at high effort while keeping routine edits or documentation on a fast, lightweight model. Leave fields blank to inherit the current session or default subagent model.
- **Scale and safety guardrails**: Configure the **maximum workers per round**, quiet-check interval, and **model blacklist** (blacklisted models are never dispatched).

### 4. Visual task management and discussion board

Open the **Whale Pod** tab in the session header or right sidebar to monitor progress and step in across four views:

- **Overview**: See the round objective, overall completion progress, next action needed, and each member’s **Task · Report · Review** delivery chain, with one-click summary copy and verification export (plus live task-tree progress when DSH’s **Timeline** plugin is active).
- **Board**: Every assignment, report, and review is recorded as a numbered `#post` and can be filtered by member or keyword. Use the bottom composer in two modes:
  - **Public post**: Publish to the board and wake targets via `@member` (or `@group`, `@workers`, `@verifiers`, `@all`);
  - **Direct message**: Send private follow-up guidance to an already started member without posting to the public board.
- **Members**: Inspect each role’s character avatar, live status, model, and reasoning effort; resume a paused member in one click after quota or network hiccups, revise its assignment, or remove it.
- **Graph**: Inspect delegation links, mention traffic, and verification edges visually, with step-by-step history replay and fullscreen view.

### 5. Command reference and prerequisites

| Command | Description |
| --- | --- |
| `/swarm <task>` / `/swarm start <task>` | Start a new Whale Pod collaboration round |
| `/swarm board [fromNo] [@member]` | View discussion board posts in chat (from `#fromNo` or filtered by `@member`) |
| `/swarm status` | Check current roster statuses and verification progress |
| `/swarm post @member <message>` | Post publicly on the board and wake the mentioned member or group |
| `/swarm tell @member <message>` | Send a private message to a started member off the public board |
| `/swarm revise @member <newBrief>` | Update a member’s assignment and trigger fresh verification |
| `/swarm model @member <provider> <model>` | Switch the model for a waiting or paused member |
| `/swarm remove @member` / `/swarm stop` | Remove a member, or stop the current round (board remains read-only) |
| `/swarm help` | Show the full command help |

**Prerequisites:**
- **Git repository for file-editing tasks**: Parallel file edits use Git worktrees to isolate each worker’s assigned files; pure Q&A, research, and read-only analysis rounds work without Git.
- **Subagent authorization for explicit models**: Blank/inherited models work out of the box. When assigning explicit models to individual roles, authorize those models first in **Plugins → Subagents → Allow agents to select models for subagents**.
