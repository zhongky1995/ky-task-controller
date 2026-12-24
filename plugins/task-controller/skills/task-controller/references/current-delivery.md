# Current delivery and continuation

For an exact transfer compare the outgoing content and the destination readback
with the adopted source. Keep the baseline independent of the working copy.
For format changes compare the text, order and required structure after only
the agreed conversions. A changed line break alone says nothing about quality.
For authorized rewrites compare the professional decisions and preserved facts.
Ordinary direct work needs no state file. The state procedures below apply to managed work.

## Test the integrated result

Use a representative decision or task from the current brief. Follow it across the parts that depend on one another. Change a condition that should change the answer and look for a contradictory handoff, missing evidence or lost scope. A reader of a proposal should be able to trace the recommendation to the need and decide what to accept. A software user should be able to finish the task from the promised entry point and see the effect where it matters.

If that fails, find the earliest unsupported assumption, design choice, handoff or implementation error. Repair it within the agreed ownership and scope, then recheck the original case and affected downstream results. Preserve working parts. A proposed acceptance test is evidence of a plan only.

## Recover and compare

Call `task_controller_status` with the existing `statePath` and `summaryOnly: true` when supported. On older hosts use the installed CLI `status --summary-only` or read full status against the same state. Find the existing state through the project baseline or a known target reference. Resolve multiple candidates against the exact delivery path, project and current user goal. The summary exposes the agreement, owners, runtime handles, current intent, acceptance, open corrections and unresolved questions. Consult full state when checking a permission, worker packet, receipt or prior decision. A registered handle alone cannot prove that a Session is idle.

Read `recordedFinalization` as history. Inspect `currentDelivery.artifact` and relevant changes before reusing a conclusion. The summary is a read, not a complete release decision. Use gate checks and finalization for release.

For project-local individual files in managed work, set an absolute `executionPolicy.targetProjectPath`, the producer's `deliverable.lane`, its exact `target`, and `deliverable.readback` to `local-sha256`. Put the corresponding path and lowercase SHA-256 of the actual file bytes in the producer's manifest. Paths can be project-relative or absolute within that root. Explicit local readback requires a matching fingerprint. Existing records with project root and matching file manifest are also checked. The helper never fetches URLs or follows symlinks.

- `match` covers those bytes only. Check external dependencies separately when material.
- `changed` or `missing` blocks reuse. Preserve the file. Determine who changed what, then re-enter the correct attempt through the owner and review the affected scope. Never replace the recorded hash to make a gate pass.
- `unknown` means evidence is missing or the file cannot be safely checked. Required readback blocks. Legacy records without an applicable digest or project root warn. For directories, packages or external services inspect the actual version manifest, provider receipt and relevant path. Record a core question when lack of proof prevents the requested result.

## Preserve the actual promise

Identify the few decisions whose loss would change the value of the result. Connect required `intentAnchors[].acceptanceIds` to concrete `acceptance[].id` values and responsible lanes. In manual semantic contracts a scoped case can use the following fields.

```json
{
  "intentAnchors": [{"id": "archive", "statement": "Archived revisions remain usable after a move", "acceptanceIds": ["restore"]}],
  "acceptance": [{"id": "restore", "lanes": ["build", "review"], "statement": "Restore into empty storage and open every retained revision", "requiredScope": "isolated-real-storage"}]
}
```

A manual callback for this case supplies an actual observation.

```json
{"id":"restore","status":"pass","evidence":"All four restored revisions opened and matched source digests","observedScope":"isolated-real-storage","locator":"run-17/recovery.md#downloads"}
```

The scope name identifies the approved test conditions. Use the exact value only when those conditions hold. A mismatch needs a scoped finding, never a relabelled result. For structured-v1 use the existing verification cases, evidence schema and external verifier. Never substitute a manual callback. Identical undifferentiated results across a whole manual final review are rejected on new callbacks. Individual repeated entries prompt inspection. Shared reports can cite distinct tests or sections.

When a required anchor, its linked case, a required scope or a local readback is intentionally removed or relaxed, record the affected anchor, case or deliverable IDs in the existing correction event before revision. Retain authorization evidence. This is an internal record, not a new approval step. A detector cannot infer missing original promises or judge a rewritten statement that retains its ID. Compare the actual artifact with the user's goal.

## Check the work people can use

Before seeing the producer's assessment, use the normal entry point as the intended reader or operator. Identify what they can conclude or do from the result alone. Preserve a concrete failure with its location and consequence. For a revised proposal compare the original decision, supporting logic and next action against what a new reader can infer. For software distinguish installation, normal entry, actual outcome and environment. A mock proves behavior after its supplied inputs. It cannot establish that an external system supplies them.

Use `observedContributions` with status, gate check and finalize when host evidence exists. Submit the same relevant set at each check, including contributions outside the plan. Each entry includes `runtimeHandle`, `lane` and `source` (host event locator). Include `requestId` and `workerId` where available. Use the actual contributing role and observed handle. Keep unrelated activity out. The CLI accepts `--observed-contributions @file.json`.

Only supplied records are compared. Missing observations remain unknown. An unmatched contribution blocks the supplied gate or finalization. Read-only calls do not persist findings. Immediately record unresolved material mismatches in the existing inquiry ledger as core questions, preserving sources and affected outputs. Never drop an observed discrepancy to retry. Resolve through verified exclusion or fresh authorized work and independent recheck. Preserve history and state exactly what the host could not expose.

Report what was implemented, what was actually exercised, the environment and remaining limitations together. Only make a business outcome claim when its own evidence supports it.
