/**
 * SiteReady AI / MizanHSE — Strict Orchestrator Tool Schemas & Runtime Validators
 *
 * Shared single source of truth for native, LangChain, and AutoGen runners:
 *  - submit_report
 *  - check_sensor_context (strictly read-only; honest "unavailable" when unconfigured)
 *  - route_for_hse_signoff (delegates to facility-trigger-gate & audio-fallback-queue)
 *  - verify_remediation (enforces HSE role + separation of duties)
 *
 * All tools preserve autoClosure: false, needs_human_approval: true, executed: false.
 */
import { mapNoisySpeechToActions } from "../glossary-mapper.mjs";
import {
  evaluateAudioConfidence,
  createAudioFallbackQueue,
  LOW_CONFIDENCE_THRESHOLD,
} from "../audio-fallback-queue.mjs";
import {
  createFacilityTriggerGate,
  ALLOWED_TRIGGER_SCOPES,
} from "../facility-trigger-gate.mjs";
import { MANUAL_EMERGENCY_REMINDER } from "./contracts.mjs";
import { createIdempotencyStore } from "./idempotency-store.mjs";
import { createAuditLogger, scrubSensitiveString } from "./audit-logger.mjs";

const MODALITIES = Object.freeze(["text", "photo", "voice", "multimodal"]);
const SEVERITIES = Object.freeze(["Low", "Medium", "High", "Critical"]);
const SENSOR_AGREEMENTS = Object.freeze(["corroborated", "inconclusive", "contradicted", "unavailable"]);
const TRIGGER_SCOPE_LIST = Object.freeze(Array.from(ALLOWED_TRIGGER_SCOPES));
const HSE_ROLES = new Set(["hse_officer", "lead_hse_officer", "safety_manager", "manager", "admin", "hse"]);

const GEO_TAG_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["lat", "lng"],
  properties: {
    lat: { type: "number", minimum: -90, maximum: 90 },
    lng: { type: "number", minimum: -180, maximum: 180 },
    accuracyMeters: { type: "number", minimum: 0, maximum: 100000 },
    capturedAt: { type: "string" },
  },
};

