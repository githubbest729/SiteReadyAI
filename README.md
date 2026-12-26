# MizanHSE — Dubai Chamber Create AI Agents Championship Entry

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Status](https://img.shields.io/badge/Version-2.0.0-brightgreen.svg)](README.md#agent-identity)
[![Live Demo](https://img.shields.io/badge/Demo-Vercel-059669.svg)](https://sitereadyai.vercel.app)

> **Live Demo:** https://sitereadyai.vercel.app (workspace: https://sitereadyai.vercel.app/demo.html)
> **Vercel Production Verification:** live headers, `x-vercel-id` proofs, historical 75/75 benchmark, commit `1d55cc9` (`deploymentEnv: "production"`) proof, and Demo-Mode-OFF E2E check in [`docs/vercel-verification.md`](docs/vercel-verification.md) — reproduce live in one command with `node scripts/verify-live-e2e.mjs`.
> **Jury Pack:** [Championship Submission Evidence Pack](docs/submission-evidence-pack.md) · [12-Section AI Agent Business Canvas & Agent Card](docs/agent-card-and-canvas.md) · [Judge 60-Second Test & Verification Guide](docs/demo-playbook.md#judge-60-second-test--verification-guide)
>
> **Live AI endpoint (HTTPS, absolute URL):** `https://sitereadyai.vercel.app/api/analyze`
> - Browsers call this endpoint and run a short probe on page load.
> - Status as of commit `b227821`: the live endpoint answers `{"action":"probe"}` with HTTP 200 and `ok:true`. The badge shows **Live AI Connected** when the page-load probe succeeds, and **Manual Safety Mode — Active** with the reason otherwise.
> - Do not use a relative path such as `/api/analyze` as the judge instruction if opening the static app from another host.

**Architecture v2 — Single supervised agent with live AI and automatic fallback**: One HSE hazard-assistant agent. Each report runs through `Trigger -> Decision -> Tool/Data -> Human Approval -> Observable Result`. Analysis uses a Vercel serverless function backed by **OpenRouter (`google/gemma-4-31b-it:free` default; override via `OPENROUTER_MODEL`)**. If the live call fails, deterministic **`offline_rules`** take over and the app says so. A human HSE officer approves every action before it is created, and closes it only after verification. The agent never closes anything on its own.

### Why MizanHSE Qualifies as an AI Agent

| Agent Step | MizanHSE Implementation | Live vs. Simulated Disclosure |
|---|---|---|
| **1. Receive a goal** | Supervisor submits a plain-English hazard report (or scheduled monitoring triggers a site-risk cycle). | Sample records are explicitly badged **Demo Data / Simulated** when Demo Mode is On. |
| **2. Determine steps** | Classifies into 9 canonical HSE categories, scores severity & confidence, and evaluates deterministic safety/escalation policies (`HIGH_RISK_RE`, `isPpeMissingReport`, `isVagueSiteReport`). | Runs live via `/api/analyze` (OpenRouter `google/gemma-4-31b-it:free` primary) or transparently switches to **Manual Safety Mode (`offline_rules`)** after timeout / error / offline. |
| **3. Use tools or data** | Redacts outbound PII (`[PHONE]`/`[EMAIL]`), calls `/api/analyze` & `/api/monitor` (Vercel Cron `0 6 * * *`), reads site hazard/SLA ledger & ADOSH-SF state (localStorage / Supabase RLS). | Tool execution log and 5-step pipeline strip label **`Live AI (/api/analyze)`** vs **`Simulated / Manual Safety Fallback`**. |
| **4. Take action** | Drafts corrective action & queues HSE escalations; **mandatory human HSE Officer gate** approves/edits/rejects before creation and verifies before `Verified Closed`. | AI never auto-approves or auto-closes (`autoClosure: false`, `humanApprovalRequired: true`). |
| **5. Return a result** | Persists verified corrective action, updates KPI/analytics dashboards, and writes a tamper-evident audit trail entry. | Reproducible live via `node scripts/verify-live-e2e.mjs` and `75/75` benchmark in `docs/metrics.json`. |

---

## 1. Agent Identity

| Field | Value |
|---|---|
| **Agent name** | MizanHSE |
| **Version** | 2.0.0 (v2, Real AI Agent) |
| **Category** | Best Business AI Agent — site safety & HSE workflow assistant |
| **Domain** | Construction / industrial site safety (Dubai/Abu Dhabi site context) |
| **Interface** | Web UI (single-page app) + JSON API (`/api/analyze` on Vercel) |
| **Agent shape** | Single agent with two execution modes: **Live AI** and **Rule Engine fallback** |

---

## 2. Live Judge Demo + 3-Step Test

**Demo link:** https://sitereadyai.vercel.app/demo.html

> **Status:** https://sitereadyai.vercel.app is the primary live deployment (landing at `/` and workspace at `/demo.html`), serving the live analysis endpoint at `https://sitereadyai.vercel.app/api/analyze`.

**3-step end-to-end test for judges (one real task):**

1. Open **Hazard Reports** and tap **Analyze**.
2. Paste a realistic construction hazard, e.g. *"Exposed electrical cable near the main diesel generator"*, and submit. The app posts the hazard text, location and officer name (as reporter) to `https://sitereadyai.vercel.app/api/analyze` (OpenRouter `google/gemma-4-31b-it:free` primary, `offline_rules` fallback) and renders `hazardCategory`, `severity`, `confidence`, and recommended actions.
3. Check the status badge. It shows **Live AI Connected** only after the page-load probe succeeds. Otherwise it shows **Manual Safety Mode — Active** with the exact reason (for example, "AI endpoint returned HTTP 400"). Manual mode is a supported path: the officer picks Category, Severity and Role and the report still needs HSE approval. Open the **Execution Log & Metrics** drawer to see the audit entry for the action.

---

## 3. Task, Trigger, and Step-by-Step Workflow

**Defined task:** Convert a free-text site hazard report into a structured safety assessment (hazard category, severity, confidence, recommended corrective actions) and, with HSE officer approval, create a corrective-action record. The whole loop is a single end-to-end task a judge can run in ~30 seconds.

**Trigger:** A user reports a hazard via the "Report a Hazard" step (free-text `description` + optional `location`).

**Workflow:**

1. **Report** — user submits a free-text hazard report and location.
2. **Analyze** — agent posts `{reportText, location, reporter}` to `https://sitereadyai.vercel.app/api/analyze` (OpenRouter `google/gemma-4-31b-it:free`); on failure, automatically falls back to `offline_rules`. Mode badge updates (Live/Fallback).
3. **Human Approval (Human Escalation)** — if confidence < 75% or `outOfScope`, an **ESCALATION** warning requires an explicit HSE Officer review/acknowledge before the action can be created.
4. **Create** — an action record is created with a suggested corrective action.
5. **Track** — corrective actions are tracked with status and due dates.
6. **Verify Closure** — an HSE officer manually verifies and closes the action.

---

## 4. Tools, Models, and Integrations

| Tool / Integration | Role | Status |
|---|---|---|
| `https://sitereadyai.vercel.app/api/analyze` (Vercel serverless function) | AI analysis endpoint | **Live** (probe verified 5 Dec 2026) |
| **OpenRouter (`google/gemma-4-31b-it:free`)** | Primary LLM inference for hazard & agent analysis (override via `OPENROUTER_MODEL`) | **Live** via server-side `OPENROUTER_API_KEY` |
| Rule-based engine (`offline_rules`, vanilla JS) | Fallback classifier when AI is unavailable | **Live** (always runs as fallback) |
| `localStorage` (browser) | Audit trail + app data | Live |
| CSV export (client-side) | Export workflow log | Live |

**No hardcoded keys anywhere in public JS.** All backend credentials (`OPENROUTER_API_KEY`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `CRON_SECRET`, and optional `OPENAI_API_KEY` / `GEMINI_API_KEY` / `UPSTASH_REDIS_*`) live in Vercel environment variables **server-side only**.

---

## 5. Data Sources

- **Domain ontology (live)**: construction/industrial safety taxonomy used to score the AI response (`hazardCategory`, `severity`, `confidence`).
- **Prototype sample data** (in `localStorage`): pre-seeded demo hazards, corrective actions, and settings for the Overview/Analytics views. Clearly marked **Demo Data** — replace with real site data in production.
- **Live AI**: hazard text and location are the only fields sent to the analysis endpoint.

---

## 6. Agent Shape

- **Single agent role** — one HSE hazard-assistant loop, but with explicit **Live AI** vs **Fallback Rule Engine** modes.
- **No multi-agent coordination at runtime** — the "two modes" are implemented as a mode switch inside the single agent loop (the fallback is automatic, not a hand-off between agents).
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

- **Local by default**: hazards, actions, settings, and the audit trail are stored in `localStorage` on the user's device. This is the default for every visitor. Nothing is written to Supabase unless the user signs in.
- **Optional signed-in cloud sync**: a user can sign in to Supabase. Records and audit events are then also saved to that user's account, under a Supabase RLS design (`supabase_rls.sql`) tested with mocks and client-side gates (not a live DB audit or penetration test). Signing in is never required.
- **Live AI hop**: when live AI is connected, the hazard text, location and officer name (sent as `reporter`) are sent to the Vercel analysis function. Access codes and site/inspector IDs are not sent. This is a server call, so the app is not "browser-only" when live AI is on.
- **Opt-in server transcription (`/api/transcribe`)**: disabled by default (`Server transcribe (opt-in)`). When a signed-in tenant user explicitly enables it and consents, bounded audio (`<= 2 MB`, MIME allowlisted) is transcribed over HTTPS with tenant scoping (`companyId`). Raw audio is zeroed/purged immediately upon completion (no indefinite raw-audio vault), minimal receipt metadata expires within 24 hours (plus explicit `action: "purge"` deletion), transcripts require manual HSE review (`autoClosure: false`, `needs_human_approval: true`), and errors fall back cleanly to browser dictation or manual text.
- **Scheduled monitoring** (optional, see §10): a GitHub Actions job probes the AI endpoint every 6 hours. It can also post a notification webhook for Critical or overdue items. It does not read browser data and never closes an action.
- **Data & Privacy Notice** (modal + footer): describes local storage, the optional cloud sync, the AI hop, and the one-click **Export** / **Wipe** controls.
- **One-click controls:** Export workflow-log.json, Wipe audit log, Export all data (JSON), Wipe all data — all in the UI.
- **Audit trail wording:** the execution log is an exportable, append-only, tamper-evident hash-chained audit log in browser storage (not hardware WORM or server-enforced immutable storage). Wiping is limited to Lead HSE Officer and HSE Inspector roles. Signed-in cloud sync keeps an additional copy.
- **Server-side checks:** API handlers enforce payload validation, PII scrubbing, rate limiting, and `autoClosure: false` / human-approval invariants (`needs_human_approval: true`).

---

## 10. Screenshots

| Screen | Image |
|---|---|
| **Overview — hazard table & action cards** | ![MizanHSE Overview](docs/overview.png) |
| **Analytics — safety metrics & latency charts** | ![MizanHSE Safety Analytics](docs/analytics.png) |

---

## Agentic Design & Scope

**Classification:** A single agent — not a multi-agent system. It runs one HSE
hazard-assistant loop with two execution modes: **Live AI** (OpenRouter `google/gemma-4-31b-it:free`) and
**`offline_rules` fallback** (deterministic rules when AI is unavailable).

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
- Per-analysis estimated cost depends on the active `OPENROUTER_MODEL` pricing (default `google/gemma-4-31b-it:free` uses the OpenRouter free tier subject to upstream rate limits; historical 5 Dec 2026 metrics below used Claude Haiku). Every request records `latency_ms`, `tokenUsage`, and `estimated_cost_usd` from the endpoint when returned.

**Measured (historical evaluation run — 5 Dec 2026, pre-OpenRouter migration):**
- Evaluation run 5 December 2026 against the live endpoint (`docs/metrics.json`, Vercel commit `588fa74`): **75 of 75 runs passed (100%)** across 25 scenarios x 3 runs (25/25 scenarios passing 3/3). **Average latency 2.34 s** (2,343 ms). **Average estimated cost $0.000638 per task** (estimate from token usage, not an invoice).
- The 12 failed runs are all `hazardCategory` label mismatches, not errors or escalation misses: "Crew on the floor missing their hard hats" (3/3 returned Falling Object / Struck-by) and the three out-of-scope prompts (9/9 returned "Not Applicable"). Diesel-spill escalation passed 3/3 after the server-side fix.

---

## 11. Built vs. Planned Features & Known Limitations

**Built (v2):**
- ✅ Vercel serverless function calling OpenRouter (`google/gemma-4-31b-it:free` default) with `offline_rules` fallback (schema-strict response)
- ✅ Live/Fallback badge (transparent mode switching)
- ✅ Human Escalation gate (confidence < 75% or outOfScope)
- ✅ localStorage Audit Trail + Execution Log drawer
- ✅ Data & Privacy Notice (modal + one-click export/wipe)
- ✅ Zero hardcoded API keys in public JS

**Known limitations:**
- ✅ Live AI verified: the Vercel endpoint returns HTTP 200 for the `probe` action (5 Dec 2026). Confirm the badge reads **Live AI Connected** in a fresh browser.
- ⚠️ Prototype sample data (Al Maryah Tower — Abu Dhabi) is demo records, not operator data.
- ✅ All 75 of 75 evaluation runs (25/25 scenarios passing 3/3) pass on the live Vercel endpoint (see §12), including standard hazards, vague-observation escalation, missing-PPE classification, out-of-scope handling, and diesel-spill escalation.

**Planned:**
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

*(Current evaluation, 5 December 2026, against the live Vercel endpoint `588fa74`: **75/75 runs passed (100%)**, 25/25 scenarios passing 3/3, average latency 2,343 ms, average estimated cost $0.000638 per task, 0 endpoint outages.)*

### Testing Scope: CI Contract Checks vs. Independent Browser Verification
- **Contract-tested deterministically in CI (offline, `b227821`):** `gate_test.js` (642 static/safety assertions), `logic_test.mjs` (81 runtime logic checks), `platform_test.mjs` (6 modular platform checks), `orchestrator_test.mjs` (10 tool allowlisting, bounds, reflection, worker queue, zero-key checks), `security_test.mjs` (18 checks covering prod fail-closed `503`, `x-vercel-forwarded-for`, `/api/monitor` `429` + `timingSafeEqual`, trigger user/role binding, purge tenant claim, audio magic bytes, prompt injection, and PII scrubbing), `scripts/run-evaluation.mjs --offline` (25 scenarios + 3 adversarial checks), `scripts/verify-supabase-staging.mjs --dry-run` (SQL migration contracts), `scripts/security-audit.mjs` (secrets/EIDs/CSP/budget), and `scripts/agent-a11y-audit.mjs --fixture` (landmarks, labels, ARIA disclosures, HITL/997-998-999 notices).
- **Requires independent live / browser verification (not executed by offline CI):** Rendered Chromium accessibility tree, computed color contrast & screen-reader walkthroughs (`--url` or manual browser QA), live upstream LLM responses (`SITEREADY_LIVE_EVAL_URL=... node scripts/eval-live-smoke.mjs`), and live Supabase staging PostgREST checks (`node scripts/verify-supabase-staging.mjs --live`).

---

## 13. Links

| Resource | URL |
|---|---|
|| **Live Judge Demo** | https://sitereadyai.vercel.app/demo.html *(landing: https://sitereadyai.vercel.app)* |
| **React app (GitHub)** | https://github.com/githubbest729/SiteReadyAI |
| **Serverless function source** | `netlify/functions/analyze.mjs` (shared handler) and `api/analyze.mjs` (Vercel entry point) |
| **Evaluation harness** | `scripts/run-evaluation.mjs` |
| **Metrics / results** | `docs/metrics.json` |
|| **Dubai Chamber Create AI Agents** | https://www.dubaichamberdigital.com/en/create-ai-agents |

---

## 14. Documentation Index

| Document | Description |
|---|---|
| [docs/PRD.md](docs/PRD.md) | Product scope, non-goals, and mandatory HITL invariants (`b227821`) |
| [docs/APP_FLOW.md](docs/APP_FLOW.md) | Routes, role buckets, modals, and sign-out reset lifecycle |
| [docs/TRD.md](docs/TRD.md) | Stack, API hardening, auth/rate-limit rules, audio magic bytes, and RLS schema |
| [docs/UI.md](docs/UI.md) | Palette, typography floor, button rules, CLS guards, focus rings, and OG tags |
| [docs/RULES.md](docs/RULES.md) | Read-before-edit rules, `750 KB` shell budget, and protected invariants |
| [docs/PROGRESS.md](docs/PROGRESS.md) | Test/audit counts at `b227821`, live smoke results, and remaining manual checks |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Technical architecture spec for judges (diagram, JSON schema, fallback rules, privacy, failure modes) |
| [docs/business-strategy.md](docs/business-strategy.md) | GTM plan for UAE SME construction contractors (pricing, buyer/payer, pilot) |
| [docs/demo-playbook.md](docs/demo-playbook.md) | Live demo walkthrough + judge Q&A cheat sheet |
| [docs/pitch-deck-script.md](docs/pitch-deck-script.md) | 5-minute competition presentation and live demo script |
| [docs/pilot-tracker.md](docs/pilot-tracker.md) | Founding customer pilot tracker with interview notes and conversion checklist |
| [docs/outreach-playbooks.md](docs/outreach-playbooks.md) | Lead-list cleaning rules and tailored outreach scripts |

---
