/**
 * Lightweight client error telemetry endpoint: POST /api/log-error
 * Accepts scrubbed client error metadata (zero PII), validates payload size (<= 4 KB),
 * logs structured JSON, and returns 200.
 */
import { checkRateLimit } from "./rate-limit.mjs";

const ALLOWED_ORIGINS = ["https://githubbest729.github.io", "https://mizanhse.com", "https://www.mizanhse.com", "https://sitereadyai.vercel.app"];
const MAX_ERROR_BYTES = 4096;

async function readBody(req, maxBytes = MAX_ERROR_BYTES) {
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

function scrubPii(text) {
  return String(text || "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .replace(/\b784[- ]?\d{4}[- ]?\d{7}[- ]?\d\b/g, "[REDACTED_EID]")
    .replace(/\b(passport|emirates\s*id|eid|badge|employee\s*id|visa)\s*(?:no\.?|num(?:ber)?|id)?\s*[:#-]?\s*[A-Z0-9-]{5,18}\b/gi, "$1: [REDACTED_ID]")
    .replace(/(?:\+?\d[\d\s\-().]{7,}\d)/g, "[REDACTED_PHONE]");
}

export default async function logErrorHandler(req, res) {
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
    res.end(JSON.stringify({ ok: false, error: "method_not_allowed" }));
    return;
  }

  const clientIp = (req.headers && (req.headers["x-forwarded-for"] || req.headers["x-real-ip"])) || "unknown";
  const rawIp = String(clientIp).split(",")[0].trim();
  const rateCheck = await checkRateLimit({ ip: rawIp, scope: "log_error" });
  if (!rateCheck.allowed) {
    res.statusCode = 429;
    res.setHeader("Retry-After", String(rateCheck.retryAfterSeconds || 60));
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: false, error: "rate_limited" }));
    return;
  }

  let raw = "";
  try {
    raw = await readBody(req, MAX_ERROR_BYTES);
  } catch (err) {
    if (err && err.code === "PAYLOAD_TOO_LARGE") {
      res.statusCode = 413;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: false, error: "payload_too_large" }));
      return;
    }
    raw = "";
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
