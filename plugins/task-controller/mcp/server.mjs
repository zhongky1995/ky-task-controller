import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const SERVER_NAME = "KY-TASK State MCP";
const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PLUGIN_VERSION = JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, ".codex-plugin/plugin.json"), "utf8")).version;
const HELPER = path.resolve(PLUGIN_ROOT, "scripts/task_controller_state.py");
const RUNTIME_PROFILE_PATH = path.resolve(PLUGIN_ROOT, "config/worker-runtime-profiles.json");
const JsonRpcError = { METHOD_NOT_FOUND: -32601, INVALID_PARAMS: -32602 };
const RUNTIME_PROFILE_FIELDS = [
  "runtimeId",
  "profileVersion",
  "independent",
  "userVisible",
  "supportsPersistent",
  "requiresExplicitApproval",
  "approvalPolicyField",
  "identityBinding",
  "scopeKinds",
  "defaultScopeKind",
  "callbackModes",
  "defaultCallbackMode",
  "requiresThreadRouting",
  "selectionPriority",
];
const PROFILE_IDENTITY_BINDINGS = new Set(["thread_id_equals_runtime_handle", "opaque_runtime_handle"]);
const PROFILE_SCOPE_KINDS = new Set(["project", "projectless"]);
const PROFILE_CALLBACK_MODES = new Set([
  "active_message_required",
  "active_message_preferred",
  "controller_poll_allowed",
  "managed_result_collected",
]);

function loadRuntimeProfiles() {
  let registry;
  try {
    registry = JSON.parse(fs.readFileSync(RUNTIME_PROFILE_PATH, "utf8"));
  } catch (error) {
    throw new Error(`Cannot load worker runtime profiles: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!registry || typeof registry !== "object" || Array.isArray(registry)) {
    throw new Error("Worker runtime profile registry must be an object.");
  }
  if (typeof registry.registryVersion !== "string" || !registry.registryVersion.trim()) {
    throw new Error("Worker runtime profile registry requires registryVersion.");
  }
  if (!Array.isArray(registry.profiles) || registry.profiles.length === 0) {
    throw new Error("Worker runtime profile registry requires a non-empty profiles array.");
  }
  const seen = new Set();
  const priorities = new Set();
  for (const [index, profile] of registry.profiles.entries()) {
    if (!profile || typeof profile !== "object" || Array.isArray(profile)) {
      throw new Error(`Worker runtime profile ${index} must be an object.`);
    }
    const fields = Object.keys(profile).sort();
    if (JSON.stringify(fields) !== JSON.stringify([...RUNTIME_PROFILE_FIELDS].sort())) {
      throw new Error(`Worker runtime profile ${index} has missing or unknown fields.`);
    }
    if (typeof profile.runtimeId !== "string" || !profile.runtimeId.trim() || seen.has(profile.runtimeId)) {
      throw new Error(`Worker runtime profile ${index} has a missing or duplicate runtimeId.`);
    }
    if (typeof profile.profileVersion !== "string" || !profile.profileVersion.trim()) {
      throw new Error(`Worker runtime profile ${profile.runtimeId} requires profileVersion.`);
    }
    for (const field of [
      "independent",
      "userVisible",
      "supportsPersistent",
      "requiresExplicitApproval",
      "requiresThreadRouting",
    ]) {
      if (typeof profile[field] !== "boolean") {
        throw new Error(`Worker runtime profile ${profile.runtimeId} requires ${field}:boolean.`);
      }
    }
    if (typeof profile.approvalPolicyField !== "string"
      || profile.requiresExplicitApproval !== Boolean(profile.approvalPolicyField.trim())) {
      throw new Error(`Worker runtime profile ${profile.runtimeId} has an invalid approvalPolicyField.`);
    }
    if (!PROFILE_IDENTITY_BINDINGS.has(profile.identityBinding)) {
      throw new Error(`Worker runtime profile ${profile.runtimeId} has an invalid identityBinding.`);
    }
    if (!Array.isArray(profile.scopeKinds) || profile.scopeKinds.length === 0
      || profile.scopeKinds.some((scope) => !PROFILE_SCOPE_KINDS.has(scope))
      || new Set(profile.scopeKinds).size !== profile.scopeKinds.length
      || !profile.scopeKinds.includes(profile.defaultScopeKind)) {
      throw new Error(`Worker runtime profile ${profile.runtimeId} has invalid scopeKinds.`);
    }
    if (!Array.isArray(profile.callbackModes) || profile.callbackModes.length === 0
      || profile.callbackModes.some((mode) => !PROFILE_CALLBACK_MODES.has(mode))
      || new Set(profile.callbackModes).size !== profile.callbackModes.length
      || !profile.callbackModes.includes(profile.defaultCallbackMode)) {
      throw new Error(`Worker runtime profile ${profile.runtimeId} has an invalid defaultCallbackMode.`);
    }
    if (!Number.isInteger(profile.selectionPriority) || profile.selectionPriority < 0
      || priorities.has(profile.selectionPriority)) {
      throw new Error(`Worker runtime profile ${profile.runtimeId} has an invalid or duplicate selectionPriority.`);
    }
    seen.add(profile.runtimeId);
    priorities.add(profile.selectionPriority);
  }
  if (!registry.profiles.some((profile) => profile.independent)) {
    throw new Error("Worker runtime profile registry requires an independent runtime.");
  }
  return registry;
}

const RUNTIME_PROFILE_REGISTRY = loadRuntimeProfiles();
const TRUE_WORKER_RUNTIMES = RUNTIME_PROFILE_REGISTRY.profiles
  .filter((profile) => profile.independent)
  .map((profile) => profile.runtimeId);
const LANE_RUNTIMES = [
  ...TRUE_WORKER_RUNTIMES,
  "single_thread_section",
  "thread_create_unavailable",
];
const WORKER_LIFECYCLES = ["ephemeral", "persistent"];
const CONTEXT_POLICIES = ["packet_only", "checkpoint_delta"];
const RUNTIME_PREFERENCES = ["auto", ...TRUE_WORKER_RUNTIMES];
const RUNTIME_SELECTION_POLICIES = ["native_session_required", "lane_lifecycle"];
const policyPath = path.join(PLUGIN_ROOT, "config/runtime-policy.json");
const defaultSelection = (fs.existsSync(policyPath)
  ? JSON.parse(fs.readFileSync(policyPath, "utf8")).runtimeSelectionPolicy : null) ?? "native_session_required";
const ORCHESTRATION_POLICIES = ["strict", "advisory", "legacy"];
const CONTRIBUTION_ROLES = ["primary", "prerequisite", "supporting", "verification"];
const SEMANTIC_AUTHORITIES = ["define", "constrain", "implement", "define-and-implement", "verify"];
const HANDOFF_RISKS = ["low", "medium", "high"];
const HANDOFF_MODES = ["same-lane", "artifact-contract", "independent"];
const VERIFY_SCOPES = ["final-artifact", "intermediate-artifact", "upstream-decision"];
const PROJECT_AFFINITY_POLICIES = ["inherit_or_resolve_required", "allow_projectless"];
const PROJECT_RESOLUTION_SOURCES = [
  "controller_project",
  "workspace_path_match",
  "material_path_match",
  "user_selected",
];
const PROJECT_ENVIRONMENTS = ["local", "worktree"];
const ENFORCEMENT_MODES = ["workflow_only", "semantic_strict"];
const INTERACTION_MODES = ["discuss_only", "plan_only", "execute"];
const WRITE_BOUNDARIES = ["read-only", "draft-file", "approved-target", "review-only"];
const CALLBACK_EXPECTED = [
  "",
  ...new Set(RUNTIME_PROFILE_REGISTRY.profiles.flatMap((profile) => profile.callbackModes)),
];
const CALLBACK_OBSERVED = [
  "",
  "active_message",
  "controller_poll_recovery",
  "managed_result_collected",
  "unavailable",
  "unspecified",
];

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function sendResult(id, result) {
  send({ jsonrpc: "2.0", id, result });
}

function sendError(id, code, message) {
  send({ jsonrpc: "2.0", id, error: { code, message } });
}

function requireString(value, name) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${name} must be a non-empty string.`);
  }
  return value.trim();
}

function resolveStatePath(value) {
  const raw = requireString(value, "statePath");
  return path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(process.cwd(), raw);
}

function pushString(argv, flag, value) {
  if (typeof value === "string" && value.length > 0) {
    argv.push(flag, value);
  }
}

function pushInteger(argv, flag, value) {
  if (Number.isInteger(value) && value > 0) {
    argv.push(flag, String(value));
  }
}

