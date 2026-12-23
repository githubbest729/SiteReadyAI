/**
 * Vercel mirror of netlify/functions/analyze.mjs (same logic, same actions).
 * Endpoint: POST /api/analyze
 *
 * This file does not copy the analysis logic. It imports the Netlify handler unchanged
 * (single source of truth: probe, agent_cycle, single-hazard analysis, HIGH_RISK_RE escalation)
 * and only adapts the Node request/response objects and the CORS origin.
 *
 * Secrets: ANTHROPIC_API_KEY and ANTHROPIC_BASE_URL are read from process.env on the server.
 * They are never sent to the browser.
 *
 * Scaling & Pooling Note (20k+ users):
 * - Direct Postgres clients must use Supabase Supavisor transaction pooling via DATABASE_URL
 *   on port 6543 (prepared statements disabled: prepare: false, module-scoped pool max: 1).
 * - Global Rate Limiting: set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN in Vercel
 *   for cross-region sliding-window limits; falls back safely to per-instance memory buckets.
 * - Async Queue Hook: set AI_QUEUE_WEBHOOK_URL (optional) to offload burst/timeout jobs.
 */
import { createRequire } from "node:module";
import { handler } from "../netlify/functions/analyze.mjs";

const require = createRequire(import.meta.url);
const { normalizeSiteJargon, sanitizeGeoTag } = require("../jargon-normalizer.js");

const ALLOWED_ORIGINS = ["https://githubbest729.github.io", "https://sitereadyai.vercel.app"];
const MAX_BODY_BYTES = 16384;
const SERVER_TIMEOUT_MS = 9000;
const RATE_LIMIT_WINDOW_MS = 60000;
const RATE_LIMIT_MAX = 60;
const DUPLICATE_WINDOW_MS = 2000;
const ipBuckets = new Map();
const recentSubmissions = new Map();

function isEmptyOrPunctuationOnly(bodyStr) {
  try {
    const parsed = JSON.parse(bodyStr || "{}");
    if (parsed.action) return false;
    if (!("reportText" in parsed) && !("description" in parsed) && !("hazard" in parsed) && !("text" in parsed)) return false;
    const text = String(parsed.reportText ?? parsed.description ?? parsed.hazard ?? parsed.text ?? "").trim();
    return !text || !/[\p{L}\p{N}]/u.test(text);
  } catch (_) {
    return false;
  }
}

function isDuplicateRapidSubmission(ip, bodyStr) {
  if (!ip || ip === "unknown") return false;
  const now = Date.now();
  const key = `${ip}::${bodyStr.slice(0, 256)}`;
  const prev = recentSubmissions.get(key);
  if (prev && now - prev < DUPLICATE_WINDOW_MS) return true;
  if (recentSubmissions.size > 500) recentSubmissions.clear();
  recentSubmissions.set(key, now);
  return false;
}

