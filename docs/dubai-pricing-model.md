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

## 4. Caveats & Assumptions

- Figures in Section 2 represent **cloud infrastructure and LLM API COGS only**. They exclude go-to-market, customer onboarding/support labor, payment processing fees, UAE corporate/VAT compliance overhead, and potential dedicated single-tenant UAE region hosting premiums.
- Pricing estimates are **illustrative** and based on published vendor rates (`Vercel Pro`, `Supabase Pro`, Anthropic Haiku 4.5, Google Gemini 2.5 Flash-Lite) as of the pitch draft date. Actual bills vary with real token lengths, photo retention policies, and regional egress.
- Regulatory alignment copy remains reference-only (not authority-certified); all AI outputs require qualified HSE officer verification before corrective-action creation or closure.