function runHelper(command, statePath, argv = []) {
  if (!fs.existsSync(HELPER)) {
    throw new Error(`KY-TASK state helper is missing: ${HELPER}`);
  }
  const target = resolveStatePath(statePath);
  const result = spawnSync("python3", [HELPER, command, "--state", target, ...argv], {
    cwd: process.cwd(),
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    const message = (result.stderr || result.stdout || `helper exited ${result.status}`).trim();
    throw new Error(message);
  }
  const output = result.stdout.trim();
  return { statePath: target, data: output ? JSON.parse(output) : {} };
}

function runReadOnlyHelper(command, argv = []) {
  if (!fs.existsSync(HELPER)) {
    throw new Error(`KY-TASK state helper is missing: ${HELPER}`);
  }
  const result = spawnSync("python3", [HELPER, command, ...argv], {
    cwd: process.cwd(),
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error((result.stderr || result.stdout || `helper exited ${result.status}`).trim());
  }
  const output = result.stdout.trim();
  return output ? JSON.parse(output) : {};
}

function contentText(text, structuredContent = undefined) {
  return {
    content: [{ type: "text", text }],
    ...(structuredContent === undefined ? {} : { structuredContent }),
  };
}

function toolResult(id, action, statePath, argv = []) {
  const result = runHelper(action, statePath, argv);
  sendResult(
    id,
    contentText(JSON.stringify(result.data, null, 2), {
      statePath: result.statePath,
      result: result.data,
    }),
  );
}

function readOnlyToolResult(id, action, argv = []) {
  const result = runReadOnlyHelper(action, argv);
  sendResult(id, contentText(JSON.stringify(result, null, 2), { result }));
}

const executionPolicySchema = {
  type: "object",
  description: "Locked execution policy. Use distributed for independent workers; multi_session remains a legacy alias.",
  properties: {
    splitRequirement: { type: "string", enum: ["mandatory", "recommended", "none"], default: "none" },
    mode: { type: "string", enum: ["distributed", "multi_session", "sequential_lanes", "direct"], default: "direct" },
    eligibleRuntimes: {
      type: "array", description: "Reassess usable, authorized runtimes for new work. Do not copy a previous trial candidate list.",
      items: { type: "string", enum: TRUE_WORKER_RUNTIMES },
      default: [],
    },
    downgradeReason: { type: "string", default: "" },
    requiredWorkerLanes: { type: "array", items: { type: "string" }, default: [] },
    independentReviewRequired: { type: "boolean", default: false, description: "For managed production plus independent review, enforce separate producer and reviewer workers and current writer coverage." },
    runtimeSelectionPolicy: {
      type: "string",
      enum: RUNTIME_SELECTION_POLICIES,
      default: defaultSelection,
      description: "lane_lifecycle chooses per lane from eligible runtimes. Prefer managed agents for bounded work. Persistent or explicitly native work needs an authorized project Session.",
    },
    orchestrationPolicy: {
      type: "string",
      enum: ORCHESTRATION_POLICIES,
      default: "strict",
      description: "Strict plans require explicit semantic ownership, dependency reasons, capability needs, and safe handoffs before runtime selection.",
    },
    nativeThreadUserApproved: {
      type: "boolean",
      default: false,
      description: "Actual explicit user request for visible worker conversations or ongoing conversation coordination in this task, not generic execution approval. Retain its source/scope in contract or inquiry evidence; host restrictions still apply.",
    },
    maxParallelWorkers: {
      type: "integer",
      minimum: 1,
      maximum: 10,
      default: 4,
      description: "Maximum simultaneously active worker Sessions. This does not limit the total number of lanes in the task graph.",
    },
    projectAffinityPolicy: {
      type: "string",
      enum: PROJECT_AFFINITY_POLICIES,
      default: "inherit_or_resolve_required",
      description: "Require native worker Sessions to inherit or resolve one saved Codex project before dispatch.",
    },
    projectlessUserApproved: {
      type: "boolean",
      default: false,
      description: "Explicit per-task approval required before allow_projectless may create native Sessions outside projects.",
    },
    targetProjectId: {
      type: "string",
      description: "Saved Codex project id returned by list_projects and locked for every native worker Session.",
    },
    targetProjectPath: {
      type: "string",
      default: "",
      description: "Optional audited path for the resolved project.",
    },
    projectResolutionSource: {
      type: "string",
      enum: PROJECT_RESOLUTION_SOURCES,
      description: "How targetProjectId was inherited or resolved.",
    },
  },
};

const availableCapabilitySchema = {
  oneOf: [
    { type: "string", minLength: 1 },
    {
      type: "object",
      properties: {
        id: { type: "string", minLength: 1 },
        name: { type: "string" },
        status: { type: "string", default: "active", description: "Only active entries can be selected. Use runtimeAvailability for host availability." },
        capabilityType: { type: "string" },
        domains: { type: "array", items: { type: "string" } },
        triggers: { type: "array", items: { type: "string" } },
        inputs: { type: "array", items: { type: "string" } },
        outputs: { type: "array", items: { type: "string" } },
      },
      required: ["id"],
    },
  ],
};

const orchestrationLaneProperties = {
  name: { type: "string" },
  kind: { type: "string", description: "Use controller for main-session work with its own dependencies and outcome. Keep mandatory worker and write boundaries." },
  purpose: { type: "string", description: "The lane's actual professional job, not a generic step label." },
  contributionRole: { type: "string", enum: CONTRIBUTION_ROLES },
  semanticAuthority: { type: "string", enum: SEMANTIC_AUTHORITIES },
  semanticOwner: { type: "boolean", default: false },
  workerRequired: { type: "boolean", default: false, description: "Set true for independent work, including a standalone review. A local readback is a self-check." },
  writeBoundary: { type: "string", enum: WRITE_BOUNDARIES },
  writeTargets: { type: "array", items: { oneOf: [{ type: "string" }, { type: "object" }] } },
  workerLifecycle: { type: "string", enum: WORKER_LIFECYCLES, default: "ephemeral" },
  contextPolicy: { type: "string", enum: CONTEXT_POLICIES },
  runtimePreference: { type: "string", enum: RUNTIME_PREFERENCES, default: "auto" },
  continuityRequired: { type: "boolean", default: false, description: "For a required worker on auto, select a persistent project Session. Ask for scoped permission if missing." },
  dependsOn: {
    type: "array",
    items: { type: "string" },
    description: "Intentional DAG dependencies. [] means parallel-ready; omission is rejected by strict multi-lane plans.",
  },
  dependencyReasons: {
    type: "object",
    additionalProperties: { type: "string" },
    description: "Why each dependency must be serial. List-order alone is not a valid reason.",
  },
  inputContracts: { type: "array", items: { oneOf: [{ type: "string" }, { type: "object" }] } },
  outputContracts: { type: "array", items: { oneOf: [{ type: "string" }, { type: "object" }] } },
  externalInputs: { type: "array", items: { oneOf: [{ type: "string" }, { type: "object" }] } },
  handoffRisk: { type: "string", enum: HANDOFF_RISKS },
  handoffMode: { type: "string", enum: HANDOFF_MODES },
  handoffContract: { oneOf: [{ type: "object" }, { type: "array" }] },
  verificationScope: { type: "string", enum: VERIFY_SCOPES },
  capabilityRequirements: { type: "array", items: { type: "string" } },
  capabilityNeeds: { oneOf: [{ type: "string" }, { type: "array" }, { type: "object" }] },
  estimatedEffort: { type: "number", exclusiveMinimum: 0 },
};

const semanticItemSchema = {
  oneOf: [
    { type: "string" },
    {
      type: "object",
      properties: {
        id: { type: "string" },
        description: { type: "string" },
        statement: { type: "string" },
        category: { type: "string" },
        acceptanceIds: { type: "array", minItems: 1, items: { type: "string" } },
        requiredScope: { type: "string", description: "Manual acceptance only. Require matching observedScope and a locator." },
        authority: { type: "string", enum: ["locked", "agent_may_decide", "propose_then_confirm"] },
        lane: { type: "string" },
        lanes: { type: "array", items: { type: "string" } },
        required: { type: "boolean", default: true },
        priority: { type: "integer" },
        role: { type: "string" },
        appliesTo: { oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }] },
      },
      required: ["id"],
    },
  ],
};

const artifactManifestItemSchema = {
  type: "object",
  properties: {
    id: { type: "string", description: "Artifact identity." },
    deliverableId: { type: "string", description: "Match contractSpec.deliverable.id in strict mode, or the declared file-sha256:<key> for a workflow_only handoff." },
    path: { type: "string" },
    description: { type: "string" },
    role: { type: "string", enum: ["entrypoint", "appendix", "source"] },
    unitId: { type: "string" },
    artifactFingerprint: { type: "string" },
    operationReceiptId: { type: "string", description: "Dispatcher receipt represented by this artifact entry." },
    operationArtifactFingerprint: { type: "string", pattern: "^[0-9a-f]{64}$" },
    targetVersion: { oneOf: [{ type: "string" }, { type: "integer" }, { type: "number" }] },
  },
  required: ["id", "deliverableId"],
};

const contractSpecSchema = {
  type: "object",
  description: "Complete semantic contract. The Python helper canonicalizes it and computes/verifies SHA256 identities.",
  properties: {
    specVersion: { oneOf: [{ type: "string" }, { type: "integer", minimum: 1 }] },
    interactionMode: { type: "string", enum: INTERACTION_MODES },
    deliverable: {
      type: "object",
      properties: {
        id: { type: "string" },
        kind: { type: "string" },
        target: { type: "string" },
        format: { type: "string" },
        lane: { type: "string" },
        lanes: { type: "array", items: { type: "string" } },
        audience: { oneOf: [{ type: "string" }, { type: "array", minItems: 1, items: { type: "string" } }] },
        useMode: { type: "string" },
        standalone: { type: "boolean" },
        readback: { const: "local-sha256", description: "Require exact producer manifest SHA-256 and readable project file." },
        artifactClass: { type: "string" },
        units: {
          type: "array",
          items: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: true },
        },
        deliveryPackage: {
          type: "object",
          properties: {
            entrypoint: { type: "string" },
            selfContained: { type: "boolean" },
            maxRequiredOpens: { type: "integer", minimum: 1 },
          },
        },
      },
      required: ["id", "kind", "target", "format"],
    },
    deliverableFingerprint: { type: "string", description: "Optional supplied canonical deliverable SHA256; helper verifies or computes it." },
    canonicalSources: { type: "array", minItems: 1, items: semanticItemSchema },
    preserve: { type: "array", items: semanticItemSchema },
    allowedChanges: { type: "array", items: semanticItemSchema },
    forbidden: { type: "array", items: semanticItemSchema },
    acceptance: { type: "array", items: semanticItemSchema },
    intentAnchors: { type: "array", items: semanticItemSchema },
    decisionLedger: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          statement: { type: "string" },
          status: { type: "string", enum: ["binding", "advisory", "superseded"] },
          lane: { type: "string" },
          lanes: { type: "array", items: { type: "string" } },
        },
        required: ["id", "statement", "status"],
      },
    },
    decisionGovernance: {
      type: "object",
      properties: {
        policyVersion: { type: "string" },
        riskLevel: { type: "string", enum: ["low", "high"] },
        confirmationRequired: { type: "boolean" },
        confirmationGatePresent: { type: "boolean" },
        confirmationItemIds: { type: "array", items: { type: "string" } },
        triggers: { type: "array", items: { type: "string" } },
        laneCount: { type: "integer", minimum: 0 },
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              category: { type: "string" },
              authority: { type: "string", enum: ["locked", "agent_may_decide", "propose_then_confirm"] },
              source: { type: "string" },
            },
            required: ["id", "category", "authority", "source"],
          },
        },
      },
      required: ["policyVersion", "riskLevel", "confirmationRequired", "items"],
    },
    writePolicy: {
      type: "object",
      properties: {
        targets: {
          type: "array",
          minItems: 1,
          items: {
            type: "object",
            properties: { id: { type: "string" }, locator: { type: "string" }, environment: { type: "string" } },
            required: ["id", "locator"],
          },
        },
        allowedActions: { type: "array", minItems: 1, items: { type: "string" } },
        destructiveActionsRequireApproval: { type: "boolean" },
      },
      required: ["targets", "allowedActions", "destructiveActionsRequireApproval"],
    },
    sampleGate: {
      type: "object",
      properties: {
        required: { type: "boolean", default: false },
        lane: { type: "string" },
        blocks: { type: "array", items: { type: "string" } },
        acceptanceIds: { type: "array", items: { type: "string" } },
      },
    },
    userApprovalGate: {
      type: "object",
      properties: {
        required: { type: "boolean", default: false },
        blocks: { type: "array", items: { type: "string" } },
        artifactId: { type: "string" },
      },
    },
  },
  required: ["specVersion", "deliverable", "canonicalSources", "preserve", "allowedChanges", "forbidden", "acceptance"],
};

const taskBlueprintSchema = {
  type: "object",
  description: "TaskBlueprint v1. Python validates it and treats it as canonical when compiling schema-v2 state.",
};

