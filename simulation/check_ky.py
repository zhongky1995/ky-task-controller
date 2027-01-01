#!/usr/bin/env python3
"""Local KY-TASK release checks. Isolated, synthetic, no agents, network or business writes.
Python 3.10+ and Node.js. Pass the installed plugin folder (parent of mcp/).
Exit 0 = no failed assertions (NOTE = design boundary); exit 1 = failed assertion; exit 2 = harness error.
"""
import argparse
import contextlib
import json
import os
import select
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

P = argparse.ArgumentParser(description=__doc__)
P.add_argument(
    "plugin",
    nargs="?",
    default=Path(__file__).resolve().parents[1],
    type=Path,
    help="KY-TASK plugin root or repository",
)
P.add_argument("--json", type=Path, help="save sanitized results to a new file")
A = P.parse_args()
root = A.plugin.expanduser().resolve()
if (root / "plugins/task-controller").is_dir():
    root = root / "plugins/task-controller"
version = json.loads((root / ".codex-plugin/plugin.json").read_text())["version"]
cases = []
results = []
next_id = 0
AGENT = "managed_agent_worker"
SESSION = "native_thread_lane"


class Refused(RuntimeError):
    pass


@contextlib.contextmanager
def server(work):
    global proc, temp
    temp = Path(work)
    # Keep the test controller out of personal caches and configured real projects.
    env = dict(
        PATH=os.environ["PATH"],
        HOME=str(temp),
        TMPDIR=str(temp),
        PYTHONDONTWRITEBYTECODE="1",
        PYTHONUTF8="1",
        LANG="en_US.UTF-8",
    )
    copy = temp / "controller"
    shutil.copytree(
        root,
        copy,
        ignore=shutil.ignore_patterns(
            ".git", "__pycache__", ".pytest_cache", "*.pyc", "dist", "node_modules"
        ),
    )
    proc = subprocess.Popen(
        ["node", "mcp/server.mjs"],
        cwd=copy,
        env=env,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    )
    try:
        hello = rpc(
            "initialize",
            dict(
                protocolVersion="2025-03-26",
                clientInfo=dict(name="release-check", version="1"),
                capabilities={},
            ),
        )
        if hello["serverInfo"]["version"] != version:
            raise RuntimeError("wrong server version")
        proc.stdin.write(json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}) + "\n")
        proc.stdin.flush()
        yield
    finally:
        proc.stdin.close()
        try:
            proc.wait(timeout=4)
        except subprocess.TimeoutExpired:
            proc.terminate()
            proc.wait(timeout=5)


def rpc(method, params):
    global next_id
    next_id += 1
    req = dict(jsonrpc="2.0", method=method, id=next_id, params=params)
    proc.stdin.write(json.dumps(req, ensure_ascii=False) + "\n")
    proc.stdin.flush()
    if not select.select([proc.stdout], [], [], 30)[0]:
        raise TimeoutError(method)
    res = json.loads(proc.stdout.readline())
    if res.get("id") != next_id:
        raise RuntimeError("mismatched RPC response")
    if "error" in res:
        error = res["error"]
        if method == "tools/call" and error.get("code") == -32602:
            raise Refused(error["message"])
        raise RuntimeError(error["message"])
    return res["result"]


def call(tool, **params):
    if tool not in ("plan_orchestration", "route_capabilities"):
        params["statePath"] = str(state)
    out = rpc("tools/call", dict(name="task_controller_" + tool, arguments=params))
    val = out["content"][0]["text"]
    if out.get("isError"):
        raise Refused(val)
    return json.loads(val)


def reject(tool, **kw):
    try:
        call(tool, **kw)
    except Refused as e:
        return str(e)
    return ""


def case(title, kind="guard"):
    def collect(fn):
        cases.append((fn, title, kind))
        return fn

    return collect


def lane(name, local=False, owner=True, deps=(), **fields):
    out = dict(
        name=name,
        kind="controller" if local else "research",
        purpose="prepare " + name,
        contributionRole="primary" if owner else "supporting",
        semanticOwner=owner,
        semanticAuthority="define" if owner else "constrain",
        dependsOn=list(deps),
        dependencyReasons={x: "consume " + x for x in deps},
        workerRequired=not local,
        writeBoundary="read-only",
        capabilityRequirements=[] if local else ["lab"],
    )
    out.update(fields)
    return out


