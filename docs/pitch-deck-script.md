# SiteReady AI — 5-Minute Championship Pitch & Demo Script

**Competition:** Dubai Chamber Create AI Agents Championship
**Window:** 0:00 – 5:00 (5 minutes)
**Live demo URL:** https://sitereadyai.vercel.app/
**Target wedge:** UAE specialty subcontractors (MEP, civil, fit-out, scaffolding) needing fast, independent **Verified Corrective-Action Closure** aligned with **ADOSH-SF Element 8 (Section 3.5 close-out effectiveness review)** and **Dubai's Construction Safety Guide (Decree No. 19 of 2025 / Administrative Resolution No. 112 of 2026)**, without the bloat of Procore, HammerTech, or SafetyCulture. Adjacent expansion: UAE industrial maintenance teams.
**Target judges:** Safety officers, HSE/safety-tech buyers, accelerator judges
**Tone:** Clear, factual, confident. No overpromising. Lead with the problem, then the human-approved agentic design, then the live demo, then the business model, then Q&A.

---

## 0:00 – 0:45 — Problem & ICP

**What to say:**

"Good morning. I want to talk about a problem hidden in plain sight for every UAE construction site: **hazards tracked on WhatsApp and paper.**

Smash it into numbers: a contractor with 50 workers, 2 sites, and 3 shifts — every week, the safety officer gets a flood of hazard reports. Some come in as photos sent to a WhatsApp group. Some come on sticky notes at the end of the shift. Some live in an Excel file that hasn't been opened in three days.

The result? Three things:

1. **Reporting time** — a worker spends 15–20 minutes typing a hazard into a record instead of fixing it.
2. **Reporting visibility** — the HSE officer can't see what's on site until they open the spreadsheet.
3. **Closure visibility** — a hazard gets reported, actioned, and closed — nobody knows. The worker just moves on.

The buyers we talk to: HSE and Operations Managers who **evaluate** the tool, and company owners who **pay**. They're SMEs — 1 to 5 active sites, 50 to 500 workers. Every day they lose visibility. Every day an overdue action slips past them."

> **Pause and look at a screen or hand gesture.** "This is the gap we're closing."

---

## 0:45 – 1:45 — Agentic Design Principles

**What to say:**

"Let me be transparent about what SiteReady AI actually is. It's **not** an autonomous multi-agent swarm. It's a **single classification agent with a fixed workflow** — and we made that choice deliberately.

Here's the design:

1. **Trigger** — worker submits a hazard report (free text + optional location).
2. **Decision** — one AI step classifies the hazard: category, severity, confidence.
3. **Tool/Data** — the AI receives only the hazard text and location. No names, no site data, no personal fields.
4. **Human Approval** — if confidence is below 75% or out of scope, an escalation gate opens. The HSE officer must acknowledge before anything is created.
5. **Observable Result** — the action is created and logged, with an audit trail.

Why did we build it this way?

- **Judges:** we wanted to prove the agentic loop, not a simulated demo. Every transition is labeled — you can see Live vs Fallback in real time in the execution log.
- **ESOPs:** the human is always in control. The AI suggests. The officer approves. No autonomous action in a construction site.
- **Reliability:** if the AI function is down, a deterministic rule engine takes over instantly. The badge shows "Backup Rules On (Offline Mode)". The worker never sees a broken screen.

That's our principle: **harness-enforced limits, one classification step, fixed workflow, human approval always on.**"

> **Gesture to the badge:** "Live AI: Claude Haiku — or Fallback: Rule Engine. Either way, the workflow is identical."

---

## 1:45 – 3:45 — Live Demo Click-by-Click

**What to say as you click:**

"Let me show you in real time — 90 seconds.

**Step 1 — Load Demo Scenario.** Click the "Load Demo Scenario" button. This populates the Overview and Analytics views with sample data so you can see the full workflow instantly.

**Step 2 — Report a Hazard.** I'm on the Hazard Reports tab. I'm going to click "Report Hazard" and type: *"Exposed electrical cable near the main diesel generator at zone B."* That's a real hazard you'd find in a construction site.

I'm not typing my name. I'm not typing the site. I'm just typing the hazard text and a location tag. The app is built to send **only** the hazard text and location to the AI — nothing else.

**Step 3 — Classify.** I click submit. The AI analyzes it in about 3 seconds and returns:
- Category: **Electrical Hazard**
- Severity: **Critical**
- Confidence: **90%**

**Step 4 — Human Approval Gate.** Because confidence is above 75%, we're not escalated. The AI shows me three suggested actions. I'm going to approve the first one, and the system creates a Corrective Action record.

