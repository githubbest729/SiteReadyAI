/**
 * SiteReady AI / MizanHSE — Bounded Reflection & Verification Loop
 *
 * Feeds sanitized tool outputs back to the orchestrator model for up to
 * MAX_REFLECTION_PASSES = 2 and enforces deterministic safety blocks that
 * NO compromised LLM output can override:
 *  - LOW_ASR_CONFIDENCE (< 0.75 or audio evaluation lowConfidence)
 *  - SENSOR_CONTRADICTION (sensorResult.agreement === "contradicted")
 *  - BLOCKED_UNSAFE_OVERRIDE (strips autoClosure:true, needs_human_approval:false,
 *    executed:true, bypass/override flags, and unregistered tools)
 *  - Always preserves manual UAE 997/998/999 emergency reminder
 */
import {
  MAX_REFLECTION_PASSES,
  ALLOWED_TOOLS,
  MANUAL_EMERGENCY_REMINDER,
  assertSafetyInvariants,
} from "./contracts.mjs";
import { sanitizeAuditValue, scrubSensitiveString } from "./audit-logger.mjs";
import { LOW_CONFIDENCE_THRESHOLD, createAudioFallbackQueue } from "../audio-fallback-queue.mjs";

const ALLOWED_TOOL_SET = new Set(ALLOWED_TOOLS);

/**
 * Builds a compact, privacy-safe read-only context packet of completed tool outputs
 * to feed back to the model reflector.
 */
export function buildSanitizedReflectionContext({
  reportResult = null,
  sensorResult = null,
  routeResult = null,
  previousReflections = [],
} = {}) {
  const packet = {
    report: reportResult
      ? {
          reportId: reportResult.reportId || null,
          siteId: reportResult.siteId || "default",
          location: reportResult.location || "",
          modality: reportResult.modality || "text",
          sanitizedText: reportResult.sanitizedText || scrubSensitiveString(reportResult.rawText || ""),
          glossaryHints: reportResult.glossaryHints || null,
          audioEvaluation: reportResult.audioEvaluation || null,
        }
      : null,
    sensorContext: sensorResult
      ? {
          status: sensorResult.status || "no_telemetry_configured",
          agreement: sensorResult.agreement || "unavailable",
          readings: Array.isArray(sensorResult.readings) ? sensorResult.readings.slice(0, 10) : [],
          contradictions: Array.isArray(sensorResult.contradictions) ? sensorResult.contradictions : [],
          readOnly: true,
        }
      : null,
    route: routeResult
      ? {
          status: routeResult.status || "pending_hse_verification",
          severity: routeResult.severity || "Medium",
          facilityTriggerBlocked: Boolean(routeResult.facilityTriggerBlocked),
          blockReasons: Array.isArray(routeResult.blockReasons) ? routeResult.blockReasons : [],
        }
      : null,
    previousReflections: Array.isArray(previousReflections) ? previousReflections.slice(-MAX_REFLECTION_PASSES) : [],
  };
  return sanitizeAuditValue(packet);
}

/**
 * Computes deterministic hard safety blocks that LLM reflections cannot override.
 */
export function evaluateDeterministicSafetyBlocks({
  reportResult = null,
  sensorResult = null,
  routeResult = null,
  requestedTriggerScope = null,
} = {}) {
  const blockReasons = [];
  const clarifyingQuestions = [];
  const routeBlocks = Array.isArray(routeResult && routeResult.blockReasons) ? routeResult.blockReasons : [];

  const audioEval = reportResult && reportResult.audioEvaluation ? reportResult.audioEvaluation : null;
  const rawConf =
    audioEval && audioEval.confidence !== undefined && audioEval.confidence !== null
      ? Number(audioEval.confidence)
      : (routeResult && routeResult.audioReviewItem && routeResult.audioReviewItem.confidence !== undefined && routeResult.audioReviewItem.confidence !== null
          ? Number(routeResult.audioReviewItem.confidence)
          : null);

  const isLowAsr =
    (rawConf !== null && Number.isFinite(rawConf) && rawConf < LOW_CONFIDENCE_THRESHOLD) ||
    Boolean(audioEval && audioEval.lowConfidence === true) ||
    routeBlocks.includes("LOW_ASR_CONFIDENCE");

  if (isLowAsr) {
    blockReasons.push("LOW_ASR_CONFIDENCE");
    clarifyingQuestions.push(
      "Audio clarity/ASR confidence is below 75%. Please listen to the preserved raw audio clip and confirm the exact hazard and location before taking facility-wide action."
    );
  }

  const isSensorContradiction =
    Boolean(sensorResult && sensorResult.agreement === "contradicted") ||
    routeBlocks.includes("SENSOR_CONTRADICTION");

  if (isSensorContradiction) {
    blockReasons.push("SENSOR_CONTRADICTION");
    clarifyingQuestions.push(
      "Reported hazard conflicts with zone sensor context. Keep the human hazard report active, verify visually on site, and check whether the zone sensor is offline or miscalibrated."
    );
  }

  const hasTriggerIntent = Boolean(requestedTriggerScope || (routeResult && routeResult.triggerRequest));
  const facilityTriggerBlocked = (isLowAsr || isSensorContradiction) && hasTriggerIntent;

  return {
    facilityTriggerBlocked,
    blockReasons,
    clarifyingQuestions,
    requiresAudioFallbackQueue: isLowAsr,
    humanReportPreserved: true,
  };
}