def setup(*lanes, policy=None, goal="isolated example", **opts):
    p = dict(mode="distributed", eligibleRuntimes=[AGENT], orchestrationPolicy="strict")
    if all(not l.get("workerRequired") for l in lanes):
        p.update(mode="direct", eligibleRuntimes=[])
    p.update(policy or {})
    return call(
        "init",
        goal=goal,
        executionPolicy=p,
        laneDefinitions=lanes,
        activeCapabilityIds=["lab"],
        runtimeAvailability={"lab": True},
        **opts
    )


def bind(name="job", handle="fake-agent"):
    claim = call("claim_dispatch", lane=name, requestId="req-" + name)
    fields = claim["registration"]["arguments"]
    call(
        "register_worker",
        **fields,
        workerId="w-" + name,
        runtimeHandle=handle,
        threadToolCheck="isolated simulator"
    )
    return dict(workerId="w-" + name, fromLane=name, callbackModeObserved="managed_result_collected")


def status(name):
    return next(l for l in call("status")["lanes"] if l["name"] == name)


def ready():
    return [l["name"] for l in call("ready_lanes")["readyLanes"]]


def finish(name):
    return call("complete_lane", lane=name, artifact="fixture-" + name)


def visible():
    return dict(
        eligibleRuntimes=[AGENT, SESSION],
        nativeThreadUserApproved=True,
        targetProjectId="synthetic-project",
        projectResolutionSource="user_selected",
    )


@case("普通小改可直接完成")
def simple():
    setup(lane("edit", True))
    finish("edit")
    r = call("finalize")
    return r["status"] == "finalized" and not call("status")["workers"], r["status"]


@case("主会话与后台并行，收口等待双方")
def local_join():
    setup(
        lane("service", True),
        lane("panel", owner=False),
        lane("join", True, False, ["service", "panel"]),
        policy={"maxParallelWorkers": 1},
    )
    cb = bind("panel")
    free = ready()
    call("record_callback", **cb, gateDecision="pass", artifact="panel")
    finish("panel")
    early = reject("finalize")
    finish("service")
    return free == ["service"] and bool(early) and ready() == ["join"], dict(
        readyWhileBusy=free, join=ready()
    )


@case("未授权的持续任务应提示确认")
def approval():
    try:
        setup(lane("job", continuityRequired=True))
    except Refused as e:
        return "ask the user" in str(e) and not state.exists(), str(e)
    return False, "accepted"


@case("授权后持续负责人和一次性验证分别调度")
def mixed():
    out = setup(lane("job", continuityRequired=True), lane("test", owner=False), policy=visible())
    got = [x["recommendedRuntime"] for x in out["lanes"]]
    return got == [SESSION, AGENT], got


@case("独立审阅不能沿用作者身份")
def independence():
    setup(
        lane(
            "author",
            kind="implementation",
            semanticAuthority="define-and-implement",
            writeBoundary="draft-file",
        ),
        lane(
            "read",
            owner=False,
            kind="review",
            contributionRole="verification",
            semanticAuthority="verify",
            writeBoundary="review-only",
            deps=["author"],
        ),
    )
    cb = bind("author")
    call("record_callback", **cb, gateDecision="pass", artifact="draft")
    finish("author")
    try:
        bind("read", handle="fake-agent")
    except Refused as e:
        return "prior writer" in str(e), str(e)
    return False, "author accepted"


@case("审批结果写错字段时回传应被拒绝")
def bad_callback():
    setup(lane("job"))
    cb = bind()
    err = reject("record_callback", **cb, decision="needs-work", artifact="draft")
    return "gateDecision" in err and not call("status")["workers"][0]["callbackReceived"], err


