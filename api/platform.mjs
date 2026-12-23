/**
 * Decoupled Platform Backend API: /api/platform
 * Exposes modular AI adapters, YAML/JSON glossary-to-action mapping,
 * low-confidence audio fallback evaluation, HITL facility-wide trigger gate,
 * and legacy PDF/Excel batch ingestion validation gate.
 */
import { createAdapterRegistry } from "../lib/ai-adapters/registry.mjs";
import { mapNoisySpeechToActions } from "../lib/glossary-mapper.mjs";
import { evaluateAudioConfidence } from "../lib/audio-fallback-queue.mjs";
import { createFacilityTriggerGate } from "../lib/facility-trigger-gate.mjs";
import { ingestLegacyBatch, MAX_BATCH_BYTES } from "../workers/legacy-ingestion-worker.mjs";

const ALLOWED_ORIGINS = [
  "https://githubbest729.github.io",
  "https://sitereadyai.vercel.app",
  "https://mizanhse.com",
];

const sharedTriggerGate = createFacilityTriggerGate();

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

async function readBody(req) {
  if (req.body !== undefined && req.body !== null) {
    return typeof req.body === "string" ? req.body : JSON.stringify(req.body);
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    total += buf.length;
    if (total > MAX_BATCH_BYTES + 4096) {
      const err = new Error("Payload too large");
      err.code = "PAYLOAD_TOO_LARGE";
      throw err;
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export default async function platformHandler(req, res, deps = {}) {
  const origin = req.headers && typeof req.headers.origin === "string" ? req.headers.origin : "";
  if (ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
  }
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  const env = deps.env || process.env;
  const registry = deps.registry || createAdapterRegistry(env, deps);

  if (req.method === "GET") {
    const urlStr = String(req.url || "");
    if (!urlStr || urlStr.includes("action=adapters")) {
      sendJson(res, 200, { ok: true, ...registry.getRegistryStatus() });
      return;
    }
    sendJson(res, 400, { ok: false, error: "invalid_action", message: "Use GET ?action=adapters" });
    return;
  }

  if (req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "method_not_allowed", message: "Use GET or POST." });
    return;
  }

  let bodyStr = "";
  try {
    bodyStr = await readBody(req);
  } catch (err) {
    if (err && err.code === "PAYLOAD_TOO_LARGE") {
      sendJson(res, 413, { ok: false, error: "payload_too_large", message: "Request body exceeds 2 MB limit." });
      return;
    }
    sendJson(res, 400, { ok: false, error: "invalid_body", message: "Failed to read request body." });
    return;
  }

  if (Buffer.byteLength(bodyStr, "utf8") > MAX_BATCH_BYTES + 4096) {
    sendJson(res, 413, { ok: false, error: "payload_too_large", message: "Request body exceeds 2 MB limit." });
    return;
  }

  let payload;
  try {
    payload = JSON.parse(bodyStr || "{}");
  } catch (_e) {
    sendJson(res, 400, { ok: false, error: "invalid_json", message: "Request body must be valid JSON." });
    return;
  }

  const action = String((payload && payload.action) || "").trim();
  const gate = deps.triggerGate || sharedTriggerGate;

  if (action === "analyze_modular") {
    const reportText = String(payload.reportText || "").trim();
    if (reportText.length < 3) {
      sendJson(res, 400, { ok: false, error: "invalid_payload", message: "reportText (min 3 chars) is required." });
      return;
    }
    const result = await registry.analyzeHazardWithFallback({
      reportText,
      location: String(payload.location || ""),
      siteId: String(payload.siteId || "default"),
    });
    sendJson(res, 200, { ok: true, result, adapters: registry.getRegistryStatus().adapters });
    return;
  }

  if (action === "glossary_map") {
    const mapped = mapNoisySpeechToActions(payload.text || payload.reportText || "", {
      siteId: payload.siteId || "default",
    });
    sendJson(res, 200, { ok: true, ...mapped });
    return;
  }

  if (action === "audio_fallback_evaluate") {
    const evalRes = evaluateAudioConfidence({
      transcript: payload.transcript || "",
      providerConfidence: payload.providerConfidence,
      noiseFlag: payload.noiseFlag === true,
      manualFlag: payload.manualFlag === true,
    });
    sendJson(res, 200, { ok: true, ...evalRes });
    return;
  }

  if (action === "facility_trigger_request") {
    const out = gate.requestTrigger(payload);
    sendJson(res, out.ok ? 200 : 400, out);
    return;
  }

  if (action === "facility_trigger_verify") {
    const out = gate.verifyAndApproveTrigger(payload.triggerId, payload);
    const code = out.ok ? 200 : (out.code === "UNAUTHORIZED_ROLE" || out.code === "SOD_VIOLATION" ? 403 : 400);
    sendJson(res, code, out);
    return;
  }

  if (action === "facility_trigger_reject") {
    const out = gate.rejectTrigger(payload.triggerId, payload);
    const code = out.ok ? 200 : (out.code === "UNAUTHORIZED_ROLE" ? 403 : 400);
    sendJson(res, code, out);
    return;
  }

  if (action === "legacy_batch_ingest") {
    const out = ingestLegacyBatch({
      format: payload.format,
      content: payload.content,
      siteId: payload.siteId,
    });
    const code = out.ok ? 200 : (out.code === "BATCH_TOO_LARGE" ? 413 : 400);
    sendJson(res, code, out);
    return;
  }

  sendJson(res, 400, { ok: false, error: "invalid_action", message: "Unknown platform action." });
}
