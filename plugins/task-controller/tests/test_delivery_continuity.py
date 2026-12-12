"""Synthetic current-version, intent, participation and scope replays."""
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import unittest

import test_task_controller as fixtures
from control_plane.delivery import artifact_readback, delivery_report, participation, weakened_commitments


class FileTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.target = self.root / "brief.html"
        self.target.write_text("reviewed")
        self.spec = {"id": "brief", "target": "brief.html", "lane": "design"}
        self.state = {"contractSpec": {"deliverable": self.spec},
                      "executionPolicy": {"targetProjectPath": str(self.root)}}
        self.entry = {"path": str(self.target), "deliverableId": "brief",
                      "artifactFingerprint": hashlib.sha256(self.target.read_bytes()).hexdigest()}
        self.workers = [{"lane": "design", "decision": "pass", "artifactManifest": [self.entry]}]

    def test_current_changed_and_missing(self):
        self.assertEqual("match", artifact_readback(self.state, self.workers)["status"])
        self.target.write_text("revision")
        self.assertEqual("changed", artifact_readback(self.state, self.workers)["status"])
        self.target.unlink()
        self.assertEqual("missing", artifact_readback(self.state, self.workers)["status"])

    def test_local_only_no_symlinks_devices_or_escape(self):
        self.target.unlink()
        self.target.symlink_to(self.root / "unreadable")
        self.assertEqual("unknown", artifact_readback(self.state, self.workers)["status"])
        for target in ["../outside", "https://example.invalid/report", str(self.root.parent / "outside")]:
            self.spec["target"] = self.entry["path"] = target
            self.spec["readback"] = "local-sha256"
            self.assertTrue(delivery_report(self.state, self.workers)["blockers"])

    def test_missing_manifest_explicit_vs_legacy(self):
        self.entry.pop("artifactFingerprint")
        legacy = delivery_report(self.state, self.workers)
        self.assertEqual([], legacy["blockers"])
        self.assertEqual("unknown", legacy["artifact"]["status"])
        self.spec["readback"] = "local-sha256"
        self.assertTrue(delivery_report(self.state, self.workers)["blockers"])

    def test_linked_acceptance_cannot_vanish_from_complete_state(self):
        self.state.update(enforcementMode="semantic_strict", lanes=[{"status": "done"}])
        self.state["contractSpec"]["intentAnchors"] = [{"id": "archive", "acceptanceIds": ["restore"]}]
        self.assertIn("restore", str(delivery_report(self.state, self.workers)["blockers"]))
        self.workers[0]["checkResults"] = [{"id": "restore", "status": "pass", "evidence": "verified recovery"}]
        self.assertFalse(delivery_report(self.state, self.workers)["blockers"])

    def test_matching_reviewer_cannot_substitute_for_writer(self):
        self.workers[0]["lane"] = "review"
        self.assertEqual("unknown", artifact_readback(self.state, self.workers)["status"])
        self.spec["readback"] = "local-sha256"
        self.assertTrue(delivery_report(self.state, self.workers)["blockers"])

    def test_observation_must_match_role_and_attempt(self):
        workers = [{"runtimeHandle": "r", "lane": "writer", "requestId": "current"}]
        self.assertEqual("unknown", participation(workers, None)["status"])
        event = {**workers[0], "source": "host:observed"}
        self.assertEqual("matched-supplied", participation(workers, [event])["status"])
        for change in ({"runtimeHandle": "side"}, {"lane": "review"}, {"requestId": "old"}):
            self.assertEqual("unmatched", participation(workers, [{**event, **change}])["status"])

    def test_lost_scope_and_link_detected(self):
        old = {"intentAnchors": [{"id": "value", "acceptanceIds": ["outcome"]}],
               "acceptance": [{"id": "outcome", "requiredScope": "on-device"}]}
        new = {"intentAnchors": [{"id": "value"}], "acceptance": [{"id": "outcome", "requiredScope": "mock"}]}
        self.assertEqual({"value", "outcome"}, weakened_commitments(old, new))


