# Changelog

## 0.13.1

- Validate completion decisions and worker flags before writing state. Respect explicit packet isolation when the policy assigns a worker.
- Preserve the claim needed to finish a dispatch if another lane is added concurrently. Show the same missing decision-review subjects in the board and dispatch check.
- Keep the offline simulation project and release checks outside the installed plugin.

## 0.13.0

- Show the outcome, dependencies and assignments before starting complex work. Include controller work in the same view without consuming worker slots.
- Reassess temporary assignments on phase changes. Distinguish preferences, eligible runtimes and actual workers. Surface missing Session permission before dispatch.
- Check decision review subjects before creating a worker.

## 0.12.0

- Consider independent draft production and validate representative work before scaling.
- Show scope, dependencies, sample checks and actual participation in an optional status view.
- Return registration fields with managed claims and diagnose incomplete worker calls together.

## 0.11.0

- Choose managed agents or authorized project Sessions per assignment. Keep locked policies and usage limits.
- Separate local checks from independent reviews. Show proposed runtimes and actual participation in the existing summary.

## 0.10.0 — 2026-12-24

- Keep delegated decisions with their owners through the last substantive edit. Check an exact transfer against the adopted source before sending and after readback.
- Bind selected local worker outputs and inputs with matching `file-sha256:<key>` contracts in `workflow_only`. Verify actual producer and recipient files at callback and before reuse. Preview renamed copies through the gate check without granting release.
- Retain existing strict gates, runtime permissions and unmarked task behavior. Verify converted formats and remote deliveries separately.

## 0.9.0 — 2026-12-12

- Add a compact continuation read and check current project files against the producer's SHA-256 before review and release. Keep historical finalization intact.
- Compare supplied host contributions with registered runtime, lane and optional attempt IDs. Record the evidence available at release. No automatic host interception.
- Link essential intent to acceptance, guard removal across revisions, require locatable results for declared manual scopes and distinguish undifferentiated final review evidence.
- Add synthetic regressions and blind evaluation prompts for real-use and revision quality. Preserve existing structured verification, commercial and runtime policies.

## Earlier changes included in 0.9.0

- Consolidate execution-mode decisions into one working-agreement reference; remove duplicate split checklists and domain-based mandatory team layouts. Preserve existing authority, Session-first execution, independent review and state gates.
- Distinguish professional considerations from separate workers and direct initial work from continuation under an existing role agreement. Align architecture-level human-input guidance with continuous scoped execution.
- Add paired behavior checks for both under-control and over-coordination; describe context and usage envelopes without claiming host-level cost enforcement.

- Restore the existing working agreement on continuation, correction and handoff: user outcome, controller/worker ownership, runtime authorization and current dispatch settings. Reuse existing contract/inquiry records, without new mandatory forms or approvals.
- Recover related decision errors before redispatch; distinguish violating an existing agreement from changing it, and untracked host actions from compliant execution. Compare actual host/artifact evidence with completion claims.
- Separate explicit visible-conversation authorization from generic execution approval and tool availability; respect host restrictions and preserve valid task-scoped consent without silent subagent fallback.
- Keep Session/project-safe defaults when runtime-policy configuration is missing or partial. Add state regressions and separate multi-turn behavioral fixtures; no host-level interception or proven live behavioral reliability is claimed.

## 0.8.2 — 2026-09-28

- Separate workflow steps, lanes, dispatch attempts and Sessions. Prefer compatible continuing execution/review Sessions over one conversation per checkpoint, correction or delivery action; preserve useful parallelism and independent review without a fixed team size.
- Narrow mandatory split guidance: routine artifact writes alone do not require distributed execution. Session-first and task-scoped authorization still apply when distribution is selected.
- Allow serial attempts to reuse a completed runtime without superseding valid prior evidence. Reject concurrent or unconfirmed-stop runtime reuse across revisions and preserve historical writer/reviewer separation.
- Clarify fresh claim/attempt identities, current-version evidence, host idleness checks and acceptance ownership. No automatic host reuse, cross-state runtime lock or context reset is claimed.

## 0.8.1 — 2026-09-27

- Refocus controller guidance on user purpose, useful collaboration, evolving understanding and synthesized outcomes across domains; distinguish supported candidates from selected/authorized decisions.
- Clarify inquiry/execution/review transitions, proportionate verification of consequential completion claims, and reuse of valid evidence without forcing more approval rounds or domain-specific release stages.
- Add optional ID-based inquiry patches to the existing CLI/MCP update tool. Omitted content is retained; snapshots, immutable history, evidence validation, sequence conflict checks, replay safety and atomic correction gates remain compatible.
- Preserve the existing narrowed activation guidance. No new mandatory lanes, approval states or software-specific repair workflow.

## 0.8.0 — 2026-09-07

- Front-load bounded evidence discovery before committing to a production plan or asking for user decisions; continue targeted research during execution.
- Treat internal lane checkpoints as quality checks rather than repeated user approvals. Clear scoped execution requests authorize continuous in-scope work without ceremonial plan confirmation.
- Preserve planning-only stops, reserved decisions, commercial/fingerprint approvals, independent verification, and explicit native Session consent.
- Add judgment-dependent research handoffs and behavioral review cases. This is a controller-guidance update, not a semantic feedback-classifier or dependency-local invalidation implementation.
- Add durable inquiry checkpoints and MCP/CLI read/update tools: original intent, current understanding, evidence, hypotheses, pending questions/feedback, next action, and evidence-linked change history.
- Support inquiry-only discovery before contract initialization, adopt its history into execution state, and retain inquiry across contract revisions. Record inquiry sequence at worker registration.
- Enforce optimistic sequence checks, immutable item identity/history, evidence references, and idempotent events. Atomically link material uncertain/confirmed execution impacts to existing correction gates; ordinary updates do not request approval or invalidate execution.

