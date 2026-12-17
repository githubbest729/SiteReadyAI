/**
 * Serverless Text-to-Speech endpoint: POST /api/tts
 * Accepts { text, lang, voice }, validates & caps input, keeps API keys strictly
 * server-side, and returns audio/mpeg or a clean 503 fallback signal when unconfigured.
 */
import { checkRateLimit } from "./rate-limit.mjs";

const ALLOWED_ORIGINS = ["https://githubbest729.github.io", "https://mizanhse.com", "https://www.mizanhse.com", "https://sitereadyai.vercel.app"];
const MAX_TEXT_CHARS = 1500;
const MAX_TTS_BODY_BYTES = 8192;
const ALLOWED_VOICES = new Set(["alloy", "echo", "fable", "onyx", "nova", "shimmer"]);

async function readBody(req, maxBytes = MAX_TTS_BODY_BYTES) {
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
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted email]")
    .replace(/\b784[- ]?\d{4}[- ]?\d{7}[- ]?\d\b/g, "[redacted id]")
    .replace(/\b(passport|emirates\s*id|eid|badge|employee\s*id|visa)\s*(?:no\.?|num(?:ber)?|id)?\s*[:#-]?\s*[A-Z0-9-]{5,18}\b/gi, "$1 [redacted id]")
    .replace(/(?:\+?\d[\d\s\-().]{7,}\d)/g, "[redacted phone]");
}

export default async function ttsHandler(req, res) {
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

  const clientIp = (req.headers && (req.headers["x-forwarded-for"] || req.headers["x-real-ip"])) || "unknown";
  const rawIp = String(clientIp).split(",")[0].trim();
  const rateCheck = await checkRateLimit({ ip: rawIp, scope: "tts" });
  if (!rateCheck.allowed) {
    res.statusCode = 429;
    res.setHeader("Retry-After", String(rateCheck.retryAfterSeconds || 60));
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      ok: false,
      error: "rate_limited",
      fallbackRecommended: true,
      message: "Too many TTS requests right now. Using browser speech synthesis fallback.",
    }));
    return;
  }

  let parsed = {};
  try {
    const raw = await readBody(req, MAX_TTS_BODY_BYTES);
    parsed = JSON.parse(raw || "{}");
  } catch (err) {
    if (err && err.code === "PAYLOAD_TOO_LARGE") {
      res.statusCode = 413;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: false, error: "payload_too_large", fallbackRecommended: true, message: "Request payload exceeds 8 KB limit." }));
      return;
    }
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
