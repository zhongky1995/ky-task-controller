# KY-TASK Runtime Policy v3

## Open-source default

The controller selects a permitted runtime for each distributed
lane:

```json
{
  "runtimeSelectionPolicy": "lane_lifecycle",
  "nativeThreadUserApproved": false,
  "maxParallelWorkers": 4,
  "projectAffinityPolicy": "inherit_or_resolve_required",
  "projectlessUserApproved": false
}
```

Auto prefers an eligible managed agent for bounded work. For ongoing work
or direct collaboration use a visible native Session. Only explicit authority
for visible conversations in this task permits setting `nativeThreadUserApproved`.
Existing locked policies still apply. A missing or incomplete installation policy
retains the conservative native-only fallback. Never substitute a local check
for required independent review.

## Strict project affinity

Before initializing native assignments, the controller calls `list_projects` and
locks one saved project in `targetProjectId`. It inherits the controller's
project when available; otherwise it resolves the deepest unique saved-project
path match from the effective workspace, source materials, or durable target.
Ambiguous or missing matches block dispatch and require user selection.

Every `create_thread` call uses a project target with that id and either a
`local` or project `worktree` environment. After creation, the controller
verifies the worker thread reports the same project id. Worker registration
stores `projectId` and `projectEnvironment` and rejects missing or mismatched
values.

Projectless creation requires both a task-scoped
`projectAffinityPolicy: allow_projectless` override and explicit
`projectlessUserApproved: true`. It is never an automatic fallback.

## Lifecycle is separate from runtime visibility

- `ephemeral + packet_only`: one bounded worker with a narrow packet and
  one callback.
- `persistent + checkpoint_delta`: a resumable Session workbench that receives
  controlled checkpoint deltas across controller turns.

The former may also use an authorized native Session. The latter needs one.
Use a fresh, non-forked worker for blind review of a specified version.

## Dependency-aware concurrency

Every new lane declares `dependsOn`:

```json
[
  {"name": "research-a", "dependsOn": []},
  {"name": "research-b", "dependsOn": []},
  {"name": "synthesis", "dependsOn": ["research-a", "research-b"]}
]
```

`task_controller_ready_lanes` returns the current dependency frontier, bounded
by `maxParallelWorkers`. Before each host creation, the controller atomically
reserves a lane/slot with `task_controller_claim_dispatch`. Only a new claim with
`creationAction: create` permits creation; registration binds its `claimId`.
As workers finish, record callbacks, complete accepted lanes, and refill slots.

The task graph itself has no four-lane or ten-lane cap. The distribution keeps
four as the conservative default for simultaneous workers, while an explicit
task policy may raise `maxParallelWorkers` to ten. Codex wait coordination
accepts at most eight targets per call, so nine or ten active Sessions are
waited in stable batches of at most eight without reducing their actual
concurrency.

`task_controller_ready_lanes` exposes this as `waitCoordination`, including
`maxTargetsPerCall`, `requiresBatching`, and stable `laneBatches` for the active
plus newly ready frontier.

This is grouping output, not an automatic host wait loop. The controller owns
host calls and cursors. Live attempts plus unbound claims consume capacity;
running lane labels do not. New strict states require pre-creation claims,
while legacy registration still enforces the capacity and single-attempt gates.
An uncertain claim never expires automatically. Reconcile it before release.
Superseding a running worker preserves its capacity until host stop evidence
is recorded. See the skill's `dispatch-and-recovery.md` for exact transitions.

Missing `dependsOn` preserves the old ordered-lane chain for legacy states.
New plans must not rely on list order as an implicit dependency graph.

## Capability-based runtime selection

Python state enforcement and the MCP schema now share
`config/worker-runtime-profiles.json` as the checked-in source of truth for
independent worker runtimes. The state machine asks whether a profile is
independent, user-visible, project-capable, persistent-capable, approved, and
callback-compatible instead of selecting by runtime-name branches.

This abstraction does not loosen the policy above. Under
`native_session_required`, `managed_agent_worker` fails the user-visible and
project-scope requirements, so it cannot be selected or registered. See
`WORKER-RUNTIME-PROFILES-v1.md` for the profile contract and compatibility
boundary.

## Write safety

- Independent read, research, analysis, and design lanes may run concurrently.
- Two lanes that write the same durable target must be dependency-serialized.
- A review lane depends on every writer it must cover and uses a distinct
  Session identity.
- Concurrency never relaxes permits, callbacks, semantic checks, or final gates.

## Explicit selection

Use `runtimePreference` to bind a lane. For a visible-only agreement use
`native_session_required` with an authorized `native_thread_lane`. List only
eligible runtimes and keep existing task-scoped permissions.

For an explicitly approved projectless task, add:

```json
{
  "projectAffinityPolicy": "allow_projectless",
  "projectlessUserApproved": true
}
```
