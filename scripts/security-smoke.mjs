#!/usr/bin/env node
/**
 * Opt-in Read-Only DAST / Security Smoke Script.
 *
 * Skipped cleanly (exit 0) in offline CI unless `SITEREADY_SECURITY_SMOKE_URL` is set.
 * When set (e.g., https://sitereadyai.vercel.app), runs non-destructive checks:
 *   1. Root page security headers (CSP, HSTS, X-Content-Type-Options, Referrer-Policy).
 *   2. CORS rejection for an untrusted origin on OPTIONS /api/analyze.
 *   3. HTTP 405 on GET /api/analyze (no stack-trace leakage).
 *   4. HTTP 401 on unauthenticated POST /api/transcribe (no stack-trace leakage).
 *   5. HTTP 400 on malformed JSON POST /api/log-error (no stack-trace leakage).
 */
import assert from "node:assert/strict";

const baseUrl = String(process.env.SITEREADY_SECURITY_SMOKE_URL || "").trim().replace(/\/+$/, "");
if (!baseUrl) {
  console.log(
    "SKIP: SITEREADY_SECURITY_SMOKE_URL not set. Offline CI verifies local security contracts only (not live edge headers/DAST)."
  );
  process.exit(0);
}

const STACK_RE = /\bat\s+[A-Za-z0-9_$.]+\s*\(|node:internal|Error:\s+[\s\S]*\n\s+at\s/i;

function assertNoStackTrace(label, text) {
  assert.doesNotMatch(String(text || ""), STACK_RE, `${label} leaked stack trace details`);
}

async function fetchWithTimeout(url, opts = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    return await fetch(url, { ...opts, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  // 1. Root page security headers
  const root = await fetchWithTimeout(`${baseUrl}/`, { method: "GET" });
  assert.ok(root.status >= 200 && root.status < 400, `Expected 2xx/3xx from /, got HTTP ${root.status}`);
  const h = root.headers;
  assert.ok((h.get("content-security-policy") || "").includes("default-src 'self'"), "Missing/weak CSP header");
  assert.ok((h.get("strict-transport-security") || "").includes("max-age="), "Missing HSTS header");
  assert.equal((h.get("x-content-type-options") || "").toLowerCase(), "nosniff", "Missing X-Content-Type-Options: nosniff");
  assert.ok(Boolean(h.get("referrer-policy")), "Missing Referrer-Policy header");
  console.log("PASS [root security headers]: CSP, HSTS, nosniff, Referrer-Policy present");

  // 2. CORS rejection for unknown origin
  const cors = await fetchWithTimeout(`${baseUrl}/api/analyze`, {
    method: "OPTIONS",
    headers: {
      Origin: "https://untrusted-evil.example",
      "Access-Control-Request-Method": "POST",
    },
  });
  const acao = cors.headers.get("access-control-allow-origin") || "";
  assert.notEqual(acao, "https://untrusted-evil.example", "CORS reflected untrusted origin");
  assert.notEqual(acao, "*", "CORS returned wildcard *");
  console.log(`PASS [CORS rejection]: HTTP ${cors.status}, ACAO=${acao || "(none)"}`);

  // 3. 405 on GET /api/analyze
  const r405 = await fetchWithTimeout(`${baseUrl}/api/analyze`, { method: "GET" });
  const t405 = await r405.text();
  assert.equal(r405.status, 405, `Expected 405 on GET /api/analyze, got HTTP ${r405.status}`);
  assertNoStackTrace("GET /api/analyze", t405);
  console.log("PASS [GET /api/analyze]: HTTP 405, no stack trace");

  // 4. 401 on unauthenticated POST /api/transcribe
  const r401 = await fetchWithTimeout(`${baseUrl}/api/transcribe`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  const t401 = await r401.text();
  assert.equal(r401.status, 401, `Expected 401 on unauthenticated POST /api/transcribe, got HTTP ${r401.status}`);
  assertNoStackTrace("POST /api/transcribe", t401);
  console.log("PASS [POST /api/transcribe]: HTTP 401, no stack trace");

  // 5. 400 on malformed JSON POST /api/log-error
  const r400 = await fetchWithTimeout(`${baseUrl}/api/log-error`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{malformed",
  });
  const t400 = await r400.text();
  assert.equal(r400.status, 400, `Expected 400 on malformed JSON POST /api/log-error, got HTTP ${r400.status}`);
  assertNoStackTrace("POST /api/log-error", t400);
  console.log("PASS [POST /api/log-error]: HTTP 400, no stack trace");

  console.log("OK: Live security smoke passed against", baseUrl);
}

main().catch((err) => {
  console.error("FAIL [security-smoke]:", err.message || err);
  process.exit(1);
});
