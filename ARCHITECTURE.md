# ARCHITECTURE.md — SiteReady AI Technical Architecture

**Audience:** Judges, evaluators, and technical reviewers
**Scope:** End-to-end system design, data flow, JSON schemas, fallback rules, privacy, and failure modes
**Version:** 2.0.0 (v2 — Real AI Agent)

---

## 1. Architecture Overview

SiteReady AI is a single-agent, human-supervised safety system. One agent
handles each hazard report through a fixed workflow. It classifies the hazard
with Claude Haiku 4.5 (via a Vercel serverless function). If the AI is
unavailable, it falls back to a deterministic rule engine and says so.

**Important: the four Command Center roles** (Safety Intelligence, Corrective
Action, Safety Monitoring, Compliance Intelligence) are structured tools and
stages inside this one supervised agent. They are **not** four autonomous
agents. None of them can act alone. Each step's output goes to a human HSE
officer, who approves, edits or rejects it. No role creates or closes an action
without a human decision.

**Live endpoint:** `https://sitereadyai.vercel.app/api/analyze`
(absolute HTTPS URL, the only value the GitHub Pages build should use). Current
status: the live endpoint answers `{"action":"probe"}` with HTTP 200 and `ok:true` (verified 5 Dec 2026).

```
                              ┌──────────────────────────────┐
                              │   Worker Hazard Input        │
                              │  (free-text + optional location)│
                              └──────────────┬─────────────┘
                                             ▼
┌──────────────────────────────────────────────────────────────┐
│  Frontend Harness (Validation & Privacy Filter)              │
│  • Sanitizes free-text input                                │
│  • Enforces minimal-data rule: only hazard text + location  │
│  • Clears any PII-like fields before sending                 │
└──────────────────────────────┬───────────────────────────────┘
                               ▼
┌──────────────────────────────────────────────────────────────┐
│  Vercel Serverless Function (/api/analyze)                  │
│  • Calls Claude Haiku 4.5 via server-side env vars          │
│  • Parses schema-strict response (JSON)                      │
│  • Returns: { hazardCategory, severity, confidence,          │
│             recommendedActions }                            │
└──────────────────────────────┬───────────────────────────────┘
        │                   │ (fallback if AI unavailable)
        ▼                   ▼
┌──────────────┐    ┌──────────────────────────────┐
│ Claude Haiku │    │ Deterministic Rule Engine    │
│ (Live AI)    │    │ (replaces AI if API failure) │
└──────┬───────┘    └──────────────────────────────┘
       │
       ▼
┌──────────────────────────────────────────────────────────────┐
│  Confidence & Scope Gate                                     │
│  • confidence < 75%  →  ESCALATION warning                   │
│  • outOfScope → true  →  ESCALATION warning                  │
│  • Officer must ACKNOWLEDGE before proceeding                │
└──────────────────────────────────────────────────────────────┘
                               ▼
┌──────────────────────────────────────────────────────────────┐
│  Mandatory Human HSE Officer Approval                        │
│  • Officer reviews suggested action                          │
│  • Officer edits/approves/rejects                            │
│  • Officer sets due date & category                          │
└──────────────────────────────────────────────────────────────┘
                               ▼
┌──────────────────────────────────────────────────────────────┐
│  Corrective Action Creation & Closure                        │
│  • Action record saved to localStorage                       │
│  • Officer manually verifies and closes                      │
└──────────────────────────────────────────────────────────────┘
                               ▼
┌──────────────────────────────────────────────────────────────┐
│  LocalStorage Immutable Audit Log                            │
│  • Timestamped entries for every transition                  │
│  • Officer name + action + status                            │
│  • Exportable JSON (workflow-log.json)                       │
└──────────────────────────────────────────────────────────────┘
```
+-------------------------------------------------------------------+
| Client Shell (EN/AR + Offline Rules + Local Storage / Supabase RLS) |
+---------------------------------+---------------------------------+
                                  | HTTPS (PII-scrubbed payload)
                                  v