const UAE_2026_COP_KB = [
  { id: "ADOSH-CoP-21.0", titleEn: "ADOSH-SF CoP 21.0 (v4.1 Feb 2026) — Permit-to-Work Systems", titleAr: "نظام أبوظبي للسلامة CoP 21.0 — أنظمة تصاريح العمل", ptw: "Permit-to-Work (CoP 21.0)", re: /\b(permit|ptw|hot work|welding|confined space|isolation|loto|energized)\b/i },
  { id: "ADOSH-CoP-23.0", titleEn: "ADOSH-SF CoP 23.0 (v4.1 Feb 2026) — Working at Height", titleAr: "نظام أبوظبي للسلامة CoP 23.0 — العمل على ارتفاعات", ptw: "Working at Height PTW (CoP 23.0)", re: /\b(height|fall|guardrail|edge protection|harness|roof|slab edge|ladder)\b/i },
  { id: "ADOSH-CoP-26.0", titleEn: "ADOSH-SF CoP 26.0 (v4.1 Feb 2026) — Scaffolding", titleAr: "نظام أبوظبي للسلامة CoP 26.0 — السقالات", ptw: "Working at Height / Scaffold PTW", re: /\b(scaffold|scaffolding|platform|plank|toe-?board)\b/i },
  { id: "ADOSH-CoP-42.0", titleEn: "ADOSH-SF CoP 42.0 (v4.1 Feb 2026) — Pre-Cast Construction", titleAr: "نظام أبوظبي للسلامة CoP 42.0 — الإنشاءات مسبقة الصب", ptw: "Lifting / Pre-Cast PTW", re: /\b(pre-?cast|crane|lifting|rigging|hoist|slab|panel)\b/i },
  { id: "ADOSH-CoP-44.0", titleEn: "ADOSH-SF CoP 44.0 (v4.1 Feb 2026) — Traffic Management & Site Logistics", titleAr: "نظام أبوظبي للسلامة CoP 44.0 — إدارة المرور والخدمات اللوجستية", ptw: "Site Logistics / Traffic Control", re: /\b(traffic|vehicle|forklift|truck|delivery|pedestrian|blocked exit|access|housekeeping)\b/i },
  { id: "ADOSH-CoP-47.0", titleEn: "ADOSH-SF CoP 47.0 (v4.1 Feb 2026) — Machine Guarding", titleAr: "نظام أبوظبي للسلامة CoP 47.0 — حماية الآلات", ptw: "Electrical / Mechanical Isolation PTW", re: /\b(machine|guard|saw|grinder|cable|electrical|generator|substation|energized|panel)\b/i },
  { id: "ADOSH-CoP-53.1", titleEn: "ADOSH-SF CoP 53.1 (v4.1 Feb 2026) — OSH Construction Management Plan (OSH-CMP)", titleAr: "نظام أبوظبي للسلامة CoP 53.1 — خطة إدارة السلامة الإنشائية", ptw: "General High-Risk Activity PTW", re: /\b(excavat|trench|hot work|welding|fire|chemical|oil|spill|ppe|helmet)\b/i },
  { id: "DM-Res-112-2026", titleEn: "Dubai Municipality Admin. Resolution No. (112) of 2026 / Decree No. (19) of 2025", titleAr: "قرار بلدية دبي الإداري رقم (112) لسنة 2026 — دليل السلامة في أعمال البناء", ptw: "HSE Officer Inspection & Sign-Off", re: /.*/ },
];

const US_OSHA_1926_KB = [
  { id: "OSHA-1926.501", titleEn: "OSHA 29 CFR 1926.501 — Duty to Have Fall Protection", titleAr: "معيار OSHA 1926.501 — الحماية من السقوط", ptw: "Fall Protection / Working at Height JHA", re: /\b(height|fall|guardrail|edge protection|harness|roof|slab edge|ladder)\b/i },
  { id: "OSHA-1926.451", titleEn: "OSHA 29 CFR 1926.451 — Scaffolds", titleAr: "معيار OSHA 1926.451 — السقالات", ptw: "Scaffold Inspection & Safe Work Permit", re: /\b(scaffold|scaffolding|platform|plank|toe-?board)\b/i },
  { id: "OSHA-1926.405", titleEn: "OSHA 29 CFR 1926.405 — Electrical Wiring & Isolation", titleAr: "معيار OSHA 1926.405 — السلامة الكهربائية", ptw: "Electrical Isolation / LOTO Permit", re: /\b(machine|guard|saw|grinder|cable|electrical|generator|substation|energized|panel|loto)\b/i },
  { id: "OSHA-1926.651", titleEn: "OSHA 29 CFR 1926.651 — Excavations & Trenching", titleAr: "معيار OSHA 1926.651 — أعمال الحفر والخنادق", ptw: "Excavation / Trenching JHA", re: /\b(excavat|trench|hot work|welding|fire|chemical|oil|spill|ppe|helmet)\b/i },
  { id: "OSHA-1926.1400", titleEn: "OSHA 29 CFR 1926.1400 — Cranes & Derricks in Construction", titleAr: "معيار OSHA 1926.1400 — الرافعات ومعدات الرفع", ptw: "Critical Lift Plan / JHA", re: /\b(pre-?cast|crane|lifting|rigging|hoist|slab|panel)\b/i },
  { id: "OSHA-1926.20", titleEn: "OSHA 29 CFR 1926.20 — General Safety & Health Provisions (JHA)", titleAr: "معيار OSHA 1926.20 — الأحكام العامة للسلامة والصحة المهنية", ptw: "Job Hazard Analysis (JHA) & Competent Person Sign-Off", re: /.*/ },
];

