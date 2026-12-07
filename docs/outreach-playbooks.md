# SiteReady AI — Outreach Playbooks

**For:** sales & founder-led outreach to UAE SME construction contractors
**Goal:** Move raw leads into discovery interviews and 60-day Founding Customer Pilots
**Pricing anchor:** AED 299/mo Starter (1 site) — no per-worker charges

---

## 1. Clean & Filter Raw UAE Lead Lists

Before outreach, apply this filter pipeline to any raw lead spreadsheet (CRM,
linkedin export, event list, or broker list).

### Step 1 — Deduplicate
- Treat rows as duplicates if either:
  - Email + company name match, OR
  - Phone + company name match
- Keep the row with complete data (best contact, most recent updated date)
- Do not send to the same company twice

### Step 2 — Separate non-construction
Remove immediately (do not outreach):
- Any company tagged `non-construction`, `services`, `education`, `healthcare`,
  `retail`, `technology`, or `government` (unless they explicitly do construction
  or site work)
- Companies with fewer than 10 employees AND no construction activity tag
- Rows with missing/invalid email or phone

### Step 3 — Separate un-enriched rows
- **`Click to run` / `Access email`** status means the contact info has not
  been verified or enriched.
- Do NOT send unsolicited outreach to un-enriched rows.
- Move these to a `Verification needed` queue:
  - Use LinkedIn Sales Navigator, company website, or a phone call to capture
    the actual HSE/officer email
  - If un-enriched leads cannot be verified within 2 outreach attempts, mark
    `Unreachable` and remove from active pipeline

### Step 4 — Prioritize SME / mid-sized construction contractors over large
enterprises
| Rank | Segment | Why | Target |
|---|---|---|---|
| 1 | SME / mid-sized | 1–5 sites, 50–500 workers; decision-maker is Operations Manager; owner pays per site; no per-worker charges | **Primary** |
| 2 | Self-employed contractor | 1–2 sites, <50 workers; simple workflow; low cost | **Secondary** |
| 3 | Large enterprise | 100+ workers, multiple sites; procurement-heavy; likely needs per-site enterprise pricing | **Tertiary** |

**Priority rule:** outreach effort on Rank 1 first. Rank 3 only after Rank 1 is
at pilot capacity (3 customers) or if Rank 1 pipeline is empty.

**Enrichment requirement:** every Rank 1 lead must have confirmed email + phone
before outreach. Rank 2 and 3 may use `Click to run` rows with 2 contact attempts.

---

## 2. Tailored Outreach Messages

**Tone:** plain, respectful, no overpromising. Never claim accident reduction —
say "helps you track and close hazards faster" and let the pilot prove it.

### Outreach message — HSE / Safety Officer
**Channel:** Email (or LinkedIn InMail)

> Hi [First name],
>
> I lead safety tracking for UAE construction sites and I'm reaching out
> because SiteReady AI helps contracting companies turn hazard reports into
> closed corrective actions — without adding per-worker costs.
>
> We're running a **60-day Founding Customer Pilot** for the first 3 sites in
> [Emirate]. It's free/discounted for the pilot and includes an HSE officer who
> can show you how reporting time, overdue actions, and closure percentage
> actually change on your site.
>
> Would you have 15 minutes next week to see if it fits your workflow?
>
> Best,
> [Your name]

**No-accident-reduction claim disclaimer** (use in follow-up): "We're not selling
accident reduction — we're selling a simpler way to log hazards and track
closure. The pilot metrics will show you the real operational impact."

### Outreach message — Operations Manager
**Channel:** Email

> Hi [First name],
>
> Most construction safety tools charge per worker. We priced SiteReady AI
> **per active site** instead — AED 299/month for one site, AED 799/month up
> to three sites — because site managers want to see the cost against the
> actual site, not the worker count.
>
> We're opening the **60-day Founding Customer Pilot** for the first three
> contractors in [Emirate]. The pilot includes full onboarding, an audit
> trail of reporting time and overdue actions, and a clear closure percentage
> before anyone compares it to their current process.
>
> Can I walk you through the 3-step demo in 15 minutes?

### Outreach message — Company decision-maker (owner / director)
**Channel:** Email (or phone)

> Hi [First name],
>
> SiteReady AI helps UAE construction sites track hazards and close
> corrective actions faster, with one simple pricing model: per site, not per
> worker.
>
> We're onboarding the first three founding customers for a **60-day pilot**
> at AED 299/month per site. During the pilot we'll show you the reporting
> time, overdue actions, and closure percentage — real numbers, not a demo.
>
> I'd like 15 minutes to show you how it would look on your next site. Are
> you free Tuesday or Thursday?

**Follow-up rule:** if the decision-maker doesn't reply, follow up with the
Operations/HSE officer who is the day-to-day evaluator. The owner pays; the
HSE officer uses.

---

## 3. 15-Minute Discovery Script (Live Call / Video)

Use when a lead accepts the 15-minute discovery call.

| Minutes | Focus | What to ask / say |
|---|---|---|
| 0–2 | Warm up | Confirm role, site count, and who pays for safety tools |
| 2–5 | Current workflow | "How do you log hazards today? Paper, Excel, or nothing?" |
| 5–8 | Bottleneck | "Where does a hazard report go after you submit it? Who owns it?" |
| 8–11 | Closure | "What does 'done' look like for a hazard? Photo? Note? HSE sign-off?" |
| 11–13 | Fit | "Would a pilot that measures reporting time, overdue actions, and closure % be useful?" |
| 13–15 | Close | "Are you open to a 60-day Founding Customer Pilot? First 3 sites only." |