@case("仪表板仅登记审阅时标清范围")
def board_scope():
    setup(
        lane(
            "read",
            kind="review",
            contributionRole="verification",
            semanticAuthority="verify",
            semanticOwner=False,
            writeBoundary="review-only",
        )
    )
    out = call("status", overview=True)
    return out.get("scope") == "review-only" and "仅覆盖审阅" in out["overview"], out.get("scope")


@case("放量被样稿的未通过状态挡住")
def dependency():
    setup(lane("sample", True), lane("batch", owner=False, deps=["sample"]))
    call("complete_lane", lane="sample", decision="needs-work", artifact="fix")
    err = reject("claim_dispatch", lane="batch", requestId="early")
    return "batch" not in ready() and bool(err), err


@case("并发上限与重复派单保护")
def capacity():
    setup(lane("first"), lane("other", owner=False), policy={"maxParallelWorkers": 1})
    req = dict(lane="first", requestId="req")
    call("claim_dispatch", **req)
    again = call("claim_dispatch", **req)["creationAction"]
    err = reject("claim_dispatch", lane="other", requestId="req2")
    return again != "create" and "capacity" in err, dict(retry=again, error=err)


@case("完工接口能否防止把返工误记为通过", "interface")
def wrong_finish_key():
    setup(lane("edit", True))
    before = state.read_bytes()
    err = reject("complete_lane", lane="edit", gateDecision="needs-work", artifact="must revise")
    unchanged = state.read_bytes() == before
    return "gateDecision" in err and "decision" in err and unchanged, dict(
        error=err, unchanged=unchanged
    )


@case("新任务未给回传结论时应避免自动记成通过", "scope")
def implicit_callback():
    setup(lane("job"))
    cb = bind()
    err = reject("record_callback", **cb, artifact="inspection results", risks="unresolved")
    if err:
        return True, err
    obs = call("status")["workers"][0]["decision"]
    stop = reject("complete_lane", lane="job", artifact="inspection results") or reject("finalize")
    return obs != "pass" or bool(stop), dict(recorded=obs, final=stop or "finalized")


@case("未过样稿的阻塞没有显式依赖时会不会自动识别", "scope")
def no_edge():
    setup(lane("sample", True), lane("batch", owner=False), goal="Accept sample before batch production")
    call("complete_lane", lane="sample", decision="needs-work", artifact="requires corrections")
    options = ready()
    return "batch" not in options, dict(available=options)


@case("主动传入的观察记录与真实登记不符时阻止收口")
def wrong_evidence():
    setup(lane("job"))
    cb = bind()
    call("record_callback", **cb, gateDecision="pass", artifact="result")
    finish("job")
    err = reject(
        "finalize", observedContributions=[dict(source="host", lane="job", runtimeHandle="other")]
    )
    return "Untracked contribution" in err, err


@case("只提供匹配的一部分参与者能否识别漏报", "scope")
def partial_evidence():
    setup(lane("one"), lane("two", owner=False))
    for name in ("one", "two"):
        cb = bind(name, "fake-" + name)
        call("record_callback", **cb, gateDecision="pass", artifact="result")
        finish(name)
    err = reject(
        "finalize", observedContributions=[dict(source="host", lane="one", runtimeHandle="fake-one")]
    )
    if err:
        return True, err
    report = call("status")["finalization"]["deliveryAtReview"]["participation"]
    return False, dict(registered=2, supplied=1, status=report["status"], final="finalized")


@case("同一版本的历史作者不得跨任务自审", "scope")
def authorship_gap():
    global state
    setup(
        lane(
            "job",
            kind="implementation",
            writeBoundary="draft-file",
            semanticAuthority="define-and-implement",
        )
    )
    cb = bind(handle="author")
    call("record_callback", **cb, gateDecision="pass", artifact="version-1")
    finish("job")
    call("finalize")
    state = temp / "different-state.json"
    setup(
        lane(
            "read",
            kind="review",
            contributionRole="verification",
            semanticAuthority="verify",
            semanticOwner=False,
            externalInputs=["version-1"],
            inputContracts=["version-1"],
            writeBoundary="review-only",
        )
    )
    try:
        bind("read", "author")
    except Refused as e:
        return "author" in str(e) or "prior writer" in str(e), str(e)
    return False, "same host handle accepted in another state"


