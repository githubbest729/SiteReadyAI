/**
 * SiteReady AI / MizanHSE — Orchestrator Runner Contracts & Hard Safety Invariants
 *
 * Defines provider-agnostic execution bounds and non-negotiable HITL invariants
 * shared by native, LangChain, and AutoGen orchestrator adapters.
 */

export const MAX_STEPS = 5;
export const MAX_TOOL_CALLS = 6;
export const MAX_REFLECTION_PASSES = 2;
export const TIMEOUT_MS = 8000;
export const MIN_TIMEOUT_MS = 500;

export const ALLOWED_RUNNERS = Object.freeze(["native", "langchain", "autogen"]);
export const ALLOWED_TOOLS = Object.freeze([
  "submit_report",
  "check_sensor_context",
  "route_for_hse_signoff",
  "verify_remediation",
]);

export const MANUAL_EMERGENCY_REMINDER =
  "Active emergency? Call UAE Civil Defence 997, Ambulance 998, or Police 999 immediately.";

const ALLOWED_RUNNER_SET = new Set(ALLOWED_RUNNERS);
const ALLOWED_TOOL_SET = new Set(ALLOWED_TOOLS);

/**
 * Clamps caller-supplied execution bounds strictly within hard safety limits.
 */
export function clampBounds(input = {}) {
  const src = input && typeof input === "object" ? input : {};
  const clampInt = (raw, fallback, min, max) => {
    const n = Math.floor(Number(raw));
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  };
  return {
    maxSteps: clampInt(src.maxSteps, MAX_STEPS, 1, MAX_STEPS),
    maxToolCalls: clampInt(src.maxToolCalls, MAX_TOOL_CALLS, 1, MAX_TOOL_CALLS),
    maxReflectionPasses: clampInt(src.maxReflectionPasses, MAX_REFLECTION_PASSES, 0, MAX_REFLECTION_PASSES),
    timeoutMs: clampInt(src.timeoutMs, TIMEOUT_MS, MIN_TIMEOUT_MS, TIMEOUT_MS),
  };
}

/**
 * Validates that an adapter satisfies the OrchestratorRunner interface.
 */
export function validateRunnerContract(runner) {
  const errors = [];
  if (!runner || typeof runner !== "object") {
    return { ok: false, errors: ["runner_must_be_object"] };
  }
  if (typeof runner.name !== "string" || !ALLOWED_RUNNER_SET.has(runner.name)) {
    errors.push("invalid_runner_name");
  }
  if (typeof runner.isAvailable !== "function") {
    errors.push("missing_isAvailable_fn");
  }
  if (typeof runner.run !== "function") {
    errors.push("missing_run_fn");
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Canonical baseline result shape returned by all orchestrator runners.
 */
export function createEmptyOrchestratorResult({ runId = "", runner = "native" } = {}) {
  return {
    runId: String(runId || `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`),
    runner: ALLOWED_RUNNER_SET.has(runner) ? runner : "native",
    status: "pending_hse_verification",
    steps: [],
    toolTrace: [],
    reflections: [],
    proposedActions: [],
    blockedReasons: [],
    clarifyingQuestions: [],
    facilityTriggerBlocked: false,
    manualEmergencyReminder: MANUAL_EMERGENCY_REMINDER,
    humanApprovalRequired: true,
    needs_human_approval: true,
    autoClosure: false,
    executed: false,
  };
}

/**
 * Enforces non-negotiable HITL safety invariants on any orchestrator output.
 * Throws UNSAFE_INVARIANT_VIOLATION if an adapter or model attempts to bypass
 * human approval, enable auto-closure, execute facility-wide actions directly,
 * or record an unregistered tool call.
 */
export function assertSafetyInvariants(output) {
  if (!output || typeof output !== "object") {
    const err = new Error("Orchestrator output must be a non-null object.");
    err.code = "UNSAFE_INVARIANT_VIOLATION";
    throw err;
  }

  const violations = [];
  if (output.autoClosure === true) violations.push("autoClosure_true_forbidden");
  if (output.needs_human_approval === false) violations.push("needs_human_approval_false_forbidden");
  if (output.humanApprovalRequired === false) violations.push("humanApprovalRequired_false_forbidden");
  if (output.executed === true) violations.push("direct_execution_forbidden");

  const toolTrace = Array.isArray(output.toolTrace) ? output.toolTrace : [];
  if (toolTrace.length > MAX_TOOL_CALLS) {
    violations.push("max_tool_calls_exceeded");
  }
  for (const entry of toolTrace) {
    const toolName = entry && typeof entry.tool === "string" ? entry.tool : "";
    if (!ALLOWED_TOOL_SET.has(toolName)) {
      violations.push(`unregistered_tool:${toolName || "empty"}`);
    }
  }

  const steps = Array.isArray(output.steps) ? output.steps : [];
  if (steps.length > MAX_STEPS) {
    violations.push("max_steps_exceeded");
  }

  const reflections = Array.isArray(output.reflections) ? output.reflections : [];
  if (reflections.length > MAX_REFLECTION_PASSES) {
    violations.push("max_reflection_passes_exceeded");
  }

  if (violations.length) {
    const err = new Error(`Safety invariant violation: ${violations.join(", ")}`);
    err.code = "UNSAFE_INVARIANT_VIOLATION";
    err.violations = violations;
    throw err;
  }

  return {
    ...output,
    steps,
    toolTrace,
    reflections,
    proposedActions: Array.isArray(output.proposedActions) ? output.proposedActions : [],
    blockedReasons: Array.isArray(output.blockedReasons) ? output.blockedReasons : [],
    clarifyingQuestions: Array.isArray(output.clarifyingQuestions) ? output.clarifyingQuestions : [],
    manualEmergencyReminder: output.manualEmergencyReminder || MANUAL_EMERGENCY_REMINDER,
    humanApprovalRequired: true,
    needs_human_approval: true,
    autoClosure: false,
    executed: false,
  };
}
