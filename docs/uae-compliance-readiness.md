# UAE / Dubai Compliance & Readiness Audit

This document tracks SiteReadyAI / MizanHSE readiness for UAE and Dubai construction safety deployments, explicitly distinguishing what is **Implemented in Code/CI**, what is a **Deployment/Hosting Consideration**, and what **Requires Legal/Business Verification**.

> **Honest Scope Note:** This repository provides technical safeguards and regulatory report templates — it is **not** a legal opinion, certified PDPL audit, trade license, VAT filing, or penetration-test report.

## Summary Matrix

| Domain | Requirement / Item | Status | Evidence / Notes |
|---|---|---|---|
| **UAE PDPL** (Federal Decree-Law No. 45 of 2021) | Opt-in consent for server-side voice transcription & optional audio clips | **Implemented in Code/CI** | `/api/transcribe` enforces `consent === true` (`403` otherwise); browser audio checkboxes default unchecked (`#audioClipOptInToggle`). |
| **UAE PDPL** | Purpose limitation & data minimization | **Implemented in Code/CI** | Only sanitized hazard text + short location tag sent to AI analysis; operational records stay in `localStorage` by default. |
| **UAE PDPL** | PII scrubbing (Emirates ID `784-...`, phone, email, passport, visa, badge) | **Implemented in Code/CI** | `scrubPii` / `redactPiiForAi` across `api/analyze.mjs`, `netlify/functions/analyze.mjs`, `api/agent.mjs`, `api/transcribe.mjs`, `api/log-error.mjs`, `api/tts.mjs`, `lib/orchestrator/audit-logger.mjs`. |
| **UAE PDPL** | Local-by-default storage, export/wipe & receipt purge | **Implemented in Code/CI** | Browser `localStorage` by default; UI JSON/CSV export & wipe controls; `/api/transcribe` zeroes audio buffers immediately, sets 24h TTL on metadata, and supports `action: "purge"`. |
| **UAE PDPL** | Cross-border AI transfer disclosure | **Implemented in Code/CI** | In-app privacy notice & `README.md` §9 disclose that live AI calls transmit scrubbed hazard text to Vercel/LLM providers. |
| **UAE PDPL** | Formal DPO appointment, RoPA & Data Processing Agreements (DPAs) | **Requires Legal/Business Verification** | Must be executed by the operating legal entity and reviewed by UAE counsel before enterprise onboarding. |
| **Bilingual & RTL** | Arabic / English UI & full RTL mirroring (`v42`/`v44`/`v47`) | **Implemented in Code/CI** | `dir="rtl"` desktop/mobile mirroring, `dir="auto"` bidi isolation on inputs/table text, Arabic/EN labels & quick chips, multilingual site jargon glossary. |
| **Emergency Safety** | UAE Civil Defence / Ambulance / Police reminders & HITL sign-off | **Implemented in Code/CI** | Manual `997` / `998` / `999` emergency notices, `autoClosure: false`, `needs_human_approval: true`, zero automated hardware/emergency dispatch. |
| **Currency (AED)** | `AED` preset & deterministic currency formatter | **Implemented in Code/CI** | `region-presets.js` sets `currency: "AED"` on `uae-adosh` and exports `formatCurrency(amount, regionId)` (`AED 1,250.00`), unit-tested in `logic_test.mjs`. Commercial tier modeling lives in [`docs/dubai-pricing-model.md`](./dubai-pricing-model.md). |
| **UAE Hosting & Residency** | Current public demo hosting (Vercel edge + GitHub Pages + optional Supabase) | **Deployment/Hosting Consideration** | Prototype demo is globally edge-hosted; **not** currently pinned to an in-country UAE data center. |
| **UAE Hosting & Residency** | Enterprise in-country UAE hosting (data residency) | **Deployment/Hosting Consideration** | For customers requiring strict UAE data residency, deploy backend/DB/storage to UAE regions (e.g., **AWS `me-central-1` (UAE)** or **Azure UAE North (Dubai)**) with regional Postgres & private LLM endpoints. |
| **Dubai / UAE Standards** | ADOSH-SF Element 8 / CoPs v4.1 & Dubai Decree No. 19/2025 / Res. 112/2026 templates | **Implemented in Code/CI** | Selectable region preset (`uae-adosh`), citation mapping, and Safety Summary (PDF) templates in `demo.html` / `app.js` (advisory only; requires manual Safety Officer sign-off). |
| **Dubai Business Setup** | Trade license (DED / free zone), corporate registration, UAE 5% VAT & tax invoicing | **Requires Legal/Business Verification** | Outside repository scope; must be completed before commercial billing or government procurement. |
| **Security Assurance** | Independent live Supabase DB audit & external penetration test | **Requires Legal/Business Verification** | Repo includes CI checks, SQL hardening migration (`verify-supabase-staging.mjs --dry-run`), and opt-in smoke scripts (`security-smoke.mjs`, `verify-supabase-staging.mjs --live`), but no external pen-test has been run yet. |

## Recommended Enterprise Rollout Sequence
1. **Legal & Commercial Setup:** Confirm UAE/Dubai trade license, VAT registration, DPO contact, and customer DPAs covering cross-border LLM processing.
2. **In-Country Residency (if contractually required):** Provision staging/production infrastructure in **AWS `me-central-1`** or **Azure UAE North** and disable global fallback endpoints unless approved.
3. **Staging Verification:** Apply [`supabase/migrations/20261223_audit_append_only_and_tenant_rls_hardening.sql`](../supabase/migrations/20261223_audit_append_only_and_tenant_rls_hardening.sql), run `node scripts/verify-supabase-staging.mjs --live`, and run `node scripts/security-smoke.mjs`.
4. **Independent Assurance:** Schedule external penetration testing and Arabic/English screen-reader QA in real Chromium/mobile devices prior to production launch.
