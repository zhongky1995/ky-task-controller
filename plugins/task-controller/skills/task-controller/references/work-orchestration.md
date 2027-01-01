# Work Orchestration Contract

Use this reference to compile or revise a multi-lane plan after the task
boundary is known and before worker runtime selection. A direct task can have
several dependent decisions without needing a formal execution graph.

Show the current outcome, owners, dependencies and integrated check before
substantive execution. Use the existing board or a short message. For example,
a shared interface can unblock two parallel builds. Integration consumes both
outputs and a real user-path check establishes whether they work together.

In a managed plan include material controller work with `kind: controller`,
`workerRequired: false` and normal dependencies. A local item can be ready
even when all worker slots are full. Complete it with evidence, without
claiming a worker. Keep required independent reviews and protected writes on
their authorized lanes. A semantic owner defines the result and may differ
from the people doing the work.

Use `task_controller_status(overview=true)` for the registered scope. Show
which work is planned, actually assigned or verified. Supplement a partial
record in the same view. Distinguish a finished review from a finished project.

## When work repeats

Find the parts that share a decision and those needing distinct solutions.
A group can own its complete output, or a specialist can produce a shared
component. Compare independent production with tool access, total cost,
handoff loss and the risk of repeating a mistake. Keep shared writes under
one owner. A common target limits concurrent writes, not independent drafts.
Use disjoint `draft-file` targets for separable drafts. The `parallel_drafts`
hint is advisory. Check real capacity before choosing workers.

Before scaling an uncertain pattern, test a representative result and a
contrasting case against the intended use. Look at the combined output.
For example, a tutorial and a troubleshooting card can share typography but
need different sequences of actions. If both are equally convincing after
swapping their illustrations, revisit how the visuals carry meaning. Fix
the shared decision, retry the affected case, then expand within its scope.
Reuse accepted work. Sample the next batch for drift or formulaic repetition.

Use existing dependencies for the affected batch. A delegated sample review
uses `intermediate-artifact` and consumes the sample, never future work.
In strict contracts use the existing `sampleGate` for named quality criteria.
Human approval remains separate. A check of one variant cannot clear an
untested family. Avoid another checkpoint for predictable mechanical copies.

## The Four Separate Decisions

Do not collapse these decisions into one role list:

```text
task decomposition
-> work orchestration
-> lane-level capability matching
-> worker lifecycle and runtime selection
```

- Decomposition identifies the professional jobs that exist.
- Orchestration decides which jobs are parallel, which are serial, where they
  join, and which output owns the final meaning.
- Capability matching selects a skill/tool profile from each lane's job,
  inputs, output contract, and acceptance role.
- Runtime selection decides Session visibility and persistence only after the
  work graph is valid.

A visible Session cannot repair a bad graph. It only executes that graph with a
cleaner context.

Before freezing this graph, inspect enough available evidence to distinguish the
material directions and risks. Do not invent a full production graph for an
unresolved idea. Read `continuous-execution.md` for research and decision handling.
Decision dependencies are real edges, but most decisions within delegated authority
belong to the controller, not the user. Internal stage boundaries are not approval
requests. Research handoffs name what uncertainty their evidence resolves and what
finding would change the consuming decision; document existence alone is not a pass.

## Contribution Roles

Every strict multi-lane plan assigns one role to every lane:

- `primary`: directly defines or produces the result the user asked for.
- `prerequisite`: supplies evidence, constraints, decisions, or permission the
  primary path cannot safely work without.
- `supporting`: improves execution but does not own the result meaning.
- `verification`: judges an existing decision, sample, or artifact.

Also assign one semantic authority:

- `define`: decides what the primary result should mean.
- `constrain`: supplies facts, rules, or boundaries without redefining the result.
- `implement`: produces from an already defined contract.
- `define-and-implement`: keeps design and production in one lane because a
  handoff would lose important judgment.
- `verify`: checks an artifact or decision that already exists.