const writeReceiptSchema = {
  type: "object",
  properties: {
    targetId: { type: "string" },
    targetLocator: { type: "string" },
    action: { type: "string" },
    beforeVersion: { type: "string" },
    afterVersion: { type: "string" },
    readbackEvidence: { type: "string" },
    idempotencyKey: { type: "string" },
  },
  required: ["targetId", "targetLocator", "action", "beforeVersion", "afterVersion", "readbackEvidence", "idempotencyKey"],
};

const observedContributions = {
  type: "array",
  description: "Relevant host contributions for this revision only. Supply observed runtime, assigned lane, source locator and attempt IDs where available. Omission means unknown.",
  items: {
    type: "object", additionalProperties: false,
    properties: {
      runtimeHandle: { type: "string" }, lane: { type: "string" }, source: { type: "string" },
      workerId: { type: "string" }, requestId: { type: "string" },
    },
    required: ["runtimeHandle", "lane", "source"],
  },
};

const checkResultSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    status: { type: "string", enum: ["pass", "fail", "blocked", "unknown"] },
    evidence: { type: "string" },
    locator: { type: "string", description: "Specific section, test, screenshot or version." },
    observedScope: { type: "string", description: "Exact environment or audience actually verified." },
  },
  required: ["id", "status", "evidence"],
};

const correctionEventSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    reason: { type: "string" },
    recommendedInvalidFromLane: { type: "string" },
    keywords: { type: "array", items: { type: "string" } },
    category: { type: "string" },
    requirementIds: { type: "array", items: { type: "string" } },
  },
  required: ["reason", "recommendedInvalidFromLane"],
};

const larkOperationDescriptorSchema = {
  type: "object",
  description: "Typed Lark operation descriptor. The adapter compiles the allowlisted operation and target; callers never supply argv or executable settings.",
  properties: {
    operation: { type: "string", minLength: 1 },
    identity: { type: "string", enum: ["user", "bot"] },
    resource: { type: "object", additionalProperties: true },
    input: { type: "object", additionalProperties: true },
  },
  required: ["operation", "identity", "resource", "input"],
  additionalProperties: false,
};

const memoryTestAdapterOptionsSchema = {
  type: "object",
  description: "Test-only adapter settings. The helper rejects memory-test unless KY_TASK_TEST_MODE=1.",
  properties: {
    failExecute: { type: "boolean" },
    readbackMode: { type: "string", enum: ["match", "missing", "inconsistent"] },
  },
  additionalProperties: false,
};

const verificationResultSchema = {
  type: "object",
  properties: {
    resultVersion: { type: "string", minLength: 1 },
    resultId: { type: "string", minLength: 1 },
    caseId: { type: "string", minLength: 1 },
    caseVersion: { type: "string", minLength: 1 },
    caseFingerprint: { type: "string", pattern: "^[0-9a-f]{64}$" },
    artifactFingerprint: { type: "string", pattern: "^[0-9a-f]{64}$" },
    evaluator: {
      type: "object",
      properties: {
        capabilityId: { type: "string", minLength: 1 },
        version: { type: "string", minLength: 1 },
        runtimeHandle: { type: "string", minLength: 1 },
      },
      required: ["capabilityId", "version", "runtimeHandle"],
      additionalProperties: false,
    },
    procedureFingerprint: { type: "string", pattern: "^[0-9a-f]{64}$" },
    method: { type: "string", enum: ["structural", "hash", "readback", "semantic", "business"] },
    normalizedInputDigest: { type: "string", pattern: "^[0-9a-f]{64}$" },
    expected: {},
    actual: {},
    status: { type: "string", enum: ["pass", "fail", "error", "skipped"] },
    evidenceRefs: { type: "array" },
    evidenceDigest: { type: "string", pattern: "^[0-9a-f]{64}$" },
    confidence: { type: "number", minimum: 0, maximum: 1 },
    executedAt: { type: "string", minLength: 1 },
    attestationType: { type: "string", enum: ["self_attested", "tool_verified", "independent_reviewed", "human_approved"] },
    workerId: { type: "string", minLength: 1 },
    reviewedWorkerIds: { type: "array", items: { type: "string", minLength: 1 } },
  },
  required: [
    "resultVersion", "resultId", "caseId", "caseVersion", "caseFingerprint", "artifactFingerprint",
    "evaluator", "procedureFingerprint", "method", "normalizedInputDigest", "expected", "actual", "status",
    "evidenceRefs", "evidenceDigest", "confidence", "executedAt", "attestationType",
  ],
  additionalProperties: false,
};