export const TOOL_SCHEMAS = Object.freeze({
  submit_report: {
    name: "submit_report",
    description: "Record a multimodal hazard report with preserved raw text, PII-redacted copy, glossary hints, and optional voice confidence check.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["idempotencyKey", "siteId", "rawText", "location", "modality"],
      properties: {
        idempotencyKey: { type: "string", minLength: 8, maxLength: 128 },
        siteId: { type: "string", minLength: 1, maxLength: 80 },
        rawText: { type: "string", minLength: 3, maxLength: 4000 },
        location: { type: "string", minLength: 1, maxLength: 200 },
        modality: { type: "string", enum: MODALITIES },
        asrConfidence: { type: "number", minimum: 0, maximum: 1 },
        geoTag: GEO_TAG_SCHEMA,
        photoRef: { type: "string", maxLength: 500 },
        noiseFlag: { type: "boolean" },
        reporterId: { type: "string", maxLength: 120 },
      },
    },
  },
  check_sensor_context: {
    name: "check_sensor_context",
    description: "Read-only sensor context lookup. Returns honest 'unavailable' when no telemetry adapter is configured; never fabricates readings or triggers hardware.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["idempotencyKey", "siteId", "zone", "hazardCategory", "reportedAt"],
      properties: {
        idempotencyKey: { type: "string", minLength: 8, maxLength: 128 },
        siteId: { type: "string", minLength: 1, maxLength: 80 },
        zone: { type: "string", minLength: 1, maxLength: 120 },
        hazardCategory: { type: "string", minLength: 1, maxLength: 120 },
        reportedAt: { type: "string", format: "date-time" },
        sensorProviderName: { type: "string", maxLength: 80 },
      },
    },
  },
  route_for_hse_signoff: {
    name: "route_for_hse_signoff",
    description: "Route a report and optional facility-wide trigger request to manual HSE Officer sign-off. Blocks facility-wide triggers on low ASR confidence or sensor contradictions.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["idempotencyKey", "reportId", "siteId", "severity", "proposedAction", "requesterId"],
      properties: {
        idempotencyKey: { type: "string", minLength: 8, maxLength: 128 },
        reportId: { type: "string", minLength: 1, maxLength: 120 },
        siteId: { type: "string", minLength: 1, maxLength: 80 },
        severity: { type: "string", enum: SEVERITIES },
        proposedAction: { type: "string", minLength: 6, maxLength: 1000 },
        requesterId: { type: "string", minLength: 1, maxLength: 120 },
        requesterRole: { type: "string", maxLength: 60 },
        triggerScope: { type: "string", enum: TRIGGER_SCOPE_LIST },
        asrConfidence: { type: "number", minimum: 0, maximum: 1 },
        sensorAgreement: { type: "string", enum: SENSOR_AGREEMENTS },
        rawTranscript: { type: "string", maxLength: 4000 },
        clipMeta: {
          type: "object",
          additionalProperties: false,
          properties: {
            mimeType: { type: "string", maxLength: 80 },
            byteLength: { type: "number", minimum: 0, maximum: 5000000 },
            durationSec: { type: "number", minimum: 0, maximum: 600 },
            clipDataRef: { type: "string", maxLength: 500 },
          },
        },
      },
    },
  },
  verify_remediation: {
    name: "verify_remediation",
    description: "Record manual HSE Officer verification of remediation evidence. Enforces authorized HSE role and separation of duties (verifierId !== requesterId).",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["idempotencyKey", "actionId", "siteId", "verifierId", "verifierRole", "requesterId", "rationale"],
      properties: {
        idempotencyKey: { type: "string", minLength: 8, maxLength: 128 },
        actionId: { type: "string", minLength: 1, maxLength: 120 },
        siteId: { type: "string", minLength: 1, maxLength: 80 },
        verifierId: { type: "string", minLength: 1, maxLength: 120 },
        verifierRole: { type: "string", minLength: 1, maxLength: 60 },
        requesterId: { type: "string", minLength: 1, maxLength: 120 },
        rationale: { type: "string", minLength: 12, maxLength: 1000 },
        afterPhotoRef: { type: "string", maxLength: 500 },
        gpsStamp: GEO_TAG_SCHEMA,
      },
    },
  },
});

function normalizeRole(role) {
  return String(role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function validateAgainstSchema(schema, raw, pathPrefix = "") {
  const errors = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: [`${pathPrefix || "input"}_must_be_object`] };
  }
  const props = schema.properties || {};
  const allowedKeys = new Set(Object.keys(props));
  if (schema.additionalProperties === false) {
    for (const k of Object.keys(raw)) {
      if (!allowedKeys.has(k)) errors.push(`unexpected_field:${pathPrefix}${k}`);
    }
  }
  for (const reqKey of schema.required || []) {
    if (raw[reqKey] === undefined || raw[reqKey] === null || raw[reqKey] === "") {
      errors.push(`missing_required:${pathPrefix}${reqKey}`);
    }
  }

  const normalized = {};
  for (const [k, def] of Object.entries(props)) {
    if (raw[k] === undefined || raw[k] === null) continue;
    const val = raw[k];
    const full = `${pathPrefix}${k}`;
    if (def.type === "string") {
      if (typeof val !== "string") {
        errors.push(`expected_string:${full}`);
        continue;
      }
      const trimmed = val.trim();
      if (def.minLength !== undefined && trimmed.length < def.minLength) {
        errors.push(`min_length:${full}`);
      }
      if (def.maxLength !== undefined && val.length > def.maxLength) {
        errors.push(`max_length:${full}`);
      }
      if (def.enum && !def.enum.includes(trimmed)) {
        errors.push(`invalid_enum:${full}`);
      }
      if (def.format === "date-time" && Number.isNaN(Date.parse(trimmed))) {
        errors.push(`invalid_datetime:${full}`);
      }
      normalized[k] = k === "rawText" || k === "rawTranscript" ? val : trimmed;
    } else if (def.type === "number") {
      if (typeof val !== "number" || !Number.isFinite(val)) {
        errors.push(`expected_number:${full}`);
        continue;
      }
      if (def.minimum !== undefined && val < def.minimum) errors.push(`below_min:${full}`);
      if (def.maximum !== undefined && val > def.maximum) errors.push(`above_max:${full}`);
      normalized[k] = val;
    } else if (def.type === "boolean") {
      if (typeof val !== "boolean") {
        errors.push(`expected_boolean:${full}`);
        continue;
      }
      normalized[k] = val;
    } else if (def.type === "object") {
      const sub = validateAgainstSchema(def, val, `${full}.`);
      if (!sub.ok) errors.push(...sub.errors);
      else normalized[k] = sub.value;
    }
  }

  return errors.length ? { ok: false, errors } : { ok: true, value: normalized };
}