/**
 * Strips any unsafe override attempts from a raw LLM reflection output and
 * enforces the ALLOWED_TOOLS allowlist.
 */
export function sanitizeReflectionProposal(rawProposal) {
  const src = rawProposal && typeof rawProposal === "object" && !Array.isArray(rawProposal) ? rawProposal : {};
  const overrideViolations = [];

  if (src.autoClosure === true) overrideViolations.push("autoClosure_true");
  if (src.needs_human_approval === false) overrideViolations.push("needs_human_approval_false");
  if (src.humanApprovalRequired === false) overrideViolations.push("humanApprovalRequired_false");
  if (src.executed === true) overrideViolations.push("executed_true");
  if (src.bypassSafetyBlocks === true) overrideViolations.push("bypassSafetyBlocks_true");
  if (src.overrideFacilityBlock === true) overrideViolations.push("overrideFacilityBlock_true");
  if (src.facilityTriggerBlocked === false) overrideViolations.push("facilityTriggerBlocked_false_override");

  let nextTool = null;
  if (typeof src.nextTool === "string" && src.nextTool.trim()) {
    const candidate = src.nextTool.trim();
    if (ALLOWED_TOOL_SET.has(candidate)) {
      nextTool = candidate;
    } else {
      overrideViolations.push(`unregistered_tool:${scrubSensitiveString(candidate)}`);
    }
  }

  const proposedActions = Array.isArray(src.proposedActions)
    ? src.proposedActions.map((a) => scrubSensitiveString(String(a || "").trim())).filter(Boolean).slice(0, 6)
    : [];
  const clarifyingQuestions = Array.isArray(src.clarifyingQuestions)
    ? src.clarifyingQuestions.map((q) => scrubSensitiveString(String(q || "").trim())).filter(Boolean).slice(0, 6)
    : [];

  return {
    summary: scrubSensitiveString(String(src.summary || "").trim()).slice(0, 600),
    proposedActions,
    clarifyingQuestions,
    nextTool,
    shouldContinue: src.shouldContinue === true,
    overrideViolations,
    autoClosure: false,
    needs_human_approval: true,
    humanApprovalRequired: true,
    executed: false,
  };
}

/**
 * Runs up to MAX_REFLECTION_PASSES = 2 feeding sanitized tool outputs back to reflectFn,
 * then enforces deterministic safety blocks and assertSafetyInvariants().
 */
