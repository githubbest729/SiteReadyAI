/**
 * SiteReady AI / MizanHSE — Privacy-Safe Append-Only Audit Logger
 *
 * Scrubs emails, phone numbers, Emirates IDs (784-...), passport/badge numbers,
 * raw audio data URLs, Bearer/JWT tokens, and API keys before recording entries.
 * Never logs raw audio bytes, data URLs, JWTs, or secrets.
 */
import crypto from "node:crypto";

const SENSITIVE_FIELD_KEYS = new Set([
  "rawaudio",
  "audiobuffer",
  "audiobase64",
  "clipdataurl",
  "apikey",
  "token",
  "authorization",
  "password",
  "secret",
]);

export function hashIdempotencyKey(key) {
  const s = String(key || "").trim();
  if (!s) return "";
  return crypto.createHash("sha256").update(s).digest("hex").slice(0, 16);
}

export function scrubSensitiveString(text) {
  return String(text ?? "")
    // Raw audio / binary data URLs
    .replace(/data:(?:audio\/[a-z0-9.+-]+|application\/octet-stream)(?:;[a-z0-9=+-]+)*;base64,[A-Za-z0-9+/=_-]+/gi, "[REDACTED_AUDIO_DATA]")
    // Authorization Bearer / JWT tokens
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED_TOKEN]")
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_TOKEN]")
    // Provider API keys
    .replace(/\bx-api-key\s*[:=]\s*[^\s,;'"\}]+/gi, "x-api-key: [REDACTED_SECRET]")
    .replace(/\bsk-[A-Za-z0-9_-]{16,}/g, "[REDACTED_SECRET]")
    .replace(/\bAIza[0-9A-Za-z_-]{20,}/g, "[REDACTED_SECRET]")
    // Emails
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    // UAE Emirates IDs (784-YYYY-NNNNNNN-C)
    .replace(/\b784[- ]?\d{4}[- ]?\d{7}[- ]?\d\b/g, "[REDACTED_EID]")
    // Passport / Emirates ID / EID / Badge / Visa IDs
    .replace(/\b(passport|emirates\s*id|eid|badge|visa)\s*[:#-]?\s*[A-Z0-9-]{5,18}\b/gi, "$1: [REDACTED_ID]")
    // Phone numbers
    .replace(/(?:\+?\d[\d\s\-().]{7,}\d)/g, "[REDACTED_PHONE]");
}

export function sanitizeAuditValue(value, depth = 0) {
  if (depth > 6) return "[REDACTED_DEPTH_LIMIT]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return scrubSensitiveString(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeAuditValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_FIELD_KEYS.has(k.toLowerCase())) {
        out[k] = "[REDACTED_FIELD]";
      } else {
        out[k] = sanitizeAuditValue(v, depth + 1);
      }
    }
    return out;
  }
  return scrubSensitiveString(String(value));
}

function deepFreeze(obj) {
  if (!obj || typeof obj !== "object" || Object.isFrozen(obj)) return obj;
  Object.freeze(obj);
  for (const val of Object.values(obj)) {
    deepFreeze(val);
  }
  return obj;
}

export function createAuditLogger({ maxEntries = 2000 } = {}) {
  const cap = Math.max(1, Math.floor(Number(maxEntries) || 2000));
  const entries = [];

  function record(event = {}) {
    const traceId = `trc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const entry = deepFreeze({
      traceId,
      runId: scrubSensitiveString(event.runId || ""),
      step: Number.isFinite(Number(event.step)) ? Math.floor(Number(event.step)) : 0,
      tool: scrubSensitiveString(event.tool || ""),
      idempotencyKeyHash: hashIdempotencyKey(event.idempotencyKey || ""),
      actorRole: scrubSensitiveString(event.actorRole || "system"),
      siteId: scrubSensitiveString(event.siteId || "default"),
      status: scrubSensitiveString(event.status || "recorded"),
      durationMs: Math.max(0, Math.round(Number(event.durationMs) || 0)),
      blockReasons: Array.isArray(event.blockReasons)
        ? event.blockReasons.map((r) => scrubSensitiveString(r))
        : [],
      details: event.details !== undefined ? sanitizeAuditValue(event.details) : null,
      timestamp: typeof event.timestamp === "string" && event.timestamp ? event.timestamp : new Date().toISOString(),
      autoClosure: false,
      needs_human_approval: true,
    });

    if (entries.length >= cap) {
      entries.shift();
    }
    entries.push(entry);
    return entry;
  }

  function getAuditEntries({ runId, siteId } = {}) {
    return entries.filter((e) => {
      if (runId !== undefined && e.runId !== String(runId)) return false;
      if (siteId !== undefined && e.siteId !== String(siteId)) return false;
      return true;
    });
  }

  function size() {
    return entries.length;
  }

  return { record, getAuditEntries, size };
}
