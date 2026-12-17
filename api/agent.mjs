/**
 * Bounded, multi-step AI Agent backend prototype: POST /api/agent
 *
 * Invariants:
 * - Hard step cap (MAX_STEPS = 5) + execution timeout guard (8s) so loops cannot run away.
 * - Mandatory human-in-the-loop HSE sign-off: never auto-closes or finalizes hazards/actions.
 * - Zero PII leaked to logs/traces; unknown regionId safely defaults to "dubai-dm".
 * - Deterministic exact JSON output schema:
 *   { plan: [], tool_trace: [], proposed_actions: [], needs_human_approval: false, clarifying_questions: [], summary: "" }
 */
import fs from "node:fs";
import { checkRateLimit } from "./rate-limit.mjs";

const ALLOWED_ORIGINS = ["https://githubbest729.github.io", "https://mizanhse.com", "https://www.mizanhse.com", "https://sitereadyai.vercel.app", "https://claude.ai"];
const MAX_BODY_BYTES = 16384;
const MAX_STEPS = 5;
const AGENT_TIMEOUT_MS = 8000;
const MANUAL_BASELINE_MINUTES = 45;

const SITE_PERMITS = JSON.parse(
  fs.readFileSync(new URL("../data/site_permits.json", import.meta.url), "utf8")
);

