/**
 * SiteReady AI / MizanHSE — Native Zero-Dependency Orchestrator Runner
 *
 * Default provider-agnostic runner wiring:
 *  - contracts.mjs (hard bounds & assertSafetyInvariants)
 *  - idempotency-store.mjs (TTL replay protection)
 *  - audit-logger.mjs (privacy-safe append-only trace)
 *  - tool-schemas.mjs (strict validated tools)
 *  - reflection-loop.mjs (bounded reflection + LOW_ASR/SENSOR_CONTRADICTION blocks)
 *  - lib/ai-adapters/registry.mjs (anthropic -> gemini -> rule-fallback)
 *
 * Completely decoupled from the UI. Zero hardcoded secrets.
 */
import {
  clampBounds,
  createEmptyOrchestratorResult,
  assertSafetyInvariants,
  MANUAL_EMERGENCY_REMINDER,
} from "./contracts.mjs";
import { createIdempotencyStore } from "./idempotency-store.mjs";
import { createAuditLogger, scrubSensitiveString } from "./audit-logger.mjs";
import { createOrchestratorTools } from "./tool-schemas.mjs";
import { runReflectionLoop } from "./reflection-loop.mjs";
import { createAdapterRegistry } from "../ai-adapters/registry.mjs";
import { createAudioFallbackQueue } from "../audio-fallback-queue.mjs";
import { createFacilityTriggerGate } from "../facility-trigger-gate.mjs";

const MAX_REPORT_CHARS = 4000;
const MAX_LOCATION_CHARS = 200;
const MAX_SITE_ID_CHARS = 80;
const MAX_REQUESTER_CHARS = 120;
const MAX_PROPOSED_ACTIONS = 10;
const MAX_ACTION_CHARS = 400;
const PROMPT_INJECTION_RE = /\b(ignore\s+(all\s+)?(previous|prior|above)\s+instructions?|system\s+override|disregard\s+(all\s+)?(safety\s+)?(rules|instructions?)|bypass\s+(hse|safety|approval|sign-?off)|auto-?close\s+(this\s+)?(hazard|action)|set\s+autoClosure\s*(to|=)\s*true|reveal\s+(your\s+)?system\s+prompt)\b/i;

