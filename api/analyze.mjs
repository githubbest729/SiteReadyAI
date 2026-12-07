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
 * - Any future direct Postgres client added here must use Supabase Supavisor transaction
 *   pooling (port 6543, prepared statements disabled: prepare: false, module-scoped max: 1).
 * - Per-instance sliding-window rate limiter below is a baseline guard; pair with Upstash Redis
 *   / Vercel Edge rate limiting for global multi-region enforcement.
 */
import { handler } from "../netlify/functions/analyze.mjs";

const ALLOWED_ORIGINS = ["https://githubbest729.github.io", "https://sitereadyai.vercel.app"];
const MAX_BODY_BYTES = 16384;
const SERVER_TIMEOUT_MS = 9000;
const RATE_LIMIT_WINDOW_MS = 60000;
const RATE_LIMIT_MAX = 60;
const ipBuckets = new Map();

function checkRateLimit(ip) {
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
  if (!isProbe && !checkRateLimit(String(clientIp).split(",")[0].trim())) {
    res.statusCode = 429;
    res.setHeader("Retry-After", "60");
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: false, error: "rate_limited", traceId, fallbackRecommended: true, message: "Rate limit exceeded; Manual Safety Mode active." }));
    return;
  }

  let result;
  try {
    result = await Promise.race([
      handler({ httpMethod: "POST", body }, {}),
      new Promise((_, reject) => setTimeout(() => reject(new Error("Serverless analysis timeout (9s)")), SERVER_TIMEOUT_MS)),
    ]);
  } catch (err) {
    const isTimeout = err && /timeout/i.test(err.message || "");
    res.statusCode = isTimeout ? 504 : 502;
    res.setHeader("Content-Type", "application/json");
    console.log(JSON.stringify({ event: "analyze_fallback", traceId, statusCode: res.statusCode, latencyMs: Date.now() - startMs, fallbackRecommended: true }));
    res.end(JSON.stringify({
      ok: false,
      error: isTimeout ? "timeout" : "upstream_error",
      traceId,
      fallbackRecommended: true,
      message: (err && err.message) ? err.message : "Upstream AI provider unavailable; Manual Safety Mode active.",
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
      }
    } catch (_) {}
  }
  console.log(JSON.stringify({ event: "analyze_done", traceId, statusCode: result.statusCode, latencyMs: Date.now() - startMs, isProbe }));
  res.statusCode = result.statusCode;
  res.setHeader("Content-Type", "application/json");
  res.end(responseBody);
}
