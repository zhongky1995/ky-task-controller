# KY-TASK Controller

Version 0.13.1 aligns completion, reviewer assignment, context isolation, dispatch reservations and readiness checks. The [standalone simulation project](simulation/README.md) runs outside the installed plugin.

Version 0.13.0 includes controller work in the shared plan and reconsiders assignments on phase changes. Request missing permission for visible project Sessions when needed. Test representative samples before scaling independent production. Use `task_controller_status` with `overview: true` for recorded scope, dependencies, participation and blockers. It retains [version checks for selected local file handoffs](plugins/task-controller/skills/task-controller/references/runtime-protocol.md#versioned-file-handoffs) in existing `workflow_only` tasks. Ordinary direct work needs no state file. See [current delivery](plugins/task-controller/skills/task-controller/references/current-delivery.md) for coverage and limits.

[中文](README.md) · [MIT License](LICENSE)

KY-TASK coordinates system development and complex projects in Codex Desktop. The main conversation identifies the decision or action the user needs, develops a solution and maps the work by its dependencies. It checks the integrated result from the user's entry point and traces failures back to their source.

## Why it exists

Complex work often fails when research, design, implementation, and review share one noisy context; independent work is executed serially; multiple workers write the same artifact; or the controller treats worker completion as acceptance.

KY-TASK addresses those failure modes with:

- controller judgment that distinguishes intent, candidates, recommendations and decided commitments, supports inquiry/execution/review iteration, and synthesizes a fit-for-purpose result rather than concatenating worker reports;
- optional ID-based inquiry patches that retain omitted evidence/history while preserving concurrency and correction checks;
- durable inquiry checkpoints for understanding, evidence, hypotheses, open questions, and reasons for change; inquiry can begin before a contract and survives execution/revision without user forms or repeated confirmations;
- front-loaded bounded research and continuous authorized execution across internal quality checkpoints, with user input reserved for consequential choices and actual permission/approval gates;
- explicit goals, boundaries, deliverables, and acceptance gates;
- first-class work orchestration that separates decomposition, parallel/serial planning, per-lane capability matching, and runtime selection;
- managed subagents for bounded independent work and authorized project Sessions for ongoing collaboration;
- responsibility-based Session reuse: checkpoints and dispatch attempts are not conversations; related serial execution/rework and independent review reuse compatible idle Sessions with fresh attempt identities and current evidence, without a fixed team size;
- dependency-aware concurrency with no total lane cap, four workers by default, and an explicit per-task ceiling of ten;
- atomic pre-creation dispatch claims, admission checks at registration, one current attempt per lane, and reconciliation of uncertain creation or still-running superseded workers;
- artifact-scoped sample/module review and explicit capability bindings, with host-discovery evidence required for unknown runtime availability;
- required saved-project affinity for every worker Session;
- exclusive durable write boundaries;
- structured callbacks and separate implementation/review lanes;
- decision authority for high-impact commercial changes, with pricing structure, billable items, budget allocation, and KPI binding defaulting to propose-then-confirm;
- atomic inquiry-impact/correction recording that stales approvals and blocks execution until revision; the controller judges meaning, while keyword classification remains heuristic and correction blocking remains global rather than branch-local;
- a shared worker-runtime profile registry for capability-based selection and audit binding;
- an extensible registry for document, spreadsheet, deck, Lark, and code capabilities.
- a generic strict orchestration path when no scenario pack matches, without adding domain exceptions or falling back to a fixed five-lane template.

## Safe defaults

Work decomposition and dispatch are separate decisions. A single deliverable can require several judgments, and one owner can work through dependent stages. Use [task scoping](plugins/task-controller/skills/task-boundary-planner/SKILL.md) to clarify boundaries and handoffs. The [working agreement](plugins/task-controller/skills/task-controller/references/working-agreement.md) governs direct work, checkpoints and independent execution. Preserve existing ownership, budgets, approvals and review requirements. Reuse management views when helpful. Small edits can stay direct.

The open-source distribution contains no standing user approval, account credentials, local project paths, or conversation history.

Distributed work defaults to `lane_lifecycle`. Use a separate non-author for independent review and a fresh, non-forked context for blind reading. Set `nativeThreadUserApproved: true` only with explicit task-scoped authority for visible conversations. Native Sessions require a resolved project. Preserve existing runtime commitments and report blocked reviews as such.

Continuation and recovery restore outcome, ownership and authority before the next action. A small follow-up does not dissolve existing controller/worker separation. Recovery checks related decisions, not just the last offending action; acceptance compares actual host activity and artifact evidence with the agreement. The plugin cannot intercept calls outside its protocol. Report [multi-turn behavioral evaluation](plugins/task-controller/skills/task-controller/evals/controller-continuity.md) separately from deterministic state tests.

New multi-lane plans default to strict orchestration even if fields are missing. Legacy
state reads remain compatible; importing an old contract requires an explicit
`legacy` policy. Revision-invalidated lanes re-enter the ready frontier, while
failed/blocked work requires deliberate recovery rather than blind retries.

Current boundaries: wait batches are a coordination plan, not a host wait loop;
generic manual lanes do not yet receive the scenario graph's automatic
WorkerPackets; revisions still invalidate an ordered suffix. The plugin neither
creates host tasks itself nor intercepts external tools called outside its protocol.

## Install on macOS

```bash
git clone https://github.com/zhongky1995/ky-task-controller.git
cd ky-task-controller
./INSTALL.command
```

Manual installation:

```bash
"/Applications/ChatGPT.app/Contents/Resources/codex" plugin marketplace add "$PWD"
"/Applications/ChatGPT.app/Contents/Resources/codex" plugin add task-controller@ky-task-controller
```

Start a new Codex task after installation so that skills and MCP tools are loaded.

## Usage

```text
Use KY-TASK for this complex task. Lock the boundary; plan one semantic owner, the primary path, parallel waves, justified serial edges, join points, and per-lane capabilities; then execute the accepted graph in project-scoped Sessions and finish with independent verification.
```

Small explanations, narrow single-file edits, and low-ambiguity work can still run directly. Multi-Session execution is a strategy for complex work, not mandatory ceremony for every request.

Client-facing pricing uses a stricter scenario automatically:

```text
source freeze -> pricing model -> independent commercial review -> user approval
-> workbook architecture -> implementation -> final review
```

The commercial review requires artifact-bound evidence for duplicate charges, independent client value, KPI causality, budget filler lines, and client-purchasable module hierarchy.

## Development

```bash
cd plugins/task-controller
python3 -m pytest -q
node --check mcp/server.mjs
```

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).