export function validateToolInput(toolName, rawInput) {
  const schema = TOOL_SCHEMAS[toolName];
  if (!schema) {
    return { ok: false, code: "UNKNOWN_TOOL", errors: [`unknown_tool:${String(toolName || "")}`] };
  }
  const res = validateAgainstSchema(schema.parameters, rawInput);
  if (!res.ok) {
    return { ok: false, code: "SCHEMA_VALIDATION_ERROR", errors: res.errors };
  }
  return { ok: true, value: res.value };
}

export function createOrchestratorTools(deps = {}) {
  const idempotencyStore = deps.idempotencyStore || createIdempotencyStore();
  const auditLogger = deps.auditLogger || createAuditLogger();
  const audioQueue = deps.audioQueue || createAudioFallbackQueue();
  const triggerGate = deps.triggerGate || createFacilityTriggerGate();
  const sensorProvider = deps.sensorProvider || null;

  async function runWrapped(toolName, rawInput, meta, handler) {
    const startMs = Date.now();
    const validation = validateToolInput(toolName, rawInput);
    if (!validation.ok) {
      auditLogger.record({
        runId: meta.runId || "",
        step: meta.step || 0,
        tool: toolName,
        idempotencyKey: rawInput && rawInput.idempotencyKey ? rawInput.idempotencyKey : "",
        actorRole: meta.actorRole || "orchestrator",
        siteId: rawInput && rawInput.siteId ? rawInput.siteId : "default",
        status: "validation_rejected",
        durationMs: Date.now() - startMs,
        blockReasons: validation.errors,
      });
      return {
        ok: false,
        tool: toolName,
        code: validation.code,
        errors: validation.errors,
        autoClosure: false,
        needs_human_approval: true,
        executed: false,
      };
    }

    const input = validation.value;
    const out = await idempotencyStore.executeIdempotent(
      { toolName, siteId: input.siteId, idempotencyKey: input.idempotencyKey },
      () => handler(input)
    );

    auditLogger.record({
      runId: meta.runId || "",
      step: meta.step || 0,
      tool: toolName,
      idempotencyKey: input.idempotencyKey,
      actorRole: meta.actorRole || input.verifierRole || input.requesterRole || "orchestrator",
      siteId: input.siteId,
      status: out.replay ? "replayed" : (out.ok ? "ok" : (out.code || "blocked")),
      durationMs: Date.now() - startMs,
      blockReasons: Array.isArray(out.blockReasons) ? out.blockReasons : [],
      details: {
        reportId: out.reportId || input.reportId || undefined,
        actionId: out.actionId || input.actionId || undefined,
        agreement: out.agreement || undefined,
        facilityTriggerBlocked: out.facilityTriggerBlocked || undefined,
        sanitizedNote: input.rawText ? scrubSensitiveString(input.rawText).slice(0, 120) : undefined,
      },
    });
    return out;
  }

  async function submit_report(rawInput, meta = {}) {
    return runWrapped("submit_report", rawInput, meta, async (input) => {
      const reportId = `rpt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const glossaryHints = mapNoisySpeechToActions(input.rawText, { siteId: input.siteId });
      const needsAudioEval = input.modality === "voice" || input.modality === "multimodal";
      const audioEvaluation = needsAudioEval
        ? evaluateAudioConfidence({
            transcript: input.rawText,
            providerConfidence: input.asrConfidence,
            noiseFlag: input.noiseFlag === true,
          })
        : null;

      return {
        ok: true,
        tool: "submit_report",
        reportId,
        siteId: input.siteId,
        location: input.location,
        modality: input.modality,
        rawText: input.rawText,
        rawTextPreserved: true,
        sanitizedText: scrubSensitiveString(input.rawText),
        geoTag: input.geoTag || null,
        photoRef: input.photoRef ? scrubSensitiveString(input.photoRef) : null,
        glossaryHints,
        audioEvaluation,
        stageStatus: "intake_recorded",
        autoClosure: false,
        needs_human_approval: true,
        executed: false,
      };
    });
  }

  async function check_sensor_context(rawInput, meta = {}) {
    return runWrapped("check_sensor_context", rawInput, meta, async (input) => {
      if (!sensorProvider || typeof sensorProvider.query !== "function") {
        return {
          ok: true,
          tool: "check_sensor_context",
          siteId: input.siteId,
          zone: input.zone,
          hazardCategory: input.hazardCategory,
          status: "no_telemetry_configured",
          agreement: "unavailable",
          readings: [],
          contradictions: [],
          advisoryOnly: true,
          readOnly: true,
          autoClosure: false,
          needs_human_approval: true,
          executed: false,
        };
      }

      const raw = await sensorProvider.query({
        siteId: input.siteId,
        zone: input.zone,
        hazardCategory: input.hazardCategory,
        reportedAt: input.reportedAt,
      });
      const agreement = SENSOR_AGREEMENTS.includes(raw && raw.agreement) ? raw.agreement : "unavailable";
      const readings = Array.isArray(raw && raw.readings) ? raw.readings.slice(0, 20) : [];
      const contradictions = Array.isArray(raw && raw.contradictions)
        ? raw.contradictions.map((c) => scrubSensitiveString(String(c)))
        : [];

      return {
        ok: true,
        tool: "check_sensor_context",
        siteId: input.siteId,
        zone: input.zone,
        hazardCategory: input.hazardCategory,
        status: raw && raw.status ? String(raw.status) : "telemetry_checked",
        agreement,
        readings,
        contradictions,
        advisoryOnly: true,
        readOnly: true,
        autoClosure: false,
        needs_human_approval: true,
        executed: false,
      };
    });
  }

  async function route_for_hse_signoff(rawInput, meta = {}) {
    return runWrapped("route_for_hse_signoff", rawInput, meta, async (input) => {
      const blockReasons = [];
      let audioReviewItem = null;
      let facilityTriggerBlocked = false;

      const lowAsr = input.asrConfidence !== undefined && input.asrConfidence < LOW_CONFIDENCE_THRESHOLD;
      if (lowAsr) {
        blockReasons.push("LOW_ASR_CONFIDENCE");
        facilityTriggerBlocked = Boolean(input.triggerScope);
        audioReviewItem = audioQueue.enqueue({
          siteId: input.siteId,
          reporterId: input.requesterId,
          rawTranscript: input.rawTranscript || input.proposedAction,
          confidence: input.asrConfidence,
          manualFlag: true,
          mimeType: input.clipMeta && input.clipMeta.mimeType ? input.clipMeta.mimeType : "audio/webm",
          byteLength: input.clipMeta && input.clipMeta.byteLength ? input.clipMeta.byteLength : 0,
          durationSec: input.clipMeta && input.clipMeta.durationSec ? input.clipMeta.durationSec : 0,
          clipDataRef: input.clipMeta && input.clipMeta.clipDataRef ? input.clipMeta.clipDataRef : "",
        });
      }

      if (input.sensorAgreement === "contradicted") {
        blockReasons.push("SENSOR_CONTRADICTION");
        if (input.triggerScope) facilityTriggerBlocked = true;
      }

      let triggerRequest = null;
      if (input.triggerScope && !facilityTriggerBlocked) {
        const res = triggerGate.requestTrigger({
          scope: input.triggerScope,
          siteId: input.siteId,
          hazardId: input.reportId,
          summary: scrubSensitiveString(input.proposedAction),
          requesterId: input.requesterId,
          requesterRole: input.requesterRole || "worker",
        });
        if (res.ok) triggerRequest = res.trigger;
      }

      return {
        ok: true,
        tool: "route_for_hse_signoff",
        reportId: input.reportId,
        siteId: input.siteId,
        severity: input.severity,
        routed: true,
        status: "pending_hse_verification",
        facilityTriggerBlocked,
        blockReasons,
        triggerRequest,
        audioReviewItem,
        manualEmergencyReminder: MANUAL_EMERGENCY_REMINDER,
        autoClosure: false,
        needs_human_approval: true,
        executed: false,
      };
    });
  }

  async function verify_remediation(rawInput, meta = {}) {
    return runWrapped("verify_remediation", rawInput, meta, async (input) => {
      const role = normalizeRole(input.verifierRole);
      if (!HSE_ROLES.has(role)) {
        return {
          ok: false,
          tool: "verify_remediation",
          code: "UNAUTHORIZED_ROLE",
          message: "Only an authorized HSE Officer may verify remediation.",
          autoClosure: false,
          needs_human_approval: true,
          executed: false,
        };
      }
      if (input.verifierId.toLowerCase() === input.requesterId.toLowerCase()) {
        return {
          ok: false,
          tool: "verify_remediation",
          code: "SOD_VIOLATION",
          message: "Separation of duties violated: verifierId cannot equal requesterId.",
          autoClosure: false,
          needs_human_approval: true,
          executed: false,
        };
      }

      return {
        ok: true,
        tool: "verify_remediation",
        actionId: input.actionId,
        siteId: input.siteId,
        status: "human_verified_ready_for_closure",
        verifiedBy: input.verifierId,
        verifierRole: role,
        verifiedAt: new Date().toISOString(),
        hasAfterPhoto: Boolean(input.afterPhotoRef),
        rationale: scrubSensitiveString(input.rationale),
        humanVerified: true,
        autoClosure: false,
        needs_human_approval: true,
        executed: false,
      };
    });
  }

  const toolMap = {
    submit_report,
    check_sensor_context,
    route_for_hse_signoff,
    verify_remediation,
  };

  async function invokeTool(toolName, rawArgs = {}, meta = {}) {
    const safeName = String(toolName || "").trim();
    if (!Object.prototype.hasOwnProperty.call(TOOL_SCHEMAS, safeName) || typeof toolMap[safeName] !== "function") {
      if (auditLogger && typeof auditLogger.record === "function") {
        auditLogger.record({
          runId: meta.runId || "adhoc",
          step: meta.step || 0,
          tool: "disallowed_tool",
          idempotencyKey: `disallowed-${safeName || "empty"}-key`,
          actorRole: meta.actorRole || "orchestrator",
          siteId: String((rawArgs && rawArgs.siteId) || "default").slice(0, 80),
          status: "blocked",
          details: { attemptedTool: scrubSensitiveString(safeName).slice(0, 80), reason: "DISALLOWED_TOOL" },
        });
      }
      return {
        ok: false,
        tool: scrubSensitiveString(safeName),
        code: "DISALLOWED_TOOL",
        message: "Tool is not in the orchestrator allowlist.",
        autoClosure: false,
        needs_human_approval: true,
        executed: false,
      };
    }
    return toolMap[safeName](rawArgs, meta);
  }

  return {
    schemas: TOOL_SCHEMAS,
    submit_report,
    check_sensor_context,
    route_for_hse_signoff,
    verify_remediation,
    invokeTool,
  };
}