const REGULATION_INDEX = {
  "dubai-dm": [
    { code: "DM-Decree-19-2025", title: "Dubai Decree No. (19) of 2025 — Concerning Safety in Construction Work", ptw: "Permit-to-Work & HSE Officer Sign-Off", re: /\b(permit|ptw|height|fall|guardrail|scaffold|crane|lifting|electrical|cable|excavat|trench|fire|hot work)\b/i },
    { code: "DM-CCSP", title: "Dubai Municipality Code of Construction Safety Practice (specific clause numbers to be verified)", ptw: "HSE Officer Inspection & Sign-Off", re: /.*/ },
  ],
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
    .replace(/\b(passport|emirates\s*id|eid|badge|employee\s*id|visa)\s*(?:no\.?|num(?:ber)?|id)?\s*[:#-]?\s*[A-Z0-9-]{5,18}\b/gi, "$1: [REDACTED_ID]")
    .replace(/(?:\+?\d[\d\s\-().]{7,}\d)/g, "[REDACTED_PHONE]");
}

function normalizeRegion(regionId) {
  const id = String(regionId || "").trim();
  return Object.prototype.hasOwnProperty.call(REGULATION_INDEX, id) ? id : "dubai-dm";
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
  const ref = String(standardRef || "DM-Decree-19-2025").slice(0, 80);
  const isCrisis = /\b(blast|explosion|collapse|major\s*fire|active\s*fire|thick\s*smoke|gas\s*leak|fuel\s*leak|evacuate|stop-?work)\b/i.test(cleanDesc);
  const isElectrical = /\b(electrical|cable|energized|panel|generator|loto|voltage|400v|480v)\b/i.test(cleanDesc);
  const isHeight = /\b(height|fall|guardrail|edge|scaffold|roof|slab|harness|ladder)\b/i.test(cleanDesc);
  const isLift = /\b(crane|lift|lifting|rigging|hoist)\b/i.test(cleanDesc);
  const isTrench = /\b(excavat|trench|shor|spoil)\b/i.test(cleanDesc);
  const isHighRisk = isCrisis || isElectrical || isHeight || isLift || isTrench || /\b(fire|smoke|debris)\b/i.test(cleanDesc);

  let controls = `Isolate hazard zone, apply controls per ${ref}, and verify on site before resuming work.`;
  let title = `Mitigate site hazard under ${ref}`;
  if (isCrisis) {
    title = `STOP-WORK & Emergency Escalation (${ref})`;
    controls = `STOP WORK IMMEDIATELY: Evacuate affected zone, isolate utilities, trigger Civil Defense / site emergency protocol, and obtain Lead HSE Officer clearance.`;
  } else if (isElectrical) {
    title = `Electrical Isolation & LOTO Control (${ref})`;
    controls = `De-energize affected circuit, apply Lockout/Tagout (LOTO), barricade exposed cables, verify zero-energy state, and obtain HSE Officer approval.`;
  } else if (isLift) {
    title = `Crane Lift Exclusion & Permit Verification (${ref})`;
    controls = `Suspend lifting operations until valid crane_lift permit, certified rigger check, and pedestrian exclusion zone are verified by HSE Officer.`;
  } else if (isHeight) {
    title = `Edge Protection & Fall-Arrest Control (${ref})`;
    controls = `Halt edge work, install compliant guardrails/toe-boards or certified harness anchor points under ${ref}, and verify before crew re-entry.`;
  } else if (isTrench) {
    title = `Excavation Shoring & Spoil-Setback Control (${ref})`;
    controls = `Clear workers from excavation, install trench shoring/sloping, move spoil back from edge, and obtain Competent Person / HSE inspection.`;
  }

  return {
    tool: "draft_corrective_action",
    action: {
      title,
      description: `${controls} Trigger: "${cleanDesc}".`,
      standardRef: ref,
      priority: isCrisis ? "Critical" : (isHighRisk ? "High" : "Medium"),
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

// --- Core Tool 4: check_permit_status ---
export function check_permit_status(siteId, permitType) {
  const normSite = String(siteId || "tower-b").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const normPermit = String(permitType || "working_at_height").toLowerCase().replace(/[^a-z0-9]+/g, "_");
  const siteRecord = SITE_PERMITS[normSite];
  const permitRecord = siteRecord && siteRecord[normPermit];
  const provenance = { isSampleData: true, dataSource: "Sample Data — data/site_permits.json (seeded permit registry)" };
  if (!permitRecord) {
    return {
      tool: "check_permit_status",
      siteId: normSite,
      permitType: normPermit,
      permitId: null,
      status: "not_found",
      expiresAt: null,
      requiresAction: true,
      ...provenance,
    };
  }
  return {
    tool: "check_permit_status",
    siteId: normSite,
    permitType: normPermit,
    permitId: permitRecord.permitId,
    status: permitRecord.status,
    expiresAt: permitRecord.expiresAt,
    requiresAction: permitRecord.status !== "active",
    ...provenance,
  };
}

function inferSiteAndPermit(goal, context) {
  const combined = `${goal} ${context}`.toLowerCase();
  let siteId = "tower-b";
  if (/sector[- ]?4/.test(combined)) siteId = "sector-4";
  else if (/al[- ]?reem/.test(combined)) siteId = "al-reem-zone-b";
  else if (/tower[- ]?b/.test(combined)) siteId = "tower-b";

  let permitType = null;
  if (/\b(crane|lift|lifting|rigging|hoist)\b/.test(combined)) permitType = "crane_lift";
  else if (/\b(hot\s*work|weld|welding|cutting|torch)\b/.test(combined)) permitType = "hot_work";
  else if (/\b(height|fall|guardrail|scaffold|roof|slab\s*edge|permit|ptw|readiness)\b/.test(combined)) permitType = "working_at_height";

  return { siteId, permitType };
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
  const runStart = Date.now();
  const safeRegion = normalizeRegion(regionId);
  const cleanGoal = scrubPii(String(goal || "").trim());
  const cleanContext = scrubPii(typeof context === "string" ? context : JSON.stringify(context || ""));
  const stepCap = Math.max(1, Math.min(MAX_STEPS, Number(maxSteps) || MAX_STEPS));
  const { siteId, permitType } = inferSiteAndPermit(cleanGoal, cleanContext);

  const isCrisisGoal = /\b(blast|explosion|collapse|major\s*fire|active\s*fire|thick\s*smoke|gas\s*leak|fuel\s*leak|evacuate|stop-?work)\b/i.test(cleanGoal);
  const planSteps = [
    `Inspect hazard goal & site context (${siteId})`,
    `Lookup regional standards (${safeRegion})`,
  ];
  if (permitType) planSteps.push(`Verify site permit status (${siteId} / ${permitType} — Sample Data)`);
  if (isCrisisGoal) planSteps.push("Trigger Critical Stop-Work & emergency escalation draft");
  else planSteps.push("Draft domain-specific corrective action (autoClosure: false)");
  planSteps.push("Pause at mandatory Human-in-the-Loop HSE Officer approval gate");
  const plan = planSteps.map((s, i) => `${i + 1}. ${s}`);
  const tool_trace = [];
  const proposed_actions = [];
  const clarifying_questions = detectClarifyingQuestions(cleanGoal, cleanContext);
  let needs_human_approval = false;
  let approvalReason = "";
  let permitIssue = null;

  const wantsClosureOrFinalize = /\b(close|finalize|verified closed|auto-?close|approve|sign-?off|dismiss)\b/i.test(cleanGoal);
  const isHighRisk = /\b(critical|emergency|stop-?work|electrical|cable|height|fall|fire|smoke|blast|debris|collapse|trench|crane|gas|fuel)\b/i.test(cleanGoal);

  function recordStep(toolName, input, fn) {
    const t0 = Date.now();
    const output = fn();
    const durationMs = Math.max(0, Date.now() - t0);
    const stepNumber = tool_trace.length + 1;
    tool_trace.push({ step: stepNumber, stepNumber, tool: toolName, durationMs, input, output });
    return output;
  }

  // Step 1: Regulation lookup
  if (tool_trace.length < stepCap) {
    const regResult = recordStep("search_regulations", { regionId: safeRegion }, () =>
      search_regulations(safeRegion, `${cleanGoal} ${cleanContext}`)
    );

    // Step 2 (optional): Site permit status check when permit/high-risk activity is involved
    if (permitType && tool_trace.length < stepCap) {
      const permitResult = recordStep("check_permit_status", { siteId, permitType }, () =>
        check_permit_status(siteId, permitType)
      );
      if (permitResult.requiresAction) {
        permitIssue = `Permit ${permitType} for ${siteId} is ${permitResult.status}`;
        needs_human_approval = true;
      }
    }

    // Step 3: Draft corrective action (if we have enough context)
    if (tool_trace.length < stepCap && cleanGoal.length >= 4) {
      const primaryRef = (regResult.matches[0] && regResult.matches[0].code) || "ADOSH-CoP-53.1";
      const descForDraft = permitIssue ? `${cleanGoal} (${permitIssue})` : cleanGoal;
      const draftResult = recordStep("draft_corrective_action", { standardRef: primaryRef }, () =>
        draft_corrective_action(descForDraft, primaryRef)
      );
      proposed_actions.push(draftResult.action);
    }
  }

  // Step 4: Mandatory human approval gate (always required for permit issues, closure/finalization, high-risk, proposed actions, or step cap)
  if (permitIssue || wantsClosureOrFinalize || isHighRisk || proposed_actions.length > 0 || tool_trace.length >= stepCap) {
    approvalReason = permitIssue
      ? `${permitIssue} — work cannot proceed until HSE Officer issues/renews and signs off the permit.`
      : wantsClosureOrFinalize
        ? "Finalizing or closing a hazard/action requires mandatory manual HSE Officer verification."
        : isHighRisk
          ? "High-risk / critical site hazard requires immediate HSE Officer approval before action execution."
          : tool_trace.length >= stepCap
            ? `Reached maximum autonomous step cap (${stepCap} steps); human HSE Officer review required.`
            : "Proposed corrective action requires mandatory HSE Officer approval before creation.";

    if (tool_trace.length < stepCap) {
      recordStep("request_human_approval", { reason: approvalReason }, () =>
        request_human_approval(approvalReason, proposed_actions[0] || null)
      );
    }
    needs_human_approval = true;
  }

  // Hard step-cap safety invariant
  if (tool_trace.length >= stepCap && !needs_human_approval) {
    needs_human_approval = true;
    approvalReason = `Reached maximum autonomous step cap (${stepCap} steps); human HSE Officer review required.`;
  }

  const totalDurationMs = Math.max(0, Date.now() - runStart);
  const stepsExecuted = tool_trace.length;
  const estimatedManualMinutesSaved = Math.max(1, MANUAL_BASELINE_MINUTES - Math.ceil(totalDurationMs / 60000));
  const provenanceNote = permitType ? ", permitData=Sample Data" : "";
  const metricsTag = `[mode=bounded-react, totalDurationMs=${totalDurationMs}, stepsExecuted=${stepsExecuted}, estimatedManualMinutesSaved=${estimatedManualMinutesSaved}m vs 45m manual baseline${provenanceNote}]`;

  const summary = clarifying_questions.length > 0
    ? `Drafted ${proposed_actions.length} action(s) under ${safeRegion} in ${stepsExecuted} step(s). Clarifying site details are needed, and manual HSE Officer approval is required before finalizing. ${metricsTag}`
    : `Completed ${stepsExecuted} bounded step(s) under ${safeRegion} and proposed ${proposed_actions.length} corrective action draft(s). ${approvalReason} ${metricsTag}`;

  return {
    plan,
    tool_trace,
    proposed_actions,
    needs_human_approval,
    clarifying_questions,
    summary,
  };
}

async function readBody(req, maxBytes = MAX_BODY_BYTES) {
  if (req.body !== undefined && req.body !== null) {
    const str = typeof req.body === "string" ? req.body : JSON.stringify(req.body);
    if (Buffer.byteLength(str, "utf8") > maxBytes) {
      const err = new Error("payload_too_large");
      err.code = "PAYLOAD_TOO_LARGE";
      throw err;
    }
    return str;
  }
  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
    totalBytes += buf.length;
    if (totalBytes > maxBytes) {
      const err = new Error("payload_too_large");
      err.code = "PAYLOAD_TOO_LARGE";
      throw err;
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const MCP_TOOLS = [
  {
    name: "triage_site_hazard",
    description: "Run the bounded multi-step MizanHSE HSE triage agent (max 5 steps) on a construction site hazard goal. Scrubs PII, checks regulations and permits, drafts corrective actions, and always requires human HSE Officer approval (autoClosure: false).",
    inputSchema: {
      type: "object",
      properties: {
        goal: { type: "string", description: "Construction site hazard description or safety goal (EN or AR)." },
        regionId: { type: "string", description: "Optional jurisdiction preset: dubai-dm, uae-adosh, or us-osha." },
        siteId: { type: "string", description: "Optional site identifier for permit lookup (e.g. site-dubai-marina)." },
      },
      required: ["goal"],
    },
  },
  {
    name: "search_regulations",
    description: "Look up regional construction HSE regulations and standards (Dubai Municipality, UAE ADOSH-SF, US OSHA 29 CFR 1926) for a hazard category.",
    inputSchema: {
      type: "object",
      properties: {
        regionId: { type: "string", description: "Jurisdiction preset: dubai-dm, uae-adosh, or us-osha." },
        hazardType: { type: "string", description: "Hazard keyword or description (e.g. electrical cable, working at height, crane lift)." },
      },
      required: ["hazardType"],
    },
  },
  {
    name: "check_permit_status",
    description: "Check site permit status (crane_lift, hot_work, working_at_height) and flag expired, pending, or missing permits for HSE review.",
    inputSchema: {
      type: "object",
      properties: {
        siteId: { type: "string", description: "Site identifier (e.g. site-dubai-marina, site-abu-dhabi-reem)." },
        permitType: { type: "string", description: "Permit type: crane_lift, hot_work, or working_at_height." },
      },
      required: ["permitType"],
    },
  },
  {
    name: "draft_corrective_action",
    description: "Draft a structured corrective action plan with priority and controls without auto-closing or bypassing HSE approval (autoClosure: false).",
    inputSchema: {
      type: "object",
      properties: {
        hazardDesc: { type: "string", description: "Construction site hazard description." },
        standardRef: { type: "string", description: "Applicable regulation code (e.g. DM-Decree-19-2025, ADOSH-CoP-47.0, OSHA-1926.501)." },
      },
      required: ["hazardDesc"],
    },
  },
  {
    name: "request_human_approval",
    description: "Pause autonomous execution and queue a mandatory human HSE Officer approval gate (autoClosure: false).",
    inputSchema: {
      type: "object",
      properties: {
        reason: { type: "string", description: "Why human HSE Officer sign-off is required." },
        proposedAction: { type: "object", description: "Drafted corrective action awaiting HSE Officer approval." },
      },
      required: ["reason"],
    },
  },
];

function executeMcpTool(name, rawArgs) {
  const args = rawArgs && typeof rawArgs === "object" ? rawArgs : {};
  let data;
  if (name === "triage_site_hazard") {
    const goal = String(args.goal || args.description || "").trim();
    if (!goal) throw new Error("Missing required argument: goal");
    const context = args.siteId ? { siteId: String(args.siteId) } : {};
    data = runBoundedAgent({ goal, regionId: args.regionId, context });
  } else if (name === "search_regulations" || name === "lookup_hse_regulation") {
    data = search_regulations(args.regionId, args.hazardType || args.query || "");
  } else if (name === "check_permit_status") {
    data = check_permit_status(args.siteId, args.permitType);
  } else if (name === "draft_corrective_action") {
    const hazardDesc = String(args.hazardDesc || args.description || "").trim();
    if (!hazardDesc) throw new Error("Missing required argument: hazardDesc");
    data = draft_corrective_action(hazardDesc, args.standardRef);
  } else if (name === "request_human_approval") {
    const reason = String(args.reason || "Mandatory HSE Officer approval required.").trim();
    data = request_human_approval(reason, args.proposedAction || null);
  } else {
    return null;
  }
  return {
    ...data,
    autoClosure: false,
    needs_human_approval: true,
    humanApprovalRequired: true,
  };
}

export default async function agentHandler(req, res) {
  const origin = req.headers && typeof req.headers.origin === "string" ? req.headers.origin : "";
  if (ALLOWED_ORIGINS.includes(origin)) res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Mcp-Session-Id, Mcp-Protocol-Version");
  res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id");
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
    raw = await readBody(req, MAX_BODY_BYTES);
  } catch (err) {
    if (err && err.code === "PAYLOAD_TOO_LARGE") {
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

  // MCP Streamable HTTP JSON-RPC 2.0 handler (for Claude custom connectors & MCP clients)
  if (parsed && parsed.jsonrpc === "2.0") {
    const method = String(parsed.method || "");
    const hasId = Object.prototype.hasOwnProperty.call(parsed, "id") && parsed.id !== undefined;

    if (method === "notifications/initialized" || !hasId) {
      res.statusCode = 202;
      res.end();
      return;
    }

    const mcpClientIp = (req.headers && (req.headers["x-forwarded-for"] || req.headers["x-real-ip"])) || "unknown";
    const mcpRawIp = String(mcpClientIp).split(",")[0].trim();
    const mcpTenantId = String((req.headers && (req.headers["x-company-id"] || req.headers["x-tenant-id"])) || "").trim().slice(0, 80);
    const mcpRate = await checkRateLimit({ ip: mcpRawIp, tenantId: mcpTenantId, scope: "agent" });
    if (!mcpRate.allowed) {
      res.statusCode = 429;
      res.setHeader("Retry-After", String(mcpRate.retryAfterSeconds || 60));
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({
        jsonrpc: "2.0",
        id: parsed.id,
        error: {
          code: -32029,
          message: "Rate limit reached; please wait a moment and continue with manual HSE Officer review.",
        },
      }));
      return;
    }

    res.setHeader("Content-Type", "application/json");
    if (method === "initialize") {
      res.statusCode = 200;
      res.end(JSON.stringify({
        jsonrpc: "2.0",
        id: parsed.id,
        result: {
          protocolVersion: "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "MizanHSE", version: "2.0.0" },
        },
      }));
      return;
    }
    if (method === "ping") {
      res.statusCode = 200;
      res.end(JSON.stringify({ jsonrpc: "2.0", id: parsed.id, result: {} }));
      return;
    }
    if (method === "tools/list") {
      res.statusCode = 200;
      res.end(JSON.stringify({
        jsonrpc: "2.0",
        id: parsed.id,
        result: { tools: MCP_TOOLS },
      }));
      return;
    }
    if (method === "tools/call") {
      const toolName = String((parsed.params && parsed.params.name) || "").trim();
      const toolArgs = (parsed.params && parsed.params.arguments) || {};
      try {
        const result = executeMcpTool(toolName, toolArgs);
        if (!result) {
          res.statusCode = 200;
          res.end(JSON.stringify({
            jsonrpc: "2.0",
            id: parsed.id,
            error: { code: -32602, message: `Unknown tool: ${toolName}` },
          }));
          return;
        }
        res.statusCode = 200;
        res.end(JSON.stringify({
          jsonrpc: "2.0",
          id: parsed.id,
          result: {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
          },
        }));
        return;
      } catch (err) {
        res.statusCode = 200;
        res.end(JSON.stringify({
          jsonrpc: "2.0",
          id: parsed.id,
          error: { code: -32602, message: String(err && err.message ? err.message : "Invalid tool arguments") },
        }));
        return;
      }
    }
    res.statusCode = 200;
    res.end(JSON.stringify({
      jsonrpc: "2.0",
      id: parsed.id,
      error: { code: -32601, message: `Method not found: ${method}` },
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

  const clientIp = (req.headers && (req.headers["x-forwarded-for"] || req.headers["x-real-ip"])) || "unknown";
  const rawIp = String(clientIp).split(",")[0].trim();
  const tenantId = String(
    (req.headers && (req.headers["x-company-id"] || req.headers["x-tenant-id"])) ||
    parsed.companyId ||
    parsed.tenantId ||
    ""
  ).trim().slice(0, 80);

  const rateCheck = await checkRateLimit({ ip: rawIp, tenantId, scope: "agent" });
  if (!rateCheck.allowed) {
    res.statusCode = 429;
    res.setHeader("Retry-After", String(rateCheck.retryAfterSeconds || 60));
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      plan: [],
      tool_trace: [],
      proposed_actions: [],
      needs_human_approval: true,
      clarifying_questions: [],
      summary: "Rate limit reached; please wait a moment and continue with manual HSE Officer review.",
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