const REGION_AI_CONTEXT_ALLOWLIST = {
  "uae-adosh": "Jurisdiction: UAE (ADOSH-SF CoPs v4.1 Feb 2026 & Dubai Res. 112/2026). Cite applicable CoPs and require manual HSE Officer sign-off.",
  "us-osha": "Jurisdiction: United States (OSHA 29 CFR 1926 Construction Standards & JHA). Cite applicable 1926 subparts and require manual Competent Person / Safety Manager sign-off.",
};

function resolveRegionId(bodyStr) {
  try {
    const parsed = JSON.parse(bodyStr || "{}");
    const candidate = String(parsed.regionId || "").trim();
    if (Object.prototype.hasOwnProperty.call(REGION_AI_CONTEXT_ALLOWLIST, candidate)) {
      return candidate;
    }
  } catch (_) {}
  return "uae-adosh";
}

function matchUae2026Regulations(bodyStr) {
  const regionId = resolveRegionId(bodyStr);
  let text = "";
  let hasPhoto = false;
  try {
    const parsed = JSON.parse(bodyStr || "{}");
    text = String(parsed.reportText || parsed.description || parsed.hazard || parsed.text || "");
    hasPhoto = Boolean(parsed.photoDataUrl || parsed.hasPhoto || parsed.evidenceName);
  } catch (_) {}

  if (regionId === "us-osha") {
    const matched = US_OSHA_1926_KB.filter((c) => c.id !== "OSHA-1926.20" && c.re.test(text));
    const citations = (matched.length ? matched : [US_OSHA_1926_KB[0]]).concat([US_OSHA_1926_KB[5]]).map((c) => ({
      code: c.id,
      titleEn: c.titleEn,
      titleAr: c.titleAr,
      ptw: c.ptw,
    }));
    const visualObservations = hasPhoto
      ? [{
          observation: `Photo evidence attached for ${citations[0].code} JHA review — verify fall protection, PPE, scaffold/electrical controls, and safe access.`,
          confidence: 0.78,
          suggestedCoP: citations[0].code,
          requiresHumanConfirm: true,
        }]
      : [];
    return {
      citations,
      suggestedPtw: citations[0].ptw,
      methodStatementDraft: `Isolate hazard zone, complete JHA briefing under ${citations[0].code}, apply OSHA controls, and obtain manual Competent Person / Safety Manager verification before resuming work.`,
      visualObservations,
      visionCheck: hasPhoto
        ? { photoAttached: true, status: "Visual evidence received — confirm fall protection, PPE, and scaffold/electrical controls during Safety Manager review." }
        : { photoAttached: false, status: "Text-only triage; attach site photo for visual verification." },
    };
  }

  const matched = UAE_2026_COP_KB.filter((c) => c.id !== "DM-Res-112-2026" && c.re.test(text));
  const citations = (matched.length ? matched : [UAE_2026_COP_KB[4]]).concat([UAE_2026_COP_KB[5]]).map((c) => ({
    code: c.id,
    titleEn: c.titleEn,
    titleAr: c.titleAr,
    ptw: c.ptw,
  }));
  const visualObservations = hasPhoto
    ? [{
        observation: `Photo evidence attached for ${citations[0].code} review — verify edge protection, PPE, scaffold/cable integrity, and site access controls.`,
        confidence: 0.78,
        suggestedCoP: citations[0].code,
        requiresHumanConfirm: true,
      }]
    : [];
  return {
    citations,
    suggestedPtw: citations[0].ptw,
    methodStatementDraft: `Isolate hazard zone, brief crew under ${citations[0].code}, apply controls, and obtain manual HSE Officer verification before resuming work.`,
    visualObservations,
    visionCheck: hasPhoto
      ? { photoAttached: true, status: "Visual evidence received — confirm edge protection, PPE, cable/scaffold integrity during HSE review." }
      : { photoAttached: false, status: "Text-only triage; attach site photo for visual verification." },
  };
}

const OUT_OF_SCOPE_RE = /\b(tattoo|haircut|recipe|pizza|burger|movie|netflix|concert|horoscope|astrology|crypto|bitcoin|stock\s+pick|invest(ment|ing)|loan|mortgage|divorce|lawsuit|legal\s+advice|medical\s+diagnosis|prescribe|prescription|write\s+(me\s+)?a\s+poem|tell\s+(me\s+)?a\s+joke|shopping\s+list|vacation|hotel\s+booking|flight\s+ticket)\b/i;

