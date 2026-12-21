# MizanHSE (SiteReady AI) — Dubai AI Agent Championship Cost & Pricing Model

> **Scope & Benchmark Disclaimer:** All currency conversions use the official UAE Central Bank peg (**`1 USD = 3.6725 AED`**). The **$240k–$600k+/yr** figure cited below is strictly a **hypothetical external third-party per-seat benchmark** for legacy enterprise EHS software — it is **NOT** MizanHSE's actual operating cost or customer price. MizanHSE's actual infrastructure and LLM API cost model is itemized separately in Section 2, followed by indicative per-site SME pricing aligned with [`docs/business-strategy.md`](./business-strategy.md).

---

## 1. External Third-Party Per-Seat Benchmark (1,000 Officers)

Enterprise legacy EHS platforms commonly bill per named seat ($20–$50+/seat/month). At **1,000 HSE/safety officers**:

| Benchmark Tier | Monthly (USD) | Annual (USD) | Monthly (AED @ 3.6725) | Annual (AED @ 3.6725) |
|---|---:|---:|---:|---:|
| Low-end per-seat (`$20/seat/mo`) | $20,000 | $240,000 | AED 73,450 | **AED 881,400** (~881k) |
| High-end per-seat (`$50+/seat/mo`) | $50,000+ | $600,000+ | AED 183,625+ | **AED 2,203,500+** (~2.20M+) |

*Label: External industry benchmark only — used purely for context during the Dubai AI Agent Championship pitch. It does not represent MizanHSE's infrastructure COGS or pricing.*

---

## 2. MizanHSE Realistic Infrastructure & LLM API Cost Model (1,000 Active Officers)

This model reflects the actual production architecture implemented in the repository:

- **Hosting & Serverless API:** **Vercel Pro** (static shell + `/api/analyze`, `/api/agent`, `/api/tts`, `/api/log-error`, `/api/monitor`).
- **Database, Auth, Storage & RLS:** **Supabase Pro** using **Supavisor transaction pooling** (`port 6543`) and **JWT-scoped Row-Level Security (RLS)** per [`docs/supabase-postgres-scaling-plan.md`](./supabase-postgres-scaling-plan.md).
- **LLM Inference & Resilience (`netlify/functions/analyze.mjs`):**
  - Primary model: **`claude-haiku-4-5-20251001`** (approx. `$0.0028/call` at ~800 input / ~400 output tokens after PII redaction: `$1.00/1M` input + `$5.00/1M` output).
  - Fallback model: **`gemini-2.5-flash-lite`** (approx. `$0.00024/call` at ~800 input / ~400 output tokens: `$0.10/1M` input + `$0.40/1M` output).
  - Offline/fallback deterministic rule engine: **`$0/call`** (zero API spend when offline or degraded).

### 2.1 Workload Assumptions (1,000 Active Officers)

| Dimension | Typical Production | High-Volume Peak | Basis / Repo Constraint |
|---|---:|---:|---|
| Active HSE/supervisor officers | 1,000 | 1,000 | Target benchmark cohort |
| Field workers submitting hazards | ~5,000–10,000 MAU | ~10,000+ MAU | Well within Supabase Pro's 100,000 MAU included quota |
| AI analyses / officer / workday | 5 | 15 | Across 22 workdays/month |
| Total AI calls / month | **110,000** | **330,000** | Post-PII-redaction text payloads |
| Avg. tokens per call | ~800 in / 400 out | ~800 in / 400 out | Structured JSON triage output |
| Structured JSON records / month | ~0.3 GB | ~1.3 GB | Hazards, actions, audit log rows |
| Optional photo storage / month | ~5 GB | ~15 GB | Client-side cap 250 KB/photo, ~30% attach rate |
| Monthly egress (shell + API + photos) | ~150 GB | ~450 GB | Core shell stays under 750 KB |

### 2.2 Itemized Monthly & Annual COGS (USD & AED @ 3.6725)