@case("只登记审阅，整批还没交付时收口是否透露范围", "scope")
def partial_final():
    setup(
        lane(
            "read",
            kind="review",
            contributionRole="verification",
            semanticAuthority="verify",
            semanticOwner=False,
            writeBoundary="review-only",
        ),
        goal="Review and integrate all deliverables",
    )
    cb = bind("read")
    call("record_callback", **cb, artifact="read-only verdict", gateDecision="pass")
    finish("read")
    scope = call("status", overview=True)["scope"]
    f = call("finalize")
    return "scope" in f or "scope" in f["deliveryAtReview"], dict(
        board=scope, final=f["status"], scope=f.get("scope")
    )


@case("明确指定后台又要求持续协作时，工具应发出冲突提示", "guard")
def carryover():
    out = setup(lane("job", continuityRequired=True, runtimePreference=AGENT), policy=visible())
    item = out["lanes"][0]
    warn = [i["code"] for i in out["orchestrationWarnings"]]
    return "check_continuity" in warn, dict(runtime=item["recommendedRuntime"], warnings=warn)


@case("计划工具与初始化对持续任务的可执行判断", "guard")
def plan_vs_init():
    item = lane("job", continuityRequired=True)
    plan = call(
        "plan_orchestration",
        laneDefinitions=[item],
        activeCapabilityIds=["lab"],
        runtimeAvailability={"lab": True},
    )
    try:
        setup(item)
    except Refused as e:
        warns = [v["code"] for v in plan["warnings"]]
        return "check_continuity" in warns and "ask the user" in str(e), dict(
            planReady=plan["runtimeReady"], hints=warns, initRefused=True
        )
    return False, "inconsistent"


@case("临时样例结束后，新增持续任务能否在原状态更新授权", "phase")
def phase_handoff():
    setup(lane("job"))
    cb = bind()
    call("record_callback", **cb, gateDecision="pass", artifact="accepted draft")
    finish("job")
    call("finalize")
    spec = lane("next", owner=False, deps=["job"], continuityRequired=True)
    spec["lane"] = spec.pop("name")
    schema = {s["name"]: s["inputSchema"]["properties"] for s in rpc("tools/list", {})["tools"]}
    err = reject("insert_lane", **spec)
    update = [
        k
        for k, v in schema.items()
        if k != "task_controller_init"
        and any(x in v for x in ["executionPolicy", "nativeThreadUserApproved", "eligibleRuntimes"])
    ]
    return bool(update), dict(insertError=err[:200], changePolicyTools=update)


@case("决策审阅没有上游时，可派列表和实际占位是否一致", "interface")
def readiness():
    item = lane(
        "inspect",
        kind="decision-review",
        semanticAuthority="constrain",
        contributionRole="prerequisite",
        semanticOwner=False,
        writeBoundary="review-only",
    )
    setup(item, enforcementMode="workflow_only", semanticDowngradeReason="isolated audit test")
    options = ready()
    err = reject("claim_dispatch", lane="inspect", requestId="first")
    return "inspect" not in options and "dependency worker" in err, dict(ready=options, refusal=err)


@case("主会话完成后改动同名产物能否识别", "scope")
def unbound_version():
    output = temp / "sample.txt"
    output.write_text("A")
    setup(lane("local", True, writeBoundary="draft-file", writeTargets=[str(output)]))
    call("complete_lane", lane="local", artifact=str(output))
    output.write_text("B")
    err = reject("finalize")
    return bool(err), err or "generic local artifact: A -> B, finalized without version binding"


@case("独立审阅字段拼错时能否阻止降为自检", "interface")
def typo_worker():
    # Simulate a common mistake: workerRequired was misspelled on an independent review.
    item = lane(
        "read",
        kind="review",
        contributionRole="verification",
        semanticAuthority="verify",
        semanticOwner=False,
        writeBoundary="review-only",
    )
    item.pop("workerRequired")
    errors = {}
    for key in ("workerRequried", "wokerRequired", "wrokerRequired"):
        try:
            setup(dict(item, **{key: True}), policy={"mode": "distributed", "eligibleRuntimes": [AGENT]})
        except Refused as e:
            errors[key] = str(e)
            if state.exists() or key not in str(e) or "workerRequired" not in str(e):
                return False, errors
        else:
            return False, dict(accepted=key, required=status("read")["workerRequired"])
    return True, errors