Exactly one primary lane is `semanticOwner: true`. Multiple professional lanes
may contribute, but one lane must resolve conflicts and own the result's meaning.
If its initial planning work is complete, retain that professional responsibility
through production joins and correction. A completed lane or approved outline
does not prove that later artifacts realize the purpose. The controller uses the
artifact-first judgment in `continuous-execution.md` before adopting the result;
this does not require a new owner lane or Session for each checkpoint.

## Parallel Eligibility

Two lanes may be in the same wave only when all of these are true:

- neither consumes the other's output;
- neither needs the other's decision, sample, approval, or readback;
- they do not write the same durable target;
- neither is verification of an artifact the other has not produced yet;
- their outputs have a declared downstream join point;
- running them early cannot let a supporting lane redefine the primary result.

Reading the same immutable sources is not a dependency. Independent research
lanes should use `dependsOn: []` and run together.

## Valid Serial Reasons

Every strict dependency has a non-empty `dependencyReasons` entry. Valid reasons
include:

- consumes an upstream output contract;
- needs a binding decision or approval;
- needs a representative sample;
- must wait for a writer because it verifies the written artifact;
- shares a durable write target;
- must reconcile a named conflict at a join point.

`list-order`, `keep-order`, and “this is step 3” are not valid dependency reasons.

## Artifact Contracts

Use `inputContracts` and `outputContracts` to prove a dependency instead of
relying on lane names. A produced contract has one unambiguous producer unless
a later, ordered lane deliberately versions the same contract.

If an input comes from outside the lane graph, declare it under `externalInputs`.
If a lane consumes an output but does not depend on its producer, the plan is
invalid even if the lane list happens to put the producer first.

## Primary Path And Supporting Work

Build the primary path first:

```text
semantic owner -> primary production -> final verification
```

Then add prerequisite and supporting lanes only when their output is consumed by
that path. Supporting work must not become the default reading path, the dominant
artifact, or an early rulebook that forces the primary result into its own shape.

Estimate effort when supporting scope may expand. The plan should warn when
supporting effort exceeds primary effort without a task-specific justification.

## Verification Timing

Verification consumes something that exists:

- decision review depends on the decision model it reviews and declares
  `verificationScope: upstream-decision`;
- sample/module review declares `verificationScope: intermediate-artifact` and
  names the produced artifacts under `inputContracts`; its compiled
  `verificationSubjects` contain only those upstream producers;
- artifact QA/readback depends on the relevant writer, not unrelated branches
  or production that occurs after the sample gate;
- final review depends on every final writer it covers.

A QA lane that runs beside primary design and then becomes an input to the writer
is usually not QA. Reclassify it as a prerequisite constraint with a precise
output contract, or move it after the artifact it actually judges.

## Handoff Cohesion

Do not automatically split “design” and “writing/production”. First assess
`handoffRisk`:

- `low`: production is mostly mechanical from a stable contract.
- `medium`: some judgment crosses the boundary; preserve a structured contract.
- `high`: the output depends on continuous semantic judgment, voice, or local
  design decisions.

For a high-risk split, use `handoffMode: artifact-contract` and provide a concrete
`handoffContract`. Otherwise merge the work into one primary lane with
`semanticAuthority: define-and-implement`. `handoffMode: independent` is invalid
for a high-loss primary handoff.

## Lane-Level Capability Matching

Do not assign one globally matched skill to every lane because the task shares a
domain keyword. Match each lane from:

- actual professional job (`purpose`);
- required input contracts;
- promised output contracts;
- semantic/verification role;
- write boundary and tools;
- acceptance method.

Use exact `capabilityRequirements` when the capability is known. Use
`capabilityNeeds` to describe a required profile when discovery is still needed.
An unavailable exact requirement blocks strict orchestration. Suggestions are not
bindings until the controller selects and records one; `suggested` and `unbound`
worker routes block strict execution. Role and catalog priority alone cannot
produce a recommendation without matching job/input/output evidence.