## 0.7.0 — 2026-09-05

- Unified ready/next/finalization checks; revision-invalidated lanes are dispatchable again, while failed/blocked lanes require explicit recovery.
- Scoped intermediate verification to produced input artifacts, including versioned inputs; final review retains complete final-writer coverage.
- Blocked strict execution of suggested/unbound worker capabilities; role/priority-only recommendations are no longer emitted. Distinguished exact binding from confirmed host availability.
- Preserved declaration provenance across plan/init/insert. New initialization defaults to strict; legacy imports must opt in explicitly.
- Added locked `claim-dispatch` / `release-dispatch` APIs and MCP tools. New strict workers claim capacity before host creation; registration enforces one attempt per lane and capacity for legacy callers too.
- Kept uncertain creation claims reserved across revisions and retained capacity for still-running superseded workers until host stop evidence is recorded.
- Preserved the four-worker default and ten-worker ceiling. Clarified that wait batching is a coordination plan, not an automatic host loop.
- Removed managed-first and fixed-five-lane instruction conflicts; added generic recovery, sample-to-production, registration, and concurrent-claim regression workflows using synthetic identities, not live Sessions.

## 0.6.1+codex.20260827

- Clarified that total Lane count is not capped by worker concurrency.
- Preserved the conservative default of four simultaneous Session workers while raising the explicit per-task ceiling from eight to ten.
- Added host wait batching guidance for nine or ten active Sessions because one Codex wait call coordinates at most eight targets.
- Added structured `waitCoordination` grouping guidance (eight plus two for ten workers); host waits and cursor rotation remain the controller's responsibility.

## 0.6.0+codex.20260827

- Added first-class `OrchestrationPlan 1.0` between task decomposition and worker runtime selection.
- Added strict semantic ownership, contribution/authority roles, explicit parallel waves, justified serial edges, join points, artifact producer/consumer contracts, and shared-writer validation.
- Blocked premature QA/review that runs before the decision, sample, or artifact it judges.
- Added handoff-loss checks so high-cohesion design and production stay in one lane unless a concrete artifact contract preserves the handoff.
- Added lane-level capability matching from each job's purpose, inputs, outputs, and acceptance role instead of copying a global domain match across workers.
- Added `task_controller_plan_orchestration`, persisted orchestration state/digests, and wave details in `task_controller_ready_lanes`.
- Added a generic strict no-scenario-pack path; the controller no longer defaults new composite work to a fixed five-lane template.
- Preserved existing schema-v2 states and unversioned legacy lane callers through visible `legacy-order` compatibility.

## 0.5.0+codex.20260814

- Added explicit decision authority (`locked`, `agent_may_decide`, and
  `propose_then_confirm`) with fail-closed approval enforcement for high-impact
  commercial changes.
- Added the `client-pricing` scenario: evidence normalization, pricing model,
  independent commercial review, fingerprint-bound user approval, workbook
  architecture, implementation, and final review.
- Added evidence-backed acceptance cases for independent charge-item value,
  duplicate charges, KPI causality, budget filler lines, and client-purchasable
  module hierarchy.
- Added `task_controller_classify_feedback` and idempotent
  `task_controller_ingest_feedback`; contract corrections now stale approvals,
  invalidate finalization, and block execution until revision.
- Added task-type-specific scenario routing without changing generic internal
  pricing analysis or the Session-first runtime policy.

## 0.4.0+codex.20260811

- Added a fail-closed, versioned worker runtime profile registry shared by the
  Python controller and MCP schema.
- Replaced central runtime-name selection branches with capability requirements
  for independence, visibility, project scope, persistence, approval, identity,
  and callback behavior.
- Bound registered workers to the selected runtime profile version and
  fingerprint for audit and recovery.
- Added a second-adapter contract test proving a project-capable runtime can be
  selected without adding a new core runtime branch.
- Preserved the Session-first open-source default, project affinity, explicit
  approval, four-worker concurrency cap, and no-silent-Sub-Agent fallback.

## 0.3.1+codex.20260808

- Added strict project affinity for native Codex worker Sessions.
- Required distributed controllers to resolve and lock a saved Codex
  `targetProjectId` before native dispatch.
- Added worker registration checks that reject missing or mismatched project
  identities under the Session-first policy.
- Added explicit, user-approved `allow_projectless` as the only projectless
  override; silent projectless Session creation is blocked.
- Documented deterministic project resolution, project-scoped `create_thread`
  targets, post-creation verification, and local/worktree project environments.

## 0.3.0+codex.20260808

- Added an auditable `native_session_required` policy with explicit user
  approval for visible KY-TASK worker Sessions.
- Added explicit lane `dependsOn` dependencies while preserving ordered-lane
  semantics for legacy states.
- Added `task_controller_ready_lanes` to return a bounded parallel dispatch
  frontier.
- Added `maxParallelWorkers` with a distribution default of four.
- Blocked managed-subagent registration under the Session-required policy.
- Updated controller and planner instructions to create the entire ready Session
  batch before waiting for results.

## 0.2.0+codex.20260723

- Reframed `multi_session` as the legacy wire alias of `distributed` worker
  execution.
- Added per-lane `workerLifecycle`, `contextPolicy`, `runtimePreference`, and
  computed `recommendedRuntime`.
- Made `ephemeral + packet_only + managed_agent_worker` the default.
- Restricted native Codex tasks to approved `persistent + checkpoint_delta`
  lanes through `executionPolicy.nativeThreadUserApproved`.
- Preserved schema-v2 compatibility and TaskBlueprint, SolutionGraph, and
  WorkerPacket digests.
- Added runtime-policy documentation and lifecycle/compatibility regression
  tests.
