/**
 * Authenticated, opt-in server-side transcription endpoint: POST /api/transcribe
 *
 * Security & privacy invariants:
 * - POST only (405 otherwise); OPTIONS returns 204 for allowlisted CORS origins.
 * - Requires Authorization: Bearer <token> (Supabase JWT validated via /auth/v1/user when
 *   SUPABASE_URL & SUPABASE_ANON_KEY are configured, or JWT structural + expiry check).
 * - Requires explicit consent === true and valid tenant/companyId (403 on tenant mismatch).
 * - Strict payload size (2 MB audio / 3 MB body -> 413) & MIME allowlist (-> 415).
 * - Zero hardcoded API keys (reads OPENAI_API_KEY / GEMINI_API_KEY from process.env).
 * - Raw audio buffer is zeroed out immediately in `finally` (rawAudioStored: false).
 * - Stores only short-lived tenant-scoped receipt metadata (max 24h TTL) with explicit
 *   POST { action: "purge", companyId, receiptId? } deletion support.
 * - Always returns autoClosure: false, needs_human_approval: true, requiresManualReview: true.
 */
import crypto from "node:crypto";

const ALLOWED_ORIGINS = [
  "https://githubbest729.github.io",
  "https://sitereadyai.vercel.app",
  "https://mizanhse.com",
];

export const ALLOWED_AUDIO_MIMES = new Set([
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/mpeg",
  "audio/wav",
  "audio/x-wav",
]);

export const MAX_AUDIO_BYTES = 2 * 1024 * 1024;
export const MAX_REQUEST_BYTES = 3 * 1024 * 1024;
export const DEFAULT_RETENTION_TTL_SECONDS = 86400; // 24 hours max
const MIN_RETENTION_TTL_SECONDS = 60;
const TENANT_ID_RE = /^[a-zA-Z0-9_-]{3,80}$/;

const retentionReceipts = new Map();

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

