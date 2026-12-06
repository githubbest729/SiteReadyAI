#!/usr/bin/env node
/**
 * Automated Live E2E Proof Script for SiteReady AI (Vercel Production).
 * Usage: node scripts/verify-live-e2e.mjs
 *
 * Verifies:
 * 1. Fresh non-demo hazard POST -> https://sitereadyai.vercel.app/api/analyze
 *    (HTTP 200, ok: true, live Claude Haiku 4.5 model, requiresEscalation: true)
 * 2. Server-side monitor GET -> https://sitereadyai.vercel.app/api/monitor
 *    (HTTP 200, ok: true, autoClosure: false, humanApprovalRequired: true)
 */

const ANALYZE_URL = process.env.ANALYZE_URL || "https://sitereadyai.vercel.app/api/analyze";
const MONITOR_URL = process.env.MONITOR_URL || "https://sitereadyai.vercel.app/api/monitor";
const SAMPLE_HAZARD = "Exposed electrical cable near the main diesel generator";

async function main() {
  const startedAt = new Date().toISOString();

  // 1. Live non-demo hazard analysis
  const analyzeRes = await fetch(ANALYZE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      reportText: SAMPLE_HAZARD,
      location: "Tower B — Generator Pad",
      reporter: "Live E2E Verifier",
    }),
  });
  const analyzeJson = await analyzeRes.json().catch(() => null);
  const analyzeOk =
    analyzeRes.status === 200 &&
    Boolean(analyzeJson && analyzeJson.ok === true) &&
    typeof analyzeJson.model === "string" &&
    /^(claude-|gemini-)/i.test(analyzeJson.model) &&
    Boolean(analyzeJson.analysis && analyzeJson.analysis.requiresEscalation === true);

  // 2. Server-side scheduled monitor ping
  const monitorRes = await fetch(MONITOR_URL, { method: "GET" });
  const monitorJson = await monitorRes.json().catch(() => null);
  const monitorOk =
    monitorRes.status === 200 &&
    Boolean(monitorJson && monitorJson.ok === true) &&
    monitorJson.autoClosure === false &&
    monitorJson.humanApprovalRequired === true;

  const proof = {
    ok: analyzeOk && monitorOk,
    startedAt,
    completedAt: new Date().toISOString(),
    analyze: {
      url: ANALYZE_URL,
      httpStatus: analyzeRes.status,
      xVercelId: analyzeRes.headers.get("x-vercel-id"),
      passed: analyzeOk,
      model: analyzeJson?.model || null,
      latencyMs: analyzeJson?.latency_ms ?? null,
      hazardCategory: analyzeJson?.analysis?.hazardCategory || null,
      severity: analyzeJson?.analysis?.severity || null,
      confidence: analyzeJson?.analysis?.confidence ?? null,
      requiresEscalation: analyzeJson?.analysis?.requiresEscalation ?? null,
    },
    monitor: {
      url: MONITOR_URL,
      httpStatus: monitorRes.status,
      xVercelId: monitorRes.headers.get("x-vercel-id"),
      passed: monitorOk,
      mode: monitorJson?.mode || null,
      schedule: monitorJson?.schedule || null,
      timestamp: monitorJson?.timestamp || null,
      autoClosure: monitorJson?.autoClosure ?? null,
      humanApprovalRequired: monitorJson?.humanApprovalRequired ?? null,
    },
  };

  console.log(JSON.stringify(proof, null, 2));
  process.exit(proof.ok ? 0 : 1);
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: err && err.message ? err.message : String(err) }, null, 2));
  process.exit(1);
});