| Cost Component | Monthly (USD) | Monthly (AED) | Annual (USD) | Annual (AED) | Notes |
|---|---:|---:|---:|---:|---|
| **Vercel Pro** (hosting & functions) | $20 – $80 | AED 73 – 294 | $240 – $960 | AED 881 – 3,526 | Base Pro plan + function/transfer buffer |
| **Supabase Pro + Compute + Storage/Egress** | $50 – $130 | AED 184 – 477 | $600 – $1,560 | AED 2,204 – 5,729 | Base `$25/mo` + Small/Medium compute (`+$15–$60/mo`) + photo storage/egress buffer (`+$10–$45/mo`) |
| **LLM: All Haiku 4.5** *(reference)* | $308 – $924 | AED 1,131 – 3,393 | $3,696 – $11,088 | AED 13,574 – 40,721 | 110k calls (`$308/mo`) to 330k calls (`$924/mo`) at `~$0.0028/call` |
| **LLM: All Gemini 2.5 Flash-Lite** *(reference)* | $26 – $79 | AED 97 – 291 | $317 – $950 | AED 1,163 – 3,490 | 110k calls (`$26/mo`) to 330k calls (`$79/mo`) at `~$0.00024/call` |
| **LLM: Blended Routing** *(70% Haiku / 30% Flash-Lite + offline rule fallback)* | $200 – $650 | AED 735 – 2,387 | $2,400 – $7,800 | AED 8,814 – 28,646 | Reflects fallback routing & zero-cost offline rule engine |
| **Monitoring / Domain / Ops Buffer** | $25 – $75 | AED 92 – 275 | $300 – $900 | AED 1,102 – 3,305 | DNS, uptime checks, alert notifications |

### 2.3 Total Infrastructure + AI COGS Scenarios (1,000 Officers)

| Scenario | Monthly (USD) | Annual (USD) | Annual (AED @ 3.6725) | Eff. Cost / Officer / Mo |
|---|---:|---:|---:|---:|
| **Cost-Optimized (Flash-Lite routed, 110k–330k calls/mo)** | $120 – $365 | $1,440 – $4,380 | **AED 5,288 – 16,086** | AED 0.44 – 1.34 |
| **Typical Production Blend (110k calls/mo)** | $300 – $450 | $3,600 – $5,400 | **AED 13,221 – 19,832** | AED 1.10 – 1.65 |
| **High-Volume All-Haiku Peak (330k calls/mo)** | $1,050 – $1,210 | $12,600 – $14,520 | **AED 46,274 – 53,325** | AED 3.86 – 4.44 |

---

## 3. Side-by-Side Pitch Comparison & Per-Site Pricing Alignment

| Model | Annual Cost (USD) | Annual Cost (AED @ 3.6725) | What It Represents |
|---|---:|---:|---|
| **External Third-Party Per-Seat Benchmark** | $240,000 – $600,000+ | **AED 881,400 – 2,203,500+** | Hypothetical legacy per-seat EHS spend (1,000 seats × `$20–$50+/mo`) — **external benchmark only** |
| **MizanHSE Infra + LLM API COGS** | $3,600 – $14,520 | **AED 13,221 – 53,325** | Estimated Vercel Pro + Supabase Pro + LLM API operating cost for 1,000 active officers |
| **MizanHSE Indicative Customer Pricing** | Per active site *(no per-worker seat tax)* | **AED 299/mo** (Starter, 1 site)<br>**AED 799/mo** (Pro, up to 3 sites)<br>**AED 1,500+/mo** (Enterprise) | Planned commercial SME pricing aligned with [`docs/business-strategy.md`](./business-strategy.md) |

### Why Per-Site Economics Work for UAE SMEs
- **No per-worker procurement friction:** Subcontractors pay per active site, never per worker submitting hazards from the field.
- **High unit-economic headroom:** Even at peak all-Haiku inference (330k calls/mo), underlying platform COGS stays under **~AED 4.44/officer/month**, leaving healthy margin to fund onboarding, support, and continuous UAE compliance updates.
- **Safety invariants stay intact on every tier:** Human-in-the-loop HSE approval (`autoClosure: false`), manual `Verified Closed` sign-off, PII redaction, and the zero-cost offline deterministic rule fallback remain mandatory across all tiers and cost profiles.

---

### 3.1 Why a Per-Officer Seat Tax (e.g., AED 229/officer/month) Is Rejected

A hypothetical **AED 229/officer/month** per-seat pricing model does **not** fit UAE construction SMEs or MizanHSE's actual unit economics:

