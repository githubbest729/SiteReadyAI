# SiteReady AI — Championship Submission Evidence Pack

> **Unified Judge Verification Hub** covering **Option A (Interactive Prototype)**, **Option B (Executable Workflow & Audit Logs)**, and **Option C (Verified Execution & Test Evidence)**.
> **Related Jury Docs:** [`docs/agent-card-and-canvas.md`](agent-card-and-canvas.md) · [`docs/demo-playbook.md`](demo-playbook.md) · [`docs/vercel-verification.md`](vercel-verification.md) · [`docs/metrics.json`](metrics.json)

---

## Option A — Interactive Prototype Access

- **Primary Production URL (Vercel + Serverless API):** https://sitereadyai.vercel.app/
- **Canonical Static Demo Mirror (GitHub Pages):** https://githubbest729.github.io/SiteReadyAI/
- **Zero-Install Browser Access:** Opens directly in any modern desktop or mobile browser with no login or local setup required. Demo Mode starts **On** with sample construction-site data clearly labeled `Demo Data — Not Live Site Data` / `Simulated Demo Data`.
- **Demo Mode Sandbox Access Code:** `1234` in Demo Mode sandbox only (disabled in Clean Pilot, which requires a custom 6+ character code; required to unlock HSE approvals or confirm `Verified Closed` — hashed per site/inspector with 3-strike lockout and 10-minute idle expiry).
- **Planned Post-Pilot Pricing & Caps (Indicative):** Founding Pilot (free/discounted 60-day trial); Starter **AED 299/month** (1 active site) and Multi-Site Pro **AED 799/month** (up to 3 active sites) — unlimited manual hazard logging, up to **2,000 AI analyses/site/month** (Live Demo rate-limited at 30 req/min burst / 200 req/day).
- **Availability Commitment:** Both live endpoints (`https://sitereadyai.vercel.app/` and `https://githubbest729.github.io/SiteReadyAI/`) and serverless APIs (`/api/analyze`, `/api/monitor`) are committed to remain live and accessible through the end of the Dubai Chamber Create AI Agents Championship.

---

## Option B — Executable Workflow & Audit Logs

### 1. Visible 5-Step Agent Execution Pipeline
Both `#aiResultCard` (inside the Report Hazard modal) and `#agentCommandCenter` render a read-only 5-step pipeline strip:
1. **`1. Goal Received`** — Plain-English hazard report submitted or scheduled site-risk cycle triggered.
2. **`2. Steps & Policy Check`** — 9-category HSE classification + deterministic escalation rules (`HIGH_RISK_RE`, PPE, vague-observation, out-of-scope).
3. **`3. Tools & Site Data`** — Outbound PII redaction (emails, phone numbers, UAE Emirates IDs, and labeled passport, badge/employee & visa numbers), `/api/analyze` (Claude Haiku 4.5 primary + Gemini 3.5 Flash Lite fallback) or 8-second Manual Safety Mode fallback, `/api/monitor` (Vercel Cron `0 6 * * *`), and local/Supabase RLS site ledger.
4. **`4. HSE Approval Gate`** — Mandatory human HSE Officer approval (`Approve` / `Edit` / `Reject`) and manual `Verified Closed` sign-off (`autoClosure: false`, `humanApprovalRequired: true`).
5. **`5. Action & Log Result`** — Persists corrective action, updates KPIs/analytics, and appends a tamper-evident audit entry.

### 2. Triggering & Exporting Live Workflow Logs
- **Interactive Hazard Triage:** Click **`+ Report Hazard`** → enter `"Exposed electrical cable near the main diesel generator"` → click **`Analyze Hazard`** → complete **`Acknowledge & Continue`** → unlock with Demo Mode sandbox code (`1234` in Demo Mode only; Clean Pilot requires a custom 6+ char code) → **`Approve`** → **`Create Corrective Action`**.
- **Automated Escalation Demo:** Open **`Demo / Developer Tools ▾`** → click **`Run Agent Demo (Escalation Trigger)`** to execute the 4-stage oversight cycle (`Safety Intelligence`, `Corrective Action`, `Safety Monitoring`, `Compliance Intelligence`) with explicit `Simulated Demo Data` labeling.
- **Export Audit Trail:** Open **`Demo / Developer Tools ▾`** → **`Execution Log`** → **`Export workflow-log.json`** to inspect the full structured audit log (`analyze` → `approve` → `create` → `verify_close`).

---

## Option C — Verified Execution & Test Evidence

- **Automated Safety & Access-Control Gate Suite (`npm test`):** **642 / 642 gate tests + 116 / 116 logic tests passed (758 total, 0 failed)** — covers salted SHA-256 access control, 3-strike lockout, cross-site/cross-inspector isolation, Supabase RLS RBAC & separation of duties, 6-pattern client/server PII redaction, zero-cost probe, Gemini fallback, Vercel Cron `/api/monitor`, and UI regression checks.
- **Live 75-Run Evaluation Benchmark (`node scripts/run-evaluation.mjs` → [`docs/metrics.json`](metrics.json)):** **75 / 75 runs passed (100%)**, 25/25 scenarios passing 3/3, **2,343 ms** avg latency, **\$0.000638** avg cost/task, **0** outages.
- **One-Command Live E2E Proof (`node scripts/verify-live-e2e.mjs`):** Verifies HTTP 200 on both `POST https://sitereadyai.vercel.app/api/analyze` (live model + `requiresEscalation: true`) and `GET https://sitereadyai.vercel.app/api/monitor` (`schedule: "0 6 * * *"`, `autoClosure: false`, `humanApprovalRequired: true`).
- **Vercel Production Headers & Demo-Mode-OFF E2E Proof:** Recorded in [`docs/vercel-verification.md`](vercel-verification.md) (including `x-vercel-id` headers, live JSON payloads, commit `1d55cc9` `deploymentEnv: "production"` proof, and 0-console-error browser verification).
- **Interactive Live Walkthrough:** Available directly at https://sitereadyai.vercel.app/ (4-step guided workflow tour + 1-click Demo Mode, no sign-up required).