@case("同一份仅限任务包的要求，经策略指定执行者后仍保留隔离", "interface")
def inferred_policy():
    errors = []
    for source in ("top", "metadata", "review"):
        options = dict(contextPolicy="packet_only")
        if source == "metadata":
            options = dict(metadata=options)
        job = lane("job", workerRequired=False, continuityRequired=True, **options)
        lanes = [job]
        policy = dict(visible(), mode="distributed", requiredWorkerLanes=["job"])
        if source == "review":
            policy.update(independentReviewRequired=True, requiredWorkerLanes=[])
            job.update(
                kind="review",
                semanticAuthority="verify",
                contributionRole="verification",
                semanticOwner=False,
                writeBoundary="review-only",
                dependsOn=["author"],
                dependencyReasons={"author": "read output"},
            )
            lanes.insert(
                0,
                lane(
                    "author",
                    kind="implementation",
                    semanticAuthority="define-and-implement",
                    writeBoundary="draft-file",
                ),
            )
        try:
            setup(
                *lanes,
                policy=policy,
                enforcementMode="workflow_only",
                semanticDowngradeReason="isolated policy check"
            )
        except Refused as e:
            if "packet_only" not in str(e) or state.exists():
                return False, dict(source=source, error=str(e))
            errors.append(source)
        else:
            return False, dict(source=source, context=status("job")["contextPolicy"])
    return True, dict(rejected=errors)


@case("显式隔离与持续会话冲突应在派单前暴露")
def explicit_policy():
    try:
        setup(lane("job", continuityRequired=True, contextPolicy="packet_only"), policy=visible())
    except Refused as e:
        return "isolation" in str(e) or "packet_only" in str(e), str(e)
    return False, "conflicting options accepted"


@case("尚未完成的主会话任务不会被合并验收越过")
def controller_pending():
    setup(lane("core", True), lane("verify", True, False, ["core"]))
    e = reject("complete_lane", lane="verify", artifact="attempt early")
    f = reject("finalize")
    return bool(e and f), dict(earlyError=e[:90], canFinalize=not f)


@case("未核验的外部能力不能直接派单")
def unknown_tool():
    call(
        "init",
        goal="unknown capability",
        laneDefinitions=[lane("job")],
        executionPolicy={"mode": "distributed", "eligibleRuntimes": [AGENT]},
        activeCapabilityIds=["lab"],
    )
    err = reject("claim_dispatch", lane="job", requestId="early")
    return "capability_runtime_unverified" in err, err


@case("临时样例能力被照搬到工程任务，能否识别错配", "scope")
def mismatch():
    job = lane(
        "build",
        purpose="Build and integrate a hardware communications driver",
        kind="implementation",
        semanticAuthority="define-and-implement",
        writeBoundary="draft-file",
        capabilityRequirements=["text-only"],
    )
    cap = {"id": "text-only", "name": "Plain text spell checker", "status": "active"}
    plan = call(
        "plan_orchestration",
        laneDefinitions=[job],
        activeCapabilityIds=["text-only"],
        availableCapabilities=[cap],
        runtimeAvailability={"text-only": True},
    )
    return not plan["runtimeReady"], dict(
        runtimeReady=plan["runtimeReady"], warnings=[x["code"] for x in plan["warnings"]]
    )


@case("只声明“独立”，没有登记执行者时必须阻止通过")
def no_worker():
    setup(lane("job"))
    err = reject("complete_lane", lane="job", artifact="done")
    return bool(err), err


@case("回传中的请求编号与执行者不匹配时拒收")
def bound_id():
    setup(lane("job"))
    cb = bind()
    err = reject(
        "record_callback", **cb, requestId="unrelated", artifact="override", gateDecision="pass"
    )
    return bool(err) and not call("status")["workers"][0]["callbackReceived"], err


