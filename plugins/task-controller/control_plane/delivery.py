"""Current delivery evidence. No writes, host dispatch or network requests."""
from collections import defaultdict
import hashlib
import os
from pathlib import Path
import re
import stat


def _file_digest(root, relative):
    """Open every component under the project without following symlinks."""
    directory = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    fd = os.open("/", directory)
    try:
        for part in (*root.parts[1:], *relative.parts[:-1]):
            following = os.open(part, directory, dir_fd=fd)
            os.close(fd)
            fd = following
        candidate = os.stat(relative.name, dir_fd=fd, follow_symlinks=False)
        if not stat.S_ISREG(candidate.st_mode):
            raise ValueError("not a regular file")
        file_fd = os.open(relative.name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd)
        with os.fdopen(file_fd, "rb") as stream:
            before = os.fstat(stream.fileno())
            if not stat.S_ISREG(before.st_mode) or not os.path.samestat(before, candidate):
                raise ValueError("not a regular file")
            digest = hashlib.sha256()
            remaining = before.st_size
            while remaining:
                chunk = stream.read(min(remaining, 1024 * 1024))
                if not chunk:
                    raise ValueError("short read")
                digest.update(chunk)
                remaining -= len(chunk)
            after = os.stat(relative.name, dir_fd=fd, follow_symlinks=False)
            if (not os.path.samestat(before, after) or before.st_size != after.st_size
                    or before.st_mtime_ns != after.st_mtime_ns or before.st_ctime_ns != after.st_ctime_ns):
                raise ValueError("file changed during read")
            return digest.hexdigest()
    finally:
        os.close(fd)


def _project_digest(state, target):
    """Share the bounded local read path for handoffs and final delivery."""
    root = Path((state.get("executionPolicy") or {}).get("targetProjectPath") or "")
    if not root.is_absolute() or root == Path("/") or ".." in root.parts:
        raise ValueError("no bounded project root")
    if not isinstance(target, str) or "://" in target or not target.strip():
        raise ValueError("invalid file")
    relative = (root / target).relative_to(root)
    if not relative.parts or ".." in relative.parts:
        raise ValueError("invalid path")
    return _file_digest(root, relative)


def file_contracts(lane, field):
    return {key for key in lane.get(field, []) if isinstance(key, str) and key.startswith("file-sha256:")}


def handoff_manifest(state, lane, manifest, producers, *, inputs_only=False):
    """Validate one worker's actual files. A renamed copy needs the same producer bytes."""
    inputs = file_contracts(lane, "inputContracts")
    outputs = set() if inputs_only else file_contracts(lane, "outputContracts")
    keys = inputs | outputs
    if not keys or inputs & outputs or "file-sha256:" in keys:
        raise ValueError("expected distinct named file-sha256 contracts")
    if not isinstance(manifest, list) or not all(isinstance(m, dict) for m in manifest):
        raise ValueError("missing handoff artifactManifest")
    entries = {}
    for entry in manifest:
        key = entry.get("deliverableId")
        if not isinstance(key, str) or key not in keys or key in entries:
            raise ValueError("unknown or duplicate handoff contract")
        if not isinstance(entry.get("id"), str) or not entry["id"].strip():
            raise ValueError(f"{key} missing artifact id")
        fingerprint = entry.get("artifactFingerprint")
        if not isinstance(fingerprint, str) or not re.fullmatch("[0-9a-f]{64}", fingerprint):
            raise ValueError(f"{key} requires a lowercase SHA-256")
        if key in inputs and producers is not None and producers.get(key) != fingerprint:
            raise ValueError(f"{key} does not match a completed producer")
        try:
            actual = _project_digest(state, entry.get("path"))
        except (OSError, ValueError):
            raise ValueError(f"{key} missing, unsafe or unreadable local file") from None
        if actual != fingerprint:
            raise ValueError(f"{key} changed since handoff")
        entries[key] = fingerprint
    if keys - entries.keys():
        raise ValueError("missing handoff version: " + ", ".join(sorted(keys - entries.keys())))
    return {key: entries[key] for key in outputs}


