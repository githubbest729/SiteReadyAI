/**
 * Optional server-side escalation alert hook (Netlify function helper).
 *
 * Purpose: background notification for Critical or overdue items when no browser tab is open.
 * Guarantees:
 *  - Notification only. Never creates, closes, verifies or edits a corrective action.
 *  - Human HSE approval and closure gates are unchanged.
 *  - Runs only when ESCALATION_WEBHOOK_URL is configured; otherwise it is a no-op.
 *  - Sends only the minimum fields needed to route the alert (no site access codes, no PII beyond names already on the record).
 */

export const ESCALATION_LEVELS = ["Critical"];

// Pure: which items require an escalation alert. Overdue = open and past due date.
export function selectEscalations(items, nowMs = Date.now()) {
  const list = Array.isArray(items) ? items : [];
  return list
    .filter((a) => a && a.status !== "Verified Closed")
    .map((a) => {
      const dueMs = Date.parse(a.dueDate || "");
      const overdue = !isNaN(dueMs) && dueMs < nowMs;
      const critical = ESCALATION_LEVELS.indexOf(a.priority) !== -1;
      return { id: String(a.id || ""), priority: String(a.priority || ""), status: String(a.status || ""), dueDate: String(a.dueDate || ""), overdue, critical, siteLocation: String(a.siteLocation || "").slice(0, 120) };
    })
    .filter((e) => e.critical || e.overdue);
}

// Pure: build the webhook body. Contains ids, priority, status, due date and location only.
export function buildEscalationPayload(escalations, source = "siteready-scheduled-monitoring", nowIso = new Date().toISOString()) {
  return {
    source: source,
    generatedAt: nowIso,
    humanApprovalRequired: true,
    autoClosure: false,
    count: escalations.length,
    items: escalations,
    message: "Critical or overdue corrective actions need HSE officer review. No action was closed automatically.",
  };
}

// Sends the alert when a webhook is configured. Returns a status object; never throws.
export async function sendEscalationAlert(items, env = process.env, fetchImpl = fetch) {
  const url = String(env.ESCALATION_WEBHOOK_URL || "").trim();
  const escalations = selectEscalations(items);
  if (!url) return { sent: false, reason: "ESCALATION_WEBHOOK_URL not set", count: escalations.length };
  if (escalations.length === 0) return { sent: false, reason: "no critical or overdue items", count: 0 };
  if (!/^https:\/\//.test(url)) return { sent: false, reason: "webhook must be https", count: escalations.length };
  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildEscalationPayload(escalations)),
    });
    return { sent: res.ok === true, status: res.status, count: escalations.length, reason: res.ok ? "" : "webhook HTTP " + res.status };
  } catch (err) {
    return { sent: false, reason: "webhook unreachable", count: escalations.length };
  }
}