function scrubPii(text) {
  return String(text || "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .replace(/\b784[- ]?\d{4}[- ]?\d{7}[- ]?\d\b/g, "[REDACTED_EID]")
    .replace(/\b(passport|emirates\s*id|eid|badge|visa)\s*[:#-]?\s*[A-Z0-9-]{5,18}\b/gi, "$1: [REDACTED_ID]")
    .replace(/(?:\+?\d[\d\s\-().]{7,}\d)/g, "[REDACTED_PHONE]");
}

function normalizeMime(mime) {
  return String(mime || "").split(";")[0].trim().toLowerCase();
}

export function matchesAudioMagicBytes(buffer, mimeType) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false;
  const mime = normalizeMime(mimeType);
  if (mime === "audio/webm") {
    return buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3;
  }
  if (mime === "audio/ogg") {
    return buffer.toString("ascii", 0, 4) === "OggS";
  }
  if (mime === "audio/mp4") {
    return buffer.length >= 8 && buffer.toString("ascii", 4, 8) === "ftyp";
  }
  if (mime === "audio/mpeg") {
    return (
      buffer.toString("ascii", 0, 3) === "ID3" ||
      (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)
    );
  }
  if (mime === "audio/wav" || mime === "audio/x-wav") {
    return (
      buffer.length >= 12 &&
      buffer.toString("ascii", 0, 4) === "RIFF" &&
      buffer.toString("ascii", 8, 12) === "WAVE"
    );
  }
  return false;
}

function mimeToExtension(mime) {
  const map = {
    "audio/webm": "webm",
    "audio/ogg": "ogg",
    "audio/mp4": "mp4",
    "audio/mpeg": "mp3",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
  };
  return map[mime] || "webm";
}

function sanitizeSiteId(raw) {
  const clean = String(raw || "").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
  return clean || "default";
}

function clampTtlSeconds(retentionHours) {
  if (retentionHours === undefined || retentionHours === null || retentionHours === "") {
    return DEFAULT_RETENTION_TTL_SECONDS;
  }
  const hrs = Number(retentionHours);
  if (!Number.isFinite(hrs) || hrs <= 0) return DEFAULT_RETENTION_TTL_SECONDS;
  return Math.max(MIN_RETENTION_TTL_SECONDS, Math.min(DEFAULT_RETENTION_TTL_SECONDS, Math.round(hrs * 3600)));
}

export function purgeExpiredReceipts(nowMs = Date.now()) {
  let removed = 0;
  for (const [id, receipt] of retentionReceipts.entries()) {
    const expMs = Date.parse(receipt.expiresAt || "");
    if (!Number.isFinite(expMs) || expMs <= nowMs) {
      retentionReceipts.delete(id);
      removed += 1;
    }
  }
  return removed;
}

export function getRetentionReceiptsForTest() {
  return Array.from(retentionReceipts.values()).map((r) => ({ ...r }));
}

export function clearRetentionReceiptsForTest() {
  retentionReceipts.clear();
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

async function defaultVerifyAuth(token, env, fetchImpl) {
  const supabaseUrl = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  const supabaseAnonKey = String(env.SUPABASE_ANON_KEY || "");
  if (supabaseUrl && supabaseAnonKey) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const resp = await fetchImpl(`${supabaseUrl}/auth/v1/user`, {
        method: "GET",
        headers: {
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
      });
      if (!resp.ok) return null;
      const user = await resp.json();
      if (!user || !user.id) return null;
      const jwtMeta = decodeJwtPayload(token) || {};
      const companyId =
        (user.app_metadata && user.app_metadata.company_id) ||
        (user.user_metadata && user.user_metadata.company_id) ||
        (jwtMeta.app_metadata && jwtMeta.app_metadata.company_id) ||
        null;
      return { userId: String(user.id), companyId: companyId ? String(companyId) : null };
    } catch (_) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  const isProd = String(env.VERCEL_ENV || "").toLowerCase() === "production";
  if (isProd && !(supabaseUrl && supabaseAnonKey)) {
    return null;
  }
  const payload = decodeJwtPayload(token);
  if (!payload) return null;
  const companyId =
    (payload.app_metadata && payload.app_metadata.company_id) ||
    (payload.user_metadata && payload.user_metadata.company_id) ||
    payload.company_id ||
    null;
  return { userId: String(payload.sub), companyId: companyId ? String(companyId) : null };
}

async function readRawBodyBuffer(req, maxBytes) {
  if (req.body !== undefined && req.body !== null) {
    if (Buffer.isBuffer(req.body)) {
      if (req.body.length > maxBytes) return { tooLarge: true, buffer: null };
      return { tooLarge: false, buffer: req.body };
    }
    const buf = Buffer.from(typeof req.body === "string" ? req.body : JSON.stringify(req.body), "utf8");
    if (buf.length > maxBytes) return { tooLarge: true, buffer: null };
    return { tooLarge: false, buffer: buf };
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += b.length;
    if (total > maxBytes) return { tooLarge: true, buffer: null };
    chunks.push(b);
  }
  return { tooLarge: false, buffer: Buffer.concat(chunks) };
}

export function parseMultipartFormData(bodyBuffer, contentTypeHeader) {
  const m = String(contentTypeHeader || "").match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!m) return { ok: false, error: "missing_boundary" };
  const boundary = `--${m[1] || m[2]}`;
  const boundaryBuf = Buffer.from(boundary, "latin1");
  const fields = {};
  let file = null;

  let pos = bodyBuffer.indexOf(boundaryBuf);
  if (pos === -1) return { ok: false, error: "invalid_multipart" };

  while (pos !== -1) {
    pos += boundaryBuf.length;
    if (bodyBuffer[pos] === 45 && bodyBuffer[pos + 1] === 45) break; // closing "--"
    if (bodyBuffer[pos] === 13 && bodyBuffer[pos + 1] === 10) pos += 2;
    else if (bodyBuffer[pos] === 10) pos += 1;

    const nextBoundary = bodyBuffer.indexOf(boundaryBuf, pos);
    if (nextBoundary === -1) break;

    let partEnd = nextBoundary;
    if (bodyBuffer[partEnd - 2] === 13 && bodyBuffer[partEnd - 1] === 10) partEnd -= 2;
    else if (bodyBuffer[partEnd - 1] === 10) partEnd -= 1;

    const part = bodyBuffer.subarray(pos, partEnd);
    const headerSepCrlf = part.indexOf(Buffer.from("\r\n\r\n", "latin1"));
    const headerSepLf = part.indexOf(Buffer.from("\n\n", "latin1"));
    let headerEnd = -1;
    let sepLen = 0;
    if (headerSepCrlf !== -1 && (headerSepLf === -1 || headerSepCrlf < headerSepLf)) {
      headerEnd = headerSepCrlf;
      sepLen = 4;
    } else if (headerSepLf !== -1) {
      headerEnd = headerSepLf;
      sepLen = 2;
    }
    if (headerEnd !== -1) {
      const headerText = part.subarray(0, headerEnd).toString("utf8");
      const content = part.subarray(headerEnd + sepLen);
      const disp = headerText.match(/content-disposition:\s*form-data;\s*name="([^"]+)"(?:;\s*filename="([^"]*)")?/i);
      if (disp) {
        const name = disp[1];
        const filename = disp[2];
        if (filename !== undefined) {
          const ctMatch = headerText.match(/content-type:\s*([^\r\n]+)/i);
          file = {
            fieldName: name,
            filename,
            mimeType: normalizeMime(ctMatch ? ctMatch[1] : ""),
            buffer: Buffer.from(content),
          };
        } else {
          fields[name] = content.toString("utf8").trim();
        }
      }
    }
    pos = nextBoundary;
  }

  return { ok: true, fields, file };
}

const transcribeRateBuckets = new Map();
const DEFAULT_TRANSCRIBE_RATE_MAX = 30;
const DEFAULT_TRANSCRIBE_RATE_WINDOW_MS = 60_000;

function checkTranscribeRateLimit(req, deps = {}) {
  const max = Number.isFinite(deps.rateLimitMax) ? deps.rateLimitMax : DEFAULT_TRANSCRIBE_RATE_MAX;
  const windowMs = Number.isFinite(deps.rateLimitWindowMs) ? deps.rateLimitWindowMs : DEFAULT_TRANSCRIBE_RATE_WINDOW_MS;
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
  const entry = transcribeRateBuckets.get(ip);
  if (!entry || now - entry.windowStart >= windowMs) {
    transcribeRateBuckets.set(ip, { windowStart: now, count: 1 });
    return 1 <= max;
  }
  entry.count += 1;
  return entry.count <= max;
}

export function resetTranscribeRateLimitForTest() {
  transcribeRateBuckets.clear();
}

export default async function transcribeHandler(req, res, deps = {}) {
  const env = deps.env || process.env;
  const fetchImpl = deps.fetchImpl || globalThis.fetch;
  const verifyAuth = deps.verifyAuth || ((tok) => defaultVerifyAuth(tok, env, fetchImpl));

  const origin = req.headers && typeof req.headers.origin === "string" ? req.headers.origin : "";
  if (ALLOWED_ORIGINS.includes(origin)) res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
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
    sendJson(res, 405, {
      ok: false,
      error: "method_not_allowed",
      message: "Use POST.",
      autoClosure: false,
      needs_human_approval: true,
    });
    return;
  }
  if (!checkTranscribeRateLimit(req, deps)) {
    sendJson(res, 429, {
      ok: false,
      error: "rate_limited",
      message: "Too many transcription requests. Please wait a moment and try again.",
      autoClosure: false,
      needs_human_approval: true,
    });
    return;
  }

  const authHeader = String((req.headers && (req.headers.authorization || req.headers.Authorization)) || "").trim();
  const bearerMatch = authHeader.match(/^Bearer\s+(\S+)$/i);
  if (!bearerMatch) {
    sendJson(res, 401, {
      ok: false,
      error: "auth_required",
      message: "Authenticated Bearer token is required.",
      fallbackRecommended: true,
      autoClosure: false,
      needs_human_approval: true,
    });
    return;
  }

  const isProd = String(env.VERCEL_ENV || "").toLowerCase() === "production";
  const hasSupaAuth = Boolean(String(env.SUPABASE_URL || "").trim() && String(env.SUPABASE_ANON_KEY || "").trim());
  if (typeof deps.verifyAuth !== "function" && isProd && !hasSupaAuth) {
    sendJson(res, 503, {
      ok: false,
      error: "auth_not_configured",
      message: "Server authentication provider is not configured for production.",
      fallbackRecommended: true,
      autoClosure: false,
      needs_human_approval: true,
    });
    return;
  }

  const authUser = await verifyAuth(bearerMatch[1]);
  if (!authUser || !authUser.userId) {
    sendJson(res, 401, {
      ok: false,
      error: "invalid_token",
      message: "Invalid or expired session token.",
      fallbackRecommended: true,
      autoClosure: false,
      needs_human_approval: true,
    });
    return;
  }

  const contentLength = Number((req.headers && (req.headers["content-length"] || req.headers["Content-Length"])) || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
    sendJson(res, 413, {
      ok: false,
      error: "payload_too_large",
      message: "Request exceeds maximum allowed size (2 MB audio / 3 MB request).",
      fallbackRecommended: true,
      autoClosure: false,
      needs_human_approval: true,
    });
    return;
  }

  const rawResult = await readRawBodyBuffer(req, MAX_REQUEST_BYTES);
  if (rawResult.tooLarge) {
    sendJson(res, 413, {
      ok: false,
      error: "payload_too_large",
      message: "Request exceeds maximum allowed size (2 MB audio / 3 MB request).",
      fallbackRecommended: true,
      autoClosure: false,
      needs_human_approval: true,
    });
    return;
  }

  const rawContentType = String((req.headers && (req.headers["content-type"] || req.headers["Content-Type"])) || "");
  const contentType = rawContentType.toLowerCase();
  let fields = {};
  let audioBuffer = null;
  let mimeType = "";

  if (contentType.includes("multipart/form-data")) {
    const mp = parseMultipartFormData(rawResult.buffer, rawContentType);
    if (!mp.ok) {
      sendJson(res, 400, {
        ok: false,
        error: mp.error,
        fallbackRecommended: true,
        autoClosure: false,
        needs_human_approval: true,
      });
      return;
    }
    fields = mp.fields;
    if (mp.file) {
      audioBuffer = mp.file.buffer;
      mimeType = normalizeMime(mp.file.mimeType || fields.mimeType || "");
    }
  } else {
    try {
      const parsed = JSON.parse(rawResult.buffer.toString("utf8") || "{}");
      fields = parsed && typeof parsed === "object" ? parsed : {};
    } catch (_) {
      sendJson(res, 400, {
        ok: false,
        error: "invalid_json",
        fallbackRecommended: true,
        autoClosure: false,
        needs_human_approval: true,
      });
      return;
    }
    if (typeof fields.audioBase64 === "string" && fields.audioBase64.trim()) {
      const cleanedB64 = fields.audioBase64.trim().replace(/^data:[^;,]+;base64,/i, "");
      audioBuffer = Buffer.from(cleanedB64, "base64");
    }
    mimeType = normalizeMime(fields.mimeType || "");
  }

  const companyId = String(fields.companyId || fields.tenantId || "").trim();
  if (!TENANT_ID_RE.test(companyId)) {
    if (audioBuffer) audioBuffer.fill(0);
    sendJson(res, 400, {
      ok: false,
      error: "tenant_required",
      message: "Valid companyId is required for tenant-scoped transcription.",
      fallbackRecommended: true,
      autoClosure: false,
      needs_human_approval: true,
    });
    return;
  }

  if (authUser.companyId && authUser.companyId !== companyId) {
    if (audioBuffer) audioBuffer.fill(0);
    sendJson(res, 403, {
      ok: false,
      error: "tenant_mismatch",
      message: "Token tenant does not match requested companyId.",
      fallbackRecommended: true,
      autoClosure: false,
      needs_human_approval: true,
    });
    return;
  }

  purgeExpiredReceipts();

  // Explicit deletion / purge handler for tenant receipt metadata
  if (fields.action === "purge") {
    if ((isProd || hasSupaAuth) && !authUser.companyId) {
      if (audioBuffer) audioBuffer.fill(0);
      sendJson(res, 403, {
        ok: false,
        error: "tenant_mismatch",
        message: "Token tenant claim is required to purge tenant receipts.",
        fallbackRecommended: true,
        autoClosure: false,
        needs_human_approval: true,
      });
      return;
    }
    const targetReceiptId = String(fields.receiptId || "").trim();
    let purgedCount = 0;
    for (const [id, receipt] of retentionReceipts.entries()) {
      if (receipt.companyId !== companyId) continue;
      if (targetReceiptId && id !== targetReceiptId) continue;
      retentionReceipts.delete(id);
      purgedCount += 1;
    }
    if (audioBuffer) audioBuffer.fill(0);
    sendJson(res, 200, {
      ok: true,
      action: "purge",
      purgedCount,
      tenant: { companyId },
      autoClosure: false,
      needs_human_approval: true,
    });
    return;
  }

  const consentGranted = fields.consent === true || String(fields.consent || "").toLowerCase() === "true";
  if (!consentGranted) {
    if (audioBuffer) audioBuffer.fill(0);
    sendJson(res, 403, {
      ok: false,
      error: "consent_required",
      message: "Explicit user consent (consent: true) is required before server transcription.",
      fallbackRecommended: true,
      autoClosure: false,
      needs_human_approval: true,
    });
    return;
  }

  if (!audioBuffer || audioBuffer.length === 0) {
    sendJson(res, 400, {
      ok: false,
      error: "empty_audio",
      message: "Audio payload is required.",
      fallbackRecommended: true,
      autoClosure: false,
      needs_human_approval: true,
    });
    return;
  }

  if (audioBuffer.length > MAX_AUDIO_BYTES) {
    audioBuffer.fill(0);
    sendJson(res, 413, {
      ok: false,
      error: "payload_too_large",
      message: "Audio exceeds 2 MB limit.",
      fallbackRecommended: true,
      autoClosure: false,
      needs_human_approval: true,
    });
    return;
  }

  if (!ALLOWED_AUDIO_MIMES.has(mimeType)) {
    audioBuffer.fill(0);
    sendJson(res, 415, {
      ok: false,
      error: "unsupported_media_type",
      message: "Unsupported audio MIME type.",
      fallbackRecommended: true,
      autoClosure: false,
      needs_human_approval: true,
    });
    return;
  }

  if (!matchesAudioMagicBytes(audioBuffer, mimeType)) {
    audioBuffer.fill(0);
    sendJson(res, 415, {
      ok: false,
      error: "invalid_audio_signature",
      message: "Audio file signature does not match the declared audio MIME type.",
      fallbackRecommended: true,
      autoClosure: false,
      needs_human_approval: true,
    });
    return;
  }

  const openAiKey = String(env.OPENAI_API_KEY || "");
  const geminiKey = String(env.GEMINI_API_KEY || "");
  if (!openAiKey && !geminiKey) {
    audioBuffer.fill(0);
    sendJson(res, 503, {
      ok: false,
      error: "stt_unconfigured",
      message: "Server transcription is not configured; using browser dictation / manual text fallback.",
      fallbackRecommended: true,
      autoClosure: false,
      needs_human_approval: true,
    });
    return;
  }

  const siteId = sanitizeSiteId(fields.siteId);
  const lang = String(fields.lang || fields.language || "en-US").trim().slice(0, 16);
  const ttlSeconds = clampTtlSeconds(fields.retentionHours);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);

  let rawTranscript = "";
  let provider = "";

  try {
    if (openAiKey) {
      const form = new FormData();
      form.append("model", String(env.STT_MODEL || "whisper-1"));
      const isoLang = lang.split("-")[0].toLowerCase();
      if (/^[a-z]{2}$/.test(isoLang)) form.append("language", isoLang);
      const blob = new Blob([audioBuffer], { type: mimeType });
      form.append("file", blob, `hazard.${mimeToExtension(mimeType)}`);
      const resp = await fetchImpl("https://api.openai.com/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: `Bearer ${openAiKey}` },
        body: form,
        signal: controller.signal,
      });
      if (!resp.ok) {
        sendJson(res, 502, {
          ok: false,
          error: "stt_upstream_error",
          fallbackRecommended: true,
          autoClosure: false,
          needs_human_approval: true,
        });
        return;
      }
      const data = await resp.json();
      rawTranscript = String((data && data.text) || "").trim();
      provider = "openai";
    } else {
      const model = String(env.GEMINI_STT_MODEL || env.GEMINI_MODEL || "gemini-3.5-flash-lite");
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`;
      const resp = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: "Transcribe the spoken construction hazard report verbatim. Return plain text only." },
                { inline_data: { mime_type: mimeType, data: audioBuffer.toString("base64") } },
              ],
            },
          ],
        }),
        signal: controller.signal,
      });
      if (!resp.ok) {
        sendJson(res, 502, {
          ok: false,
          error: "stt_upstream_error",
          fallbackRecommended: true,
          autoClosure: false,
          needs_human_approval: true,
        });
        return;
      }
      const data = await resp.json();
      const cand = data && data.candidates && data.candidates[0];
      const parts = cand && cand.content && cand.content.parts;
      rawTranscript = Array.isArray(parts)
        ? parts.map((p) => String((p && p.text) || "")).join(" ").trim()
        : "";
      provider = "gemini";
    }
  } catch (_) {
    sendJson(res, 504, {
      ok: false,
      error: "stt_timeout",
      fallbackRecommended: true,
      autoClosure: false,
      needs_human_approval: true,
    });
    return;
  } finally {
    clearTimeout(timeout);
    // Immediate raw-audio purge: zero out in-memory buffer so raw audio is never retained.
    if (audioBuffer) audioBuffer.fill(0);
  }

  const nowMs = Date.now();
  const rawAudioPurgedAt = new Date(nowMs).toISOString();
  const metadataExpiresAt = new Date(nowMs + ttlSeconds * 1000).toISOString();
  const receiptId = `stt_${crypto.randomUUID()}`;
  retentionReceipts.set(receiptId, {
    receiptId,
    companyId,
    userId: authUser.userId,
    siteId,
    createdAt: rawAudioPurgedAt,
    expiresAt: metadataExpiresAt,
    ttlSeconds,
    rawAudioStored: false,
    rawAudioPurgedAt,
  });

  const safeTranscript = scrubPii(rawTranscript).slice(0, 2000);
  sendJson(res, 200, {
    ok: true,
    transcript: safeTranscript,
    language: lang,
    provider,
    tenant: { companyId, siteId },
    retention: {
      rawAudioStored: false,
      rawAudioPurgedAt,
      metadataTtlSeconds: ttlSeconds,
      metadataExpiresAt,
      receiptId,
    },
    autoClosure: false,
    needs_human_approval: true,
    requiresManualReview: true,
  });
}