**Rule:** never pitch features. Pitch the pilot metrics they already told you
matter to them.

---

## 4. Pilot Conversion & Next Steps Checklist

Append this to `docs/pilot-tracker.md` under a "## Pilot Conversion & Next Steps" heading.

### From discovery interview → pilot sign-off

- [ ] **Discovery call completed** — captured role, site count, current tooling,
      key interview notes, and target metrics in `docs/pilot-tracker.md`
- [ ] **Decision-maker & payer confirmed** — HSE/Operations Manager (evaluator)
      and Owner/Director (payer) identified
- [ ] **Pilot scope agreed** — number of active sites, which site(s), start date
- [ ] **Pricing confirmed** — AED 299/mo per active site, or pilot discount for
      founding customer
- [ ] **Data & privacy notice acknowledged** — worker data handling confirmed
- [ ] **60-day founding customer pilot signed** — written (email) agreement +
      start date recorded
- [ ] **Onboarding scheduled** — load demo scenario + set up audit trail
- [ ] **Baseline metrics captured** — reporting time, overdue actions, closure %
      baseline (before pilot)

### From pilot sign-off → paid conversion

- [ ] **Day 1–7** — pilot setup & demo scenario loaded; trial run on one site
- [ ] **Day 8–21** — first audit trail entries: reporting time, overdue actions,
      closure %
- [ ] **Day 22–40** — mid-pilot check-in; confirm the pilot is useful; adjust if
      workflow friction exists
- [ ] **Day 41–55** — final data collection; deliver measurable results summary
      (reporting time, overdue actions, closure %) to customer
- [ ] **Day 56–60** — decision point: pilot outcome vs. original target metrics
- [ ] **Paid conversion** — convert to AED 299/mo Starter (1 site), AED 799/mo
      (up to 3 sites), or Enterprise (1,500+)
- [ ] **Case study / testimonial** — capture customer permission for a short
      success story
- [ ] **Founding Customer Pilot closed** — mark `Pilot complete` in tracker;
      move to full customer record

### Status values (populate the Pilot Status column)

| Status | Meaning |
|---|---|
| Not started | No outreach yet |
| Verified | Lead cleaned, enriched, and ready for outreach |
| Interview done | Discovery call completed, notes captured |
| Pilot active | Signed 60-day founding customer pilot |
| Pilot complete | 60 days ended, metrics delivered |
| Won | Converted to paid Starter/Professional/Enterprise |
| Lost | Declined or paused |

---

## 5. Owner & Owner/Payer Rules for Outreach

- **Owner or director pays** — no per-worker charges in the starter model
- **HSE/Officer evaluates** — they use it; the owner pays the bill
- **Pilot-first** — 60-day Founding Customer Pilot for the first 3 sites
- **No overpromising** — never promise accident reduction; sell operational
  metrics (reporting time, overdue actions, closure %)
- **Per-site pricing** — AED 299/mo (1 site), AED 799/mo (up to 3 sites),
  Enterprise (1,500+/mo)


---

## UAE Specialty Subcontractor Outreach Scripts (MEP, Civil, Fit-Out, Scaffolding)

### 1. WhatsApp / Quick DM (30 seconds)
> Hi [Name], I'm building **SiteReady AI** for UAE specialty subcontractors (MEP, civil, fit-out, scaffolding) to replace WhatsApp/Excel hazard chasing with **Verified Corrective-Action Closure** (before/after photo proof + UAE GST timestamp + ADOSH-SF Element 8 / Dubai Decree 19 audit PDF). Could I ask you 5 quick questions (10 mins) about how your team tracks overdue corrective actions today? No pitch — just field feedback.

### 2. LinkedIn Connection / Message
> Hi [Name] — I work on lightweight HSE closure tooling for UAE specialty subcontractors. Most teams I speak with still chase corrective-action proof over WhatsApp and spreadsheets. Would you be open to a 10-minute chat on how your HSE team verifies hazard closure and prepares ADOSH-SF / Dubai Municipality close-out packs?

### 3. Short Email
> **Subject:** 10-min field question: tracking corrective-action closure on UAE sites
>
> Hi [Name],
>
> I'm speaking with 10 UAE specialty subcontractors (MEP, civil, fit-out, scaffolding) to understand how HSE managers verify corrective-action closure without enterprise bloat like Procore or HammerTech.
>
> We built a free 2-week pilot tool (**SiteReady AI**) with Arabic/English voice & photo capture, offline sync, and 1-click ADOSH-SF Element 8 / Dubai Decree 19 audit PDFs. Would you have 10 minutes this week for 5 quick questions?
>
> Best,
> Christian Tosita Espinosa — SiteReady AI (https://sitereadyai.vercel.app/)

---

## 5-Question Subcontractor Discovery Interview Guide (Target: 10 Interviews)
1. **Current Workflow:** Walk me through the last safety hazard or NCR raised on your site — how was it logged, assigned, and verified closed?
2. **Closure Bottleneck:** Where do corrective actions get stuck or go overdue most often (WhatsApp threads, missing after-fix photos, language barriers, or offline zones)?
3. **Audit & Proof Burden:** When a main contractor, ADOSH-SF auditor, or Dubai Municipality inspector asks for close-out effectiveness proof, how long does it take to assemble the evidence pack?
4. **Tooling Friction:** Have you tried tools like SafetyCulture, HammerTech, or Procore? What made them too heavy, expensive, or slow for your field teams?
5. **Pilot & Pricing Fit:** If a lightweight tool cut overdue actions and generated 1-click audit PDFs at **AED 299/site/month** (no per-worker fees), would you test it on 1 active site for 2 weeks?