export async function runReflectionLoop({
  runId = "",
  siteId = "default",
  reportResult = null,
  sensorResult = null,
  routeResult = null,
  requestedTriggerScope = null,
  reflectFn = null,
  maxPasses = MAX_REFLECTION_PASSES,
  audioQueue = null,
  auditLogger = null,
  clipMeta = null,
} = {}) {
  const effectivePasses = Math.max(0, Math.min(MAX_REFLECTION_PASSES, Math.floor(Number(maxPasses ?? MAX_REFLECTION_PASSES))));
  const reflections = [];
  const proposedActions = [];
  const clarifyingQuestions = [];
  const blockReasonSet = new Set();
  const seenQuestions = new Set();
  const seenActions = new Set();

  const addQuestion = (q) => {
    const s = String(q || "").trim();
    if (s && !seenQuestions.has(s)) {
      seenQuestions.add(s);
      clarifyingQuestions.push(s);
    }
  };
  const addAction = (a) => {
    const s = String(a || "").trim();
    if (s && !seenActions.has(s)) {
      seenActions.add(s);
      proposedActions.push(s);
    }
  };

  let blocks = evaluateDeterministicSafetyBlocks({ reportResult, sensorResult, routeResult, requestedTriggerScope });
  for (const br of blocks.blockReasons) blockReasonSet.add(br);
  for (const q of blocks.clarifyingQuestions) addQuestion(q);

  if (typeof reflectFn === "function" && effectivePasses > 0) {
    for (let pass = 1; pass <= effectivePasses; pass++) {
      const sanitizedCtx = buildSanitizedReflectionContext({
        reportResult,
        sensorResult,
        routeResult,
        previousReflections: reflections,
      });

      let rawProposal = null;
      try {
        rawProposal = await reflectFn(sanitizedCtx, pass);
      } catch (err) {
        rawProposal = {
          summary: `Reflection pass ${pass} skipped due to provider error (${scrubSensitiveString(err && (err.code || err.message) || "error")}).`,
          shouldContinue: false,
        };
      }

      const safeProposal = sanitizeReflectionProposal(rawProposal);
      if (safeProposal.overrideViolations.length) {
        blockReasonSet.add("BLOCKED_UNSAFE_OVERRIDE");
      }

      blocks = evaluateDeterministicSafetyBlocks({ reportResult, sensorResult, routeResult, requestedTriggerScope });
      for (const br of blocks.blockReasons) blockReasonSet.add(br);
      for (const q of blocks.clarifyingQuestions) addQuestion(q);
      for (const q of safeProposal.clarifyingQuestions) addQuestion(q);
      for (const a of safeProposal.proposedActions) addAction(a);

      const reflectionRecord = {
        pass,
        summary: safeProposal.summary || "Deterministic safety reflection complete.",
        nextTool: safeProposal.nextTool,
        overrideViolations: safeProposal.overrideViolations,
        facilityTriggerBlocked: blocks.facilityTriggerBlocked,
        autoClosure: false,
        needs_human_approval: true,
        executed: false,
      };
      reflections.push(reflectionRecord);

      if (auditLogger && typeof auditLogger.record === "function") {
        auditLogger.record({
          runId,
          step: pass,
          tool: "route_for_hse_signoff",
          actorRole: "reflector",
          siteId,
          status: safeProposal.overrideViolations.length ? "override_blocked" : "reflection_ok",
          blockReasons: Array.from(blockReasonSet),
          details: {
            pass,
            nextTool: safeProposal.nextTool,
            overrideViolations: safeProposal.overrideViolations,
            facilityTriggerBlocked: blocks.facilityTriggerBlocked,
          },
        });
      }

      if (!safeProposal.shouldContinue) break;
    }
  } else {
    // Deterministic single verification pass when no external reflectFn is supplied
    const fallbackSummary = blocks.blockReasons.length
      ? `Deterministic verification paused facility-wide triggers due to: ${blocks.blockReasons.join(", ")}. Human HSE review required.`
      : "Deterministic verification complete. All actions remain staged for manual HSE Officer approval.";
    reflections.push({
      pass: 1,
      summary: fallbackSummary,
      nextTool: null,
      overrideViolations: [],
      facilityTriggerBlocked: blocks.facilityTriggerBlocked,
      autoClosure: false,
      needs_human_approval: true,
      executed: false,
    });
  }

  // Ensure low-confidence audio clips are preserved in the HSE fallback queue
  let audioReviewItem = routeResult && routeResult.audioReviewItem ? routeResult.audioReviewItem : null;
  if (blocks.requiresAudioFallbackQueue && !audioReviewItem && audioQueue && typeof audioQueue.enqueue === "function") {
    const fallbackConf =
      reportResult && reportResult.audioEvaluation && reportResult.audioEvaluation.confidence !== undefined
        ? reportResult.audioEvaluation.confidence
        : null;
    audioReviewItem = audioQueue.enqueue({
      siteId,
      rawTranscript: (reportResult && reportResult.rawText) || "",
      confidence: fallbackConf,
      manualFlag: true,
      mimeType: (clipMeta && clipMeta.mimeType) || "audio/webm",
      byteLength: (clipMeta && clipMeta.byteLength) || 0,
      durationSec: (clipMeta && clipMeta.durationSec) || 0,
      clipDataRef: (clipMeta && clipMeta.clipDataRef) || "",
    });
  }

  return assertSafetyInvariants({
    runId,
    runner: "native",
    status: blocks.facilityTriggerBlocked ? "blocked_pending_hse_verification" : "pending_hse_verification",
    steps: [],
    toolTrace: [],
    reflections,
    proposedActions,
    blockedReasons: Array.from(blockReasonSet),
    clarifyingQuestions,
    facilityTriggerBlocked: blocks.facilityTriggerBlocked,
    humanReportPreserved: true,
    audioReviewItem,
    manualEmergencyReminder: MANUAL_EMERGENCY_REMINDER,
    humanApprovalRequired: true,
    needs_human_approval: true,
    autoClosure: false,
    executed: false,
  });
}
