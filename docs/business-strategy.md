# SiteReady AI — Business Strategy & Go-to-Market Plan

**Target Wedge:** UAE specialty subcontractors (MEP, civil, fit-out, scaffolding; 1–5 active sites, ~50–500 workers) needing fast, independent **Verified Corrective-Action Closure** without the enterprise bloat of Procore, HammerTech, or SafetyCulture. **Adjacent Expansion:** UAE industrial maintenance teams.
**Core Differentiator:** **Verified Corrective-Action Closure** with human-in-the-loop HSE verification — not generic hazard reporting.
**Regulatory Alignment:** Aligned with **ADOSH-SF Element 8 (Section 3.5 close-out effectiveness review)** and **Dubai's Construction Safety Guide (Decree No. 19 of 2025 / Administrative Resolution No. 112 of 2026)**.
**Document status:** Strategy draft for competing judge review. Not yet a product spec.

---

## 1. Product Overview

SiteReady AI helps UAE SME construction contractors run safer sites by turning
subjective daily hazard reporting into a closed-loop corrective-action workflow.
Construction workers submit hazards from the ground up; HSE and site safety
officers review, assign, and approve closure — with an AI assist layer for
triage, confidence scoring, and fallback rule-engine analysis when connectivity
fails.

**Two user roles:**

| Role | Primary actions | Experience goal |
|---|---|---|
| Construction workers | Report hazards from the ground up (simple form), receive clearance | Fast, foolproof reporting — no jargon |
| HSE / Safety Officers | Review reports, assign corrective actions, approve/reject, verify closure | Reviewer / enforcer — sees priorities, timelines, and accountability |

**The buyer / payer is NOT the worker.** The buyer is the **HSE / Operations
Manager**, who evaluates the tool's risk-reduction impact. The **company owner or
director pays per active site** — deliberately avoiding per-worker charges in the
initial phase to remove the biggest procurement objection for SMEs.

---

## 2. Go-to-Market Strategy

### Who we sell to
- UAE SME construction contractors (residential, civil, fit-out, and
  infrastructure subsectors)
- Affected: contractors with 1–5 active sites, 50–500 total workers
- Decision-maker: HSE / Operations Manager
- Payer: Company owner / director
- Economic buyer: Owner / director (P&L − overhead or safety-line budget)

### Launch positioning
- **Sharp Market Wedge:** Lead with **UAE specialty subcontractors and recurring-hazard field teams** who need fast, independent, ADOSH-SF-aligned before-and-after closure proof without the bloat or per-seat overhead of Procore, HammerTech, or SafetyCulture.
- **Core Differentiator:** Emphasize **human-in-the-loop HSE verification and verified closure rates** — not generic hazard logging.
- **Pilot-first, per-site pricing.** No per-worker fees in the prototype phase —
  this is the single most important pricing decision because it removes the
  "is this worth it for our size?" objection.

### Post-Demo Validation Roadmap & Proof Plan (3 Steps)
1. **Before/After Photo Proof (Timestamp & Location):** Capture timestamped, location-tagged before/after photographic evidence for ADOSH-SF Element 8 (Section 3.5) close-out effectiveness review and Dubai Construction Safety Guide compliance.
2. **Arabic/English + Offline Mobile Capture:** Expand bilingual Arabic/English field capture and offline mobile resilience for low-connectivity site zones.
3. **2-Week UAE Pilot + 10 Subcontractor Interviews:** Run a 2-week live UAE field pilot alongside 10 specialty subcontractor interviews measuring **on-time verified closure rate** and overdue corrective action reduction.
- **Founding Customer Pilot.** First 3 customers get a **60-day Founding Customer
  Pilot** (discounted, included onboarding, priority support, and case-study
  rights). This creates early adopters and real-world evidence before the full
  public launch.

### Messaging for the judge
- Focus on **measurable operational outcomes** (see Metrics below), not feature
  lists.
- Emphasise the **human-in-the-loop safety gate** — human HSE officers stay in
  control; the AI assists.
- The **fallback rule engine** (offline mode) is a differentiator in UAE
  construction sites where connectivity is unreliable in remote or live zones.

---

## 3. Pricing Model

**Pricing is per active site** — no per-worker charges initially.

| Tier | Price | Scope | Target customer |
|---|---|---|---|
| **Starter** | AED 299 / month | 1 active site | New contractor or site |
| **Professional** | AED 799 / month | up to 3 active sites | Growing SME with multiple sites |
| **Enterprise** | AED 1,500+ / month | unlimited / custom | Large contractors, multi-site groups |

**Why per-site, not per-worker:**
- SMEs need to justify cost against a small number of sites, not hundreds of
  workers.
- No hidden scaling charges that surprise owners mid-project.
- The HSE/safety value (closure rates, overdue fixes, reporting time) is
  site-level, so per-site pricing maps to the value metric.