+-------------------------------------------------------------------+
| Vercel Serverless APIs (api/*.mjs)                                |
|  - /api/analyze (Claude Haiku 4.5 primary, Gemini 3.5 Flash-Lite f/b) |
|  - /api/agent   (Bounded <= 5-step ReAct safety loop)            |
|  - /api/monitor (Read-only health & overdue escalation check)     |
|  - /api/health  | /api/ready  | /api/version                      |
+---------------------------------+---------------------------------+
                                  |
                                  v
+-------------------------------------------------------------------+
| Mandatory Human-in-the-Loop (HITL) Gate & Audit Trail             |
|  - autoClosure: false | humanApprovalRequired: true               |
|  - HSE Officer approves/edits/rejects & verifies closure          |
+-------------------------------------------------------------------+
---

## 2. Frontend Harness & Privacy Filter

The UI is a single-page app (`index.html` + `app.js` + `styles.css`) that runs
entirely in the browser. The **Frontend Harness** enforces two non-negotiable
rules:

### 2.1 Validation
- Hazard input is trimmed, stripped of HTML tags, and length-limited (≤ 2000 chars).
- Location field is optional; if provided it must be a short free-text tag (≤ 120 chars).
- Recommended actions from the AI are length-limited and sanitized.
- No value in any rendering path is trusted — all DOM output is escaped.

### 2.2 Privacy filter (data-minimization)
- The **only** data sent to the AI endpoint is:
  ```json
  { "reportText": "...", "location": "optional-short-tag" }
  ```
- **No worker PII** (name, email, phone, role, site name, etc.) is ever sent to
  the AI. The app deliberately does not collect or transmit these fields.
- `localStorage` holds the operational data (hazards, actions, settings, audit
  trail) on the user's device by default. Nothing leaves the browser unless the
  user chooses one of these two paths:
  1. **Live AI hop** (when connected): the hazard text, location and officer name (`reporter`) go to the Vercel function.
  2. **Optional signed-in Supabase sync**: records and audit events are stored in that user's cloud account, protected by RLS.
- The user can **Export** the workflow log (JSON) or **Wipe** all data at any time.

---

## 3. JSON Input/Output Schema

### 3.1 AI Function Request (from frontend harness)

```json
{
  "reportText": "Exposed electrical cable near the main diesel generator at zone B",
  "location": "zone-b-diesel-generator"
}
```

| Field | Type | Required | Notes |
|---|---|---|---|
| `reportText` | string | yes | Free-text hazard description (≤ 2000 chars) |
| `location` | string | no | Optional short tag (≤ 120 chars) |

### 3.2 Claude Haiku 4.5 Response (server-side) — JSON

The function parses the model's output into a **schema-strict** JSON object.
If parsing fails, the function returns `{ ok: false, message, latency_ms }` and
the frontend falls back to the rule engine.

```json
{
  "ok": true,
  "hazardCategory": "Electrical Hazard",
  "severity": "Critical",
  "confidence": 0.90,
  "escalation": false,
  "outOfScope": false,
  "recommendedActions": [
    "Install lockout/tagout procedure for the main diesel generator area",
    "Report exposed cable to facilities maintenance within 24 hours",
    "Post temporary high-visibility barrier around the work zone"
  ],
  "summary": "Exposed electrical cable near the main diesel generator requires immediate corrective action. Critical risk of electrical shock or fire."
}
```

| Field | Type | Description |
|---|---|---|
| `ok` | boolean | `true` if the response was successfully parsed |
| `hazardCategory` | string | Normalized hazard category (e.g. "Electrical Hazard", "Fall Hazard") |
| `severity` | string | One of: "Critical", "High", "Medium", "Low" |
| `confidence` | number | 0–1 confidence score |
| `escalation` | boolean | `true` if confidence < 75% or outOfScope |
| `outOfScope` | boolean | `true` if the prompt is out of the AI's domain |
| `recommendedActions` | string[] | 2–5 fix-up tasks |
| `summary` | string | Human-readable plain-English summary |

### 3.3 Rule Engine Fallback Response (same shape, deterministic)

When the AI function is unavailable, the frontend runs a deterministic rule
engine that returns the **same JSON schema** so the UI is identical either way:

```json
{
  "ok": true,
  "hazardCategory": "Uncategorized Hazard",
  "severity": "Medium",
  "confidence": 0.50,
  "escalation": true,
  "outOfScope": false,
  "recommendedActions": [
    "Report hazard to site safety officer immediately",
    "Isolate the hazard area until it can be formally assessed"
  ],
  "summary": "Rule engine detected a hazard but could not classify it with confidence. Escalation triggered."
}
```

> **Key principle:** the AI path and the fallback path produce identical JSON
> shapes. The UI cannot tell them apart except via the mode badge.

---

## 4. Fallback Rules & Trigger Conditions

The fallback rule engine activates under **any** of the following conditions:

| Condition | Trigger | Reaction |
|---|---|---|
| **AI function unreachable** | `fetch()` fails, `TypeError`, network error | Switch to rule engine; badge → "Fallback: Rule Engine" |
| **Non-200 HTTP response** | `HTTP 404`/`500` from `/api/analyze` | Switch to rule engine |
| **Malformed response** | JSON parse fails, missing required fields | Switch to rule engine |
| **Missing API key** | `ANTHROPIC_API_KEY` not set in Vercel env vars | Function returns `{ ok:false }`; frontend falls back |
| **Confidence too low** | `confidence < 0.75` | Keep AI result but open escalation gate |
| **Out of scope** | `outOfScope: true` | Keep AI result but open escalation gate |

### 4.1 Escalation gate (always on)
Regardless of whether the classification came from AI or the rule engine,
**any** of these conditions opens the escalation gate:
- `confidence < 0.75` (LIVE AI) OR rule engine returns `confidence: 0.50`
- `outOfScope: true` (AI) OR the rule engine detects an uncategorized hazard
- The officer must explicitly **Acknowledge & Continue** before creating an action.

---

## 5. Human Approval Gate (Mandatory)

Every action goes through a **mandatory human HSE officer approval** before it
can be created. The officer:

1. Reviews the suggested action(s) and summary.
2. Can **edit** the action text (free-text).
3. Can **approve** or **reject** the action.
4. If approved, sets a **due date** and **category** (e.g. "Electrical", "PPE").
5. If rejected, the workflow resets and the officer provides a reason.

The officer's decision is recorded in the audit log with:
- Officer name (from session/localStorage)
- ISO timestamp
- Action text, category, severity, and status

---

## 6. Corrective Action Creation & Closure

Once approved, the action becomes a **Corrective Action** record:

```json
{
  "id": "CA-0001",
  "actionText": "Install lockout/tagout procedure for the main diesel generator area",
  "category": "Electrical",
  "severity": "Critical",
  "status": "Open",
  "createdBy": "HSE Officer",
  "createdAt": "2026-12-01T10:30:00.000Z",
  "dueDate": "2026-12-08",
  "closureNote": null,
  "closedAt": null
}
```

### 6.1 Lifecycle
1. **Open** — action created after human approval.
2. **In Progress** — officer is working on it.
3. **Closed** — officer manually verifies and adds a `closureNote`.

Closure **must** be manually verified by the officer. A simple checkbox is
insufficient — the officer must add a note or photo reference.

---

## 7. LocalStorage Immutable Audit Log

Every state transition is written to `localStorage` under keys like
`siteready_audit_v1`. Entries are append-only (immutable once written).

```json
{
  "timestamp": "2026-12-01T10:30:00.000Z",
  "officer": "S. Haddad",
  "event": "analyze",
  "data": {
    "agent": "live-ai",
    "hazardCategory": "Electrical Hazard",
    "severity": "Critical",
    "confidence": 0.90
  }
}
```

| Event | Description |
|---|---|
| `report` | Hazard submitted |
| `analyze` | AI or rule engine analyzed the hazard |
| `escalation` | Officer acknowledged escalation gate |
| `create` | Action created after approval |
| `reject` | Officer rejected an action |
| `close` | Action closed with closure note |
| `export` | Workflow log exported |
| `wipe` | All data wiped |

An **Execution Log & Metrics** drawer shows the audit trail in real time.

---

## 8. Endpoint & Deployment Details

- **Function:** `api/analyze.mjs` (Vercel entry point) wrapping the shared handler in `netlify/functions/analyze.mjs`.
- **Model:** Claude Haiku 4.5 (`claude-haiku-4-5-20251001`) called via `ANTHROPIC_BASE_URL` + `ANTHROPIC_API_KEY`.
- **Env vars:** MUST stay server-side. No hardcoded keys in `app.js` or public assets.
- **Demo:** https://githubbest729.github.io/SiteReadyAI/ (GitHub Pages) holds the latest build.
- **Deploy:** the Vercel project serves the analysis function at `https://sitereadyai.vercel.app/api/analyze`. Redeploy it from this repository after changes; the app's probe needs the `probe` action to be present in the deployed build.
- **Scheduled monitoring:** `.github/workflows/scheduled-monitoring.yml` runs a read-only probe every 6 hours. Optional `ESCALATION_WEBHOOK_URL` (Vercel env var) enables Critical/overdue notifications through `escalation_check`. Notify-only: it never closes or edits actions.
- **Latest evaluation metrics (`docs/metrics.json`, 2026-12-05, Vercel commit `588fa74`):** **75 of 75 runs passed (100%)** across 25 scenarios × 3 runs against `https://sitereadyai.vercel.app/api/analyze` (25/25 scenarios passing 3/3); average latency **2,343 ms** (2.34 s); average estimated cost **$0.000638** per task.

---

## 9. Failure-Mode Mitigations

| Failure mode | Mitigation |
|---|---|
| **AI function down** | Fall back to deterministic rule engine; badge switches to "Fallback: Rule Engine" |
| **HTTP non-200** | Treat as failure; run rule engine |
| **JSON parse error** | Return `{ ok:false, message, latency_ms }`; frontend falls back |
| **Missing API key** | Clean structured error; fallback path keeps demo working |
| **Timeout** | 8-second request timeout surfaces retry option and falls back cleanly |
| **Stale cached files** | Versioned asset query strings and service worker shell updates apply fresh builds |
| **Empty/whitespace input** | Graceful validation error; no crash |
| **Out-of-scope prompt** | `outOfScope: true`; no fake action created; disclaimer shown |
| **Double-click submit** | `analyzeHazardBtn.disabled` prevents duplicate analysis |
| **Keyboard shortcut conflicts** | No global key bindings that could interfere with forms |

---

## 10. Summary of Non-Negotiables

1. **No hardcoded API keys** in public JS.
2. **Operational data stays in-browser** — only anonymized hazard text reaches the AI.
3. **Human approval is mandatory** for any action creation.
4. **Fallback is automatic and transparent** — no silent simulation.
5. **Audit log is immutable** and exportable.
6. **Fallback JSON shape matches AI JSON shape** — UI never knows the difference.