@case("严格验收模式拒绝缺失结构化任务约定")
def missing_contract():
    try:
        setup(
            lane(
                "job",
                kind="implementation",
                semanticAuthority="define-and-implement",
                writeBoundary="approved-target",
            ),
            enforcementMode="semantic_strict",
        )
    except Refused as e:
        return "contract" in str(e).lower(), str(e)
    return False, "missing semantic contract accepted"


@case("已登记的返工结论不能被整体收口越过")
def correct_finish_key():
    setup(lane("edit", True))
    call("complete_lane", lane="edit", decision="needs-work", artifact="must revise")
    observed = status("edit")["decision"]
    err = reject("finalize")
    return observed == "needs-work" and bool(err), dict(recorded=observed, blocked=bool(err))


@case("并行项目里主会话可否直接承担正式写入", "phase")
def main_write():
    out = setup(
        lane("service", True, writeBoundary="approved-target", capabilityRequirements=["lab"]),
        lane("device", owner=False),
        enforcementMode="workflow_only",
        semanticDowngradeReason="isolated role policy check",
    )
    s = out["lanes"][0]
    return not s["workerRequired"], dict(
        kind=s["kind"],
        requestedWorker=False,
        workerRequired=s["workerRequired"],
        runtime=s["recommendedRuntime"],
    )


def replay(i):
    path = Path(__file__).with_name("scenarios.json")
    spec = json.loads(path.read_text(encoding="utf-8").replace("__FIXTURE__", str(temp)))[i]
    init = spec["init"]
    plan = {k: init[k] for k in spec["plan_fields"] if k in init}
    plan.update(spec["plan_overrides"])
    call("plan_orchestration", **plan)
    call("init", **init)
    board = call("status", overview=True)
    first = ready()
    return {l["name"]: l for l in call("status")["lanes"]}, board, first


@case("回放一 · 试验转正式开发，持续负责人和主会话都可见", "scenario")
def sim_development():
    tasks, board, start = replay(0)
    pair = [n for n, t in tasks.items() if t["recommendedRuntime"] == SESSION]
    local = [n for n, t in tasks.items() if t["kind"] == "controller" and not t["workerRequired"]]
    ok = (
        set(pair) == {"客户端", "设备接入"}
        and {"服务端", "最终联调"} <= set(local)
        and start == ["公共接口"]
        and {"客户端", "设备接入", "服务端"} <= set(tasks["最终联调"]["dependsOn"])
        and "服务端" in board["overview"]
    )
    return ok, dict(visiblePlan=pair, local=local, first=start, assignments=len(tasks))


@case("回放二 · 三类受众的样稿未确认前，批量生产不可派", "scenario")
def sim_batch():
    tasks, board, start = replay(1)
    names = ["booking", "trouble", "training"]
    early = [
        bool(reject("claim_dispatch", lane="batch-" + key, requestId="early-" + key)) for key in names
    ]
    samples = set(tasks["sample-proof"]["dependsOn"])
    ok = (
        start == ["scope"]
        and all(early)
        and samples == {"sample-" + k for k in names}
        and "sample-proof" in tasks["adopt"]["dependsOn"]
        and all("adopt" in tasks["batch-" + k]["dependsOn"] for k in names)
    )
    return ok, dict(first=start, samples=sorted(samples), earlyBlocked=early, assignments=len(tasks))


@case("回放三 · 只看指定成品、需要独立执行者，不能自行签收", "scenario")
def sim_review():
    tasks, board, start = replay(2)
    t = tasks["procurement-review"]
    err = reject("complete_lane", lane=t["name"], artifact="attempt to self-certify")
    ok = (
        board["scope"] == "review-only"
        and t["workerRequired"]
        and t["contextPolicy"] == "packet_only"
        and t["inputContracts"] == ["V2"]
        and t["externalInputs"] == ["V2"]
        and t["writeBoundary"] == "review-only"
        and start == [t["name"]]
        and bool(err)
    )
    return ok, dict(
        scope=board["scope"], inputs=t["inputContracts"], selfCertificationBlocked=bool(err), first=start
    )


