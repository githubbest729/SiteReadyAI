/**
 * Shared utilities for modular AI hazard-analysis adapters.
 * Guarantees PII redaction, strict timeouts, JSON extraction, canonical categories,
 * and immutable HITL safety flags (autoClosure: false, needs_human_approval: true).
 */

export const CANONICAL_CATEGORIES = [
  "Electrical Hazard",
  "Fire & Emergency Access Hazard",
  "Working at Height / Fall Hazard",
  "Falling Object / Struck-by",
  "Chemical Exposure",
  "PPE Compliance Issue",
  "Housekeeping & Access Hazard",
  "General Site Safety Hazard",
  "Not a Safety Hazard",
];

export const CANONICAL_SEVERITIES = ["Low", "Medium", "High", "Critical"];

export function redactPii(text) {
  return String(text || "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .replace(/\b784[- ]?\d{4}[- ]?\d{7}[- ]?\d\b/g, "[REDACTED_EID]")
    .replace(/\b(passport|emirates\s*id|eid|badge|visa)\s*[:#-]?\s*[A-Z0-9-]{5,18}\b/gi, "$1: [REDACTED_ID]")
    .replace(/(?:\+?\d[\d\s\-().]{7,}\d)/g, "[REDACTED_PHONE]");
}

export async function fetchWithTimeout(url, options = {}, timeoutMs = 6500, fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`Adapter timeout (${timeoutMs}ms)`)), timeoutMs);
  try {
    return await fetchImpl(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function extractJsonObject(rawText) {
  const cleaned = String(rawText || "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");
  try {
    return JSON.parse(cleaned);
  } catch (err) {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw err;
  }
}

export function normalizeAnalysisResult(raw, meta = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const category = CANONICAL_CATEGORIES.includes(src.hazardCategory)
    ? src.hazardCategory
    : (src.outOfScope ? "Not a Safety Hazard" : "General Site Safety Hazard");
  const severity = CANONICAL_SEVERITIES.includes(src.severity) ? src.severity : "Medium";
  const confRaw = Number(src.confidence);
  const confidence = Number.isFinite(confRaw) ? Math.max(0, Math.min(100, Math.round(confRaw))) : 55;
  const actions = Array.isArray(src.recommendedActions)
    ? src.recommendedActions.map((a) => String(a || "").trim()).filter(Boolean).slice(0, 6)
    : [];

  return {
    provider: String(meta.provider || "unknown"),
    model: String(meta.model || ""),
    mode: String(meta.mode || "live"),
    hazardCategory: category,
    severity,
    confidence,
    recommendedActions: actions.length
      ? actions
      : ["Isolate the hazard zone and request manual HSE Officer inspection before resuming work."],
    requiresEscalation: src.requiresEscalation !== false,
    escalationReason: String(src.escalationReason || "Mandatory human-in-the-loop HSE Officer review required."),
    outOfScope: Boolean(src.outOfScope),
    regulationRefs: Array.isArray(src.regulationRefs) ? src.regulationRefs.map(String) : [],
    glossaryHints: meta.glossaryHints || null,
    humanApprovalRequired: true,
    needs_human_approval: true,
    autoClosure: false,
  };
}