def handoff_check(state, lanes, workers):
    """Return only proven producer versions in the applicable dependency closure."""
    producers, blockers = {}, []
    if state.get("enforcementMode") != "workflow_only":
        return producers, blockers
    # Lane storage order need not be dependency order. Check each receipt's
    # bytes once, then reconcile all consumed versions with their producers.
    consumed = []
    for lane in lanes:
        if not (file_contracts(lane, "outputContracts") or file_contracts(lane, "inputContracts")):
            continue
        name = lane["name"]
        receipts = [w for w in workers if w["lane"] == name and w.get("decision") == "pass"
                    and w.get("status") == "done" and w.get("callbackReceived")]
        if not receipts:
            blockers.append(f"{name}: missing completed file handoff")
        for worker in receipts:
            try:
                manifest = worker.get("artifactManifest")
                versions = handoff_manifest(state, lane, manifest, None)
                consumed.extend((name, m["deliverableId"], m["artifactFingerprint"]) for m in manifest
                                if m["deliverableId"] not in versions)
                if versions.keys() & producers.keys():
                    raise ValueError("multiple producers for one handoff, use a distinct contract per version")
                producers.update(versions)
            except ValueError as exc:
                blockers.append(f"{name}: {exc}")
    for name, key, version in consumed:
        if producers.get(key) != version:
            blockers.append(f"{name}: {key} does not match a completed producer")
    return producers, blockers


def artifact_readback(state, workers):
    """Only the declared local file and its producer's exact manifest entry qualify."""
    spec = state.get("contractSpec") or {}
    delivery = spec.get("deliverable", {})
    target = delivery.get("target", "")
    if not target:
        return {"status": "not-applicable"}
    required = delivery.get("readback") == "local-sha256"
    result = {"target": target, "status": "unknown", "required": required}
    if "://" in target:
        return dict(result, reason="external target needs provider readback")
    root = Path((state.get("executionPolicy") or {}).get("targetProjectPath") or "")
    owners = set(delivery.get("lanes", []))
    if delivery.get("lane"):
        owners.add(delivery["lane"])
    if not owners:
        owners.update(lane["name"] for lane in state.get("lanes", [])
                      if lane.get("writeBoundary") in {"draft-file", "approved-target"})
    expected = set()
    for worker in workers:
        if worker.get("lane") not in owners or worker.get("decision") != "pass":
            continue
        for entry in worker.get("artifactManifest") or []:
            if not isinstance(entry, dict) or not isinstance(entry.get("path"), str):
                continue
            if entry.get("deliverableId") != delivery.get("id") or root / entry["path"] != root / target:
                continue
            value = entry.get("artifactFingerprint")
            if isinstance(value, str) and re.fullmatch(r"[a-fA-F0-9]{64}", value):
                expected.add(value.lower())
    if not expected:
        return dict(result, reason="no matching producer SHA-256")
    if len(expected) != 1:
        return dict(result, required=True, reason="conflicting producer fingerprints")
    expected_hash = expected.pop()
    result["reviewedSha256"] = expected_hash
    if not root.is_absolute() or root == Path("/") or ".." in root.parts:
        return dict(result, reason="no bounded project root")
    result["required"] = True
    try:
        actual = _project_digest(state, target)
    except FileNotFoundError:
        return dict(result, status="missing", reason="target or parent missing")
    except (OSError, ValueError):
        return dict(result, reason="outside project, unsafe, unreadable or unstable file")
    return dict(result, status="match" if actual == expected_hash else "changed", currentSha256=actual)


def evidence_issues(results, spec):
    """Detect undifferentiated evidence, allowing a common report with precise locations."""
    cases = {case["id"]: case for case in spec.get("acceptance", [])}
    groups = defaultdict(list)
    errors = []
    for result in results:
        if not isinstance(result, dict):
            continue
        key = result.get("id")
        case = cases.get(key, {})
        text = result.get("evidence")
        if not isinstance(text, str):
            continue
        locator = result.get("locator")
        location = locator.strip() if isinstance(locator, str) else ""
        groups[(" ".join(text.split()), location)].append(str(key))
        if case.get("requiredScope"):
            if result.get("observedScope") != case["requiredScope"] or not location:
                errors.append(f"{key} requires locator and observedScope={case['requiredScope']}")
    repeated = [ids for ids in groups.values() if len(ids) > 1]
    return errors, repeated


def participation(workers, observed):
    if not observed:
        return {"status": "unknown", "unmatched": [], "blockers": []}
    unmatched = []
    for event in observed:
        if not any(worker.get("runtimeHandle") == event["runtimeHandle"]
                   and worker.get("lane") == event["lane"]
                   and ("workerId" not in event or event["workerId"] == worker.get("workerId"))
                   and ("requestId" not in event or event["requestId"] == worker.get("requestId"))
                   for worker in workers):
            unmatched.append(event)
    return {"status": "unmatched" if unmatched else "matched-supplied",
            "observedCount": len(observed), "unmatched": unmatched,
            "blockers": [f"Untracked contribution: {e['runtimeHandle']} -> {e['lane']} ({e['source']})"
                         for e in unmatched]}