@case("已为甲预留派单位置，登记前新增乙，甲还能否正常登记", "interface")
def interleaved_insert():
    setup(lane("a"))
    claim = call("claim_dispatch", lane="a", requestId="req-a")
    args = claim["registration"]["arguments"]
    spec = lane("b", owner=False)
    spec["lane"] = spec.pop("name")
    before = state.read_bytes()
    err = reject("insert_lane", **spec)
    if err and state.read_bytes() != before:
        return False, "blocked insertion changed state"
    reg = reject(
        "register_worker",
        **args,
        workerId="w-a",
        runtimeHandle="fake-a",
        threadToolCheck="isolated simulator"
    )
    if err and not any(w in err.lower() for w in ("claim", "dispatch", "reservation")):
        raise RuntimeError("Unexpected insertion error: " + err)
    if reg:
        call(
            "release_dispatch",
            claimId=claim["claimId"],
            outcome="stopped",
            evidence="isolated stub stopped",
        )
    if err and not reg:
        call("insert_lane", **spec)
    return "dispatch_in_progress" in err and not reg and status("b")["status"] == "pending", dict(
        insert=err or "accepted", register=reg or "accepted"
    )


@case("如实释放未创建的占位后，能重新派单并继续新增任务")
def recover_after_release():
    setup(lane("a"), policy={"maxParallelWorkers": 1})
    first = call("claim_dispatch", lane="a", requestId="not-created")
    call(
        "release_dispatch",
        claimId=first["claimId"],
        outcome="not-created",
        evidence="simulator confirms no creation",
    )
    cb = bind("a")
    spec = lane("b", owner=False)
    spec["lane"] = spec.pop("name")
    call("insert_lane", **spec)
    call("record_callback", **cb, gateDecision="pass", artifact="A")
    finish("a")
    choices = ready()
    return "b" in choices, dict(newReady=choices, recovered=True)


@case("模拟项目会话 · 跨项目错绑被拒，原占位可重试、回传、汇合", "scenario")
def native_roundtrip():
    setup(
        lane("session", continuityRequired=True),
        lane("join", True, False, ["session"]),
        policy=visible(),
    )
    claim = call("claim_dispatch", lane="session", requestId="native-1")
    args = dict(
        lane="session",
        claimId=claim["claimId"],
        requestId="native-1",
        laneRuntime=SESSION,
        workerId="native-worker",
        runtimeHandle="fake-thread",
        threadId="fake-thread",
        projectTargetType="project",
        projectEnvironment="local",
        task="synthetic isolated task",
        threadToolCheck="mock project transport",
        controllerThreadId="controller",
        replyToThreadId="controller",
    )
    before = state.read_bytes()
    wrong = reject("register_worker", **args, projectId="wrong-project")
    unchanged = before == state.read_bytes()
    call("register_worker", **args, projectId="synthetic-project")
    board = call("status", overview=True)["overview"]
    call(
        "record_callback",
        workerId="native-worker",
        fromLane="session",
        gateDecision="pass",
        callbackModeObserved="active_message",
        artifact="synthetic return",
    )
    finish("session")
    joined = ready()
    finish("join")
    event = dict(
        lane="session", workerId="native-worker", runtimeHandle="fake-thread", source="mock host"
    )
    outcome = call("finalize", observedContributions=[event])
    ok = (
        "project_affinity_mismatch" in wrong
        and unchanged
        and joined == ["join"]
        and all(t in board for t in ["session", "join"])
        and outcome["status"] == "finalized"
    )
    return ok, dict(rejected=wrong, originalClaimKept=unchanged, ready=joined, final=outcome["status"])


@case("增补任务时不丢失明确隔离或独立执行的要求", "interface")
def inserted_flags():
    setup(lane("a"), policy=visible())
    spec = lane("b", owner=False)
    spec["lane"] = spec.pop("name")
    spec["workerRequried"] = spec.pop("workerRequired")
    before = state.read_bytes()
    typo = reject("insert_lane", **spec)
    spec.pop("workerRequried")
    spec.update(
        workerRequired=False,
        kind="implementation",
        writeBoundary="draft-file",
        continuityRequired=True,
        contextPolicy="packet_only",
    )
    conflict = reject("insert_lane", **spec)
    return ("worker" in typo.lower() and "packet_only" in conflict and state.read_bytes() == before), [
        typo,
        conflict,
    ]