class DeliveryTests(fixtures.ControllerTestCase):
    WRITER = fixtures.SemanticStrictTests.WRITER
    register_strict = fixtures.SemanticStrictTests.register_strict

    def ready(self):
        target = self.state.parent.resolve() / "output.txt"
        target.write_text("snapshot")
        spec = self.strict_spec()
        spec["deliverable"].update(target=str(target), lane="implementation", readback="local-sha256")
        policy = {"splitRequirement": "mandatory", "mode": "multi_session",
                  "eligibleRuntimes": ["managed_agent_worker"], "requiredWorkerLanes": ["implementation"],
                  "runtimeSelectionPolicy": "lane_lifecycle", "targetProjectPath": str(target.parent)}
        self.command("init", "--goal", "current evidence", "--lane-definitions", json.dumps([self.WRITER]),
                     "--execution-policy", json.dumps(policy), "--contract-spec", json.dumps(spec))
        self.register_strict("writer", "implementation", "agent-a")
        entry = {"id": "report", "path": target.name, "deliverableId": "deliverable-main",
                 "artifactFingerprint": hashlib.sha256(target.read_bytes()).hexdigest()}
        self.command("record-callback", "--worker-id", "writer", "--from-lane", "implementation",
                     "--artifact", str(target), *self.strict_identity_args(), "--artifact-manifest",
                     json.dumps([entry]), "--check-results", json.dumps(self.strict_checks()))
        self.command("complete-lane", "--lane", "implementation", "--artifact", str(target))
        return target

    def test_changed_after_finalization_blocks_without_rewriting_history(self):
        target = self.ready()
        self.command("finalize")
        snapshot = self.state.read_bytes()
        target.write_text("changed")
        summary = self.output(self.command("status", "--summary-only"))
        self.assertEqual("finalized", summary["recordedFinalization"]["status"])
        self.assertEqual("changed", summary["currentDelivery"]["artifact"]["status"])
        self.assertEqual("agent-a", summary["lanes"][0]["workers"][0]["runtimeHandle"])
        self.assertFalse(self.output(self.command("gate-check"))["allowed"])
        for cmd in ["ready-lanes", "next-lane"]:
            self.assertEqual("blocked", self.output(self.command(cmd))["status"])
        self.command("finalize", ok=False)
        self.assertEqual(snapshot, self.state.read_bytes())
        target.write_text("snapshot")
        self.assertTrue(self.output(self.command("gate-check"))["allowed"])

    def test_unregistered_contribution_rejected_in_mcp_and_finalize(self):
        self.ready()
        untracked = [{"lane": "implementation", "runtimeHandle": "other", "source": "host:turn/3"}]
        for method in ("status", "gate_check", "finalize"):
            call = {"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                    "params": {"name": "task_controller_" + method,
                               "arguments": {"statePath": str(self.state), "observedContributions": untracked}}}
            if method == "status":
                call["params"]["arguments"]["summaryOnly"] = True
            raw = subprocess.check_output(["node", str(fixtures.SERVER)], input=json.dumps(call)+"\n", text=True)
            self.assertIn("Untracked contribution", raw)
            if method == "status":
                self.assertIn("recordedFinalization", raw)
        self.assertEqual("open", json.loads(self.state.read_text())["finalization"]["status"])
        untracked[0]["runtimeHandle"] = "agent-a"
        final = self.output(self.command("finalize", "--observed-contributions", json.dumps(untracked)))
        self.assertEqual("matched-supplied", final["deliveryAtReview"]["participation"]["status"])

    def test_sample_cannot_claim_live_integration(self):
        spec = self.strict_spec()
        spec["acceptance"][0]["requiredScope"] = "live-integration"
        self.init_strict([self.WRITER], spec=spec)
        self.register_strict("worker", "implementation", "agent-a")
        checks = self.strict_checks()
        checks[-1].update(observedScope="sample", locator="fixture:case-1")
        self.assertIn("live-integration", self.strict_callback("worker", "implementation", checks=checks, ok=False).stderr)
        checks[-1].update(observedScope="live-integration", locator=" ")
        self.assertIn("locator", self.strict_callback("worker", "implementation", checks=checks, ok=False).stderr)
        checks[-1]["locator"] = "integration:run-4"
        self.strict_callback("worker", "implementation", checks=checks)

    def test_review_needs_distinguishable_results(self):
        self.init_strict([self.WRITER, {"name": "review", "kind": "review", "writeBoundary": "review-only"}],
                         independent_review=True)
        self.register_strict("writer", "implementation", "agent-a")
        self.strict_callback("writer", "implementation")
        self.command("complete-lane", "--lane", "implementation", "--artifact", "output")
        self.register_strict("reader", "review", "agent-b", "--reviews-worker-ids", "writer")
        checks = self.strict_checks()
        for item in checks:
            item["evidence"] = "report"
        self.assertIn("distinct observations", self.strict_callback("reader", "review", checks=checks, ok=False).stderr)
        for item in checks:
            item["locator"] = "report#" + item["id"]
        self.strict_callback("reader", "review", checks=checks)

    def test_cannot_silently_drop_business_question(self):
        spec = self.strict_spec()
        spec["intentAnchors"] = [{"id": "capacity", "acceptanceIds": ["acceptance-1"]}]
        self.init_strict([self.WRITER], spec=spec)
        args = ["revise-contract", "--invalid-from-lane", "implementation",
                "--contract-spec", json.dumps(self.strict_spec())]
        before = self.state.read_bytes()
        self.assertIn("capacity", self.command(*args, ok=False).stderr)
        self.assertEqual(before, self.state.read_bytes())
        self.command("record-correction", "--event-id", "approved-scope", "--summary", "User removed question",
                     "--category", "scope", "--requirement-ids", "capacity", "--recommended-invalid-from-lane", "implementation")
        state = self.output(self.command(*args, "--consume-correction-event-ids", "approved-scope"))["state"]
        self.assertEqual(["capacity"], state["revisions"][-1]["changedCommitments"])

    def test_missing_acceptance_reference(self):
        spec = self.strict_spec()
        spec["intentAnchors"] = [{"id": "capacity", "acceptanceIds": ["unassigned"]}]
        error = self.command("init", "--goal", "invalid", "--lane-definitions", json.dumps([self.WRITER]),
                             "--contract-spec", json.dumps(spec), ok=False)
        self.assertIn("acceptanceIds", error.stderr)