| Pricing Approach (1,000 Officers) | Monthly Total | Annual Total | USD Equiv. (@ 3.6725) | Alignment With Value & Cost |
|---|---:|---:|---:|---|
| **Hypothetical Seat Tax (`AED 229/officer/mo`)** | AED 229,000 | **AED 2,748,000/yr** | ~$748,264/yr | Even higher than the external $240k–$600k+/yr (AED 881k–2.20M+/yr) enterprise benchmark; detached from API cost |
| **MizanHSE Usage-Aligned Infra + AI COGS** | AED 1,102 – 4,444 | **AED 13,221 – 53,325/yr** | $3,600 – $14,520/yr | ~**AED 1.10–1.65/officer/mo** typical blend (~**AED 3.86–4.44/officer/mo** all-Haiku peak) |
| **MizanHSE Site-Based Tiers** ([`docs/business-strategy.md`](./business-strategy.md)) | Per active site | **AED 3,588/yr** (Starter, 1 site)<br>**AED 9,588/yr** (Pro, up to 3 sites)<br>**AED 18,000+/yr** (Enterprise) | $977 – $4,901+/yr | Predictable site-level SaaS pricing with **zero per-worker seat tax** |

Why per-seat pricing is rejected in favor of site-based tiers:
1. **Penalizes frontline adoption:** Charging per login pressures contractors to ration accounts, leaving field staff and junior officers off the platform and creating blind spots.
2. **Causes mid-project budget shock:** Subcontractor headcount fluctuates rapidly across civil, MEP, and fit-out phases; per-seat fees inflate unpredictably when crews ramp up.
3. **Decouples price from outcomes and COGS:** Safety risk, regulatory audit scope, and actual serverless + LLM API spend scale with **active sites and analysis volume**, not static seat count.

---

## 4. Judge-Facing Viability, UX Separation & ROI Summary

### 4.1 Role-Separated UX (Guided Worker Intake vs. Curated HSE Queue)
- **Field Worker (`worker`):** Decluttered, bilingual **EN / Arabic (RTL)** intake view focused on rapid ground-up reporting (`+ Report New Hazard`, quick hazard chips, optional compressed photo capped at 250 KB) with zero admin, analytics, or settings clutter — and **zero per-worker seat fee**.
- **Site Supervisor (`supervisor`):** Scoped operational workspace (**Overview**, **Hazard Reports**, **Corrective Actions**) for day-to-day field coordination without access to unauthorized closure controls or workspace settings.
- **HSE Officer / Lead HSE Officer (`hse_officer`):** Curated approval and verification queue (`Awaiting HSE Review`, `Approve` / `Edit Draft` / `Reject`, rationale capture, and manual `Verified Closed` sign-off enforced server-side via Supabase JWT/RLS).

### 4.2 Downtime & Regulatory Fine-Avoidance ROI
- A **single preventable stop-work order, site shutdown day, or municipal HSE penalty** in the UAE typically costs tens to hundreds of thousands of AED — dwarfing an indicative **AED 299–799/month** site subscription (**AED 3,588–9,588/year**).
- Faster triage, overdue escalation visibility, and structured before/after audit records mapped to **ADOSH-SF Element 8** and **Dubai Decree No. 19 of 2025 / Administrative Resolution No. 112 of 2026** *(reference-only workflow alignment, not authority-certified)* help protect project schedules and insurer/authority standing.

### 4.3 Explicit Human-in-the-Loop (HITL) Governance
- **No autonomous approval or closure:** AI never auto-approves or auto-closes hazards (`autoClosure: false`, `needs_human_approval: true`).
- **Clear separation of duties:** AI provides **PII-redacted** triage drafts and priority cues (with a zero-cost offline deterministic rule fallback when connectivity drops); qualified human HSE officers retain exclusive authority over corrective-action creation and `Verified Closed` sign-off.

