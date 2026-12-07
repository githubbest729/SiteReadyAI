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
 */
import { handler } from "../netlify/functions/analyze.mjs";

const ALLOWED_ORIGINS = ["https://githubbest729.github.io", "https://sitereadyai.vercel.app"];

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

  let body = "";
  try {
    body = await readBody(req);
  } catch (_) {
    body = "";
  }

  let result;
  try {
    result = await handler({ httpMethod: "POST", body }, {});
  } catch (err) {
    res.statusCode = 502;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      ok: false,
      error: "upstream_error",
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
        responseBody = JSON.stringify(parsed);
      }
    } catch (_) {}
  }
  res.statusCode = result.statusCode;
  res.setHeader("Content-Type", "application/json");
  res.end(responseBody);
}
