/**
 * Bounded, multi-step AI Agent backend prototype: POST /api/agent
 *
 * Invariants:
 * - Hard step cap (MAX_STEPS = 5) + execution timeout guard (8s) so loops cannot run away.
 * - Mandatory human-in-the-loop HSE sign-off: never auto-closes or finalizes hazards/actions.
 * - Zero PII leaked to logs/traces; unknown regionId safely defaults to "uae-adosh".
 * - Deterministic exact JSON output schema:
 *   { plan: [], tool_trace: [], proposed_actions: [], needs_human_approval: false, clarifying_questions: [], summary: "" }
 */
const ALLOWED_ORIGINS = ["https://githubbest729.github.io", "https://sitereadyai.vercel.app"];
const MAX_BODY_BYTES = 16384;
const MAX_STEPS = 5;
const AGENT_TIMEOUT_MS = 8000;

const REGULATION_INDEX = {
  "uae-adosh": [
    { code: "ADOSH-CoP-21.0", title: "ADOSH-SF CoP 21.0 — Permit-to-Work Systems", ptw: "Permit-to-Work (CoP 21.0)", re: /\b(permit|ptw|hot work|welding|confined space|loto|isolation)\b/i },
    { code: "ADOSH-CoP-23.0", title: "ADOSH-SF CoP 23.0 — Working at Height", ptw: "Working at Height PTW (CoP 23.0)", re: /\b(height|fall|guardrail|edge|harness|roof|slab|ladder)\b/i },
    { code: "ADOSH-CoP-26.0", title: "ADOSH-SF CoP 26.0 — Scaffolding", ptw: "Scaffold Inspection PTW", re: /\b(scaffold|platform|plank|toe-?board)\b/i },
    { code: "ADOSH-CoP-47.0", title: "ADOSH-SF CoP 47.0 — Machine Guarding & Electrical", ptw: "Electrical / Mechanical Isolation PTW", re: /\b(cable|electrical|generator|panel|energized|machine|guard|saw)\b/i },
    { code: "DM-Res-112-2026", title: "Dubai Municipality Res. 112/2026 — Construction Safety", ptw: "HSE Officer Inspection & Sign-Off", re: /.*/ },
  ],
  "us-osha": [
    { code: "OSHA-1926.501", title: "OSHA 29 CFR 1926.501 — Fall Protection", ptw: "Fall Protection JHA", re: /\b(height|fall|guardrail|edge|harness|roof|slab|ladder)\b/i },
    { code: "OSHA-1926.451", title: "OSHA 29 CFR 1926.451 — Scaffolds", ptw: "Scaffold Safe Work Permit", re: /\b(scaffold|platform|plank|toe-?board)\b/i },
    { code: "OSHA-1926.405", title: "OSHA 29 CFR 1926.405 — Electrical Wiring & Isolation", ptw: "Electrical Isolation / LOTO Permit", re: /\b(cable|electrical|generator|panel|energized|loto|machine)\b/i },
    { code: "OSHA-1926.651", title: "OSHA 29 CFR 1926.651 — Excavations & Trenching", ptw: "Excavation JHA", re: /\b(excavat|trench|shor|spoil)\b/i },
    { code: "OSHA-1926.20", title: "OSHA 29 CFR 1926.20 — General Safety & Health (JHA)", ptw: "Competent Person JHA Sign-Off", re: /.*/ },
  ],
};