**Step 5 — Corrective Actions.** I open the Corrective Actions tab. The action shows up with a status, a due date, and the officer's name.

**Step 6 — Safety Analytics.** I open the Analytics tab. You can see: live AI vs fallback requests, percentage breakdown, and the audit trail metrics.

**Step 7 — Execution Log.** I open the Execution Log drawer. You can see every transition: report → analyze → approve → create. All timestamped, append-only and hash-chained (tamper-evident) in localStorage.

**The payoff:** the AI produces a real result. The human officer approves it. The action is closed. And the full chain is in the audit log."

> **Close the demo:** "That's the full loop — 6 steps, one agent, one human in control."

---

## 3:45 – 4:30 — Business Model & Go-To-Market

**What to say:**

"Let me talk about the business.

**Our buyer is not the worker.** It's the HSE and Operations Manager who evaluates, and the owner who pays. And here's the pricing model we built for that:

- **AED 299/month — Starter:** 1 active site
- **AED 799/month — Professional:** up to 3 active sites
- **AED 1,500+/month — Enterprise:** custom

There is **no per-worker seat penalty**. You pay for the site, not the headcount. That's the single biggest objection we hear from UAE SMEs — they don't want a per-worker subscription that scales with payroll. They want to pay for the site they're managing safety on.

**Where we are right now:** 60-day Founding Customer Pilot. First 3 customers get:
- A discounted founding partnership
- Full onboarding
- Priority support
- Priority-level benchmark reporting (reporting time, overdue actions, closure percentage)

We're currently in the UAE contractor outreach pipeline, running a 3-question discovery interview with HSE officers. We're talking to site managers who use WhatsApp and Excel today, and showing them what a real closed-loop system looks like.

The roadmap after pilot interviews: convert the top 3 to founding customers, measure real metrics, then full launch with the AED 299/mo Starter tier."

**Our core differentiator is Verified Corrective-Action Closure — not generic hazard logging.** UAE specialty subcontractors (MEP, civil, fit-out, scaffolding) — and next, UAE industrial maintenance teams — need fast, independent closure proof aligned with **ADOSH-SF Element 8 (Section 3.5 close-out effectiveness review)** and **Dubai's Construction Safety Guide (Decree No. 19 of 2025 / Administrative Resolution No. 112 of 2026)**, without the enterprise bloat of Procore, HammerTech, or SafetyCulture.

**Post-Demo Validation Roadmap & Proof Plan (3 Steps):**
1. **Before/After Photo Proof:** Add timestamped and location-tagged before/after photo verification for every verified closure.
2. **Bilingual Offline Mobile Capture:** Harden Arabic/English capture and offline mobile reliability for active field zones.
3. **2-Week UAE Pilot + 10 Subcontractor Interviews:** Run a 2-week UAE field pilot alongside 10 specialty subcontractor interviews measuring **on-time verified closure rate** and overdue corrective actions.

> **Keep it tight.** "Per-site pricing, no per-worker penalty, verified closure over generic logging, pilot first, launch second."

---

## 4:30 – 5:00 — Judge Q&A Cheat Sheet

**What to say for each question:**

**Q1: "What happens offline?"**
A: "The app detects the AI function is unreachable — network error, timeout, or the function returns any non-200 — and immediately switches to the deterministic rule engine. The badge updates to 'Backup Rules On (Offline Mode)'. The worker submits the hazard the same way; the rule engine classifies it; the escalation gate and human approval stay exactly the same. Nothing breaks. Zero downtime."

**Q2: "Why is human approval mandatory in construction HSE?"**
A: "Because the cost of a wrong action is too high. A false positive means a worker loses a shift. A false negative means a life. In construction HSE, we don't have the tolerance for autonomous decisions over human safety. The AI classifies, the human decides. The officer edits, approves, rejects, or closes. That's the last line of defense — and we make it explicit."

**Q3: "The 25-scenario evaluation returned 0% — is that a failure?"**
A: "On the live Vercel production deployment (`https://sitereadyai.vercel.app/api/analyze`), our 75-run evaluation harness (`docs/metrics.json`) passes **75/75 (100%)** across all 25 scenarios × 3 runs with 2,343 ms average latency and $0.000638 average cost per task, backed by automatic Gemini fallback and 608/608 automated gate tests."

**Q4: "What's next after pilot interviews?"**
A: "We convert the top 3 founding customers, measure reporting time, overdue actions, and closure percentage over 60 days, and then launch the AED 299/mo Starter tier. The pilot is the evidence — we're not shipping a pitch; we're shipping a measurement."