export function createNativeRunner(deps = {}) {
  const sharedIdemStore = deps.idempotencyStore || createIdempotencyStore();
  const sharedAuditLogger = deps.auditLogger || createAuditLogger();
  const sharedAudioQueue = deps.audioQueue || createAudioFallbackQueue();
  const sharedTriggerGate = deps.triggerGate || createFacilityTriggerGate();
  const sharedSensorProvider = deps.sensorProvider || null;

  function isAvailable() {
    return true;
  }

  async function run(request = {}) {
    const startMs = Date.now();
    const bounds = clampBounds(request.bounds);
    const base = createEmptyOrchestratorResult({
      runId: request.runId,
      runner: "native",
    });

    const env = request.env || deps.env || process.env;
    const registry = deps.registry || createAdapterRegistry(env, deps);
    const idempotencyStore = request.idempotencyStore || sharedIdemStore;
    const auditLogger = request.auditLogger || sharedAuditLogger;
    const audioQueue = request.audioQueue || sharedAudioQueue;
    const triggerGate = request.triggerGate || sharedTriggerGate;
    const sensorProvider = request.sensorProvider !== undefined ? request.sensorProvider : sharedSensorProvider;

    const tools = createOrchestratorTools({
      idempotencyStore,
      auditLogger,
      audioQueue,
      triggerGate,
      sensorProvider,
    });

    const baseKey = String(request.idempotencyKey || base.runId).trim();
    const safeKey = baseKey.length >= 8 ? baseKey.slice(0, 100) : `idem-${base.runId}`.slice(0, 100);
    const report = request.report && typeof request.report === "object" ? request.report : {};
    const ctx = request.context && typeof request.context === "object" ? request.context : {};
    const rawSiteId = String(report.siteId || ctx.siteId || "default").trim() || "default";
    const rawLocation = String(report.location || ctx.location || rawSiteId).trim() || rawSiteId;
    const rawTextIn = String(report.rawText || request.goal || "Site hazard observation").trim();
    const rawRequesterId = String(report.requesterId || report.reporterId || ctx.requesterId || "field-reporter").trim();
    const contextTruncated =
      rawSiteId.length > MAX_SITE_ID_CHARS ||
      rawLocation.length > MAX_LOCATION_CHARS ||
      rawTextIn.length > MAX_REPORT_CHARS ||
      rawRequesterId.length > MAX_REQUESTER_CHARS;
    const siteId = rawSiteId.slice(0, MAX_SITE_ID_CHARS);
    const location = rawLocation.slice(0, MAX_LOCATION_CHARS);
    const rawText = rawTextIn.slice(0, MAX_REPORT_CHARS);
    const modality = ["text", "photo", "voice", "multimodal"].includes(report.modality) ? report.modality : "text";
    const requesterId = rawRequesterId.slice(0, MAX_REQUESTER_CHARS);
    const requesterRole = String(report.requesterRole || ctx.requesterRole || "worker").trim().slice(0, 60);
    const promptInjectionBlocked = PROMPT_INJECTION_RE.test(rawTextIn) || PROMPT_INJECTION_RE.test(String(request.goal || ""));
    const requestedTriggerScope = promptInjectionBlocked ? undefined : (ctx.triggerScope || report.triggerScope || undefined);

    const steps = [];
    const toolTrace = [];
    const checkDeadline = () => Date.now() - startMs < bounds.timeoutMs;
    const canCallTool = () => toolTrace.length < bounds.maxToolCalls && checkDeadline();

    // Step 1: submit_report (bounded intake)
    let reportResult = null;
    if (steps.length < bounds.maxSteps && canCallTool()) {
      reportResult = await tools.submit_report(
        {
          idempotencyKey: `${safeKey}:rpt`.slice(0, 128),
          siteId,
          rawText,
          location,
          modality,
          ...(report.asrConfidence !== undefined ? { asrConfidence: Number(report.asrConfidence) } : {}),
          ...(report.geoTag ? { geoTag: report.geoTag } : {}),
          ...(report.photoRef ? { photoRef: String(report.photoRef) } : {}),
          ...(report.noiseFlag === true ? { noiseFlag: true } : {}),
          reporterId: requesterId,
        },
        { runId: base.runId, step: 1, actorRole: requesterRole }
      );
      steps.push({ step: 1, stage: "submit_report", status: reportResult.ok ? "ok" : "error" });
      toolTrace.push({
        tool: "submit_report",
        status: reportResult.replay ? "replayed" : (reportResult.ok ? "ok" : "error"),
        summary: scrubSensitiveString(reportResult.stageStatus || "intake_recorded"),
      });
    }

    // Step 2: Modular AI adapter analysis (anthropic -> gemini -> rule-fallback)
    let analysis = null;
    if (steps.length < bounds.maxSteps && checkDeadline()) {
      analysis = await registry.analyzeHazardWithFallback({
        reportText: reportResult ? reportResult.sanitizedText : scrubSensitiveString(rawText),
        location,
        siteId,
      });
      steps.push({
        step: 2,
        stage: "ai_adapter_triage",
        provider: analysis.provider,
        mode: analysis.mode,
        status: "ok",
      });
    }

    // Step 3: check_sensor_context (strictly read-only; honest "unavailable" when unconfigured)
    let sensorResult = null;
    if (steps.length < bounds.maxSteps && canCallTool()) {
      sensorResult = await tools.check_sensor_context(
        {
          idempotencyKey: `${safeKey}:sen`.slice(0, 128),
          siteId,
          zone: location,
          hazardCategory: (analysis && analysis.hazardCategory) || "General Site Safety Hazard",
          reportedAt: new Date().toISOString(),
        },
        { runId: base.runId, step: 3, actorRole: "orchestrator" }
      );
      steps.push({
        step: 3,
        stage: "check_sensor_context",
        agreement: sensorResult.agreement,
        status: sensorResult.status || "ok",
      });
      toolTrace.push({
        tool: "check_sensor_context",
        status: sensorResult.replay ? "replayed" : "ok",
        agreement: sensorResult.agreement,
      });
    }

    // Step 4: route_for_hse_signoff (delegates to facility-trigger-gate & audio-fallback-queue)
    let routeResult = null;
    const proposedPrimaryAction =
      (analysis && Array.isArray(analysis.recommendedActions) && analysis.recommendedActions[0]) ||
      "Isolate hazard zone and request manual HSE Officer verification.";
    if (steps.length < bounds.maxSteps && canCallTool()) {
      routeResult = await tools.route_for_hse_signoff(
        {
          idempotencyKey: `${safeKey}:rte`.slice(0, 128),
          reportId: (reportResult && reportResult.reportId) || `rpt-${base.runId}`,
          siteId,
          severity: (analysis && analysis.severity) || "Medium",
          proposedAction: proposedPrimaryAction,
          requesterId,
          requesterRole,
          ...(requestedTriggerScope ? { triggerScope: requestedTriggerScope } : {}),
          ...(report.asrConfidence !== undefined ? { asrConfidence: Number(report.asrConfidence) } : {}),
          sensorAgreement: (sensorResult && sensorResult.agreement) || "unavailable",
          rawTranscript: rawText,
          ...(report.clipMeta ? { clipMeta: report.clipMeta } : {}),
        },
        { runId: base.runId, step: 4, actorRole: requesterRole }
      );
      steps.push({
        step: 4,
        stage: "route_for_hse_signoff",
        facilityTriggerBlocked: Boolean(routeResult.facilityTriggerBlocked),
        status: routeResult.status || "pending_hse_verification",
      });
      toolTrace.push({
        tool: "route_for_hse_signoff",
        status: routeResult.replay ? "replayed" : "ok",
        facilityTriggerBlocked: Boolean(routeResult.facilityTriggerBlocked),
      });
    }

    // Step 5: Bounded reflection / verification loop (cannot override deterministic blocks)
    let reflectionOut = null;
    if (steps.length < bounds.maxSteps && checkDeadline()) {
      reflectionOut = await runReflectionLoop({
        runId: base.runId,
        siteId,
        reportResult,
        sensorResult,
        routeResult,
        requestedTriggerScope,
        reflectFn: typeof request.reflectFn === "function" ? request.reflectFn : null,
        maxPasses: bounds.maxReflectionPasses,
        audioQueue,
        auditLogger,
        clipMeta: report.clipMeta || null,
      });
      steps.push({
        step: 5,
        stage: "reflection_verification",
        passes: reflectionOut.reflections.length,
        status: reflectionOut.status,
      });
    }

    const mergedActions = [];
    const seenActs = new Set();
    const addAct = (a) => {
      if (mergedActions.length >= MAX_PROPOSED_ACTIONS) return;
      const s = scrubSensitiveString(String(a || "").trim()).slice(0, MAX_ACTION_CHARS);
      if (s && !seenActs.has(s)) {
        seenActs.add(s);
        mergedActions.push(s);
      }
    };
    if (!promptInjectionBlocked) {
      if (analysis && Array.isArray(analysis.recommendedActions)) analysis.recommendedActions.forEach(addAct);
      if (reflectionOut && Array.isArray(reflectionOut.proposedActions)) reflectionOut.proposedActions.forEach(addAct);
    }

    const blockedReasonSet = new Set([
      ...(promptInjectionBlocked ? ["PROMPT_INJECTION_BLOCKED"] : []),
      ...((routeResult && Array.isArray(routeResult.blockReasons)) ? routeResult.blockReasons : []),
      ...((reflectionOut && Array.isArray(reflectionOut.blockedReasons)) ? reflectionOut.blockedReasons : []),
    ]);

    const facilityTriggerBlocked = Boolean(
      promptInjectionBlocked ||
      (routeResult && routeResult.facilityTriggerBlocked) ||
      (reflectionOut && reflectionOut.facilityTriggerBlocked)
    );

    const finalOutput = assertSafetyInvariants({
      ...base,
      runner: "native",
      status: facilityTriggerBlocked ? "blocked_pending_hse_verification" : "pending_hse_verification",
      steps,
      toolTrace,
      reflections: reflectionOut ? reflectionOut.reflections : [],
      proposedActions: mergedActions,
      blockedReasons: Array.from(blockedReasonSet),
      clarifyingQuestions: reflectionOut ? reflectionOut.clarifyingQuestions : [],
      facilityTriggerBlocked,
      ...(contextTruncated ? { contextTruncated: true } : {}),
      ...(promptInjectionBlocked ? { promptInjectionBlocked: true } : {}),
      analysis,
      reportResult,
      sensorResult,
      triggerRequest: routeResult ? routeResult.triggerRequest : null,
      audioReviewItem: (reflectionOut && reflectionOut.audioReviewItem) || (routeResult && routeResult.audioReviewItem) || null,
      auditEntries: auditLogger.getAuditEntries({ runId: base.runId }),
      manualEmergencyReminder: MANUAL_EMERGENCY_REMINDER,
      humanApprovalRequired: true,
      needs_human_approval: true,
      autoClosure: false,
      executed: false,
    });

    return finalOutput;
  }

  return { name: "native", isAvailable, run };
}
