/**
 * Vercel Serverless Function + Cron target: GET/POST /api/monitor
 *
 * Server-side scheduled safety monitoring (notify-only).
 * - Checks overdue High/Critical open actions and returns structured status + timestamp.
 * - Secured via CRON_SECRET when configured (Authorization: Bearer <CRON_SECRET>).
 * - Safe read-only GET health check when called without an invalid Authorization header.
 * - Never auto-approves, edits, or closes any corrective action (humanApprovalRequired: true).
 */
import crypto from "node:crypto";
import { sendEscalationAlert } from "../netlify/functions/escalation-alert.mjs";

const ALLOWED_ORIGINS = ["https://githubbest729.github.io", "https://sitereadyai.vercel.app"];
const CRON_SCHEDULE = "0 6 * * *";
const MAX_BODY_BYTES = 65536;
const monitorRateBuckets = new Map();
const DEFAULT_MONITOR_RATE_MAX = 60;
const DEFAULT_MONITOR_RATE_WINDOW_MS = 60_000;

function getMonitorClientIp(req) {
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

function checkMonitorRateLimit(req, deps = {}) {
  const max = Number.isFinite(deps.rateLimitMax) ? deps.rateLimitMax : DEFAULT_MONITOR_RATE_MAX;
  const windowMs = Number.isFinite(deps.rateLimitWindowMs) ? deps.rateLimitWindowMs : DEFAULT_MONITOR_RATE_WINDOW_MS;
  const now = Number.isFinite(deps.nowMs) ? deps.nowMs : Date.now();
  const ip = getMonitorClientIp(req);
  if (monitorRateBuckets.size > 5000) {
    for (const [k, v] of monitorRateBuckets.entries()) {
      if (!v || now - v.windowStart >= windowMs) monitorRateBuckets.delete(k);
    }
  }
  const entry = monitorRateBuckets.get(ip);
  if (!entry || now - entry.windowStart >= windowMs) {
    monitorRateBuckets.set(ip, { windowStart: now, count: 1 });
    return 1 <= max;
  }
  entry.count += 1;
  return entry.count <= max;
}

export function resetMonitorRateLimitForTest() {
  monitorRateBuckets.clear();
}

function safeBearerEquals(authHeader, secret) {
  if (!secret || typeof authHeader !== "string") return false;
  const expectedBuf = Buffer.from(`Bearer ${secret}`, "utf8");
  const actualBuf = Buffer.from(authHeader, "utf8");
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

async function readBody(req) {
  if (req.body !== undefined && req.body !== null) {
    return typeof req.body === "string" ? req.body : JSON.stringify(req.body);
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  return Buffer.concat(chunks).toString("utf8");
}

function isOverdueHighSeverity(item, nowMs) {
  if (!item || typeof item !== "object") return false;
  const status = String(item.status || "Open").toLowerCase();
  if (status === "verified closed" || status === "closed") return false;
  const sev = String(item.priority || item.severity || "").toLowerCase();
  if (sev !== "high" && sev !== "critical") return false;
  if (!item.dueDate) return false;
  const dueMs = Date.parse(item.dueDate);
  return Number.isFinite(dueMs) && dueMs < nowMs;
}

export default async function vercelMonitor(req, res, deps = {}) {
  const env = deps.env || process.env;
  const origin = req.headers && typeof req.headers.origin === "string" ? req.headers.origin : "";
  if (ALLOWED_ORIGINS.includes(origin)) res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Vary", "Origin");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Content-Type", "application/json");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== "GET" && req.method !== "POST") {
    res.statusCode = 405;
    res.end(JSON.stringify({ ok: false, error: "method_not_allowed", message: "Use GET or POST." }));
    return;
  }

  if (!checkMonitorRateLimit(req, deps)) {
    res.statusCode = 429;
    res.setHeader("Retry-After", "60");
    res.end(JSON.stringify({
      ok: false,
      error: "rate_limited",
      message: "Too many monitor requests. Please wait a moment and try again.",
      autoClosure: false,
      humanApprovalRequired: true,
    }));
    return;
  }

  const cronSecret = env.CRON_SECRET || "";
  const authHeader = (req.headers && (req.headers.authorization || req.headers.Authorization)) || "";
  const hasValidCronAuth = safeBearerEquals(authHeader, cronSecret);

  if (cronSecret) {
    if (req.method === "POST" && !hasValidCronAuth) {
      res.statusCode = 401;
      res.end(JSON.stringify({ ok: false, error: "unauthorized", message: "Valid CRON_SECRET Bearer token required." }));
      return;
    }
    if (req.method === "GET" && authHeader && !hasValidCronAuth) {
      res.statusCode = 401;
      res.end(JSON.stringify({ ok: false, error: "unauthorized", message: "Invalid CRON_SECRET Bearer token." }));
      return;
    }
    if (req.method === "GET" && !hasValidCronAuth) {
      // Safe read-only health check when CRON_SECRET is configured and no auth header is sent.
      res.statusCode = 200;
      res.end(JSON.stringify({
        ok: true,
        mode: "health",
        schedule: CRON_SCHEDULE,
        timestamp: new Date().toISOString(),
        commitSha: env.VERCEL_GIT_COMMIT_SHA || "local",
        deploymentEnv: env.VERCEL_ENV || "local",
        cronSecretProtected: true,
        autoClosure: false,
        humanApprovalRequired: true,
      }));
      return;
    }
  }

  let items = [];
  if (req.method === "POST") {
    try {
      const raw = await readBody(req);
      if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
        res.statusCode = 413;
        res.end(JSON.stringify({ ok: false, error: "payload_too_large", message: "Request body exceeds 64 KB limit." }));
        return;
      }
      const parsed = raw ? JSON.parse(raw) : {};
      if (Array.isArray(parsed.items)) items = parsed.items;
    } catch (_) {
      res.statusCode = 400;
      res.end(JSON.stringify({ ok: false, error: "invalid_payload", message: "Request body must be valid JSON." }));
      return;
    }
  }

  const nowMs = Date.now();
  const escalations = items.filter((item) => isOverdueHighSeverity(item, nowMs));
  const notification = await sendEscalationAlert(escalations, env);

  res.statusCode = 200;
  res.end(JSON.stringify({
    ok: true,
    mode: "monitor",
    schedule: CRON_SCHEDULE,
    timestamp: new Date(nowMs).toISOString(),
    commitSha: env.VERCEL_GIT_COMMIT_SHA || "local",
    deploymentEnv: env.VERCEL_ENV || "local",
    checkedCount: items.length,
    overdueHighSeverityCount: escalations.length,
    escalations: escalations.map((e) => ({
      id: String(e.id || ""),
      priority: String(e.priority || e.severity || "High"),
      dueDate: String(e.dueDate || ""),
      status: String(e.status || "Open"),
    })),
    notification,
    autoClosure: false,
    humanApprovalRequired: true,
  }));
}
