/**
 * Lightweight client error telemetry endpoint: POST /api/log-error
 * Accepts scrubbed client error metadata (zero PII), validates payload size (<= 4 KB),
 * logs structured JSON, and returns 200.
 */
const ALLOWED_ORIGINS = ["https://githubbest729.github.io", "https://sitereadyai.vercel.app"];
const MAX_ERROR_BYTES = 4096;
const rateBuckets = new Map();
const DEFAULT_RATE_LIMIT_MAX = 60;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;

function checkRateLimit(req, deps = {}) {
  const max = Number.isFinite(deps.rateLimitMax) ? deps.rateLimitMax : DEFAULT_RATE_LIMIT_MAX;
  const windowMs = Number.isFinite(deps.rateLimitWindowMs) ? deps.rateLimitWindowMs : DEFAULT_RATE_LIMIT_WINDOW_MS;
  const now = Number.isFinite(deps.nowMs) ? deps.nowMs : Date.now();
  const h = req.headers || {};
  const rawIp =
    h["x-vercel-forwarded-for"] ||
    h["X-Vercel-Forwarded-For"] ||
    h["x-forwarded-for"] ||
    h["X-Forwarded-For"] ||
    h["x-real-ip"] ||
    h["X-Real-Ip"];
  const ip = typeof rawIp === "string" && rawIp.trim() ? rawIp.split(",")[0].trim() : String((req.socket && req.socket.remoteAddress) || "local");
  const entry = rateBuckets.get(ip);
  if (!entry || now - entry.windowStart >= windowMs) {
    rateBuckets.set(ip, { windowStart: now, count: 1 });
    return 1 <= max;
  }
  entry.count += 1;
  return entry.count <= max;
}

export function resetLogErrorRateLimitForTest() {
  rateBuckets.clear();
}

async function readBody(req) {
  if (req.body !== undefined && req.body !== null) {
    return typeof req.body === "string" ? req.body : JSON.stringify(req.body);
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  return Buffer.concat(chunks).toString("utf8");
}

function scrubPii(text) {
  return String(text || "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .replace(/\b784[- ]?\d{4}[- ]?\d{7}[- ]?\d\b/g, "[REDACTED_EID]")
    .replace(/(?:\+?\d[\d\s\-().]{7,}\d)/g, "[REDACTED_PHONE]");
}

export default async function logErrorHandler(req, res, deps = {}) {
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
    res.end(JSON.stringify({ ok: false, error: "method_not_allowed" }));
    return;
  }
  if (!checkRateLimit(req, deps)) {
    res.statusCode = 429;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: false, error: "rate_limited" }));
    return;
  }

  let raw = "";
  try {
    raw = await readBody(req);
  } catch (_) {
    res.statusCode = 400;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: false, error: "invalid_json" }));
    return;
  }
  if (Buffer.byteLength(raw, "utf8") > MAX_ERROR_BYTES) {
    res.statusCode = 413;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: false, error: "payload_too_large" }));
    return;
  }

  let parsed = {};
  try {
    parsed = JSON.parse(raw || "{}");
  } catch (_) {
    res.statusCode = 400;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: false, error: "invalid_json" }));
    return;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    res.statusCode = 400;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: false, error: "invalid_json" }));
    return;
  }

  const entry = {
    event: "client_error",
    message: scrubPii(String(parsed.message || "Unknown client error").slice(0, 300)),
    version: String(parsed.version || "unknown").slice(0, 32),
    source: String(parsed.source || "window").slice(0, 64),
    ts: String(parsed.ts || new Date().toISOString()).slice(0, 40),
  };
  console.log(JSON.stringify(entry));
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify({ ok: true, recorded: true }));
}