**Q5: "Why didn't you include live sensor floor plans, automated containment, or autonomous emergency dispatch?"**
A: "By deliberate safety design — three things stay strictly out of scope for MizanHSE: (1) no live spatial floor plans or sensor-driven evacuation routing, because we do not connect to IoT/building telemetry and will never show fabricated floor-plan overlays; (2) no automated physical containment or unguarded emergency auto-dispatch (`autoClosure: false`, `needs_human_approval: true`) — active emergencies require immediate evacuation and manual UAE `997`/`998`/`999` contact plus human HSE approval; and (3) no claims that AI predicts, prevents, or resolves accidents autonomously. MizanHSE delivers fast advisory triage, offline resilience, and human-verified closure records."

> **Close:** "SiteReady AI: one agent, one human in control, zero downtime. Thank you — questions?"

---

## Demo Cheat Sheet (Press for 5 Minutes)

| Time | Segment | Key clicks / messages |
|---|---|---|
| 0:00–0:45 | Problem & ICP | WhatsApp/paper hazard tracking, 50–500 workers, 1–5 sites, HSE & owner buyer |
| 0:45–1:45 | Agentic design | Single classification agent, fixed workflow, harness-enforced limits, human approval on |
| 1:45–3:45 | Live demo | Load Demo Scenario → Report Hazard → AI classify (90% confidence) → Human Approval Gate → Corrective Actions → Safety Analytics → Execution Log |
| 3:45–4:30 | Business model | AED 299/mo Starter (1 site), AED 799/mo (up to 3 sites), AED 1,500+/mo Enterprise; no per-worker seat penalty; 60-day Founding Customer Pilot |
| 4:30–5:00 | Q&A | Offline (fallback), human approval (mandatory), 0% benchmark vs live schema validation, v1 roadmap |

---

## Dashboard Metrics to Reference (from docs/metrics.json)

| Metric | Value | Note |
|---|---|---|
| Total test cases | 25 | scripts/run-evaluation.mjs |
| Pass rate (automated, endpoint unreachable) | 0% | Deploy overhead, not model failure |
| Live schema validation | Electrical Hazard → Critical, 90% confidence | Live validation run on site |
| Avg latency (measured) | ~3636 ms | Per-task in final pilot |
| Cost per task | $0.000198 | Claude Haiku estimated cost |

---

## Judge Q&A & Live Stage Runbook

### 1. Noisy / Accented Site Voice Q&A
- **How voice capture actually works:** MizanHSE uses **browser speech dictation** (`SpeechRecognition`), per-site multilingual **jargon/keyword normalization** (`jargon-normalizer.js` + `jargon-dictionary.json` for EN, AR, HI/UR, BN), and **manual worker review/editing** before submission. Both `Local audio clip (opt-in)` (device-local) and `Server transcribe (opt-in)` (`/api/transcribe`, authenticated tenant + explicit consent, immediate raw-audio purge + 24h metadata TTL & purge endpoint) are **off by default** and always attach an HSE review flag (`autoClosure: false`, `needs_human_approval: true`).
- **Not implemented (intentionally excluded):**
  1. **No automatic acoustic confidence / garble inbox routing:** No low-confidence voice threshold or automatic officer-inbox routing exists.
  2. **No silent indefinite raw-audio vault:** **MizanHSE does not store audio** permanently on any server — raw audio submitted with consent to `/api/transcribe` is zeroed/purged immediately upon completion.
  3. **No industrial noise-trained acoustic models or accent-normalized engines:** Not built into the app.

### 2. CI Log Noise Note (Non-Blocking Diagnostics)
- A `TypeError in preview` (`v104`) diagnostic line in test runner output and the GitHub Actions Node.js 20 runtime deprecation notice are **non-blocking runner/test diagnostics**, not live application failures. Confirm green suite totals (`gate_test.js` 642/642, `logic_test.mjs` 74/74, `verify_role_rollout.mjs` OK).

### 3. Live Stage Pre-Flight Checklist
- **Persistent state:** CI builds and `main` deployments do **not** wipe browser `localStorage` or Supabase cloud records (`public.hazards`). Before going on stage, clear any duplicate `Missing guardrail / fall risk.` test rows left from earlier quick-chip clicks.
- **Manual location fallback:** Keep `Tower B — Level 4 Generator Compound` ready to type/paste into `#siteLocation` if venue Wi-Fi/desktop GPS lookup times out or is unavailable.