function scrubPii(text) {
  return String(text || "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .replace(/\b784[- ]?\d{4}[- ]?\d{7}[- ]?\d\b/g, "[REDACTED_EID]")
    .replace(/\b(passport|emirates\s*id|eid|badge|visa)\s*[:#-]?\s*[A-Z0-9-]{5,18}\b/gi, "$1: [REDACTED_ID]")
    .replace(/(?:\+?\d[\d\s\-().]{7,}\d)/g, "[REDACTED_PHONE]");
}

function normalizeRegion(regionId) {
  const id = String(regionId || "").trim();
  return Object.prototype.hasOwnProperty.call(REGULATION_INDEX, id) ? id : "uae-adosh";
}

// --- Core Tool 1: search_regulations ---
export function search_regulations(regionId, hazardType) {
  const safeRegion = normalizeRegion(regionId);
  const query = scrubPii(String(hazardType || "").trim());
  const rules = REGULATION_INDEX[safeRegion];
  const matched = rules.filter((r, idx) => idx < rules.length - 1 && r.re.test(query));
  const selected = matched.length ? matched : [rules[rules.length - 1]];
  return {
    tool: "search_regulations",
    regionId: safeRegion,
    matches: selected.map((r) => ({ code: r.code, title: r.title, ptw: r.ptw })),
  };
}

// --- Core Tool 2: draft_corrective_action ---
export function draft_corrective_action(hazardDesc, standardRef) {
  const cleanDesc = scrubPii(String(hazardDesc || "").trim()).slice(0, 300);
  const ref = String(standardRef || "ADOSH-CoP-53.1").slice(0, 80);
  const isHighRisk = /\b(electrical|cable|energized|height|fall|guardrail|fire|smoke|blast|debris|collapse|trench|excavat|crane|gas|fuel)\b/i.test(cleanDesc);
  return {
    tool: "draft_corrective_action",
    action: {
      title: `Mitigate hazard under ${ref}`,
      description: `Isolate affected area, apply controls per ${ref} for "${cleanDesc}", and verify on site before resuming work.`,
      standardRef: ref,
      priority: isHighRisk ? "High" : "Medium",
      status: "Draft — Awaiting HSE Officer Approval",
      autoClosure: false,
      requiresHseApproval: true,
    },
  };
}

// --- Core Tool 3: request_human_approval ---
export function request_human_approval(reason, proposedAction) {
  return {
    tool: "request_human_approval",
    paused: true,
    needs_human_approval: true,
    reason: String(reason || "Mandatory HSE Officer review required before finalizing or closing any safety action."),
    proposedAction: proposedAction || null,
  };
}

function detectClarifyingQuestions(goal, context) {
  const questions = [];
  const combined = `${goal} ${context}`.trim();
  const hasLocation = /\b(tower|level|floor|zone|sector|gate|yard|roof|podium|corridor|panel|crane|site|area)\b/i.test(combined);
  const hasSpecificHazard = /\b(cable|electrical|height|fall|guardrail|scaffold|fire|smoke|oil|spill|ppe|helmet|trench|excavat|crane|exit|debris|gas|fuel|ladder|machine)\b/i.test(combined);
  if (!hasLocation) {
    questions.push("Which exact site zone, floor, or equipment area is affected?");
  }
  if (!hasSpecificHazard) {
    questions.push("What specific hazard was observed (e.g., electrical, working at height, PPE, housekeeping, or fire/exit)?");
  }
  return questions;
}

export function runBoundedAgent({ goal, regionId, context, maxSteps = MAX_STEPS }) {
  const safeRegion = normalizeRegion(regionId);
  const cleanGoal = scrubPii(String(goal || "").trim());
  const cleanContext = scrubPii(typeof context === "string" ? context : JSON.stringify(context || ""));
  const stepCap = Math.max(1, Math.min(MAX_STEPS, Number(maxSteps) || MAX_STEPS));

  const plan = [
    "1. Validate goal clarity and site context",
    `2. Lookup applicable safety regulations (${safeRegion})`,
    "3. Draft corrective action without auto-closing",
    "4. Pause and request mandatory human HSE Officer approval",
  ];
  const tool_trace = [];
  const proposed_actions = [];
  const clarifying_questions = detectClarifyingQuestions(cleanGoal, cleanContext);
  let needs_human_approval = false;
  let approvalReason = "";

  const wantsClosureOrFinalize = /\b(close|finalize|verified closed|auto-?close|approve|sign-?off|dismiss)\b/i.test(cleanGoal);
  const isHighRisk = /\b(critical|emergency|stop-?work|electrical|cable|height|fall|fire|smoke|blast|debris|collapse|trench|crane|gas|fuel)\b/i.test(cleanGoal);

  // Step 1: Regulation lookup
  if (tool_trace.length < stepCap) {
    const regResult = search_regulations(safeRegion, `${cleanGoal} ${cleanContext}`);
    tool_trace.push({ step: tool_trace.length + 1, tool: "search_regulations", input: { regionId: safeRegion }, output: regResult });

    // Step 2: Draft corrective action (if we have enough context)
    if (tool_trace.length < stepCap && cleanGoal.length >= 4) {
      const primaryRef = (regResult.matches[0] && regResult.matches[0].code) || "ADOSH-CoP-53.1";
      const draftResult = draft_corrective_action(cleanGoal, primaryRef);
      tool_trace.push({ step: tool_trace.length + 1, tool: "draft_corrective_action", input: { standardRef: primaryRef }, output: draftResult });
      proposed_actions.push(draftResult.action);
    }
  }

  // Step 3: Mandatory human approval gate (always required for closure/finalization, high-risk, proposed actions, or step cap)
  if (wantsClosureOrFinalize || isHighRisk || proposed_actions.length > 0 || tool_trace.length >= stepCap) {
    approvalReason = wantsClosureOrFinalize
      ? "Finalizing or closing a hazard/action requires mandatory manual HSE Officer verification."
      : isHighRisk
        ? "High-risk / critical site hazard requires immediate HSE Officer approval before action execution."
        : tool_trace.length >= stepCap
          ? `Reached maximum autonomous step cap (${stepCap} steps); human HSE Officer review required.`
          : "Proposed corrective action requires mandatory HSE Officer approval before creation.";

    if (tool_trace.length < stepCap) {
      const approvalResult = request_human_approval(approvalReason, proposed_actions[0] || null);
      tool_trace.push({ step: tool_trace.length + 1, tool: "request_human_approval", input: { reason: approvalReason }, output: approvalResult });
    }
    needs_human_approval = true;
  }

  // Hard step-cap safety invariant
  if (tool_trace.length >= stepCap && !needs_human_approval) {
    needs_human_approval = true;
    approvalReason = `Reached maximum autonomous step cap (${stepCap} steps); human HSE Officer review required.`;
  }

  const summary = clarifying_questions.length > 0
    ? `Drafted ${proposed_actions.length} action(s) under ${safeRegion} in ${tool_trace.length} step(s). Clarifying site details are needed, and manual HSE Officer approval is required before finalizing.`
    : `Completed ${tool_trace.length} bounded step(s) under ${safeRegion} and proposed ${proposed_actions.length} corrective action draft(s). ${approvalReason}`;

  return {
    plan,
    tool_trace,
    proposed_actions,
    needs_human_approval,
    clarifying_questions,
    summary,
  };
}

async function readBody(req) {
  if (req.body !== undefined && req.body !== null) {
    return typeof req.body === "string" ? req.body : JSON.stringify(req.body);
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  return Buffer.concat(chunks).toString("utf8");
}

export default async function agentHandler(req, res) {
  const origin = req.headers && typeof req.headers.origin === "string" ? req.headers.origin : "";
  if (ALLOWED_ORIGINS.includes(origin)) res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Vary", "Origin");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method !== "POST") {
    res.statusCode = 405;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      plan: [],
      tool_trace: [],
      proposed_actions: [],
      needs_human_approval: true,
      clarifying_questions: [],
      summary: "Method not allowed. Use POST.",
    }));
    return;
  }

  let raw = "";
  try {
    raw = await readBody(req);
  } catch (_) {
    raw = "";
  }
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
    res.statusCode = 413;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      plan: [],
      tool_trace: [],
      proposed_actions: [],
      needs_human_approval: true,
      clarifying_questions: [],
      summary: "Request payload exceeds 16 KB limit.",
    }));
    return;
  }

  let parsed = {};
  try {
    parsed = JSON.parse(raw || "{}");
  } catch (_) {
    res.statusCode = 400;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      plan: [],
      tool_trace: [],
      proposed_actions: [],
      needs_human_approval: true,
      clarifying_questions: ["Please provide a valid JSON payload with a hazard goal."],
      summary: "Invalid JSON payload.",
    }));
    return;
  }

  const goal = String(parsed.goal || "").trim();
  if (!goal) {
    res.statusCode = 400;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      plan: [],
      tool_trace: [],
      proposed_actions: [],
      needs_human_approval: true,
      clarifying_questions: ["What site hazard or safety goal would you like to evaluate?"],
      summary: "A hazard goal is required.",
    }));
    return;
  }

  try {
    const result = await Promise.race([
      Promise.resolve().then(() => runBoundedAgent({
        goal,
        regionId: parsed.regionId,
        context: parsed.context,
        maxSteps: parsed.maxSteps,
      })),
      new Promise((_, reject) => setTimeout(() => reject(new Error("Agent timeout")), AGENT_TIMEOUT_MS)),
    ]);
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(result));
  } catch (_) {
    res.statusCode = 504;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      plan: [],
      tool_trace: [],
      proposed_actions: [],
      needs_human_approval: true,
      clarifying_questions: [],
      summary: "Agent execution timed out; manual HSE Officer review is required.",
    }));
  }
}