Exact binding and host availability are separate. Missing runtime information is
`unverified`, not available; check `runtimeReady` and provide actual host-discovery
evidence at dispatch admission. Catalog IDs can describe external skills without
pretending those skills were probed by the plugin.

## Runtime Comes Last

Lane count is not Session count. Keep cohesive production, correction and
delivery actions in one responsibility unless a real input, authority or
verification boundary requires another lane. Where separate serial lanes are
useful for gates, map them to the same compatible continuing Session rather
than creating a conversation per step. Keep independent verification separate
from its producers, but reuse that reviewer at later checkpoints. Do not impose
a fixed team size, add a Session budget approval form, or suppress useful
parallelism. Explain the concrete benefit of each additional Session.

Place acceptance items on the lane that can actually prove them. A producer
cannot attest a future independent review, and an intermediate reviewer cannot
attest a future delivery. A bookkeeping correction needs current-version
evidence, not a ceremonial new conversation.

After orchestration passes:

- choose `ephemeral + packet_only` for a bounded job, normally a managed agent;
- choose `persistent + checkpoint_delta` for a continuing responsibility, including related serial follow-ups within one project;
- under `native_session_required`, dispatch every distributed lane as a visible
  project-scoped Session;
- dispatch the full current wave before waiting;
- do not use runtime choice to manufacture or erase semantic dependencies.

## Strict Lane Shape

```json
{
  "name": "primary-delivery",
  "kind": "implementation",
  "purpose": "Own the reader-facing result and produce the approved artifact",
  "contributionRole": "primary",
  "semanticAuthority": "define-and-implement",
  "semanticOwner": true,
  "dependsOn": ["evidence", "audience"],
  "dependencyReasons": {
    "evidence": "consumes evidence-ledger",
    "audience": "consumes audience-use-contract"
  },
  "inputContracts": ["evidence-ledger", "audience-use-contract"],
  "outputContracts": ["approved-artifact"],
  "writeBoundary": "approved-target",
  "writeTargets": ["delivery-target"],
  "workerRequired": true,
  "capabilityRequirements": ["delivery-capability"],
  "workerLifecycle": "ephemeral",
  "contextPolicy": "packet_only"
}
```

The names are illustrative. Generate the smallest set of lanes needed for the
actual task.

## Required Planning Flow

For a new multi-lane task:

1. Draft jobs from the locked TaskBlueprint or task contract.
2. Mark contribution role, semantic authority, and the one semantic owner.
3. Declare outputs before inputs; derive dependencies from consumption.
4. Give every serial edge a reason.
5. Identify parallel waves and downstream join points.
6. Check verification timing, shared writers, and handoff loss.
7. Match capabilities per lane.
8. Run `task_controller_plan_orchestration` in strict mode.
9. Fix every blocker before `task_controller_init` or Session creation.
10. Select lifecycle/runtime, claim capacity before host creation, then dispatch
    the admitted frontier (see `dispatch-and-recovery.md`).

New initialization defaults to strict. `plan-orchestration`, initialization, and
insertion retain original declaration provenance: defaults do not satisfy a
missing/blank required field. Explicit `orchestrationPolicy: legacy` is only for
deliberate compatibility imports; existing state reads do not migrate silently.

When no scenario pack matches, use this generic flow. Do not invent a new domain
pack merely to obtain a graph, and do not fall back to the historical five-lane
template.

## Failure Signals

Replan when any of these appears:

- verification precedes the artifact it judges;
- the writer depends on QA that was supposed to judge the writer;
- no semantic owner exists, or several lanes can redefine the result;
- a supporting output is not consumed by the primary path;
- design and production are split despite high handoff loss and no contract;
- several writers can touch the same target in one wave;
- missing `dependsOn` silently creates an ordered chain;
- one global capability is copied onto unrelated lanes;
- runtime selection occurs before the work graph is accepted.
