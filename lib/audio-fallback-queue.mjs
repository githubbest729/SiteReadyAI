/**
 * Low-Confidence Audio Fallback Queue
 * Preserves raw audio clip metadata/reference for manual HSE Officer review.
 * Never auto-approves, never auto-closes, and never dispatches facility-wide triggers.
 */
import { mapNoisySpeechToActions } from "./glossary-mapper.mjs";

export const LOW_CONFIDENCE_THRESHOLD = 0.75;
const HSE_ROLES = new Set(["hse_officer", "lead_hse_officer", "safety_manager", "manager", "admin", "hse"]);

function normalizeRole(role) {
  return String(role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}

/**
 * Evaluates whether a recorded voice report requires manual HSE audio review.
 */
export function evaluateAudioConfidence(input = {}) {
  const transcript = String(input.transcript || "").trim();
  const providerConfidence = input.providerConfidence !== undefined && input.providerConfidence !== null && input.providerConfidence !== ""
    ? Number(input.providerConfidence)
    : null;
  const reasons = [];

  if (providerConfidence !== null && Number.isFinite(providerConfidence) && providerConfidence < LOW_CONFIDENCE_THRESHOLD) {
    reasons.push(`provider_confidence_below_${LOW_CONFIDENCE_THRESHOLD}`);
  }
  if (input.noiseFlag === true) {
    reasons.push("high_ambient_noise_flagged");
  }
  if (input.manualFlag === true) {
    reasons.push("manual_hse_review_requested");
  }
  if (!transcript) {
    reasons.push("empty_transcript");
  } else if (transcript.length < 12) {
    reasons.push("short_fragmented_transcript");
  } else {
    const words = transcript.match(/[\p{L}\p{N}]+/gu) || [];
    const alphaNumChars = words.join("").length;
    if (transcript.length > 0 && alphaNumChars / transcript.length < 0.45) {
      reasons.push("high_non_word_ratio");
    }
  }

  const flagged = reasons.length > 0;
  return {
    lowConfidence: flagged,
    queueRequired: flagged,
    threshold: LOW_CONFIDENCE_THRESHOLD,
    confidence: providerConfidence !== null && Number.isFinite(providerConfidence)
      ? Math.max(0, Math.min(1, providerConfidence))
      : null,
    reasons,
    autoClosure: false,
    needs_human_approval: true,
  };
}

/**
 * Creates an in-memory low-confidence audio review queue storing raw clips for HSE review.
 */
export function createAudioFallbackQueue(initialItems = []) {
  const items = new Map();
  for (const it of Array.isArray(initialItems) ? initialItems : []) {
    if (it && it.clipId) items.set(it.clipId, { ...it });
  }

  function enqueue(entry = {}) {
    const clipId = String(entry.clipId || `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
    const rawTranscript = String(entry.rawTranscript || entry.transcript || "");
    const siteId = String(entry.siteId || "default");
    const evaluation = evaluateAudioConfidence({
      transcript: rawTranscript,
      providerConfidence: entry.confidence,
      noiseFlag: entry.noiseFlag,
      manualFlag: entry.manualFlag !== undefined ? entry.manualFlag : true,
    });
    const glossaryHints = mapNoisySpeechToActions(rawTranscript, { siteId });

    const record = {
      clipId,
      siteId,
      reporterId: String(entry.reporterId || "field-worker"),
      mimeType: String(entry.mimeType || "audio/webm"),
      byteLength: Math.max(0, Number(entry.byteLength) || 0),
      durationSec: Math.max(0, Number(entry.durationSec) || 0),
      clipDataRef: String(entry.clipDataRef || ""),
      geoTag: entry.geoTag || null,
      rawTranscript,
      confidence: evaluation.confidence,
      reasons: evaluation.reasons,
      glossaryHints,
      status: "pending_hse_audio_review",
      createdAt: entry.createdAt || new Date().toISOString(),
      reviewedAt: null,
      reviewedBy: null,
      verifiedTranscript: null,
      rationale: null,
      autoClosure: false,
      needs_human_approval: true,
    };
    items.set(clipId, record);
    return { ...record };
  }

  function listPending() {
    return Array.from(items.values())
      .filter((it) => it.status === "pending_hse_audio_review")
      .map((it) => ({ ...it }));
  }

  function listAll() {
    return Array.from(items.values()).map((it) => ({ ...it }));
  }

  function reviewItem(clipId, decisionInput = {}) {
    const record = items.get(clipId);
    if (!record) {
      return { ok: false, code: "NOT_FOUND", message: "Audio review item not found." };
    }
    const role = normalizeRole(decisionInput.reviewerRole);
    if (!HSE_ROLES.has(role)) {
      return { ok: false, code: "UNAUTHORIZED_ROLE", message: "Only an authorized HSE Officer may review low-confidence audio clips." };
    }
    const decision = String(decisionInput.decision || "");
    const rationale = String(decisionInput.rationale || "").trim();
    if (decision !== "approve_to_draft" && decision !== "dismiss") {
      return { ok: false, code: "INVALID_DECISION", message: "Decision must be approve_to_draft or dismiss." };
    }
    if (decision === "dismiss" && rationale.length < 6) {
      return { ok: false, code: "RATIONALE_REQUIRED", message: "A brief rationale (min 6 chars) is required to dismiss an audio clip." };
    }

    const verifiedTranscript = decision === "approve_to_draft"
      ? String(decisionInput.verifiedTranscript || record.rawTranscript || "").trim()
      : null;

    const updated = {
      ...record,
      status: decision === "approve_to_draft" ? "approved_to_draft" : "dismissed",
      reviewedAt: new Date().toISOString(),
      reviewedBy: String(decisionInput.reviewerId || "hse-officer"),
      reviewerRole: role,
      verifiedTranscript,
      rationale: rationale || (decision === "approve_to_draft" ? "Reviewed and promoted to hazard draft." : ""),
      autoClosure: false,
      needs_human_approval: true,
    };
    items.set(clipId, updated);
    return { ok: true, item: { ...updated } };
  }

  return { enqueue, listPending, listAll, reviewItem };
}
