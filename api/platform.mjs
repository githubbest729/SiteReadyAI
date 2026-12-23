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
import { createLegacyBatchQueue } from "../workers/batch-queue.mjs";
import { MANUAL_EMERGENCY_REMINDER } from "../lib/orchestrator/contracts.mjs";
import { createNativeRunner } from "../lib/orchestrator/native-runner.mjs";
import { createLangChainAdapter } from "../lib/orchestrator/langchain-adapter.mjs";
import { createAutoGenAdapter } from "../lib/orchestrator/autogen-adapter.mjs";

const ALLOWED_ORIGINS = [
  "https://githubbest729.github.io",
  "https://sitereadyai.vercel.app",
  "https://mizanhse.com",
];

const sharedTriggerGate = createFacilityTriggerGate();
const sharedBatchQueue = createLegacyBatchQueue();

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
      sendJson(res, 200, {
        ok: true,
        ...registry.getRegistryStatus(),
        runners: ["native", "langchain", "autogen"],
      });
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

  if (action === "orchestrate_autonomy") {
    const report = payload.report && typeof payload.report === "object" ? payload.report : {};
    const rawText = String(report.rawText || payload.goal || "").trim();
    if (rawText.length < 3) {
      sendJson(res, 400, {
        ok: false,
        error: "invalid_payload",
        message: "report.rawText or goal (min 3 chars) is required.",
      });
      return;
    }
    const runnerDeps = {
      env,
      registry,
      triggerGate: gate,
      ...(deps.audioQueue ? { audioQueue: deps.audioQueue } : {}),
      ...(deps.sensorProvider ? { sensorProvider: deps.sensorProvider } : {}),
      ...(deps.idempotencyStore ? { idempotencyStore: deps.idempotencyStore } : {}),
      ...(deps.auditLogger ? { auditLogger: deps.auditLogger } : {}),
      ...(deps.langchainRuntime ? { langchainRuntime: deps.langchainRuntime } : {}),
      ...(deps.autogenRuntime ? { autogenRuntime: deps.autogenRuntime } : {}),
    };
    const requestedRunner = String(payload.runner || "native").trim().toLowerCase();
    const runner =
      requestedRunner === "langchain"
        ? createLangChainAdapter(runnerDeps)
        : requestedRunner === "autogen"
          ? createAutoGenAdapter(runnerDeps)
          : createNativeRunner(runnerDeps);

    const result = await runner.run({
      runId: payload.runId,
      goal: payload.goal,
      report,
      context: payload.context,
      idempotencyKey: payload.idempotencyKey,
      bounds: payload.bounds,
      env,
    });
    sendJson(res, 200, {
      ok: true,
      result,
      manualEmergencyReminder: MANUAL_EMERGENCY_REMINDER,
      autoClosure: false,
      needs_human_approval: true,
      executed: false,
    });
    return;
  }

  const batchQueue = deps.batchQueue || sharedBatchQueue;

  if (action === "legacy_batch_enqueue") {
    const enq = batchQueue.enqueue({
      format: payload.format,
      content: payload.content,
      siteId: payload.siteId,
      submittedBy: payload.submittedBy,
    });
    if (!enq.ok) {
      const code = enq.code === "BATCH_TOO_LARGE" ? 413 : (enq.code === "QUEUE_FULL" ? 429 : 400);
      sendJson(res, code, enq);
      return;
    }
    if (payload.wait === true) {
      const completedJob = await enq.promise;
      sendJson(res, 200, {
        ok: true,
        job: completedJob,
        stats: batchQueue.getStats(),
        autoClosure: false,
        needs_human_approval: true,
        autoTriggersDisabled: true,
      });
      return;
    }
    sendJson(res, 202, {
      ok: true,
      jobId: enq.jobId,
      status: enq.status,
      queueDepth: enq.queueDepth,
      autoClosure: false,
      needs_human_approval: true,
      autoTriggersDisabled: true,
    });
    return;
  }

  if (action === "legacy_batch_status") {
    if (payload.jobId) {
      const job = batchQueue.getJob(payload.jobId);
      if (!job) {
        sendJson(res, 404, { ok: false, error: "not_found", message: "Batch job not found." });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        job,
        stats: batchQueue.getStats(),
        autoClosure: false,
        needs_human_approval: true,
      });
      return;
    }
    sendJson(res, 200, {
      ok: true,
      jobs: batchQueue.listJobs(),
      stats: batchQueue.getStats(),
      autoClosure: false,
      needs_human_approval: true,
    });
    return;
  }

  sendJson(res, 400, { ok: false, error: "invalid_action", message: "Unknown platform action." });
}