def delivery_report(state, workers, observed=None):
    spec = state.get("contractSpec") or {}
    readback = artifact_readback(state, workers)
    participants = participation(workers, observed)
    blockers, warnings = [], []
    if readback["status"] not in {"match", "not-applicable"}:
        messages = blockers if readback["required"] else warnings
        messages.append(f"Current artifact {readback['status']}: {readback['target']} "
                        + readback.get("reason", "requires fresh review"))
    blockers.extend(participants["blockers"])
    for worker in workers:
        _, repeated = evidence_issues(worker.get("checkResults") or [], spec)
        for ids in repeated:
            warnings.append(f"Shared evidence without distinct observations: {worker['workerId']} -> {', '.join(ids)}")
    unmapped = [item["id"] for item in spec.get("intentAnchors", [])
                if item.get("required", True) and not item.get("acceptanceIds")]
    if unmapped:
        warnings.append("Intent without explicit acceptance mapping: " + ", ".join(unmapped))
    # A linked commitment cannot be satisfied by an orphan acceptance case.
    structured = state.get("planDigest") and (
        state.get("verificationEnforcement") == "structured-v1" or state.get("structuredVerificationEnforced")
    )
    if state.get("enforcementMode") == "semantic_strict" and not structured and all(lane.get("status") == "done" for lane in state.get("lanes", [])):
        expected = {ref for anchor in spec.get("intentAnchors", []) if anchor.get("required", True)
                    for ref in anchor.get("acceptanceIds", [])}
        expected.update(case["id"] for case in spec.get("acceptance", []) if case.get("requiredScope"))
        covered = {r.get("id") for w in workers if w.get("decision") == "pass"
                   for r in w.get("checkResults") or [] if isinstance(r, dict) and r.get("status") == "pass"}
        if expected - covered:
            blockers.append("Missing acceptance evidence: " + ", ".join(sorted(expected - covered)))
    return {"artifact": readback, "participation": participants,
            "blockers": blockers, "warnings": warnings}


def continuation(state, workers, report):
    spec = state.get("contractSpec") or {}
    inquiry = (state.get("inquiry") or {}).get("current") or {}
    policy = state.get("executionPolicy") or {}
    owners = {lane["name"]: [] for lane in state.get("lanes", [])}
    for worker in workers:
        owners.setdefault(worker["lane"], []).append({
            key: worker.get(key) for key in ("workerId", "requestId", "laneRuntime", "runtimeHandle", "status", "workerLifecycle", "decision")
        })
    return {
        "goal": state.get("goal"), "originalIntent": inquiry.get("originalIntent"),
        "contract": state.get("contract"), "lastRevision": (state.get("revisions") or [None])[-1],
        "contractRevision": state.get("contractRevision"),
        "contractDigest": state.get("contractDigest"), "recordedFinalization": state.get("finalization"),
        "agreement": {k: policy.get(k) for k in ("mode", "targetProjectId", "targetProjectPath",
                      "runtimeSelectionPolicy", "nativeThreadUserApproved", "independentReviewRequired")},
        "deliverable": spec.get("deliverable"), "intentAnchors": spec.get("intentAnchors", []),
        "bindingDecisions": [d for d in spec.get("decisionLedger", []) if d.get("status") == "binding"],
        "acceptance": spec.get("acceptance", []), "preserve": spec.get("preserve", []),
        "forbidden": spec.get("forbidden", []), "allowedChanges": spec.get("allowedChanges", []),
        "writePolicy": spec.get("writePolicy"),
        "lanes": [{**{k: lane.get(k) for k in ("name", "semanticOwner", "writeBoundary", "status", "dependsOn",
                                                "workerRequired", "recommendedRuntime")},
                   "workers": owners[lane["name"]]} for lane in state.get("lanes", [])],
        "understanding": inquiry.get("understanding"), "nextAction": inquiry.get("nextAction"),
        "openQuestions": [q for q in inquiry.get("questions", []) if q.get("status") == "open" or
                          (q.get("completionImpact") == "core" and q.get("resolutionRevision") != state.get("contractRevision"))],
        "openCorrections": [e for e in state.get("correctionEvents", []) if e.get("status") == "open"],
        "currentDelivery": report,
    }


def weakened_commitments(old, new):
    """Detect explicit loss of a required anchor, linked check or verification scope."""
    current = {a["id"]: a for a in new.get("intentAnchors", []) if a.get("required", True)}
    changed = {a["id"] for a in old.get("intentAnchors", []) if a.get("required", True)
               and (a["id"] not in current or
                    set(a.get("acceptanceIds", [])) - set(current[a["id"]].get("acceptanceIds", [])))}
    scopes = {case["id"]: case.get("requiredScope") for case in new.get("acceptance", [])}
    changed.update(case["id"] for case in old.get("acceptance", [])
                   if case.get("requiredScope") and case["requiredScope"] != scopes.get(case["id"]))
    if old.get("deliverable", {}).get("readback") and not new.get("deliverable", {}).get("readback"):
        changed.add(old["deliverable"]["id"])
    return changed