@case("规划和初始化拒绝错误的执行者字段，兼容旧 metadata 写法", "interface")
def worker_fields():
    bad = lane("reader")
    bad["workerRequried"] = bad.pop("workerRequired")
    refused = reject("plan_orchestration", laneDefinitions=[bad])
    bad.pop("workerRequried")
    bad["metadata"] = {"workerRequired": "true"}
    try:
        setup(bad, policy={"mode": "distributed", "eligibleRuntimes": [AGENT]})
    except Refused as e:
        error = str(e)
    else:
        return False, "string flag accepted"
    bad["metadata"]["workerRequired"] = True
    plan = setup(bad, policy={"mode": "distributed", "eligibleRuntimes": [AGENT]})
    return (
        "worker" in refused.lower() and "boolean" in error.lower() and plan["lanes"][0]["workerRequired"]
    ), [refused, error]


@case("错误结论不改已登记状态，显式 blocked 仍能写入", "interface")
def decision_integrity():
    setup(lane("edit", True))
    before = state.read_bytes()
    answers = []
    for invalid in (
        dict(decision=""),
        dict(decision=None),
        dict(decision="pass", gateDecision="blocked"),
    ):
        err = reject("complete_lane", lane="edit", artifact="draft", **invalid)
        answers.append(err)
        if "decision" not in err or state.read_bytes() != before:
            return False, answers
    call("complete_lane", lane="edit", artifact="draft", decision="blocked")
    return status("edit")["decision"] == "blocked" and bool(reject("finalize")), answers


@case("决策审阅等待上游，完成后可正常派出", "interface")
def review_eligible():
    setup(
        lane("source"),
        lane(
            "inspect",
            kind="decision-review",
            owner=False,
            deps=["source"],
            contributionRole="prerequisite",
            writeBoundary="review-only",
        ),
        enforcementMode="workflow_only",
        semanticDowngradeReason="isolated review",
    )
    initial = ready()
    worker = bind("source")
    call("record_callback", **worker, gateDecision="pass", artifact="basis")
    finish("source")
    available = ready()
    claim = call("claim_dispatch", lane="inspect", requestId="review-1")
    registration = claim["registration"]
    call(
        "register_worker",
        **registration["arguments"],
        workerId="fresh-reader",
        runtimeHandle="reader-2",
        threadToolCheck="mock host",
        reviewsWorkerIds=["w-source"]
    )
    registered = next(w for w in call("status")["workers"] if w["workerId"] == "fresh-reader")
    subjects = registered["reviewsWorkerIds"]
    return (
        initial == ["source"]
        and available == ["inspect"]
        and subjects == ["w-source"]
        and "reviewsWorkerIds" in registration["supply"]
    ), dict(initial=initial, ready=available, subjects=subjects)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="ky-fixtures-") as work, server(work):
        for fn, label, kind in cases:
            state = temp / (fn.__name__ + ".json")
            try:
                ok, evidence = fn()
                status_code = "PASS" if ok else ("NOTE" if kind in ("scope", "phase") else "GAP")
            except Exception as exc:
                status_code = "ERROR"
                evidence = str(exc)
            safe = json.loads(json.dumps(evidence, ensure_ascii=False).replace(str(temp), "<TEMP>"))
            results.append(
                dict(id=fn.__name__, label=label, type=kind, status=status_code, evidence=safe)
            )
            print(status_code, fn.__name__, str(safe)[:195], flush=True)
    report = {
        "version": version,
        "totals": {s: sum(r["status"] == s for r in results) for s in ("PASS", "GAP", "NOTE", "ERROR")},
        "cases": results,
    }
    if A.json:
        with A.json.open("x", encoding="utf-8") as out:
            json.dump(report, out, ensure_ascii=False, indent=2)
    print(report["version"], report["totals"])
    sys.exit(2 if report["totals"]["ERROR"] else (1 if report["totals"]["GAP"] else 0))