**Founding Customer Pilot:**
- First 3 customers: **60-day Founding Customer Pilot**
- Includes: discounted flat fee (pilot pricing), onboarding, priority support,
  and a case-study write-up with the customer's permission
- Goal: deliver measurable results (reporting time, overdue actions, closure
  percentage) to build evidence for the full launch

---

## 4. Prototype Budget & Operational Metrics

### Prototype budget target
**AED 500–2,500** — self-built. The prototype is lean:
- Self-built UI + JS logic (no external AI fees in prototype)
- Fallback rule engine (offline mode) so no cloud API dependency
- No paid third-party services; all data stored locally
- No per-worker tracking or per-site subscriptions in prototype

### Focus metrics (measurable, not vanity metrics)
| Metric | How it's measured | Why it matters |
|---|---|---|
| **Reporting time** | Average seconds from hazard submission to saved | Faster reporting = more reports = better hazard visibility |
| **Overdue actions** | Count of corrective actions past due date | Direct measure of site safety compliance lag |
| **Closure percentage** | % of open actions closed within due window | The core KPI: action gets done, not just logged |
| **Fallback usage** | Frequency of offline-mode rule engine activation | Indirect measure of site connectivity constraints |
| **HSE approval time** | Time from report → approved action | Process efficiency for the buyer |

**Why these metrics?**
- They are **actionable**, not aspirational.
- They map directly to the buyer's pain: an HSE manager spending time chasing
  paper logs wants to see reduced overdue actions and higher closure rates.
- They are easy to demonstrate in a 60-second prototype demo.

---

## 5. Judges Q&A Cheat Sheet

### "How does it actually work in practice?"
Start with the worker: they open the app, tap "Report Hazard", fill in the
short form (site, hazard type, photo, description), and submit. The AI suggests
a category + priority. **A human HSE officer must approve the action** before
any corrective work starts. The HSE officer reviews, edits if needed, assigns
it, sets a due date, approves, and adds a closure note. The worker sees the
closure. **If AI is down or offline, the fallback rule engine kicks in** with
the same safe-approval workflow.

### "How do you define 'closure'?"
Closure = an approved corrective action with a verified completion note (photo
or checkbox) tied to the original hazard. A closure is not a tick-box: the
HSE officer confirms the fix is done before the action leaves "In Progress".
This is the human-in-the-loop safety gate.

### "What if a worker submits a hazard and the AI is wrong?"
The worker's submission always lands; the AI is a triage suggestor. An
HSE/officer approves or edits before any action is created. If the AI fails,
the fallback rule engine takes over automatically (offline mode) — same UI,
same approval gate.

### "How do you make money?"
Per active site, not per worker. Starter AED 299/mo = 1 site. No per-worker
pricing initially because SMEs resist recurring per-capita costs.

### "How do you enter the market?"
Pilot-first: 60-day Founding Customer Pilot for the first 3 customers.
Self-built prototype (AED 500–2,500 budget) to prove the workflow. Then full
launch to UAE SMEs with Professional (up to 3 sites) and Enterprise (1,500+)
tiers.

### "How do you keep it simple for high-school-graduate workers?"
Short fields, plain English, photo-first, no heavy forms. The AI suggestor
reduces typing. The UI uses everyday words ("Backup Rules On (Offline Mode)",
"Fix-up tasks to make the site safe", "A safety officer must approve before
fix-up work starts").

### "What happens to data privacy?"
No worker PII leaves the site unless the worker submits it. The app sends only
the free-text hazard report and location to the AI function; no names, locations
(beyond the report text), or personal data leak to the AI model. Audit trail is
local (localStorage) and viewable from the Execution Log drawer.

---

## 6. 3-Question Interview Script (Safety Officers)

Use these questions **before spending extra money** on development. They uncover
the real workflow, terminology, and priorities.

1. **"When a worker reports a hazard on your site today, what happens next —
   and where does it get stuck?"**
   *Look for:* paper logs, no follow-up, no owner, no closure tracking.
   This is your wedge for showing where the tool removes the bottleneck.

2. **"What does 'that hazard is fixed' actually look like to you — what would
   you need to see or check before you call it closed?"**
   *Look for:* a completion note, a photo, or an HSE sign-off. This defines
   what "closure" means and why a simple checkbox won't satisfy them.

3. **"What gets in the way of closing Hazards faster — and who pays for a tool
   that helps you — you, your manager, or your owner?"**
   *Look for:* process friction (assigning, overdue tracking, checking paper),
   and the decision chain (operational manager assesses, owner pays per site).
   This validates the pricing and persona.

---

## 7. Summary

SiteReady AI enters the UAE SME construction market with a **per-site,
no-per-worker pricing model** targeting HSE/Operations Managers who pay and
worker contractors who report. The **60-day Founding Customer Pilot** (first 3
customers) and **AED 500–2,500 self-built prototype** keep the baseline lean and
evidence-first, while the **measurable operational metrics** (reporting time,
overdue actions, closure percentage) give the buyer a clear, testable
improvement to evaluate.