const tools = [
  {
    name: "task_controller_plan_orchestration",
    title: "KY-TASK: Plan Work Orchestration",
    description: "Plan the full outcome before edits or dispatch. Include controller work, dependencies and integration. Review temporary choices on phase changes. Planning never dispatches or attests review.",
    inputSchema: {
      type: "object",
      properties: {
        laneDefinitions: { type: "array", minItems: 1, items: { type: "object", properties: orchestrationLaneProperties, required: ["name"] } },
        orchestrationPolicy: { type: "string", enum: ORCHESTRATION_POLICIES, default: "strict" },
        activeCapabilityIds: { type: "array", items: { type: "string" }, default: [] },
        availableCapabilities: { type: "array", items: availableCapabilitySchema, default: [] },
        runtimeAvailability: { type: "object", additionalProperties: { type: "boolean" }, default: {} },
      },
      required: ["laneDefinitions"],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "task_controller_compile_blueprint",
    title: "KY-TASK: Compile TaskBlueprint",
    description: "Read-only deterministic TaskBlueprint-to-contractSpec projection with digest and traceability.",
    inputSchema: {
      type: "object",
      properties: {
        taskBlueprint: taskBlueprintSchema,
        laneDefinitions: { type: "array", minItems: 1, items: { type: "object" } },
      },
      required: ["taskBlueprint", "laneDefinitions"],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "task_controller_route_capabilities",
    title: "KY-TASK: Shadow Route Capabilities",
    description: "Read-only shadow capability suggestions. It does not register workers, authorize writes, or mutate controller state.",
    inputSchema: {
      type: "object",
      properties: {
        taskBlueprint: taskBlueprintSchema,
        activeCapabilityIds: { type: "array", items: { type: "string" }, default: [] },
        runtimeAvailability: { type: "object", additionalProperties: { type: "boolean" }, default: {} },
      },
      required: ["taskBlueprint"],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "task_controller_plan_blueprint",
    title: "KY-TASK: Plan TaskBlueprint",
    description: "Read-only TaskBlueprint planning. Builds routing, SolutionGraph, lane projection, and WorkerPackets without dispatching workers.",
    inputSchema: {
      type: "object",
      properties: {
        taskBlueprint: taskBlueprintSchema,
        activeCapabilityIds: { type: "array", items: { type: "string" }, default: [] },
        availableCapabilities: { type: "array", items: availableCapabilitySchema, default: [] },
        runtimeAvailability: { type: "object", additionalProperties: { type: "boolean" }, default: {} },
      },
      required: ["taskBlueprint"],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "task_controller_init",
    title: "KY-TASK: Initialize Schema-v2 State",
    description: "Initialize v2 state after showing the current scope, owners and dependencies. Use the authorized runtime options for this phase.",
    inputSchema: {
      type: "object",
      properties: {
        statePath: { type: "string" },
        goal: { type: "string" },
        contract: { type: "string", default: "" },
        enforcementMode: { type: "string", enum: ENFORCEMENT_MODES },
        semanticDowngradeReason: { type: "string", default: "" },
        contractSpec: contractSpecSchema,
        taskBlueprint: taskBlueprintSchema,
        autoPlan: { type: "boolean", default: false },
        runtimeAvailability: { type: "object", additionalProperties: { type: "boolean" }, default: {} },
        activeCapabilityIds: { type: "array", items: { type: "string" }, default: [] },
        executionPolicy: executionPolicySchema,
        lanes: {
          type: "array",
          items: { type: "string" },
          description: "Backward-compatible lane names.",
        },
        laneDefinitions: {
          type: "array",
          description: "Explicit lane definitions. Takes precedence over lanes.",
          items: {
            type: "object",
            properties: orchestrationLaneProperties,
            required: ["name"],
          },
        },
        availableCapabilities: { type: "array", items: availableCapabilitySchema, default: [] },
        force: { type: "boolean", default: false },
      },
      required: ["statePath", "goal"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "task_controller_status",
    title: "KY-TASK: Read State",
    description: "Read state and delivery. Use summaryOnly to restore work or overview for a compact Markdown board of recorded scope, dependencies, sample, actual assignments and blockers. V1 requires migration.",
    inputSchema: {
      type: "object",
      properties: { summaryOnly: { type: "boolean", default: false }, overview: { type: "boolean", default: false }, observedContributions, statePath: { type: "string" } },
      required: ["statePath"],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "task_controller_next_lane",
    title: "KY-TASK: Get Next Lane",
    description: "Return the first dispatch-ready lane or the shared waiting, blocked, finalized, or finalizable status. Does not retry blocked work.",
    inputSchema: {
      type: "object",
      properties: { statePath: { type: "string" } },
      required: ["statePath"],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "task_controller_ready_lanes",
    title: "KY-TASK: Get Parallel-Ready Lanes",
    description: "Return the dispatch frontier and recovery blockers using actual active workers plus reserved capacity. Wait batches are a coordination plan, not an automatic host wait loop.",
    inputSchema: {
      type: "object",
      properties: { statePath: { type: "string" } },
      required: ["statePath"],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "task_controller_complete_lane",
    title: "KY-TASK: Complete Lane",
    description: "Complete a lane. Pass uses the same upstream/current-worker guard as gate-check and requires an artifact.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        statePath: { type: "string" },
        lane: { type: "string" },
        artifact: { type: "string", default: "" },
        decision: { type: "string", enum: ["pass", "needs-work", "blocked"], default: "pass" },
        notes: { type: "string", default: "" },
      },
      required: ["statePath", "lane"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "task_controller_insert_lane",
    title: "KY-TASK: Insert Lane",
    description: "Insert a schema-v2 lane with kind, worker requirement, write boundary, and current revision validity.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        statePath: { type: "string" },
        lane: { type: "string" },
        beforeLane: { type: "string", default: "" },
        afterLane: { type: "string", default: "" },
        kind: { type: "string", default: "" },
        workerRequired: { type: "boolean", default: false },
        writeBoundary: { type: "string", enum: WRITE_BOUNDARIES },
        workerLifecycle: { type: "string", enum: WORKER_LIFECYCLES, default: "ephemeral" },
        contextPolicy: { type: "string", enum: CONTEXT_POLICIES },
        runtimePreference: { type: "string", enum: RUNTIME_PREFERENCES, default: "auto" },
        dependsOn: {
          type: "array",
          items: { type: "string" },
          description: "Explicit dependencies; [] marks the inserted lane independent of earlier lanes.",
        },
        purpose: orchestrationLaneProperties.purpose,
        contributionRole: orchestrationLaneProperties.contributionRole,
        semanticAuthority: orchestrationLaneProperties.semanticAuthority,
        semanticOwner: orchestrationLaneProperties.semanticOwner,
        dependencyReasons: orchestrationLaneProperties.dependencyReasons,
        inputContracts: orchestrationLaneProperties.inputContracts,
        outputContracts: orchestrationLaneProperties.outputContracts,
        externalInputs: orchestrationLaneProperties.externalInputs,
        writeTargets: orchestrationLaneProperties.writeTargets,
        handoffRisk: orchestrationLaneProperties.handoffRisk,
        handoffMode: orchestrationLaneProperties.handoffMode,
        handoffContract: orchestrationLaneProperties.handoffContract,
        verificationScope: orchestrationLaneProperties.verificationScope,
        capabilityRequirements: orchestrationLaneProperties.capabilityRequirements,
        capabilityNeeds: orchestrationLaneProperties.capabilityNeeds,
        estimatedEffort: orchestrationLaneProperties.estimatedEffort,
        continuityRequired: orchestrationLaneProperties.continuityRequired,
        status: { type: "string", enum: ["pending", "running", "done", "needs-work", "blocked", "stale"], default: "pending" },
        artifact: { type: "string", default: "" },
        decision: { type: "string", enum: ["", "pass", "needs-work", "blocked"], default: "" },
        notes: { type: "string", default: "" },
      },
      required: ["statePath", "lane"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "task_controller_claim_dispatch",
    title: "KY-TASK: Reserve Worker Dispatch",
    description: "Atomically reserve one lane and worker slot BEFORE host creation or reuse. creationAction=create admits a new attempt: reuse a compatible idle Session or create only when needed. Repeated requests require reconciliation. Unknown capability runtimes require host-discovery evidence. No task is created or messaged by this tool.",
    inputSchema: {
      type: "object",
      properties: {
        statePath: { type: "string" },
        lane: { type: "string", minLength: 1 },
        requestId: { type: "string", minLength: 1 },
        capabilityEvidence: { type: "object", additionalProperties: { type: "string", minLength: 1 }, description: "Capability ID to concrete host-discovery evidence; controller attestation, not a plugin probe." },
      },
      required: ["statePath", "lane", "requestId"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "task_controller_release_dispatch",
    title: "KY-TASK: Reconcile Unbound Dispatch",
    description: "Release an unbound reservation only after confirming the host task was not created or has stopped. Timeout alone is not evidence. A bound reservation uses the worker lifecycle instead.",
    inputSchema: {
      type: "object",
      properties: {
        statePath: { type: "string" },
        claimId: { type: "string", minLength: 1 },
        outcome: { type: "string", enum: ["not-created", "stopped"] },
        evidence: { type: "string", minLength: 1 },
      },
      required: ["statePath", "claimId", "outcome", "evidence"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "task_controller_register_worker",
    title: "KY-TASK: Register Worker",
    description: "Bind an existing worker. For a background agent use laneRuntime=managed_agent_worker, runtimeHandle, requestId, threadToolCheck and task. Graphs use packetId + packetDigest instead of task/prompt. Strict independent dispatches also need the reserved claimId. On parameter errors retry registration with the same worker and claim. Do not dispatch again.",
    inputSchema: {
      type: "object",
      properties: {
        statePath: { type: "string" },
        workerId: { type: "string" },
        threadId: {
          type: "string",
          minLength: 1,
          description: "Required for native_thread_lane and must equal runtimeHandle.",
        },
        runtimeHandle: {
          type: "string",
          minLength: 1,
          description: "Managed agent id, or the exact threadId for native_thread_lane.",
        },
        requestId: { type: "string", minLength: 1, description: "Required for independent workers. Reuse the requestId reserved before creation." },
        claimId: { type: "string", description: "claimId returned before host task creation; required for new strict independent dispatches." },
        contractRevision: { type: "integer", minimum: 1 },
        contractDigest: { type: "string", default: "" },
        deliverableFingerprint: { type: "string", default: "" },
        controllerThreadId: { type: "string", description: "Required with replyToThreadId for native active_message_required (the native default)." },
        replyToThreadId: { type: "string", description: "Actual reply destination for native active_message_required." },
        projectTargetType: {
          type: "string",
          enum: ["project", "projectless"],
          description: "Explicit create_thread target type. Native workers require a saved project under strict project affinity.",
        },
        projectId: {
          type: "string",
          default: "",
          description: "Actual projectId used in create_thread target; strict native workers must match executionPolicy.targetProjectId.",
        },
        projectEnvironment: {
          type: "string",
          enum: PROJECT_ENVIRONMENTS,
          description: "Project thread environment passed to create_thread: local or worktree.",
        },
        lane: { type: "string" },
        laneRuntime: { type: "string", enum: LANE_RUNTIMES, description: "Actual host runtime. Omit only for legacy single_thread_section." },
        task: { type: "string", minLength: 1, description: "Required outside graph orchestration. Graph workers derive task and prompt from the packet." },
        prompt: { type: "string", description: "Optional outside graphs only." },
        packetId: { type: "string", description: "Graph only: current lane packetId, paired with packetDigest." },
        packetDigest: { type: "string", description: "Graph only: exact digest of the dispatched packet." },
        toolProfile: { type: "string", description: "Required for approved-target." },
        credentialPolicy: { type: "string", description: "Required for approved-target." },
        threadToolCheck: { type: "string", minLength: 1, description: "Required for every independent worker, including managed agents. Report the actual host tool availability or creation result." },
        writeBoundary: { type: "string", enum: WRITE_BOUNDARIES },
        reviewsWorkerIds: { type: "array", items: { type: "string" }, default: [] },
        callbackExpected: { type: "boolean", default: true },
        callbackModeExpected: { type: "string", enum: CALLBACK_EXPECTED, description: "Defaults to managed_result_collected for managed agents and active_message_required for native threads." },
      },
      required: ["statePath", "workerId", "lane"],
      additionalProperties: false,
      anyOf: [{ required: ["task"] }, { required: ["packetId", "packetDigest"] }],
      allOf: [
        {
          if: { properties: { laneRuntime: { enum: TRUE_WORKER_RUNTIMES } }, required: ["laneRuntime"] },
          then: { required: ["runtimeHandle", "requestId", "threadToolCheck"], properties: { callbackExpected: { const: true } } },
        },
        {
          if: {
            properties: { laneRuntime: { const: "native_thread_lane" } },
            required: ["laneRuntime"],
          },
          then: { required: ["threadId", "runtimeHandle", "projectTargetType"] },
        },
        {
          if: {
            properties: { laneRuntime: { const: "native_thread_lane" }, callbackModeExpected: { enum: ["", "active_message_required"] } },
            required: ["laneRuntime"],
          },
          then: { required: ["controllerThreadId", "replyToThreadId"] },
        },
        {
          if: { anyOf: [{ required: ["runtimeHandle"] }, { required: ["threadId"] }, { required: ["threadToolCheck"] }] },
          then: { required: ["laneRuntime"] },
        },
        {
          if: { properties: { writeBoundary: { const: "approved-target" } }, required: ["writeBoundary"] },
          then: { required: ["toolProfile", "credentialPolicy"] },
        },
        {
          if: {
            properties: { projectTargetType: { const: "project" } },
            required: ["projectTargetType"],
          },
          then: { required: ["projectId", "projectEnvironment"] },
        },
      ],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "task_controller_update_worker",
    title: "KY-TASK: Update Worker",
    description: "Update non-pass worker state. Use record_callback for done/pass so callback guards cannot be bypassed.",
    inputSchema: {
      type: "object",
      properties: {
        statePath: { type: "string" },
        workerId: { type: "string" },
        status: {
          type: "string",
          enum: ["pending", "running", "needs-work", "blocked", "superseded", "stale", "resolved"],
          default: "running",
        },
        artifact: { type: "string", default: "" },
        decision: { type: "string", enum: ["", "needs-work", "blocked"], default: "" },
        notes: { type: "string", default: "" },
        runtimeStopEvidence: { type: "string", description: "When retiring a live worker, concrete host evidence that it stopped; otherwise its capacity remains occupied even after supersession." },
      },
      required: ["statePath", "workerId"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "task_controller_list_workers",
    title: "KY-TASK: List Workers",
    description: "List workers from schema v1 or v2 state without changing it.",
    inputSchema: {
      type: "object",
      properties: { statePath: { type: "string" } },
      required: ["statePath"],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "task_controller_inquiry_status",
    title: "KY-TASK: Read Inquiry Checkpoint",
    description: "Read current understanding, evidence, hypotheses, unresolved questions and last change. Optional history; reading does not modify state or authorize execution.",
    inputSchema: { type: "object", properties: { statePath: { type: "string" }, history: { type: "boolean", default: false } }, required: ["statePath"] },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "task_controller_update_inquiry",
    title: "KY-TASK: Update Inquiry Checkpoint",
    description: "Persist an evidence-linked inquiry checkpoint, or patch an existing one by item ID. Supply exactly one of checkpoint/patch. Omitted items are retained; no deletion or identity rewriting. Optimistic concurrency and immutable history apply. Unresolved core questions block whole-result completion, not ongoing production. Closing core questions requires evidence beyond the opening finding or previous resolution, answer and current resolutionRevision; core impact/reason cannot be downgraded. This validates records, not semantic adequacy. Material contract impact opens a correction, not approval or host cancellation.",
    inputSchema: {
      type: "object",
      properties: {
        statePath: { type: "string" }, eventId: { type: "string", minLength: 1 },
        expectedSequence: { type: "integer", minimum: 0 },
        checkpoint: {
          type: "object", additionalProperties: false,
          required: ["originalIntent", "understanding", "evidence", "hypotheses", "questions", "nextAction"],
          properties: {
            originalIntent: { type: "string", minLength: 1 }, understanding: { type: "string", minLength: 1 }, nextAction: { type: "string", minLength: 1 },
            evidence: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "source", "summary"], properties: { id: { type: "string" }, source: { type: "string" }, summary: { type: "string" } } } },
            hypotheses: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "claim", "status", "evidenceIds"], properties: { id: { type: "string" }, claim: { type: "string" }, status: { enum: ["untested", "supported", "refuted", "uncertain"] }, evidenceIds: { type: "array", items: { type: "string" } } } } },
            questions: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "question", "status", "waitingOn", "answer", "evidenceIds"], properties: { id: { type: "string" }, question: { type: "string" }, completionImpact: { enum: ["core", "local"], description: "Core means this unresolved question prevents whole-result completion; once core, cannot downgrade." }, coreReason: { type: "string", minLength: 1, description: "Why the original outcome cannot be complete while this remains unresolved; immutable once core." }, resolutionRevision: { type: "integer", minimum: 0, description: "Closing a core question requires the current contract revision (0 before a contract exists), answer and evidenceIds beyond the opening finding or previous resolution (evidence may have been collected in earlier updates). Revisions require renewed assessment." }, status: { enum: ["open", "answered", "withdrawn"] }, waitingOn: { enum: ["controller", "user", "external", "none"] }, answer: { type: "string" }, evidenceIds: { type: "array", items: { type: "string" } } } } },
          },
        },
        patch: {
          type: "object", additionalProperties: false, minProperties: 1,
          description: "Existing checkpoint only. Omit unchanged fields; arrays merge by ID. Existing entries may supply only changed status/evidenceIds/answer/waitingOn. New entries require the complete corresponding checkpoint item. Empty arrays retain all items.",
          properties: {
            understanding: { type: "string", minLength: 1 }, nextAction: { type: "string", minLength: 1 },
            evidence: { type: "array", items: { type: "object", required: ["id"], properties: { id: { type: "string" }, source: { type: "string" }, summary: { type: "string" } }, additionalProperties: false } },
            hypotheses: { type: "array", items: { type: "object", required: ["id"], properties: { id: { type: "string" }, claim: { type: "string" }, status: { enum: ["untested", "supported", "refuted", "uncertain"] }, evidenceIds: { type: "array", items: { type: "string" } } }, additionalProperties: false } },
            questions: { type: "array", items: { type: "object", required: ["id"], properties: { id: { type: "string" }, question: { type: "string" }, completionImpact: { enum: ["core", "local"], description: "Core means this unresolved question prevents whole-result completion; once core, cannot downgrade." }, coreReason: { type: "string", minLength: 1, description: "Why the original outcome cannot be complete while this remains unresolved; immutable once core." }, resolutionRevision: { type: "integer", minimum: 0, description: "Closing a core question requires the current contract revision (0 before a contract exists), answer and evidenceIds beyond the opening finding or previous resolution (evidence may have been collected in earlier updates). Revisions require renewed assessment." }, status: { enum: ["open", "answered", "withdrawn"] }, waitingOn: { enum: ["controller", "user", "external", "none"] }, answer: { type: "string" }, evidenceIds: { type: "array", items: { type: "string" } } }, additionalProperties: false } },
          },
        },
        reason: { type: "string", minLength: 1 }, evidenceIds: { type: "array", minItems: 1, items: { type: "string" } },
        impact: { enum: ["none", "uncertain", "contract_change"] },
        requirementIds: { type: "array", items: { type: "string" } }, recommendedInvalidFromLane: { type: "string" },
      },
      required: ["statePath", "eventId", "expectedSequence", "reason", "evidenceIds", "impact"],
      oneOf: [{ required: ["checkpoint"], not: { required: ["patch"] } }, { required: ["patch"], not: { required: ["checkpoint"] } }],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "task_controller_classify_feedback",
    title: "KY-TASK: Classify User Feedback",
    description: "Read-only classification of user feedback as approval, question, local edit, or contract correction, including the earliest safe invalidation lane.",
    inputSchema: {
      type: "object",
      properties: {
        statePath: { type: "string", description: "Optional state path used to resolve governance items and lane names." },
        feedback: { type: "string", minLength: 1 },
      },
      required: ["feedback"],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "task_controller_ingest_feedback",
    title: "KY-TASK: Ingest User Feedback",
    description: "Classify user feedback and atomically open a correction event when it changes contract or commercial decisions. Replays of the same open feedback are idempotent.",
    inputSchema: {
      type: "object",
      properties: {
        statePath: { type: "string" },
        feedback: { type: "string", minLength: 1 },
        eventId: { type: "string", default: "" },
      },
      required: ["statePath", "feedback"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "task_controller_record_correction",
    title: "KY-TASK: Record Controller Correction",
    description: "Record an independent controller-observed correction event without requiring a worker callback.",
    inputSchema: {
      type: "object",
      properties: {
        statePath: { type: "string" },
        eventId: { type: "string" },
        summary: { type: "string" },
        category: { type: "string" },
        requirementIds: { type: "array", minItems: 1, items: { type: "string" } },
        recommendedInvalidFromLane: { type: "string" },
      },
      required: [
        "statePath",
        "eventId",
        "summary",
        "category",
        "requirementIds",
        "recommendedInvalidFromLane",
      ],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "task_controller_record_approval",
    title: "KY-TASK: Record User Approval",
    description: "Record user approval bound to the current contract revision and exact artifact fingerprint.",
    inputSchema: {
      type: "object",
      properties: {
        statePath: { type: "string" },
        approvalId: { type: "string", default: "" },
        artifactId: { type: "string" },
        artifactFingerprint: { type: "string" },
        approver: { type: "string" },
        timestamp: { type: "string", default: "" },
      },
      required: ["statePath", "artifactId", "artifactFingerprint", "approver"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "task_controller_record_callback",
    title: "KY-TASK: Record Callback",
    description: "Record a current-revision callback with workerId or requestId, fromLane, gateDecision and callbackModeObserved. Graphs require the registered packetId and packetDigest. For marked workflow_only files supply actual versions in artifactManifest. Structured-v1 approved-target passes require operationReceiptIds and ledger-backed verification results; writeReceipt is legacy-only.",
    inputSchema: {
      type: "object",
      properties: {
        statePath: { type: "string" },
        workerId: { type: "string", minLength: 1 },
        requestId: { type: "string", minLength: 1 },
        contractRevision: { type: "integer", minimum: 1 },
        contractDigest: { type: "string", default: "" },
        deliverableFingerprint: { type: "string", default: "" },
        packetId: { type: "string", default: "" },
        packetDigest: { type: "string", default: "" },
        messageType: { type: "string", enum: ["completion", "blocker", "review_request", "fix_request", "approved"], default: "completion" },
        fromLane: { type: "string", minLength: 1, description: "Exact lane recorded at worker registration." },
        artifact: { type: "string", description: "Required for pass unless already recorded on the worker." },
        keyFindings: { type: "string", default: "" },
        evidence: { type: "string", default: "" },
        risks: { type: "string", default: "" },
        gateDecision: { type: "string", enum: ["pass", "needs-work", "blocked"], description: "Set explicitly. Omission implies pass for legacy completions. Use blocked for a blocker." },
        nextRecommendation: { type: "string", default: "" },
        callbackModeObserved: { type: "string", enum: CALLBACK_OBSERVED, description: "Actual delivery mode, e.g. managed_result_collected for a collected background result." },
        artifactManifest: { type: "array", minItems: 1, items: artifactManifestItemSchema, default: [] },
        checkResults: { type: "array", items: checkResultSchema, default: [] },
        writeReceipt: writeReceiptSchema,
        operationReceiptId: { type: "string", default: "" },
        operationReceiptIds: { type: "array", minItems: 1, items: { type: "string", minLength: 1 }, default: [] },
        verificationResults: { type: "array", items: verificationResultSchema, default: [] },
        correctionEvents: { type: "array", items: correctionEventSchema, default: [] },
      },
      required: ["statePath", "fromLane"],
      anyOf: [{ required: ["workerId"] }, { required: ["requestId"] }],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "task_controller_issue_operation_permit",
    title: "KY-TASK: Issue Operation Permit",
    description: "After registering an active approved-target worker, issue a revision-bound permit for the packet-allowlisted target, action, capability, payload, and readback plan. Issuing never executes the operation.",
    inputSchema: {
      type: "object",
      properties: {
        statePath: { type: "string", minLength: 1 },
        permitId: { type: "string", minLength: 1 },
        workerId: { type: "string", minLength: 1 },
        capabilityId: { type: "string", minLength: 1 },
        operationId: { type: "string", minLength: 1 },
        targetId: { type: "string", minLength: 1 },
        targetLocator: { type: "string", minLength: 1 },
        action: { type: "string", minLength: 1 },
        payload: { type: "object" },
        restrictedFields: { type: "array", items: { type: "string", minLength: 1 }, default: [] },
        approvalRefs: { type: "array", items: { type: "string", minLength: 1 }, default: [] },
        idempotencyKey: { type: "string", minLength: 1 },
        adapterId: { type: "string", enum: ["lark-cli", "memory-test"] },
        adapterOptions: { type: "object", default: {} },
        readbackSpec: { type: "object" },
        expiresAt: { type: "string", minLength: 1 },
      },
      required: [
        "statePath", "permitId", "workerId", "capabilityId", "operationId", "targetId", "targetLocator",
        "action", "payload", "idempotencyKey", "adapterId", "readbackSpec", "expiresAt",
      ],
      additionalProperties: false,
      allOf: [
        {
          if: { properties: { adapterId: { const: "lark-cli" } }, required: ["adapterId"] },
          then: {
            properties: { payload: larkOperationDescriptorSchema, readbackSpec: larkOperationDescriptorSchema, adapterOptions: { type: "object", maxProperties: 0 } },
          },
        },
        {
          if: { properties: { adapterId: { const: "memory-test" } }, required: ["adapterId"] },
          then: { properties: { adapterOptions: memoryTestAdapterOptionsSchema } },
        },
      ],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "task_controller_dispatch_operation",
    title: "KY-TASK: Dispatch Permitted Operation",
    description: "Consume an issued permit through the restricted dispatcher and record its readback receipt. Dispatch accepts only a permit ID and optional claim ID; it cannot supply a command, environment, working directory, or replacement payload.",
    inputSchema: {
      type: "object",
      properties: {
        statePath: { type: "string", minLength: 1 },
        permitId: { type: "string", minLength: 1 },
        claimId: { type: "string", default: "" },
      },
      required: ["statePath", "permitId"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "task_controller_reconcile_operation",
    title: "KY-TASK: Reconcile Interrupted Operation",
    description: "Resolve a previously claimed operation through readback only. It never repeats the external write.",
    inputSchema: {
      type: "object",
      properties: {
        statePath: { type: "string", minLength: 1 },
        permitId: { type: "string", minLength: 1 },
      },
      required: ["statePath", "permitId"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "task_controller_revoke_operation_permit",
    title: "KY-TASK: Revoke Operation Permit",
    description: "Revoke an unconsumed structured-v1 permit before dispatch. Revocation creates no callback evidence and cannot make an approved-target lane pass.",
    inputSchema: {
      type: "object",
      properties: {
        statePath: { type: "string", minLength: 1 },
        permitId: { type: "string", minLength: 1 },
        reason: { type: "string", default: "" },
      },
      required: ["statePath", "permitId"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "task_controller_record_verification_result",
    title: "KY-TASK: Record Verification Result",
    description: "Record a structured-v1 verification result bound to the active worker packet and artifact manifest. Semantic and business cases must name their declared external verifier; high-risk work requires independent review before finalization.",
    inputSchema: {
      type: "object",
      properties: {
        statePath: { type: "string", minLength: 1 },
        workerId: { type: "string", minLength: 1 },
        packetId: { type: "string", minLength: 1 },
        packetDigest: { type: "string", pattern: "^[0-9a-f]{64}$" },
        caseId: { type: "string", minLength: 1 },
        artifactManifest: { type: "array", minItems: 1, items: artifactManifestItemSchema },
        verificationResult: verificationResultSchema,
      },
      required: ["statePath", "workerId", "packetId", "packetDigest", "caseId", "artifactManifest", "verificationResult"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "task_controller_gate_check",
    title: "KY-TASK: Gate Check",
    description: "Check dependencies, callbacks, current delivery and review. Include observedContributions when host records are available.",
    inputSchema: {
      type: "object",
      properties: {
        observedContributions, statePath: { type: "string" },
        targetLane: { type: "string", default: "" },
        artifactManifest: { type: "array", minItems: 1, items: artifactManifestItemSchema,
          description: "Only for pre-dispatch workflow_only copy verification. A preview is not approval." },
      },
      required: ["statePath"],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "task_controller_revise_contract",
    title: "KY-TASK: Revise Contract",
    description: "Increment contractRevision, invalidate lanes from invalidFromLane, and supersede old workers/callbacks.",
    inputSchema: {
      type: "object",
      properties: {
        statePath: { type: "string" },
        invalidFromLane: { type: "string" },
        contract: { type: "string", default: "" },
        contractSpec: contractSpecSchema,
        taskBlueprint: taskBlueprintSchema,
        consumeCorrectionEventIds: { type: "array", items: { type: "string" }, default: [] },
        reason: { type: "string", default: "" },
      },
      required: ["statePath", "invalidFromLane"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "task_controller_finalize",
    title: "KY-TASK: Finalize",
    description: "Recheck current delivery, compare the same observedContributions as at gate check and persist the reviewed snapshot.",
    inputSchema: {
      type: "object",
      properties: { observedContributions, statePath: { type: "string" } },
      required: ["statePath"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
];

// Direct tools/call clients may skip JSON Schema validation. Diagnose bad names
// without forwarding aliases or guessing a worker identity, check or decision.
function fieldErrors(schema, args, hints = {}) {
  const errors = [];
  for (const [key, value] of Object.entries(args)) {
    const field = schema.properties[key];
    if (!Object.hasOwn(schema.properties, key)) {
      errors.push(Object.hasOwn(hints, key) ? `remove ${key} and use only ${hints[key]}` : `unknown field ${key}`);
    } else if (field.enum && !field.enum.includes(value)) {
      errors.push(`${key} must be one of ${field.enum.filter(Boolean).join(", ")}`);
    } else if (field.type === "integer" && (!Number.isSafeInteger(value) || value < field.minimum)) {
      errors.push(`${key} must be a positive integer`);
    } else if (["string", "boolean"].includes(field.type) && typeof value !== field.type) {
      errors.push(`${key} must be a ${field.type}`);
    } else if (field.type === "array" && !Array.isArray(value)) {
      errors.push(`${key} must be an array`);
    }
  }
  return errors;
}

function validateWorkerCall(name, args) {
  const registering = name === "task_controller_register_worker";
  const schema = tools.find((tool) => tool.name === name).inputSchema;
  const hints = registering
    ? { runtime: "laneRuntime", callbackMode: "callbackModeExpected" }
    : { lane: "fromLane", decision: "gateDecision", callbackMode: "callbackModeObserved" };
  const errors = fieldErrors(schema, args, hints);
  const present = (key) => typeof args[key] === "string" && args[key].trim() !== "";
  const required = [...schema.required];
  const packet = present("packetId") || present("packetDigest");
  if (packet) required.push("packetId", "packetDigest");
  if (registering) {
    // A misspelled runtime is only a diagnostic hint, never a fallback.
    const runtime = args.laneRuntime || args.runtime;
    const profile = RUNTIME_PROFILE_REGISTRY.profiles.find((p) => p.runtimeId === runtime);
    const host = ["runtimeHandle", "threadId", "claimId", "threadToolCheck"].some(present)
      || (args.callbackModeExpected || args.callbackMode) === "managed_result_collected";
    if (!present("laneRuntime") && host && !args.runtime) {
      errors.push("specify laneRuntime (managed_agent_worker for background agents, native_thread_lane for threads)");
    }
    if (profile?.independent || (!LANE_RUNTIMES.includes(runtime) && host)) {
      required.push("runtimeHandle", "requestId", "threadToolCheck");
      if (args.callbackExpected === false) errors.push("independent workers require callbackExpected=true");
    }
    if (runtime === "native_thread_lane") required.push("threadId", "projectTargetType");
    const mode = args.callbackModeExpected || args.callbackMode || profile?.defaultCallbackMode;
    if (profile?.requiresThreadRouting && mode === "active_message_required") {
      required.push("controllerThreadId", "replyToThreadId");
    }
    if (args.projectTargetType === "project") required.push("projectId", "projectEnvironment");
    if (args.writeBoundary === "approved-target") required.push("toolProfile", "credentialPolicy");
    if (packet && (present("task") || present("prompt"))) errors.push("packet_task_override_forbidden: omit task and prompt");
    if (!packet && !present("task")) errors.push("provide task, or packetId + packetDigest for a graph");
  } else {
    if (!present("workerId") && !present("requestId")) errors.push("provide workerId or requestId");
    else if ("workerId" in args && "requestId" in args) required.push("workerId", "requestId");
    if (["blocker", "fix_request"].includes(args.messageType) && (!args.gateDecision || args.gateDecision === "pass")) {
      errors.push("use an explicit non-pass gateDecision for blocker or fix_request");
    }
  }
  const missing = required.filter((key) => !present(key));
  if (missing.length) errors.push(`missing non-empty ${missing.join(", ")}`);
  if (missing.includes("threadToolCheck")) errors.push("report the actual host tool check in threadToolCheck");
  if (errors.length) {
    if (registering) errors.push("retry registration with the same worker and reserved claimId if applicable; do not dispatch again");
    throw new Error(errors.join("; "));
  }
}

async function handleToolCall(id, params) {
  const name = params?.name;
  const args = params?.arguments ?? {};
  const argv = [];

  if (name === "task_controller_plan_orchestration") {
    if (!Array.isArray(args.laneDefinitions) || args.laneDefinitions.length === 0) {
      throw new Error("laneDefinitions must be a non-empty array.");
    }
    if (args.activeCapabilityIds !== undefined && !Array.isArray(args.activeCapabilityIds)) {
      throw new Error("activeCapabilityIds must be an array.");
    }
    if (args.availableCapabilities !== undefined && !Array.isArray(args.availableCapabilities)) {
      throw new Error("availableCapabilities must be an array.");
    }
    if (args.runtimeAvailability !== undefined && (
      args.runtimeAvailability === null || typeof args.runtimeAvailability !== "object"
      || Array.isArray(args.runtimeAvailability)
      || Object.values(args.runtimeAvailability).some((value) => typeof value !== "boolean")
    )) {
      throw new Error("runtimeAvailability must be an object with boolean values.");
    }
    const planArgs = ["--lane-definitions", JSON.stringify(args.laneDefinitions)];
    pushString(planArgs, "--orchestration-policy", args.orchestrationPolicy);
    if (args.activeCapabilityIds?.length) {
      planArgs.push("--active-capability-ids", args.activeCapabilityIds.map((item) => requireString(item, "activeCapabilityIds item")).join(","));
    }
    if (args.availableCapabilities !== undefined) planArgs.push("--available-capabilities", JSON.stringify(args.availableCapabilities));
    if (args.runtimeAvailability !== undefined) planArgs.push("--runtime-availability", JSON.stringify(args.runtimeAvailability));
    readOnlyToolResult(id, "plan-orchestration", planArgs);
    return;
  }

  if (name === "task_controller_compile_blueprint") {
    if (!args.taskBlueprint || typeof args.taskBlueprint !== "object" || Array.isArray(args.taskBlueprint)) {
      throw new Error("taskBlueprint must be an object.");
    }
    if (!Array.isArray(args.laneDefinitions) || args.laneDefinitions.length === 0) {
      throw new Error("laneDefinitions must be a non-empty array.");
    }
    readOnlyToolResult(id, "compile-blueprint", [
      "--task-blueprint", JSON.stringify(args.taskBlueprint),
      "--lane-definitions", JSON.stringify(args.laneDefinitions),
    ]);
    return;
  }
  if (name === "task_controller_route_capabilities") {
    if (!args.taskBlueprint || typeof args.taskBlueprint !== "object" || Array.isArray(args.taskBlueprint)) {
      throw new Error("taskBlueprint must be an object.");
    }
    if (args.activeCapabilityIds !== undefined && !Array.isArray(args.activeCapabilityIds)) {
      throw new Error("activeCapabilityIds must be an array.");
    }
    if (args.runtimeAvailability !== undefined) {
      if (args.runtimeAvailability === null || typeof args.runtimeAvailability !== "object" || Array.isArray(args.runtimeAvailability)) {
        throw new Error("runtimeAvailability must be an object.");
      }
      if (Object.values(args.runtimeAvailability).some((value) => typeof value !== "boolean")) {
        throw new Error("runtimeAvailability values must be booleans.");
      }
    }
    const routeArgs = ["--task-blueprint", JSON.stringify(args.taskBlueprint)];
    if (args.activeCapabilityIds?.length) {
      routeArgs.push(
        "--active-capability-ids",
        args.activeCapabilityIds.map((item) => requireString(item, "activeCapabilityIds item")).join(","),
      );
    }
    if (args.runtimeAvailability !== undefined) {
      routeArgs.push("--runtime-availability", JSON.stringify(args.runtimeAvailability));
    }
    readOnlyToolResult(id, "route-capabilities", routeArgs);
    return;
  }
  if (name === "task_controller_plan_blueprint") {
    if (!args.taskBlueprint || typeof args.taskBlueprint !== "object" || Array.isArray(args.taskBlueprint)) {
      throw new Error("taskBlueprint must be an object.");
    }
    if (args.activeCapabilityIds !== undefined && !Array.isArray(args.activeCapabilityIds)) {
      throw new Error("activeCapabilityIds must be an array.");
    }
    if (args.runtimeAvailability !== undefined) {
      if (args.runtimeAvailability === null || typeof args.runtimeAvailability !== "object" || Array.isArray(args.runtimeAvailability)) {
        throw new Error("runtimeAvailability must be an object.");
      }
      if (Object.values(args.runtimeAvailability).some((value) => typeof value !== "boolean")) {
        throw new Error("runtimeAvailability values must be booleans.");
      }
    }
    const planArgs = ["--task-blueprint", JSON.stringify(args.taskBlueprint)];
    if (args.activeCapabilityIds?.length) {
      planArgs.push("--active-capability-ids", args.activeCapabilityIds.map((item) => requireString(item, "activeCapabilityIds item")).join(","));
    }
    if (args.runtimeAvailability !== undefined) planArgs.push("--runtime-availability", JSON.stringify(args.runtimeAvailability));
    if (args.availableCapabilities !== undefined) {
      if (!Array.isArray(args.availableCapabilities)) throw new Error("availableCapabilities must be an array.");
      planArgs.push("--available-capabilities", JSON.stringify(args.availableCapabilities));
    }
    readOnlyToolResult(id, "plan-blueprint", planArgs);
    return;
  }
  if (name === "task_controller_init") {
    argv.push("--goal", requireString(args.goal, "goal"));
    pushString(argv, "--contract", args.contract);
    pushString(argv, "--enforcement-mode", args.enforcementMode);
    pushString(argv, "--semantic-downgrade-reason", args.semanticDowngradeReason);
    if (args.contractSpec && typeof args.contractSpec === "object") {
      argv.push("--contract-spec", JSON.stringify(args.contractSpec));
    }
    if (args.taskBlueprint && typeof args.taskBlueprint === "object") {
      argv.push("--task-blueprint", JSON.stringify(args.taskBlueprint));
    }
    if (args.autoPlan === true) argv.push("--auto-plan");
    if (args.runtimeAvailability !== undefined) {
      if (args.runtimeAvailability === null || typeof args.runtimeAvailability !== "object" || Array.isArray(args.runtimeAvailability)) {
        throw new Error("runtimeAvailability must be an object.");
      }
      argv.push("--runtime-availability", JSON.stringify(args.runtimeAvailability));
    }
    if (args.activeCapabilityIds !== undefined) {
      if (!Array.isArray(args.activeCapabilityIds)) throw new Error("activeCapabilityIds must be an array.");
      if (args.activeCapabilityIds.length) {
        argv.push("--active-capability-ids", args.activeCapabilityIds.map((item) => requireString(item, "activeCapabilityIds item")).join(","));
      }
    }
    if (args.availableCapabilities !== undefined) {
      if (!Array.isArray(args.availableCapabilities)) throw new Error("availableCapabilities must be an array.");
      argv.push("--available-capabilities", JSON.stringify(args.availableCapabilities));
    }
    if (Array.isArray(args.lanes) && args.lanes.length > 0) {
      argv.push("--lanes", args.lanes.map((lane) => requireString(lane, "lane")).join(","));
    }
    if (Array.isArray(args.laneDefinitions) && args.laneDefinitions.length > 0) {
      argv.push("--lane-definitions", JSON.stringify(args.laneDefinitions));
    }
    if (args.executionPolicy && typeof args.executionPolicy === "object") {
      argv.push("--execution-policy", JSON.stringify(args.executionPolicy));
    }
    if (args.force === true) argv.push("--force");
    toolResult(id, "init", args.statePath, argv);
    return;
  }
  if (["task_controller_status", "task_controller_gate_check", "task_controller_finalize"].includes(name)
      && args.observedContributions !== undefined) {
    if (!Array.isArray(args.observedContributions)) throw new Error("observedContributions must be an array.");
    argv.push("--observed-contributions", JSON.stringify(args.observedContributions));
  }
  if (name === "task_controller_status") {
    if (args.summaryOnly === true) argv.push("--summary-only");
    if (args.overview === true) argv.push("--overview");
    toolResult(id, "status", args.statePath, argv);
    return;
  }
  if (name === "task_controller_next_lane") {
    toolResult(id, "next-lane", args.statePath);
    return;
  }
  if (name === "task_controller_ready_lanes") {
    toolResult(id, "ready-lanes", args.statePath);
    return;
  }
  if (name === "task_controller_complete_lane" || name === "task_controller_insert_lane") {
    const schema = tools.find((tool) => tool.name === name).inputSchema;
    const errors = fieldErrors(schema, args, { gateDecision: "decision" });
    if (errors.length) throw new Error(errors.join("; "));
  }
  if (name === "task_controller_complete_lane") {
    argv.push("--lane", requireString(args.lane, "lane"));
    pushString(argv, "--artifact", args.artifact);
    pushString(argv, "--decision", args.decision);
    pushString(argv, "--notes", args.notes);
    toolResult(id, "complete-lane", args.statePath, argv);
    return;
  }
  if (name === "task_controller_insert_lane") {
    argv.push("--lane", requireString(args.lane, "lane"));
    pushString(argv, "--before", args.beforeLane);
    pushString(argv, "--after", args.afterLane);
    pushString(argv, "--kind", args.kind);
    if (args.workerRequired === true) argv.push("--worker-required");
    pushString(argv, "--write-boundary", args.writeBoundary);
    pushString(argv, "--worker-lifecycle", args.workerLifecycle);
    pushString(argv, "--context-policy", args.contextPolicy);
    pushString(argv, "--runtime-preference", args.runtimePreference);
    if (Array.isArray(args.dependsOn)) {
      if (args.dependsOn.length === 0) argv.push("--independent");
      else argv.push("--depends-on", args.dependsOn.map((lane) => requireString(lane, "dependsOn lane")).join(","));
    }
    pushString(argv, "--purpose", args.purpose);
    pushString(argv, "--contribution-role", args.contributionRole);
    pushString(argv, "--semantic-authority", args.semanticAuthority);
    if (args.semanticOwner === true) argv.push("--semantic-owner");
    if (args.dependencyReasons !== undefined) argv.push("--dependency-reasons", JSON.stringify(args.dependencyReasons));
    if (args.inputContracts !== undefined) argv.push("--input-contracts", JSON.stringify(args.inputContracts));
    if (args.outputContracts !== undefined) argv.push("--output-contracts", JSON.stringify(args.outputContracts));
    if (args.externalInputs !== undefined) argv.push("--external-inputs", JSON.stringify(args.externalInputs));
    if (args.writeTargets !== undefined) argv.push("--write-targets", JSON.stringify(args.writeTargets));
    pushString(argv, "--handoff-risk", args.handoffRisk);
    pushString(argv, "--handoff-mode", args.handoffMode);
    if (args.handoffContract !== undefined) argv.push("--handoff-contract", JSON.stringify(args.handoffContract));
    pushString(argv, "--verification-scope", args.verificationScope);
    if (Array.isArray(args.capabilityRequirements) && args.capabilityRequirements.length) {
      argv.push("--capability-requirements", args.capabilityRequirements.map((item) => requireString(item, "capabilityRequirements item")).join(","));
    }
    if (args.capabilityNeeds !== undefined) argv.push("--capability-needs", JSON.stringify(args.capabilityNeeds));
    if (typeof args.estimatedEffort === "number" && args.estimatedEffort > 0) argv.push("--estimated-effort", String(args.estimatedEffort));
    if (args.continuityRequired === true) argv.push("--continuity-required");
    pushString(argv, "--status", args.status);
    pushString(argv, "--artifact", args.artifact);
    pushString(argv, "--decision", args.decision);
    pushString(argv, "--notes", args.notes);
    toolResult(id, "insert-lane", args.statePath, argv);
    return;
  }
  if (name === "task_controller_claim_dispatch") {
    argv.push("--lane", requireString(args.lane, "lane"));
    argv.push("--request-id", requireString(args.requestId, "requestId"));
    if (args.capabilityEvidence !== undefined) argv.push("--capability-evidence", JSON.stringify(args.capabilityEvidence));
    toolResult(id, "claim-dispatch", args.statePath, argv);
    return;
  }
  if (name === "task_controller_release_dispatch") {
    argv.push("--claim-id", requireString(args.claimId, "claimId"));
    argv.push("--outcome", requireString(args.outcome, "outcome"));
    argv.push("--evidence", requireString(args.evidence, "evidence"));
    toolResult(id, "release-dispatch", args.statePath, argv);
    return;
  }
  if (name === "task_controller_register_worker") {
    validateWorkerCall(name, args);
    argv.push("--worker-id", requireString(args.workerId, "workerId"));
    argv.push("--lane", requireString(args.lane, "lane"));
    pushString(argv, "--task", args.task);
    pushString(argv, "--thread-id", args.threadId);
    pushString(argv, "--runtime-handle", args.runtimeHandle);
    pushString(argv, "--request-id", args.requestId);
    pushString(argv, "--claim-id", args.claimId);
    pushInteger(argv, "--contract-revision", args.contractRevision);
    pushString(argv, "--contract-digest", args.contractDigest);
    pushString(argv, "--deliverable-fingerprint", args.deliverableFingerprint);
    pushString(argv, "--controller-thread-id", args.controllerThreadId);
    pushString(argv, "--reply-to-thread-id", args.replyToThreadId);
    pushString(argv, "--project-target-type", args.projectTargetType);
    pushString(argv, "--project-id", args.projectId);
    pushString(argv, "--project-environment", args.projectEnvironment);
    pushString(argv, "--lane-runtime", args.laneRuntime);
    pushString(argv, "--prompt", args.prompt);
    pushString(argv, "--packet-id", args.packetId);
    pushString(argv, "--packet-digest", args.packetDigest);
    pushString(argv, "--tool-profile", args.toolProfile);
    pushString(argv, "--credential-policy", args.credentialPolicy);
    pushString(argv, "--thread-tool-check", args.threadToolCheck);
    pushString(argv, "--write-boundary", args.writeBoundary);
    if (Array.isArray(args.reviewsWorkerIds) && args.reviewsWorkerIds.length > 0) {
      argv.push("--reviews-worker-ids", args.reviewsWorkerIds.map((item) => requireString(item, "reviewsWorkerIds item")).join(","));
    }
    if (args.callbackExpected === false) argv.push("--no-callback-expected");
    pushString(argv, "--callback-mode-expected", args.callbackModeExpected);
    toolResult(id, "register-worker", args.statePath, argv);
    return;
  }
  if (name === "task_controller_update_worker") {
    argv.push("--worker-id", requireString(args.workerId, "workerId"));
    pushString(argv, "--status", args.status);
    pushString(argv, "--artifact", args.artifact);
    pushString(argv, "--decision", args.decision);
    pushString(argv, "--notes", args.notes);
    pushString(argv, "--runtime-stop-evidence", args.runtimeStopEvidence);
    toolResult(id, "update-worker", args.statePath, argv);
    return;
  }
  if (name === "task_controller_list_workers") {
    toolResult(id, "list-workers", args.statePath);
    return;
  }
  if (name === "task_controller_inquiry_status") {
    if (args.history) argv.push("--history");
    toolResult(id, "inquiry-status", args.statePath, argv);
    return;
  }
  if (name === "task_controller_update_inquiry") {
    if (!Number.isInteger(args.expectedSequence) || args.expectedSequence < 0) throw new Error("expectedSequence must be a nonnegative integer");
    if (!Array.isArray(args.evidenceIds) || !args.evidenceIds.length) throw new Error("evidenceIds must be nonempty");
    const hasPatch = Object.hasOwn(args, "patch");
    if (hasPatch === Object.hasOwn(args, "checkpoint")) throw new Error("Supply exactly one of checkpoint/patch");
    argv.push("--event-id", requireString(args.eventId, "eventId"), "--expected-sequence", String(args.expectedSequence),
      hasPatch ? "--patch" : "--checkpoint", JSON.stringify(hasPatch ? args.patch : args.checkpoint), "--reason", requireString(args.reason, "reason"),
      "--evidence-ids", args.evidenceIds.map(x => requireString(x, "evidenceId")).join(","), "--impact", requireString(args.impact, "impact"));
    if (args.requirementIds) argv.push("--requirement-ids", args.requirementIds.map(x => requireString(x, "requirementId")).join(","));
    pushString(argv, "--recommended-invalid-from-lane", args.recommendedInvalidFromLane);
    toolResult(id, "update-inquiry", args.statePath, argv);
    return;
  }
  if (name === "task_controller_classify_feedback") {
    const classifyArgs = ["--feedback", requireString(args.feedback, "feedback")];
    if (args.statePath) classifyArgs.push("--state", requireString(args.statePath, "statePath"));
    readOnlyToolResult(id, "classify-feedback", classifyArgs);
    return;
  }
  if (name === "task_controller_ingest_feedback") {
    argv.push("--feedback", requireString(args.feedback, "feedback"));
    pushString(argv, "--event-id", args.eventId);
    toolResult(id, "ingest-feedback", args.statePath, argv);
    return;
  }
  if (name === "task_controller_record_correction") {
    argv.push("--event-id", requireString(args.eventId, "eventId"));
    argv.push("--summary", requireString(args.summary, "summary"));
    argv.push("--category", requireString(args.category, "category"));
    if (!Array.isArray(args.requirementIds) || args.requirementIds.length === 0) {
      throw new Error("requirementIds must be a non-empty array.");
    }
    argv.push(
      "--requirement-ids",
      args.requirementIds.map((item) => requireString(item, "requirementIds item")).join(","),
    );
    argv.push(
      "--recommended-invalid-from-lane",
      requireString(args.recommendedInvalidFromLane, "recommendedInvalidFromLane"),
    );
    toolResult(id, "record-correction", args.statePath, argv);
    return;
  }
  if (name === "task_controller_record_approval") {
    pushString(argv, "--approval-id", args.approvalId);
    argv.push("--artifact-id", requireString(args.artifactId, "artifactId"));
    argv.push("--artifact-fingerprint", requireString(args.artifactFingerprint, "artifactFingerprint"));
    argv.push("--approver", requireString(args.approver, "approver"));
    pushString(argv, "--timestamp", args.timestamp);
    toolResult(id, "record-approval", args.statePath, argv);
    return;
  }
  if (name === "task_controller_record_callback") {
    validateWorkerCall(name, args);
    pushString(argv, "--worker-id", args.workerId);
    pushString(argv, "--request-id", args.requestId);
    pushInteger(argv, "--contract-revision", args.contractRevision);
    pushString(argv, "--contract-digest", args.contractDigest);
    pushString(argv, "--deliverable-fingerprint", args.deliverableFingerprint);
    pushString(argv, "--packet-id", args.packetId);
    pushString(argv, "--packet-digest", args.packetDigest);
    pushString(argv, "--message-type", args.messageType);
    argv.push("--from-lane", requireString(args.fromLane, "fromLane"));
    pushString(argv, "--artifact", args.artifact);
    pushString(argv, "--key-findings", args.keyFindings);
    pushString(argv, "--evidence", args.evidence);
    pushString(argv, "--risks", args.risks);
    pushString(argv, "--gate-decision", args.gateDecision);
    pushString(argv, "--next-recommendation", args.nextRecommendation);
    pushString(argv, "--callback-mode-observed", args.callbackModeObserved);
    if (Array.isArray(args.artifactManifest)) argv.push("--artifact-manifest", JSON.stringify(args.artifactManifest));
    if (Array.isArray(args.checkResults)) argv.push("--check-results", JSON.stringify(args.checkResults));
    if (args.writeReceipt && typeof args.writeReceipt === "object") argv.push("--write-receipt", JSON.stringify(args.writeReceipt));
    pushString(argv, "--operation-receipt-id", args.operationReceiptId);
    if (Array.isArray(args.operationReceiptIds) && args.operationReceiptIds.length > 0) {
      argv.push("--operation-receipt-ids", JSON.stringify(args.operationReceiptIds.map((item) => requireString(item, "operationReceiptIds item"))));
    }
    if (Array.isArray(args.verificationResults)) argv.push("--verification-results", JSON.stringify(args.verificationResults));
    if (Array.isArray(args.correctionEvents)) argv.push("--correction-events", JSON.stringify(args.correctionEvents));
    toolResult(id, "record-callback", args.statePath, argv);
    return;
  }
  if (name === "task_controller_issue_operation_permit") {
    argv.push("--permit-id", requireString(args.permitId, "permitId"));
    argv.push("--worker-id", requireString(args.workerId, "workerId"));
    argv.push("--capability-id", requireString(args.capabilityId, "capabilityId"));
    argv.push("--operation-id", requireString(args.operationId, "operationId"));
    argv.push("--target-id", requireString(args.targetId, "targetId"));
    argv.push("--target-locator", requireString(args.targetLocator, "targetLocator"));
    argv.push("--action", requireString(args.action, "action"));
    if (!args.payload || typeof args.payload !== "object" || Array.isArray(args.payload)) throw new Error("payload must be an object.");
    argv.push("--payload", JSON.stringify(args.payload));
    if (args.restrictedFields !== undefined) {
      if (!Array.isArray(args.restrictedFields)) throw new Error("restrictedFields must be an array.");
      if (args.restrictedFields.length) argv.push("--restricted-fields", args.restrictedFields.map((item) => requireString(item, "restrictedFields item")).join(","));
    }
    if (args.approvalRefs !== undefined) {
      if (!Array.isArray(args.approvalRefs)) throw new Error("approvalRefs must be an array.");
      if (args.approvalRefs.length) argv.push("--approval-refs", args.approvalRefs.map((item) => requireString(item, "approvalRefs item")).join(","));
    }
    argv.push("--idempotency-key", requireString(args.idempotencyKey, "idempotencyKey"));
    argv.push("--adapter-id", requireString(args.adapterId, "adapterId"));
    if (args.adapterOptions !== undefined) {
      if (args.adapterOptions === null || typeof args.adapterOptions !== "object" || Array.isArray(args.adapterOptions)) throw new Error("adapterOptions must be an object.");
      argv.push("--adapter-options", JSON.stringify(args.adapterOptions));
    }
    if (!args.readbackSpec || typeof args.readbackSpec !== "object" || Array.isArray(args.readbackSpec)) throw new Error("readbackSpec must be an object.");
    argv.push("--readback-spec", JSON.stringify(args.readbackSpec));
    argv.push("--expires-at", requireString(args.expiresAt, "expiresAt"));
    toolResult(id, "issue-operation-permit", args.statePath, argv);
    return;
  }
  if (name === "task_controller_dispatch_operation") {
    argv.push("--permit-id", requireString(args.permitId, "permitId"));
    pushString(argv, "--claim-id", args.claimId);
    toolResult(id, "dispatch-operation", args.statePath, argv);
    return;
  }
  if (name === "task_controller_reconcile_operation") {
    argv.push("--permit-id", requireString(args.permitId, "permitId"));
    toolResult(id, "reconcile-operation", args.statePath, argv);
    return;
  }
  if (name === "task_controller_revoke_operation_permit") {
    argv.push("--permit-id", requireString(args.permitId, "permitId"));
    pushString(argv, "--reason", args.reason);
    toolResult(id, "revoke-operation-permit", args.statePath, argv);
    return;
  }
  if (name === "task_controller_record_verification_result") {
    argv.push("--worker-id", requireString(args.workerId, "workerId"));
    argv.push("--packet-id", requireString(args.packetId, "packetId"));
    argv.push("--packet-digest", requireString(args.packetDigest, "packetDigest"));
    argv.push("--case-id", requireString(args.caseId, "caseId"));
    if (!Array.isArray(args.artifactManifest) || args.artifactManifest.length === 0) throw new Error("artifactManifest must be a non-empty array.");
    argv.push("--artifact-manifest", JSON.stringify(args.artifactManifest));
    if (!args.verificationResult || typeof args.verificationResult !== "object" || Array.isArray(args.verificationResult)) throw new Error("verificationResult must be an object.");
    argv.push("--verification-result", JSON.stringify(args.verificationResult));
    toolResult(id, "record-verification-result", args.statePath, argv);
    return;
  }
  if (name === "task_controller_gate_check") {
    pushString(argv, "--target-lane", args.targetLane);
    if (args.artifactManifest !== undefined) argv.push("--artifact-manifest", JSON.stringify(args.artifactManifest));
    toolResult(id, "gate-check", args.statePath, argv);
    return;
  }
  if (name === "task_controller_revise_contract") {
    argv.push("--invalid-from-lane", requireString(args.invalidFromLane, "invalidFromLane"));
    pushString(argv, "--contract", args.contract);
    if (args.contractSpec && typeof args.contractSpec === "object") {
      argv.push("--contract-spec", JSON.stringify(args.contractSpec));
    }
    if (args.taskBlueprint && typeof args.taskBlueprint === "object") {
      argv.push("--task-blueprint", JSON.stringify(args.taskBlueprint));
    }
    if (Array.isArray(args.consumeCorrectionEventIds) && args.consumeCorrectionEventIds.length > 0) {
      argv.push("--consume-correction-event-ids", args.consumeCorrectionEventIds.map((item) => requireString(item, "consumeCorrectionEventIds item")).join(","));
    }
    pushString(argv, "--reason", args.reason);
    toolResult(id, "revise-contract", args.statePath, argv);
    return;
  }
  if (name === "task_controller_finalize") {
    toolResult(id, "finalize", args.statePath, argv);
    return;
  }
  throw new Error(`Unknown tool: ${name ?? ""}`);
}

async function handleRequest(message) {
  const { id, method, params } = message;
  if (method === "initialize") {
    sendResult(id, {
      protocolVersion: params?.protocolVersion ?? "2025-11-25",
      capabilities: { tools: {} },
      serverInfo: { name: SERVER_NAME, version: PLUGIN_VERSION },
      instructions:
        "KY-TASK schema-v2 state enforces execution policy, revision-bound workers, callback identity, and independent review. State tools do not create workers or write final artifacts.",
    });
    return;
  }
  if (method === "ping") {
    sendResult(id, {});
    return;
  }
  if (method === "tools/list") {
    sendResult(id, { tools });
    return;
  }
  if (method === "tools/call") {
    try {
      await handleToolCall(id, params);
    } catch (error) {
      sendError(id, JsonRpcError.INVALID_PARAMS, error instanceof Error ? error.message : String(error));
    }
    return;
  }
  if (id !== undefined) {
    sendError(id, JsonRpcError.METHOD_NOT_FOUND, `Method not found: ${method}`);
  }
}

const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
lines.on("line", (line) => {
  if (!line.trim()) return;
  try {
    void handleRequest(JSON.parse(line));
  } catch {
    // Ignore malformed non-RPC input.
  }
});
