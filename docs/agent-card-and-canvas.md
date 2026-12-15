# SiteReady AI — AI Agent Business Canvas & Agent Card

> **Product:** SiteReady AI — UAE ADOSH-SF Construction Safety Governance & Human-Verified Hazard Closure
> **Live Production:** https://sitereadyai.vercel.app/ | **Demo Mirror:** https://githubbest729.github.io/SiteReadyAI/
> **Verification Artifacts:** [`docs/metrics.json`](metrics.json) (75/75 live benchmark) · [`docs/vercel-verification.md`](vercel-verification.md) · `node gate_test.js` (601/601)

---

## Part A — 12-Section AI Agent Business Canvas

### 1. Problem
Construction sites across the UAE rely on WhatsApp photos, paper checklists, and spreadsheets to log safety hazards. Reports arrive unstructured, critical escalations (electrical, diesel spills, working at height) are buried in chat threads, overdue corrective actions slip past ADOSH-SF audit windows, and unverified closures expose contractors to stop-work orders, fines, and preventable injuries.

### 2. Market Opportunity (UAE Construction TAM / SAM / SOM)
- **TAM (`[Assumed]`):** ~\$140B+ active UAE construction & infrastructure pipeline across 4,500+ licensed contracting firms and MEP subcontractors in Abu Dhabi, Dubai, and Northern Emirates.
- **SAM (`[Assumed]`):** ~1,200 mid-to-large UAE Tier-1/Tier-2 main contractors and EPC firms subject to ADOSH-SF / Dubai Municipality HSE reporting (~3,500 active project sites).
- **SOM (`[Assumed]`, 12–24 months):** 25–60 active construction sites (10–25 contracting companies) at planned post-pilot estimates of **AED 299/site/month** (Starter, 1 site) or **AED 799/month** (Multi-Site Pro, up to 3 sites) = **AED 90K–AED 215K ARR**.

### 3. Solution
SiteReady AI is a lightweight, offline-capable HSE hazard triage and corrective-action workspace. Site supervisors report hazards in plain English (with optional photo evidence); a serverless AI agent classifies the hazard into 9 canonical HSE categories, assigns severity and corrective steps, and forces mandatory human HSE Officer review before any action is created or closed.

### 4. Current Solutions
- **WhatsApp + Excel:** Fast to adopt, zero audit trail, no structured escalation, frequent lost closures.
- **Enterprise EHS suites (Procore, SafetyCulture/iAuditor, Intelex):** High per-seat cost, heavy IT onboarding, rigid forms, poor offline field usability for subcontractors.

### 5. Target Audience
- Tier-1 and Tier-2 UAE general contractors, civil/infrastructure EPCs, and MEP subcontractors.
- Site HSE Managers, Lead HSE Officers, Site Supervisors, and Project Directors responsible for ADOSH-SF / ISO 45001 compliance.

### 6. Ideal Customer Persona
- **Role:** Lead HSE Manager overseeing 3–8 active UAE construction sites (150–800 workers/site).
- **Pain:** Spends 8–12 hours/week chasing WhatsApp hazard photos, normalizing categories for weekly client HSE reports, and proving overdue actions were actually verified closed.
- **Buying Trigger:** Upcoming ADOSH-SF / client safety audit or repeat high-severity near-miss.

### 7. Key Differentiators
1. **Mandatory Human-in-the-Loop Governance:** AI never auto-approves or auto-closes; every action requires explicit HSE Officer approval and manual closure verification.
2. **Fail-Safe 8-Second Manual Safety Mode + Offline PWA:** If the live AI endpoint or site internet drops, a deterministic rule engine and Service Worker shell keep field reporting 100% operational.
3. **Dual-Provider Zero-Cost Probe & Fallback:** Primary Anthropic Claude Haiku 4.5 with automatic Google Gemini fallback (`gemini-3.5-flash-lite`) and zero-cost health probes.
4. **Privacy-First Outbound PII Redaction:** Emails, phone numbers, UAE Emirates IDs (`784-...`), and labeled passport, badge/employee & visa numbers are redacted on both client and server before analysis; operational records stay local or in RLS-isolated Supabase tables.

### 8. Competitors
| Competitor | Strengths | Gaps SiteReady AI Exploits |
|---|---|---|
| **SafetyCulture (iAuditor)** | Mature mobile checklists | Per-seat pricing, no AI hazard triage with mandatory ADOSH-SF escalation gates |
| **Procore Quality & Safety** | Deep ERP/BIM integration | High annual contract (\$20K+), complex setup for mid-tier UAE contractors |
| **WhatsApp + Excel** | Free, universal | Zero auditability, no overdue SLA tracking, no verified closure proof |

