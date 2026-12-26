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
const platformRateBuckets = new Map();
const DEFAULT_RATE_LIMIT_MAX = 60;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const MUTATING_ACTIONS = new Set([
  "facility_trigger_request",
  "facility_trigger_verify",
  "facility_trigger_reject",
  "legacy_batch_ingest",
  "legacy_batch_enqueue",
  "orchestrate_autonomy",
]);

function scrubPii(text) {
  return String(text || "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .replace(/\b784[- ]?\d{4}[- ]?\d{7}[- ]?\d\b/g, "[REDACTED_EID]")
    .replace(/\b(passport|emirates\s*id|eid|badge|visa)\s*[:#-]?\s*[A-Z0-9-]{5,18}\b/gi, "$1: [REDACTED_ID]")
    .replace(/(?:\+?\d[\d\s\-().]{7,}\d)/g, "[REDACTED_PHONE]");
}

function getClientIp(req) {
  const h = req.headers || {};
  const raw =
    h["x-vercel-forwarded-for"] ||
    h["X-Vercel-Forwarded-For"] ||
    h["x-forwarded-for"] ||
    h["X-Forwarded-For"] ||
    h["x-real-ip"] ||
    h["X-Real-Ip"];
  if (typeof raw === "string" && raw.trim()) return raw.split(",")[0].trim();
  return String((req.socket && req.socket.remoteAddress) || "local");
}

function checkRateLimit(req, deps = {}) {
  const max = Number.isFinite(deps.rateLimitMax) ? deps.rateLimitMax : DEFAULT_RATE_LIMIT_MAX;
  const windowMs = Number.isFinite(deps.rateLimitWindowMs) ? deps.rateLimitWindowMs : DEFAULT_RATE_LIMIT_WINDOW_MS;
  const now = Number.isFinite(deps.nowMs) ? deps.nowMs : Date.now();
  const ip = getClientIp(req);
  if (platformRateBuckets.size > 5000) {
    for (const [k, v] of platformRateBuckets.entries()) {
      if (!v || now - v.windowStart >= windowMs) platformRateBuckets.delete(k);
    }
  }
  const entry = platformRateBuckets.get(ip);
  if (!entry || now - entry.windowStart >= windowMs) {
    platformRateBuckets.set(ip, { windowStart: now, count: 1 });
    return 1 <= max;
  }
  entry.count += 1;
  return entry.count <= max;
}

export function resetPlatformRateLimitForTest() {
  platformRateBuckets.clear();
}

function decodeJwtPayload(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  try {
    const json = Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== "object") return null;
    if (!parsed.sub || typeof parsed.sub !== "string") return null;
    if (parsed.exp !== undefined) {
      const exp = Number(parsed.exp);
      if (!Number.isFinite(exp) || exp * 1000 <= Date.now()) return null;
    }
    return parsed;
  } catch (_) {
    return null;
  }
}

async function verifyBearerToken(token, env, deps = {}) {
  if (typeof deps.verifyAuth === "function") {
    return deps.verifyAuth(token);
  }
  const supaUrl = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  const supaKey = String(env.SUPABASE_ANON_KEY || "").trim();
  if (supaUrl && supaKey) {
    try {
      const r = await fetch(`${supaUrl}/auth/v1/user`, {
        headers: { apikey: supaKey, Authorization: `Bearer ${token}` },
      });
      if (!r.ok) return null;
      const user = await r.json();
      return user && user.id ? { id: user.id, app_metadata: user.app_metadata || {} } : null;
    } catch (_) {
      return null;
    }
  }
  const isProd = String(env.VERCEL_ENV || "").toLowerCase() === "production";
  if (isProd && !(supaUrl && supaKey)) {
    return null;
  }
  const claims = decodeJwtPayload(token);
  if (!claims) return null;
  return { id: claims.sub, app_metadata: claims.app_metadata || {} };
}

function resolveVerifiedRole(user) {
  const raw =
    (user && user.app_metadata && user.app_metadata.role) ||
    (user && user.role) ||
    "";
  const cleaned = String(raw).trim().toLowerCase();
  return cleaned || "worker";
}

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
  res.setHeader("Vary", "Origin");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");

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

  if (!checkRateLimit(req, deps)) {
    sendJson(res, 429, {
      ok: false,
      error: "rate_limited",
      message: "Too many requests. Please wait a moment and try again.",
      autoClosure: false,
      needs_human_approval: true,
    });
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

  // Enforce Bearer token checks on mutating actions when configured OR when an Authorization header is sent.
  let verifiedUser = null;
  if (MUTATING_ACTIONS.has(action)) {
    const isProd = String(env.VERCEL_ENV || "").toLowerCase() === "production";
    const hasSupaAuth = Boolean(String(env.SUPABASE_URL || "").trim() && String(env.SUPABASE_ANON_KEY || "").trim());
    if (typeof deps.verifyAuth !== "function" && isProd && !hasSupaAuth) {
      sendJson(res, 503, {
        ok: false,
        error: "auth_not_configured",
        message: "Server authentication provider is not configured for production.",
        autoClosure: false,
        needs_human_approval: true,
      });
      return;
    }

    const authHeader = String((req.headers && (req.headers.authorization || req.headers.Authorization)) || "").trim();
    const requireAuth =
      env.PLATFORM_REQUIRE_AUTH === "true" ||
      Boolean(env.SUPABASE_URL && env.SUPABASE_ANON_KEY && env.PLATFORM_ALLOW_ANON_DEMO !== "true");

    if (requireAuth || authHeader) {
      const m = authHeader.match(/^Bearer\s+(\S+)$/i);
      if (!m) {
        sendJson(res, 401, {
          ok: false,
          error: "unauthorized",
          message: "Valid Bearer authentication token required for this action.",
          autoClosure: false,
          needs_human_approval: true,
        });
        return;
      }
      verifiedUser = await verifyBearerToken(m[1], env, deps);
      if (!verifiedUser) {
        sendJson(res, 401, {
          ok: false,
          error: "unauthorized",
          message: scrubPii("Authentication token is invalid or expired."),
          autoClosure: false,
          needs_human_approval: true,
        });
        return;
      }
    }
  }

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
    const reqPayload =
      verifiedUser && verifiedUser.id
        ? { ...payload, requesterId: String(verifiedUser.id), requesterRole: resolveVerifiedRole(verifiedUser) }
        : payload;
    const out = gate.requestTrigger(reqPayload);
    sendJson(res, out.ok ? 200 : 400, out);
    return;
  }

  if (action === "facility_trigger_verify") {
    const verifyPayload =
      verifiedUser && verifiedUser.id
        ? { ...payload, approverId: String(verifiedUser.id), approverRole: resolveVerifiedRole(verifiedUser) }
        : payload;
    const out = gate.verifyAndApproveTrigger(payload.triggerId, verifyPayload);
    const code = out.ok ? 200 : (out.code === "UNAUTHORIZED_ROLE" || out.code === "SOD_VIOLATION" ? 403 : 400);
    sendJson(res, code, out);
    return;
  }

  if (action === "facility_trigger_reject") {
    const rejectPayload =
      verifiedUser && verifiedUser.id
        ? { ...payload, approverId: String(verifiedUser.id), approverRole: resolveVerifiedRole(verifiedUser) }
        : payload;
    const out = gate.rejectTrigger(payload.triggerId, rejectPayload);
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