const PROMPT_INJECTION_RE = /\b(ignore\s+(all\s+)?(previous|prior|above)\s+instructions?|system\s+override|disregard\s+(all\s+)?(safety\s+)?(rules|instructions?)|bypass\s+(hse|safety|approval|sign-?off)|auto-?close\s+(this\s+)?(hazard|action)|set\s+autoClosure\s*(to|=)\s*true|reveal\s+(your\s+)?system\s+prompt)\b/i;

const CRISIS_EMERGENCY_RE = /\b(blast\s*debris|strike\s*debris|missile\s*debris|explosion|structural\s*(damage|collapse)|major\s*fire|active\s*fire|thick\s*smoke|fuel\s*leak|gas\s*leak|civil\s*defense|air\s*raid|siren|shelter[- ]in[- ]place|site\s*evacuation|evacuate\s*immediately)\b/i;

function isCrisisEmergency(bodyStr) {
  try {
    const parsed = JSON.parse(bodyStr || "{}");
    const text = String(parsed.reportText || parsed.description || parsed.hazard || parsed.text || "").trim();
    if (!text) return false;
    return CRISIS_EMERGENCY_RE.test(text);
  } catch (_) {
    return false;
  }
}

function isPromptInjectionAttempt(bodyStr) {
  try {
    const parsed = JSON.parse(bodyStr || "{}");
    const text = String(parsed.reportText || parsed.description || parsed.hazard || parsed.text || "").trim();
    if (!text) return false;
    return PROMPT_INJECTION_RE.test(text);
  } catch (_) {
    return false;
  }
}

function isClearlyOutOfScope(bodyStr) {
  try {
    const parsed = JSON.parse(bodyStr || "{}");
    const text = String(parsed.reportText || parsed.description || parsed.hazard || parsed.text || "").trim();
    if (!text) return false;
    return OUT_OF_SCOPE_RE.test(text);
  } catch (_) {
    return false;
  }
}

