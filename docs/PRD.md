# PRD — SiteReady AI / MizanHSE

> Source baseline: commit `b227821` (`main`). Unverified runtime/dashboard items are marked `NEEDS_DASHBOARD_CHECK`.

## 1. Product Scope
MizanHSE (SiteReady AI) is a bilingual (English + Arabic RTL `dir="rtl"`) construction and industrial HSE hazard-reporting, triage, corrective-action ("Fix-It Tasks") tracking, and audit workspace designed for UAE/GCC safety standards (`region-presets.js`, ADOSH-SF / Dubai context) with multi-region preset support.

### Core Capabilities Implemented in Repo
- **Multimodal hazard intake (`demo.html`, `app.js`):**
  - Free-text hazard description with optional manual `#siteLocation` and optional geo-tag (`captureOptionalGeoTag` / `reconcileGeolocationPermission`).
  - Optional local site photo (`#hazardEvidence`) and After Fix proof photo (`#verifyAfterPhoto`), restricted to `image/jpeg,image/png,image/webp` (`demo.html:1493, 1567`); `#hazardEvidence` is re-encoded via `<canvas>` to EXIF-free JPEG (`app.js:1501-1542`).
  - Browser speech dictation with manual review/editing (`#cleanupReviewBox`, `#acceptCleanupBtn`, `#keepOriginalCleanupBtn`, `#undoSegmentBtn`).
  - Optional opt-in local audio clip (off by default, device-local) and optional authenticated `/api/transcribe` (explicit `consent: true`, tenant-scoped, raw audio buffer zeroed immediately after processing).
- **AI triage with deterministic offline fallback (`api/analyze.mjs`, `api/agent.mjs`, `app.js`):**
  - Primary LLM backend: OpenRouter Chat Completions (`google/gemma-4-31b-it:free` default; overridable via `OPENROUTER_MODEL`).
  - Automatic fallback to deterministic rule engine (`offline_rules`) on missing key, timeout, `429`, `502`, `404`, or malformed JSON.
- **Role-scoped workspace (`role-routing.js`, `demo.html`):**
  - `worker` (Hazard Reports only), `supervisor` (Overview, Hazard Reports, Fix-It Tasks), `hse_officer` (all 6 sections including Safety Analytics, AI Helper, and Settings).
- **Verification, Fix-It Tasks & Audit (`app.js`, `supabase/migrations/`):**
  - Mandatory HSE closure gate (`#hseVerifyModal`) requiring After Fix proof photo, timestamp, and location before `Verified Closed`.
  - Append-only, tamper-evident hash-chained client audit log + Postgres `audit_events` migration (`REVOKE UPDATE/DELETE/TRUNCATE` + `BEFORE UPDATE OR DELETE` trigger).
- **Help & Safety Tools (`platform-module.js`, `api/platform.mjs`, `lib/`, `workers/`):**
  - Safety Rules & Help, Unclear Voice Notes (`audio_fallback_evaluate`), Site-Wide Alerts (`facility_trigger_request`/`verify`/`reject`), and Upload Old Files (`legacy_batch_enqueue`/`status` isolated in `workers/batch-queue.mjs`).
- **Legal & discovery pages:** `privacy.html`, `terms.html`, `cookies.html`, `refunds.html`, `llms.txt`, `sitemap.xml`, `robots.txt`, `.well-known/ard.json`, `.well-known/agent-card.json`.

## 2. Non-Goals / Intentionally Excluded
- **No auto-closure:** AI models and automated rules never approve, dispatch, or close hazards or corrective actions.
- **No automatic emergency/hardware dispatch:** Site-Wide Alerts remain `executed: false` after approval; humans must act manually.
- **No permanent server-side raw audio vault:** Audio buffers in `/api/transcribe` are zeroed in memory after processing (`rawAudioStored: false`; `"MizanHSE does not store audio"` permanently).
- **No automatic acoustic confidence / garble inbox routing** in the browser dictation flow.
- **No custom noise-trained or accent-normalized acoustic models** shipped in the repo.
- **No live e-commerce/billing/checkout/coupon engine:** `terms.html` and `refunds.html` document static future commercial pricing policies only.

## 3. Mandatory HITL Safety Invariants
Every API route, orchestrator runner, trigger gate, and UI flow must preserve:
1. `autoClosure: false`
2. `needs_human_approval: true` (and `humanApprovalRequired: true` where emitted, e.g. `api/monitor.mjs`)
3. `executed: false` on facility-wide triggers and orchestrator proposals
4. Separation of duties on trigger approval (`approverId !== requesterId`) and `hse_officer` closure enforcement
5. Always-visible manual UAE emergency guidance: **Civil Defence `997`**, **Ambulance `998`**, **Police `999`**
6. Honest disclosure of Live AI vs. offline/rule fallback mode

## 4. External Verification Status
- External multi-tenant penetration test: `NEEDS_DASHBOARD_CHECK` / not yet completed.
- Commercial pricing, UAE VAT/TRN, trade license, and DPO/legal review: outside repo scope (`NEEDS_DASHBOARD_CHECK`).