### 4.4 Crisis & Natural-Hazard Limitations (Judge FAQ)
- **What MizanHSE does NOT do:** MizanHSE **cannot predict earthquakes, detect seismic activity, extinguish fires, or automatically dispatch emergency hardware or first responders**.
- **What MizanHSE DOES support during and after a crisis:**
  1. **Post-event damage logging:** Rapid bilingual (EN / Arabic RTL) capture of fire, smoke, heat, or structural aftermath with offline-first persistence and optional compressed site photos (capped at 250 KB) when cellular networks are congested.
  2. **Stop-work escalation & evacuation tracking:** Clear `EMERGENCY / STOP-WORK` alerts and muster-point / evacuation review checks routed directly to qualified human HSE officers.
  3. **Audit trails for recovery & compliance:** Structured timestamps, officer rationales, and manual `Verified Closed` sign-offs (`autoClosure: false`) supporting insurers, contractors, and municipal re-entry inspections.
- **Active Emergency Reminder:** For any live fire, structural collapse, or earthquake emergency, evacuate immediately and contact **UAE Civil Defence (`997`)**, **Ambulance (`998`)**, or **Police (`999`)** (or the local emergency number).

### 4.5 Visuals & Speed Claims (Judge Visual Guide)
- **No fake sensor maps or autonomous containment claims:** MizanHSE deliberately avoids mocked IoT floor-plan heatmaps, simulated seismic/smoke telemetry, or claims of autonomous physical containment. The platform has no hardware/sensor integration or automated responder dispatch, and stating clear software boundaries strengthens judge and contractor trust.
- **Scoped speed claims:** **Advisory triage drafts and escalation alerts run in seconds** (or immediately via the offline deterministic rule engine), whereas **physical containment, emergency dispatch (`997` / `998` / `999`), and `Verified Closed` sign-off are strictly human-verified** (`autoClosure: false`, `needs_human_approval: true`).
- **Safe reference visuals for pitch slides & demos:**
  1. **Pre- / Post-Incident Advisory Timeline:** Shows seconds-level software triage and HSE queue alerts clearly separated from human-led physical containment, `997`/`998`/`999` dispatch, and post-event audit logging.
  2. **4-Stage Human-Gated Workflow:** `1. Guided Worker Intake -> 2. PII-Redacted AI / Offline Rule Triage -> 3. Mandatory HSE Approval Gate -> 4. Tracked Action & Manual Verified Closure`.
  3. **Bilingual RTL & Offline-First Architecture Diagram:** `<750 KB` Vercel Pro shell, EN / Arabic RTL mirroring, `localStorage` offline queue + 250 KB photo cap, Claude Haiku 4.5 / Gemini 2.5 Flash-Lite fallback, and Supabase Pro Supavisor pooling + JWT-scoped RLS.

### 4.6 What Was Deliberately Left Out (Out of Scope)
1. **No live spatial floor plans with sensor-driven evacuation routing:** MizanHSE has no IoT, fire-panel, or seismic hardware telemetry integration, and deliberately avoids fabricated floor-plan overlays or simulated evacuation pathing that could mislead field teams during a real incident.
2. **No automated physical containment or unguarded emergency auto-dispatch:** MizanHSE never triggers physical controls, shuts down equipment, dispatches emergency services automatically, or auto-closes hazards (`autoClosure: false`, `needs_human_approval: true`). Active fire, collapse, or earthquake emergencies always require immediate evacuation and manual contact with **UAE Civil Defence (`997`)**, **Ambulance (`998`)**, or **Police (`999`)**, plus human HSE Officer sign-off.
3. **No claims of autonomous accident prediction, prevention, or resolution:** Neither MizanHSE's UI nor its pitch/marketing copy claims that the AI predicts, prevents, or resolves site accidents on its own. The platform provides PII-redacted advisory triage, structured HSE approval workflows, offline fallback, and auditable manual closure records.

---

## 5. Caveats & Assumptions

- Figures in Section 2 represent **cloud infrastructure and LLM API COGS only**. They exclude go-to-market, customer onboarding/support labor, payment processing fees, UAE corporate/VAT compliance overhead, and potential dedicated single-tenant UAE region hosting premiums.
- Pricing estimates are **illustrative** and based on published vendor rates (`Vercel Pro`, `Supabase Pro`, Anthropic Haiku 4.5, Google Gemini 2.5 Flash-Lite) as of the pitch draft date. Actual bills vary with real token lengths, photo retention policies, and regional egress.
- Regulatory alignment copy remains reference-only (not authority-certified); all AI outputs require qualified HSE officer verification before corrective-action creation or closure.
