/**
 * Human-in-the-Loop Verification Gate for Facility-Wide Triggers.
 * No facility-wide stop-work, muster, evacuation advisory, or utility isolation
 * trigger can proceed without authorized HSE Officer verification, separation of duties
 * (approver !== requester), completed checklist, and written rationale.
 */

export const ALLOWED_TRIGGER_SCOPES = new Set([
  "stop_work_zone",
  "site_wide_evacuation_advisory",
  "emergency_muster_alert",
  "utility_isolation_advisory",
]);

const HSE_APPROVER_ROLES = new Set(["hse_officer", "lead_hse_officer", "safety_manager", "manager", "admin", "hse"]);
const MANUAL_EMERGENCY_REMINDER = "Active emergency? Call UAE Civil Defence 997, Ambulance 998, or Police 999 immediately.";

function normalizeRole(role) {
  return String(role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}

export function createFacilityTriggerGate(initialRequests = []) {
  const requests = new Map();
  for (const r of Array.isArray(initialRequests) ? initialRequests : []) {
    if (r && r.triggerId) requests.set(r.triggerId, { ...r });
  }

  function requestTrigger(input = {}) {
    const scope = String(input.scope || "").trim();
    if (!ALLOWED_TRIGGER_SCOPES.has(scope)) {
      return { ok: false, code: "INVALID_SCOPE", message: "Unsupported facility-wide trigger scope." };
    }
    const summary = String(input.summary || "").trim();
    if (summary.length < 8) {
      return { ok: false, code: "INVALID_SUMMARY", message: "Trigger summary (min 8 chars) is required." };
    }
    const triggerId = String(input.triggerId || `trg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
    const record = {
      triggerId,
      scope,
      siteId: String(input.siteId || "default"),
      hazardId: String(input.hazardId || ""),
      summary,
      requesterId: String(input.requesterId || "field-reporter").trim(),
      requesterRole: normalizeRole(input.requesterRole || "worker"),
      geoTag: input.geoTag || null,
      status: "pending_hse_verification",
      executed: false,
      createdAt: new Date().toISOString(),
      verifiedBy: null,
      verifiedAt: null,
      rationale: null,
      checklist: null,
      manualEmergencyReminder: MANUAL_EMERGENCY_REMINDER,
      autoClosure: false,
      needs_human_approval: true,
    };
    requests.set(triggerId, record);
    return { ok: true, trigger: { ...record } };
  }

  function verifyAndApproveTrigger(triggerId, approval = {}) {
    const record = requests.get(triggerId);
    if (!record) {
      return { ok: false, code: "NOT_FOUND", message: "Trigger request not found." };
    }
    if (record.status !== "pending_hse_verification") {
      return { ok: false, code: "ALREADY_DECIDED", message: `Trigger already ${record.status}.` };
    }

    const approverRole = normalizeRole(approval.approverRole);
    if (!HSE_APPROVER_ROLES.has(approverRole)) {
      return { ok: false, code: "UNAUTHORIZED_ROLE", message: "Only an authorized HSE Officer can approve facility-wide triggers." };
    }

    const approverId = String(approval.approverId || "").trim();
    if (!approverId) {
      return { ok: false, code: "APPROVER_REQUIRED", message: "Approver identity is required." };
    }
    if (approverId.toLowerCase() === record.requesterId.toLowerCase()) {
      return { ok: false, code: "SOD_VIOLATION", message: "Separation of duties violated: approver cannot be the requester." };
    }

    const cl = approval.checklist || {};
    if (!cl.hazardVerified || !cl.scopeConfirmed || !cl.emergencyServicesNotifiedIfActive) {
      return {
        ok: false,
        code: "CHECKLIST_INCOMPLETE",
        message: "All three HSE verification checklist items must be confirmed before approval.",
      };
    }

    const rationale = String(approval.rationale || "").trim();
    if (rationale.length < 12) {
      return { ok: false, code: "RATIONALE_REQUIRED", message: "Written verification rationale (min 12 chars) is required." };
    }

    const updated = {
      ...record,
      status: "approved_ready_for_dispatch",
      executed: false, // Manual human dispatch still required — never auto-triggers hardware
      verifiedBy: approverId,
      verifierRole: approverRole,
      verifiedAt: new Date().toISOString(),
      rationale,
      checklist: {
        hazardVerified: true,
        scopeConfirmed: true,
        emergencyServicesNotifiedIfActive: true,
      },
      autoClosure: false,
      needs_human_approval: true,
    };
    requests.set(triggerId, updated);
    return { ok: true, trigger: { ...updated } };
  }

  function rejectTrigger(triggerId, rejection = {}) {
    const record = requests.get(triggerId);
    if (!record) {
      return { ok: false, code: "NOT_FOUND", message: "Trigger request not found." };
    }
    const approverRole = normalizeRole(rejection.approverRole);
    if (!HSE_APPROVER_ROLES.has(approverRole)) {
      return { ok: false, code: "UNAUTHORIZED_ROLE", message: "Only an authorized HSE Officer can reject facility-wide triggers." };
    }
    const rationale = String(rejection.rationale || "").trim();
    if (rationale.length < 6) {
      return { ok: false, code: "RATIONALE_REQUIRED", message: "Rejection rationale (min 6 chars) is required." };
    }

    const updated = {
      ...record,
      status: "rejected",
      executed: false,
      verifiedBy: String(rejection.approverId || "hse-officer"),
      verifierRole: approverRole,
      verifiedAt: new Date().toISOString(),
      rationale,
      autoClosure: false,
      needs_human_approval: true,
    };
    requests.set(triggerId, updated);
    return { ok: true, trigger: { ...updated } };
  }

  function listAll() {
    return Array.from(requests.values()).map((r) => ({ ...r }));
  }

  return { requestTrigger, verifyAndApproveTrigger, rejectTrigger, listAll };
}
