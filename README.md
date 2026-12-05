# SiteReady AI — Dubai Chamber Create AI Agents Championship Entry

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Status](https://img.shields.io/badge/Version-2.0.0-brightgreen.svg)](README.md#agent-identity)
[![Live Demo](https://img.shields.io/badge/Demo-GitHub_Pages-059669.svg)](https://githubbest729.github.io/SiteReadyAI/)

> **Status:** the static GitHub Pages build is the canonical demo URL. The live Netlify
> analysis endpoint (`https://sitereadyai.netlify.app/.netlify/functions/analyze`) is the default
> for fresh browsers on GitHub Pages, so judges get live AI without entering a URL.

**Architecture v2 — Live AI + Automatic Fallback**: A single agent that runs a real AI loop (`Trigger -> Decision -> Tool/Data -> Human Approval -> Observable Result`) using a Netlify serverless function that calls **Claude Haiku 4.5**, with an automatic rule-engine fallback so the demo is always live and never a static simulation.

---

## 1. Agent Identity

| Field | Value |
|---|---|
| **Agent name** | SiteReady AI |
| **Version** | 2.0.0 (v2, Real AI Agent) |
| **Category** | Best Business AI Agent — site safety & HSE workflow assistant |
| **Domain** | Construction / industrial site safety (Dubai/Abu Dhabi site context) |
| **Interface** | Web UI (single-page app) + JSON API (`.netlify/functions/analyze`) |
| **Agent shape** | Single agent with two execution modes: **Live AI** and **Rule Engine fallback** |

---

## 2. Live Judge Demo + 3-Step Test

**Demo link:** https://githubbest729.github.io/SiteReadyAI/

> **Status:** the static GitHub Pages build is the canonical demo URL. The live Netlify
> analysis endpoint (`https://sitereadyai.netlify.app/.netlify/functions/analyze`) is the default
> for fresh browsers on GitHub Pages, so judges get live AI without entering a URL.

**3-step end-to-end test for judges (one real task):**

1. Open **Hazard Reports** and tap **Analyze**.
2. Paste a realistic construction hazard, e.g. *"Exposed electrical cable near the main diesel generator"*, and submit. The agent calls `/.netlify/functions/analyze` (Claude Haiku) and renders `hazardCategory`, `severity`, `confidence`, and recommended actions.
3. Verify the **Live AI: Claude Haiku** badge is visible (or **Fallback: Rule Engine** with an explicit notice if the function is not yet deployed), and open the **Execution Log & Metrics** drawer — an audit entry for `analyze` is recorded in localStorage.

> Judges testing against a non-deployed function will still see a **100%-transparent simulated fallback** with a badge, so the Live vs Simulated boundary is always visible.

---

## 3. Task, Trigger, and Step-by-Step Workflow

**Defined task:** Convert a free-text site hazard report into a structured safety assessment (hazard category, severity, confidence, recommended corrective actions) and, with HSE officer approval, create a corrective-action record. The whole loop is a single end-to-end task a judge can run in ~30 seconds.

**Trigger:** A user reports a hazard via the "Report a Hazard" step (free-text `description` + optional `location`).

**Workflow:**

1. **Report** — user submits a free-text hazard report and location.
2. **Analyze** — agent posts `{reportText, location}` to `/.netlify/functions/analyze` (live Claude Haiku); on failure, automatically falls back to the rule engine. Mode badge updates (Live/Fallback).
3. **Human Approval (Human Escalation)** — if confidence < 75% or `outOfScope`, an **ESCALATION** warning requires an explicit HSE Officer review/acknowledge before the action can be created.
4. **Create** — an action record is created with a suggested corrective action.
5. **Track** — corrective actions are tracked with status and due dates.
6. **Verify Closure** — an HSE officer manually verifies and closes the action.

---

## 4. Tools, Models, and Integrations

| Tool / Integration | Role | Status |
|---|---|---|
| `/.netlify/functions/analyze` (Netlify function) | AI analysis endpoint | **Live** (deployed — see Known Limitations for deploy status) |
| **Claude Haiku 4.5** (`claude-haiku-4-5-20251001`) | Inference for hazard analysis | **Live** via server-side env vars |
| Rule-based engine (vanilla JS) | Fallback classifier when AI is unavailable | **Live** (always runs as fallback) |
| `localStorage` (browser) | Audit trail + app data | Live |
| CSV export (client-side) | Export workflow log | Live |

**No hardcoded keys anywhere in public JS.** All credentials (`ANTHROPIC_API_KEY`, `ANTHROPIC_BASE_URL`) live in Netlify environment variables **server-side only**.

---

## 5. Data Sources

- **Domain ontology (live)**: construction/industrial safety taxonomy used to score the AI response (`hazardCategory`, `severity`, `confidence`).
- **Prototype sample data** (in `localStorage`): pre-seeded demo hazards, corrective actions, and settings for the Overview/Analytics views. Clearly marked **Demo Data** — replace with real site data in production.
- **Live AI**: hazard text and location are the only fields sent to the analysis endpoint.

---

## 6. Agent Shape

- **Single agent role** — one HSE hazard-assistant loop, but with explicit **Live AI** vs **Fallback Rule Engine** modes.
- **No mult-agent coordination at runtime** — the "two modes" are implemented as a mode switch inside the single agent loop (the fallback is automatic, not a hand-off between agents).
- **State persistence**: `localStorage` under a per-profile key scheme (`siteready_hazards_v1`, `siteready_corrective_actions_v1`, `siteready_settings_v1`, `siteready_audit_v1`).

---

## 7. Human Approval Points & Escalation Rules

| Point | Rule | How it shows |
|---|---|---|
| **HSE Escalation** | Live AI returns `confidence < 75`, `outOfScope === true`, High/Critical severity, **or** a Medium-or-higher spill, leak, diesel, fuel or chemical report | `#escalationWarningBox` — visible warning + **Acknowledge & Continue** button required before create |
| **Create gate** | Escalation not acknowledged | "Create" disabled until the officer acknowledges |
| **Audit gate** | Every transition | `localStorage` entry written for Report, Analyze, HSE Approve/Reject (with officer + ISO timestamp), Create, Track, Verify Closure |

**Escalation is automatic and transparent** — the badge shows whether the escalation path was reached by Live AI or by fallback.

---

## 8. Failure & Uncertainty Handling

- **AI unavailable** (no API key, timeout, non-200): `callAiAnalyze()` returns `null`, the app **automatically falls back** to the rule engine and the badge switches to **Fallback: Rule Engine**.
- **Missing API key** (configured server-side): returns a clean structured error `{ ok:false, message, latency_ms }` so the frontend falls back gracefully instead of a 500/blank page.
- **Out-of-scope prompts** (poem, joke, general knowledge): `outOfScope: true` with a clear disclaimer; no fake action is created.
- **Ambiguous reports** (e.g. "Maintenance work ongoing"): low-confidence classification with a low-confidence warning and escalation prompt.
- **No silent simulation** — every state transition is labeled (Live/Fallback badge) so judges can never mistake a simulated result for a live AI result.

---

## 9. Data Handling & Privacy Protections

- **Local by default**: hazards, actions, settings, and the audit trail are persisted in `localStorage` on the user's device. Nothing is uploaded unless a user signs in to the optional Supabase cloud sync, which then stores records and audit events in that user's cloud account (protected by row-level security).
- **Reduced data hop**: only the free-text hazard report and location are sent to the AI analysis endpoint. Names, access codes, and site/inspector IDs are not sent.
- **Data & Privacy Notice** (modal + footer): clearly states in-browser-only operation, the one-way AI hop, and one-click **Export** / **Wipe** controls.
- **One-click controls:** Export workflow-log.json, Wipe audit log, Export all data (JSON), Wipe all data — all in the UI.
- **Audit trail wording:** the execution log is an exportable, append-only in-app record. Entries are chained by hash so edits are detectable, and wiping is limited to Lead HSE Officer and HSE Inspector roles. It is not hardware- or server-enforced tamper-proof storage. Signed-in cloud sync keeps an additional copy.

---

## 10. Screenshots

| Screen | Image |
|---|---|
| **Overview — hazard table & action cards** | ![SiteReady AI Overview](docs/overview.png) |
| **Analytics — safety metrics & latency charts** | ![SiteReady AI Safety Analytics](docs/analytics.png) |

---

## Agentic Design & Scope

**Classification:** A single agent — not a multi-agent system. It runs one HSE
hazard-assistant loop with two execution modes: **Live AI** (Claude Haiku) and
**Rule Engine fallback** (deterministic rules when AI is unavailable).

**Fixed workflow (always the same order):**

1. **Trigger** — worker submits a free-text hazard report + optional location.
2. **Decision** — AI classifies hazard, estimates severity + confidence.
3. **Tool/Data** — hazard text + location are sent to the analysis endpoint;
   if the endpoint is unreachable, the fallback rule engine classifies instead.
4. **Human Approval** — if confidence < 75% or outOfScope, an escalation gate
   requires an HSE officer to acknowledge before any action is created.
5. **Observable Result** — an audit entry is written to `localStorage` for every
   transition (Report, Analyze, HSE Approve/Reject, Create, Track, Verify Closure).

**Harness-enforced limits:**
- **25 scenarios** in `scripts/run-evaluation.mjs` (15 standard hazards, 5
  ambiguous/low-confidence, 3 out-of-scope, 2 error/fallback).
- **No silent simulation** — every state transition is labeled Live/Fallback
  so judges can never mistake a simulated result for a live AI result.
- **Human approval gate** blocks action creation until the officer acknowledges.

**"Done when" check:**
- A live AI response is returned and parsed into `hazardCategory`, `severity`,
  `confidence`, `recommendedActions` (schema strict).
- An action record is created with a due date.
- A human HSE officer verifies and closes the action (closure noted).
- The audit trail shows the complete chain: analyze → approve → [escalate] →
  create → close.

---

**Estimated (label clearly as estimates, not measured):**
- Per-analysis estimated cost is driven by Claude Haiku's input/output token pricing. Typical HSE report (~200–400 tokens input, ~80–150 tokens output) lands well under $0.01 per analysis.
- Every request records `latency_ms`, `tokenUsage`, and `estimated_cost_usd` from the endpoint so estimated vs. measured cost is always visible.

**Measured (from evaluation run):**
- Evaluation run 2 December 2026 against the live endpoint (`docs/metrics.json`): **72 of 75 runs passed (96%)** across 25 scenarios x 3 runs. **Average latency 3.41 s** (3,410 ms). **Average estimated cost $0.000192 per task** (estimate from token usage, not an invoice).
- The 3 failed runs were all the diesel-spill escalation check (Medium severity, escalation flag missed). That gap is addressed in this build by a server-side rule that escalates Medium-or-higher spill, fuel, diesel and chemical reports. The fix is covered by gate tests but has not yet been re-measured against the live endpoint.

---

## 11. Built vs. Planned Features & Known Limitations

**Built (v2):**
- ✅ Netlify function calling Claude Haiku (schema-strict response)
- ✅ Live/Fallback badge (transparent mode switching)
- ✅ Human Escalation gate (confidence < 75% or outOfScope)
- ✅ localStorage Audit Trail + Execution Log drawer
- ✅ Data & Privacy Notice (modal + one-click export/wipe)
- ✅ Zero hardcoded API keys in public JS

**Known limitations:**
- ✅ Live AI is verified against the deployed Netlify function (72/75 runs, 2 Dec 2026). If the endpoint is unreachable, the app falls back to the rule engine with an explicit notice.
- ⚠️ Prototype sample data (Al Maryah Tower — Abu Dhabi) is demo records, not operator data.
- ⚠️ The 3 diesel-spill escalation misses from the 2 December run are fixed in code but need a fresh live run to confirm.

**Planned:**
- Re-run `node scripts/run-evaluation.mjs` against the live endpoint to measure the diesel-spill fix and refresh `docs/metrics.json`.
- Add a self-heal health check that auto-falls back only after the function returns a malformed/non-ok response (not just a 404/offline state).

---

## 12. Judge Test Scenarios & Metrics

The evaluation harness (`scripts/run-evaluation.mjs`) runs **25 scenarios** and checks expected-vs-actual:

- **15 standard construction/industrial hazards** (electrical, fire/emergency access, working at height, PPE, hazardous materials, heavy equipment, etc.) — checks `hazardCategory`, `escalation` behavior, and `confidence` in the 70–100 band.
- **5 ambiguous/low-confidence reports** — checks low-confidence + escalation-worthy behavior.
- **3 out-of-scope prompts** ("write a poem", "make a sandwich", general knowledge) — checks `outOfScope: true` with no fake action.
- **2 error/fallback cases** (empty string, whitespace-only) — checks graceful fallback.

**Metrics produced by the harness** (`docs/metrics.json`):
- Total / Pass / Fail, **pass rate**
- Average `latency_ms`
- Average `estimated_cost_usd` per task

*(Current evaluation, 2 December 2026: 72/75 runs passed (96%), average latency 3.41 s.)*

---

## 13. Links

| Resource | URL |
|---|---|
|| **Live Judge Demo** | https://githubbest729.github.io/SiteReadyAI/  *(GitHub Pages holds latest build; see note below)* |
| **React app (GitHub)** | https://github.com/githubbest729/SiteReadyAI |
| **Netlify function source** | `netlify/functions/analyze.mjs` (in repo) |
| **Evaluation harness** | `scripts/run-evaluation.mjs` |
| **Metrics / results** | `docs/metrics.json` |
|| **Dubai Chamber Create AI Agents** | https://www.dubaichamberdigital.com/en/create-ai-agents |

---

## 14. Documentation Index

| Document | Description |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | Technical architecture spec for judges (diagram, JSON schema, fallback rules, privacy, failure modes) |
| [docs/business-strategy.md](docs/business-strategy.md) | GTM plan for UAE SME construction contractors (pricing, buyer/payer, pilot) |
| [docs/demo-playbook.md](docs/demo-playbook.md) | Live demo walkthrough + judge Q&A cheat sheet |
| [docs/pitch-deck-script.md](docs/pitch-deck-script.md) | 5-minute competition presentation and live demo script |
| [docs/pilot-tracker.md](docs/pilot-tracker.md) | Founding customer pilot tracker with interview notes and conversion checklist |
| [docs/outreach-playbooks.md](docs/outreach-playbooks.md) | Lead-list cleaning rules and tailored outreach scripts |

---