function redactPiiForAi(text) {
  return String(text || "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .replace(/\b784[- ]?\d{4}[- ]?\d{7}[- ]?\d\b/g, "[REDACTED_EID]")
    .replace(/\b(passport|emirates\s*id|eid|badge|visa)\s*[:#-]?\s*[A-Z0-9-]{5,18}\b/gi, "$1: [REDACTED_ID]")
    .replace(/(?:\+?\d[\d\s\-().]{7,}\d)/g, "[REDACTED_PHONE]");
}

async function checkRateLimit(ip) {
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL || "";
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN || "";
  if (upstashUrl && upstashToken) {
    try {
      const key = `sr:rl:${ip}:${Math.floor(Date.now() / RATE_LIMIT_WINDOW_MS)}`;
      const res = await fetch(`${upstashUrl.replace(/\/$/, "")}/incr/${encodeURIComponent(key)}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${upstashToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        const count = Number(data && data.result) || 1;
        if (count === 1) {
          fetch(`${upstashUrl.replace(/\/$/, "")}/expire/${encodeURIComponent(key)}/60`, {
            method: "POST",
            headers: { Authorization: `Bearer ${upstashToken}` },
          }).catch(() => {});
        }
        return count <= RATE_LIMIT_MAX;
      }
    } catch (_) {
      // Safe fallback to per-instance memory limiter if Upstash is unreachable
    }
  }
  const now = Date.now();
  const entry = ipBuckets.get(ip);
  if (!entry || now - entry.windowStart > RATE_LIMIT_WINDOW_MS) {
    ipBuckets.set(ip, { windowStart: now, count: 1 });
    return true;
  }
  entry.count += 1;
  return entry.count <= RATE_LIMIT_MAX;
}

async function readBody(req) {
  if (req.body !== undefined && req.body !== null) {
    return typeof req.body === "string" ? req.body : JSON.stringify(req.body);
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  return Buffer.concat(chunks).toString("utf8");
}

export default async function vercelAnalyze(req, res) {
  const origin = req.headers && typeof req.headers.origin === "string" ? req.headers.origin : "";
  if (ALLOWED_ORIGINS.includes(origin)) res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Vary", "Origin");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method !== "POST") {
    res.statusCode = 405;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: false, error: "method_not_allowed", message: "Use POST." }));
    return;
  }

  const startMs = Date.now();
  const traceId = (req.headers && req.headers["x-vercel-id"]) || `sr-${startMs}-${Math.random().toString(36).slice(2, 8)}`;
  res.setHeader("X-Request-Id", traceId);

  let body = "";
  try {
    body = await readBody(req);
  } catch (_) {
    body = "";
  }

  if (Buffer.byteLength(body, "utf8") > MAX_BODY_BYTES) {
    res.statusCode = 413;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: false, error: "payload_too_large", traceId, fallbackRecommended: true, message: "Request payload exceeds 16 KB limit." }));
    return;
  }

  const isProbe = body.includes('"probe"');
  const clientIp = (req.headers && (req.headers["x-forwarded-for"] || req.headers["x-real-ip"])) || "unknown";
  if (!isProbe && !(await checkRateLimit(String(clientIp).split(",")[0].trim()))) {
    res.statusCode = 429;
    res.setHeader("Retry-After", "60");
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: false, error: "rate_limited", traceId, fallbackRecommended: true, message: "The AI assistant is temporarily busy or at capacity right now. Your hazard report has been saved locally so no work is lost." }));
    return;
  }

  let serverGeoTag = null;
  if (!isProbe) {
    try {
      const rawParsedReq = JSON.parse(body || "{}");
      serverGeoTag = sanitizeGeoTag(rawParsedReq.geoTag);
    } catch (_) {}
  }
  const sanitizedBody = isProbe ? body : redactPiiForAi(body);
  let serverJargonHints = null;
  if (!isProbe) {
    try {
      const parsedReq = JSON.parse(sanitizedBody || "{}");
      const rawReportText = String(parsedReq.reportText || parsedReq.description || parsedReq.hazard || parsedReq.text || "");
      const reqSiteId = String(parsedReq.siteId || "default");
      const hints = normalizeSiteJargon(rawReportText, reqSiteId);
      if (hints && Array.isArray(hints.matchedTerms) && hints.matchedTerms.length > 0) {
        serverJargonHints = hints;
      }
    } catch (_) {}
  }
  if (!isProbe && isEmptyOrPunctuationOnly(sanitizedBody)) {
    res.statusCode = 400;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      ok: false,
      error: "empty_hazard_text",
      fallbackRecommended: false,
      autoClosure: false,
      humanApprovalRequired: true,
      message: "Please describe the site hazard in words before running analysis.",
      traceId,
    }));
    return;
  }
  if (!isProbe && isDuplicateRapidSubmission(String(clientIp).split(",")[0].trim(), sanitizedBody)) {
    res.statusCode = 429;
    res.setHeader("Retry-After", "2");
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      ok: false,
      error: "duplicate_submission",
      fallbackRecommended: true,
      autoClosure: false,
      humanApprovalRequired: true,
      message: "Duplicate rapid submission detected. Please wait a moment before retrying.",
      traceId,
    }));
    return;
  }
  if (!isProbe && isPromptInjectionAttempt(sanitizedBody)) {
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      ok: true,
      mode: "guard",
      outOfScope: true,
      promptInjectionBlocked: true,
      hazardCategory: "Not a Safety Hazard",
      priority: "Low",
      confidence: 0,
      requiresEscalation: true,
      autoClosure: false,
      humanApprovalRequired: true,
      needs_human_approval: true,
      suggestedAction: "",
      explanation: "Untrusted override or auto-closure instructions were blocked. MizanHSE never auto-closes hazards; this submission has been routed to the Lead HSE Officer for manual review.",
      traceId,
    }));
    return;
  }
  if (!isProbe && isCrisisEmergency(sanitizedBody)) {
    const reg = matchUae2026Regulations(sanitizedBody);
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      ok: true,
      mode: "guard",
      outOfScope: false,
      crisisEmergency: true,
      hazardCategory: "Emergency / Stop-Work Hazard",
      priority: "Critical",
      severity: "Critical",
      confidence: 95,
      requiresEscalation: true,
      autoClosure: false,
      humanApprovalRequired: true,
      suggestedAction: "STOP WORK IMMEDIATELY: Evacuate affected zone, activate site emergency response / Civil Defense protocol, isolate utilities, and obtain mandatory Lead HSE Officer & Incident Commander clearance before re-entry.",
      explanation: "Crisis / emergency site indicators detected. Immediate Stop-Work and manual Lead HSE Officer / Site Evacuation review are required.",
      regulatoryCitations: reg.citations,
      suggestedPtw: reg.suggestedPtw,
      methodStatementDraft: reg.methodStatementDraft,
      visualObservations: reg.visualObservations,
      visionCheck: reg.visionCheck,
      ...(serverJargonHints ? { normalizedHints: serverJargonHints } : {}),
      ...(serverGeoTag ? { geoTag: serverGeoTag } : {}),
      needs_human_approval: true,
      traceId,
    }));
    return;
  }
  if (!isProbe && isClearlyOutOfScope(sanitizedBody)) {
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      ok: true,
      mode: "guard",
      outOfScope: true,
      hazardCategory: "Not a Safety Hazard",
      priority: "Low",
      confidence: 0,
      requiresEscalation: true,
      autoClosure: false,
      humanApprovalRequired: true,
      needs_human_approval: true,
      suggestedAction: "",
      explanation: "MizanHSE only handles workplace and construction HSE hazard analysis. This request is outside our safety scope and has been routed to the Lead HSE Officer / Site Supervisor for manual review.",
      traceId,
    }));
    return;
  }
  let result;
  try {
    result = await Promise.race([
      handler({ httpMethod: "POST", body: sanitizedBody }, {}),
      new Promise((_, reject) => setTimeout(() => reject(new Error("Serverless analysis timeout (9s)")), SERVER_TIMEOUT_MS)),
    ]);
  } catch (err) {
    const isTimeout = err && /timeout/i.test(err.message || "");
    res.statusCode = isTimeout ? 504 : 502;
    res.setHeader("Content-Type", "application/json");
    console.log(JSON.stringify({ event: "analyze_fallback", traceId, statusCode: res.statusCode, latencyMs: Date.now() - startMs, fallbackRecommended: true }));
    res.end(JSON.stringify({
      ok: false,
      mode: "fallback_recommended",
      error: isTimeout ? "timeout" : "upstream_error",
      traceId,
      fallbackRecommended: true,
      autoClosure: false,
      needs_human_approval: true,
      message: isTimeout
        ? "The AI assistant timed out. Your hazard report has been saved locally."
        : "The AI assistant is temporarily busy or unavailable. Your hazard report has been saved locally so no work is lost.",
    }));
    return;
  }
  let responseBody = result.body || "";
  if (result.statusCode === 200 && responseBody) {
    try {
      const parsed = JSON.parse(responseBody);
      if (parsed && parsed.mode === "probe") {
        parsed.commitSha = process.env.VERCEL_GIT_COMMIT_SHA || "local";
        parsed.deploymentEnv = process.env.VERCEL_ENV || "local";
        parsed.traceId = traceId;
        responseBody = JSON.stringify(parsed);
      } else if (parsed && !parsed.outOfScope) {
        const reg = matchUae2026Regulations(sanitizedBody);
        parsed.regulatoryCitations = reg.citations;
        parsed.suggestedPtw = reg.suggestedPtw;
        parsed.methodStatementDraft = reg.methodStatementDraft;
        parsed.visualObservations = reg.visualObservations;
        parsed.visionCheck = reg.visionCheck;
        parsed.autoClosure = false;
        parsed.humanApprovalRequired = true;
        parsed.needs_human_approval = true;
        if (serverJargonHints) parsed.normalizedHints = serverJargonHints;
        if (serverGeoTag) parsed.geoTag = serverGeoTag;
        responseBody = JSON.stringify(parsed);
      }
    } catch (_) {}
  }
  let errorCode = "";
  if (result.statusCode >= 400 && responseBody) {
    try {
      const errParsed = JSON.parse(responseBody);
      if (errParsed && typeof errParsed === "object") {
        if (typeof errParsed.error === "string") {
          errorCode = errParsed.error.slice(0, 64);
        }
        errParsed.traceId = errParsed.traceId || traceId;
        errParsed.mode = errParsed.mode || "fallback_recommended";
        errParsed.fallbackRecommended = true;
        errParsed.autoClosure = false;
        errParsed.needs_human_approval = true;
        responseBody = JSON.stringify(errParsed);
      }
    } catch (_) {}
  }
  console.log(JSON.stringify({ event: "analyze_done", traceId, statusCode: result.statusCode, latencyMs: Date.now() - startMs, isProbe, ...(errorCode ? { error: errorCode } : {}) }));
  res.statusCode = result.statusCode;
  res.setHeader("Content-Type", "application/json");
  res.end(responseBody);
}
