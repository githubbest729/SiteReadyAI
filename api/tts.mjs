/**
 * Serverless Text-to-Speech endpoint: POST /api/tts
 * Accepts { text, lang, voice }, validates & caps input, keeps API keys strictly
 * server-side, and returns audio/mpeg or a clean 503 fallback signal when unconfigured.
 */
const ALLOWED_ORIGINS = ["https://githubbest729.github.io", "https://sitereadyai.vercel.app"];
const MAX_TEXT_CHARS = 1500;
const MAX_BODY_BYTES = 8192;
const ALLOWED_VOICES = new Set(["alloy", "echo", "fable", "onyx", "nova", "shimmer"]);
const ttsRateBuckets = new Map();
const DEFAULT_TTS_RATE_MAX = 30;
const DEFAULT_TTS_RATE_WINDOW_MS = 60_000;

function checkTtsRateLimit(req, deps = {}) {
  const max = Number.isFinite(deps.rateLimitMax) ? deps.rateLimitMax : DEFAULT_TTS_RATE_MAX;
  const windowMs = Number.isFinite(deps.rateLimitWindowMs) ? deps.rateLimitWindowMs : DEFAULT_TTS_RATE_WINDOW_MS;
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
  const entry = ttsRateBuckets.get(ip);
  if (!entry || now - entry.windowStart >= windowMs) {
    ttsRateBuckets.set(ip, { windowStart: now, count: 1 });
    return 1 <= max;
  }
  entry.count += 1;
  return entry.count <= max;
}

export function resetTtsRateLimitForTest() {
  ttsRateBuckets.clear();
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
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted email]")
    .replace(/\b784[- ]?\d{4}[- ]?\d{7}[- ]?\d\b/g, "[redacted id]")
    .replace(/(?:\+?\d[\d\s\-().]{7,}\d)/g, "[redacted phone]");
}

export default async function ttsHandler(req, res, deps = {}) {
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
    res.end(JSON.stringify({ ok: false, error: "method_not_allowed", message: "Use POST." }));
    return;
  }
  if (!checkTtsRateLimit(req, deps)) {
    res.statusCode = 429;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: false, error: "rate_limited", fallbackRecommended: true }));
    return;
  }

  let parsed = {};
  try {
    const raw = await readBody(req);
    if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
      res.statusCode = 413;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: false, error: "payload_too_large", fallbackRecommended: true, message: "Request body exceeds 8 KB limit." }));
      return;
    }
    parsed = JSON.parse(raw || "{}");
  } catch (_) {
    res.statusCode = 400;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: false, error: "invalid_json", fallbackRecommended: true }));
    return;
  }

  const text = String(parsed.text || "").trim();
  if (!text) {
    res.statusCode = 400;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: false, error: "invalid_text", fallbackRecommended: true, message: "Text is required." }));
    return;
  }
  if (text.length > MAX_TEXT_CHARS) {
    res.statusCode = 413;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: false, error: "text_too_long", fallbackRecommended: true, message: "Text exceeds 1500 character limit." }));
    return;
  }

  const apiKey = process.env.OPENAI_API_KEY || "";
  if (!apiKey) {
    res.statusCode = 503;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      ok: false,
      error: "tts_unconfigured",
      fallbackRecommended: true,
      message: "Server TTS is not configured; using browser speech synthesis fallback.",
    }));
    return;
  }

  const voice = ALLOWED_VOICES.has(String(parsed.voice || "").toLowerCase())
    ? String(parsed.voice).toLowerCase()
    : "alloy";
  const safeText = scrubPii(text);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const upstream = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "tts-1",
        voice,
        input: safeText,
        response_format: "mp3",
      }),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!upstream.ok) {
      res.statusCode = 502;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: false, error: "tts_upstream_error", fallbackRecommended: true }));
      return;
    }
    const audioBuf = Buffer.from(await upstream.arrayBuffer());
    res.statusCode = 200;
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Cache-Control", "no-store");
    res.end(audioBuf);
  } catch (_) {
    clearTimeout(timeout);
    res.statusCode = 504;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: false, error: "tts_timeout", fallbackRecommended: true }));
  }
}