### 9. Concrete 12-Month Go-To-Market Plan
- **Months 1–3 (Design Partners, Budget `[Assumed]`: \$1,500):** Onboard 3–5 UAE contractor pilot sites via direct HSE Manager outreach (LinkedIn + Dubai Chamber / ADOSH-SF practitioner networks); measure weekly hazard-to-closure turnaround.
- **Months 4–6 (Paid Conversion, Budget `[Assumed]`: \$3,500):** Convert pilots to **AED 299/site/month** (Starter) or **AED 799/month** (Multi-Site Pro, up to 3 sites); publish 2 anonymized UAE site case studies; partner with 2 local HSE consultancies as referral channels (15% rev-share).
- **Months 7–12 (Scale, Budget `[Assumed]`: \$8,000):** Target 25–40 paid sites via Arabic/English field onboarding kits, ISO 45001 audit-export templates, and regional construction expos (Big 5 Global Dubai).

### 10. Commercial Model & Profitability (`[Tested]` vs `[Assumed]`)
- **Measured AI Inference Cost (`[Tested]`):**
  - Primary Claude Haiku 4.5 (`docs/metrics.json`, 75/75 live runs): **\$0.000638 / hazard analysis** (avg latency **2,343 ms**).
  - Fallback Google Gemini (`gemini-3.5-flash-lite`, `scripts/verify-live-e2e.mjs`): **\$0.00 / task** on free tier (avg latency ~1,145 ms).
  - Zero-cost `/api/analyze` probe: **\$0.00 / probe**.
- **Unit Economics (`[Assumed]`):**
  - Planned Post-Pilot Pricing (`[Assumed]`): **AED 299 / site / month** (Starter, 1 active site) or **AED 799 / month** (Multi-Site Pro, up to 3 active sites) — unlimited manual hazard logging & site users, up to **2,000 AI analyses/site/month**.
  - Estimated monthly AI + retry cost per active site (assuming 500 hazards/mo × 1.15 retry factor × \$0.000638): **~\$0.37 / site / month**.
  - Hosting & database (Vercel Pro + Supabase Pro amortized across 25 sites): **~\$2.00 / site / month**.
  - **Gross Margin (`[Assumed]`):** **>98%** before support/sales overhead.

### 11. Operational & Agent Model
- Single supervised HSE triage agent with 4 structured oversight stages (Safety Intelligence, Corrective Action, Safety Monitoring, Compliance Intelligence).
- Browser-side 60-second monitoring while open + independent daily Vercel Cron server-side monitoring (`/api/monitor`, `0 6 * * *`), strictly notify-only (`autoClosure: false`, `humanApprovalRequired: true`).

### 12. Key Partners & Scale
- **Technology Partners:** Vercel (edge + serverless + Cron), Anthropic / Google Gemini (dual-provider LLM), Supabase (Postgres + Auth + Row-Level Security).
- **Distribution Partners (`[Assumed]`):** UAE HSE consultancies, ADOSH-SF auditors, and Tier-1 main contractors mandating digital hazard closure for subcontractors.

---

## Part B — 12-Section Agent Card

### 1. Defined Task
Classify construction-site hazard reports into 9 canonical HSE categories, assess severity and confidence, draft concrete corrective actions, flag safety-critical / low-confidence / out-of-scope inputs for mandatory human HSE escalation, and monitor overdue High/Critical open actions.

### 2. Trigger
- **Interactive:** User clicks **Analyze Hazard** in the Report Hazard modal or **Run Agent Cycle** in the Agent Command Center.
- **Scheduled:** Automatic 60-second browser check (when dashboard is open) + daily server-side Vercel Cron (`GET /api/monitor` at `0 6 * * *`).

### 3. Step-by-Step Workflow
`Trigger (Hazard Report) → Client & Server PII Redaction (emails, phones, UAE Emirates IDs, labeled passport/badge/visa numbers) → POST /api/analyze (Primary Claude Haiku 4.5 / Automatic Gemini Fallback / 8s Manual Safety Mode) → Deterministic Normalization & Escalation Rules (normalizeAnalysis + HIGH_RISK_RE) → Mandatory Human HSE Approval Gate (Approve / Edit / Reject) → Corrective Action Created → Mandatory Human HSE Closure Verification (Verified Closed + Audit Log)`.

### 4. Tools & Integrations
- `POST /api/analyze` (`analyze`, `probe`, `agent_cycle`, `escalation_check`)
- `GET/POST /api/monitor` (Vercel Cron overdue high-severity monitor, optional `CRON_SECRET` Bearer auth, optional `ESCALATION_WEBHOOK_URL`)
- Optional Supabase Auth + RLS-isolated cloud sync (`supabase/`)
- Service Worker offline app-shell cache (`sw.js`)

### 5. Data Sources
- User-submitted hazard descriptions, site location, reporter role, and optional base64 evidence photo (`<= 250 KB`).
- Site corrective-action ledger, SLA due dates, and ADOSH-SF checklist state (localStorage by default; optional Supabase Postgres with RLS).

### 6. Shape
Single supervised AI agent with deterministic guardrails and automatic multi-tier fallback (Live Claude Haiku 4.5 → Live Gemini 3.5 Flash Lite → Local Manual Safety Mode rule engine).

### 7. Human Approval Points
1. **Access Control Gate:** Site Supervisor Access Code (PBKDF2-hashed per site/inspector, 3-strike 60s lockout, 30-min idle expiry with activity-heartbeat renewal and pre-expiry warning) or Supabase Cloud sign-in required for mutations.
2. **Escalation Acknowledgment:** Mandatory **Acknowledge & Continue** when `severity` is High/Critical, `confidence < 75%`, `outOfScope === true`, or `HIGH_RISK_RE` matches.
3. **Action Creation Gate:** Mandatory **Approve** / **Edit** / **Reject** before any corrective action is created.
4. **Closure Verification Gate:** Mandatory **HSE Officer Verification Required** modal with closure evidence and explicit officer confirmation before status can become `Verified Closed`.

### 8. When Unsure or It Fails
- **Vague/ambiguous site report:** Kept in-scope (`outOfScope: false`), assigned `General Site Safety Hazard`, confidence capped `<= 60`, and forced into human HSE escalation.
- **Out-of-scope / prompt injection:** Marked `outOfScope: true`, category `"Not a Safety Hazard"`, forced escalation, no fake action created.
- **Upstream 402/403/429 or missing Anthropic key:** Automatically falls back to Google Gemini (`gemini-3.5-flash-lite`).
- **Network offline / 8-second timeout / total API failure:** Automatically switches to **Manual Safety Mode** with visible status badge and local rule engine; typed draft and photo remain preserved on device.

### 9. Data Handling
- Outbound `/api/analyze`, `/api/agent`, `/api/tts`, and `/api/log-error` payloads redact emails, phone numbers, UAE Emirates IDs, and labeled passport, badge/employee & visa numbers on both client and server; original text stays intact locally for the HSE officer.
- API keys (`ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `CRON_SECRET`) live strictly in server-side environment variables and are never shipped to the client.
- Operational records stay in browser `localStorage` by default, with optional per-user RLS-protected Supabase sync.

### 10. Cost per Task
- **`[Tested]` Claude Haiku 4.5:** \$0.000638 / analysis (75-run average in `docs/metrics.json`).
- **`[Tested]` Gemini Fallback (`gemini-3.5-flash-lite`):** \$0.00 / analysis on free tier.
- **`[Tested]` Health Probe:** \$0.00 (zero upstream LLM calls).

### 11. Built vs. Planned
- **Built & Verified (`601/601` gate tests, `75/75` live benchmark):** Live dual-provider `/api/analyze`, zero-cost probe, outbound PII redaction, 8-second Manual Safety Mode fallback, offline PWA Service Worker, PBKDF2 access-code gate + Supabase RLS sync, mandatory HSE approval & closure verification, tamper-evident audit log, Arabic/EN i18n, Vercel Cron `/api/monitor`, one-command live E2E script (`scripts/verify-live-e2e.mjs`).
- **Planned:** Automated WhatsApp/SMS intake bot, PDF ADOSH-SF audit report export, multi-site portfolio analytics, native iOS/Android photo compression.

### 12. Known Limitations
- Multi-step `agent_cycle` reasoning currently uses Anthropic primary only (falls back cleanly to deterministic rule engine if Anthropic balance is exhausted).
- Scheduled Monitoring in-browser 60-second ticks deduplicate pending follow-ups by target record and trigger key across cycles (updating `lastCheckedAt` and `seenCount` in place rather than stacking duplicates).
- Default browser `localStorage` mode is single-device unless optional Supabase Cloud sync is configured.
