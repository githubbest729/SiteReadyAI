# PROGRESS — Status at `b227821` / `519311c` / `874a33b` / `148b4da`

> HEAD commit: `148b4da3c8606d43e439c089bfd46fcfe2d355a3` (`148b4da`), pushed to `origin/main` (`6acfa22..148b4da`).
> Tracked milestones: `b227821` (API/security hardening) · `519311c` (6-doc context pack + README/checklist sync) · `874a33b` (consolidated multi-tenant RLS migration draft) · `6acfa22` (live pre-migration RLS snapshot) · `148b4da` (WCAG 2.5.3 label fixes + rAF settings/scroll deferral).

## 1. Verified Test & Audit Results (`148b4da`)
| Check | Result | Notes |
|---|---|---|
| `node scripts/security-audit.mjs` | **PASS** | `85 files scanned`, zero hardcoded secrets/EIDs, CSP & headers valid, 5-file shell **`749.18 KB / 750 KB`** (`0.82 KB` headroom), `api/ 7/12` |
| `node gate_test.js` | **642 passed** | Exit code `0` |
| `node --test logic_test.mjs` | **81/81 pass** | `0` fail (updated synthetic WebM test fixtures with EBML magic bytes) |
| `node --test security_test.mjs` | **18/18 pass** | `0` fail (includes prod fail-closed `503`, `x-vercel-forwarded-for`, `/api/monitor` `429` + `timingSafeEqual`, trigger user/role binding, purge tenant check, audio magic bytes) |
| `node --test orchestrator_test.mjs` | **10/10 pass** | `0` fail |
| `node --test platform_test.mjs` | **6/6 pass** | `0` fail |
| `node scripts/verify-supabase-staging.mjs --dry-run` | **PASS** | SQL migration dry-run verified |
| `node verify_role_rollout.mjs` | **PASS** | Role routing rollout check |
| `node scripts/agent-a11y-audit.mjs --fixture` | **PASS** | Fixture accessibility/landmark/HITL audit |

## 2. Verified Live Smoke Check (`https://sitereadyai.vercel.app`)
Run immediately after pushing `b227821`:
- `PASS [root security headers]`: CSP, HSTS, `nosniff`, `Referrer-Policy` present
- `PASS [CORS rejection]`: HTTP `204`, `ACAO=(none)`
- `PASS [GET /api/analyze]`: HTTP `405`, no stack trace
- `PASS [POST /api/transcribe]`: HTTP `401`, no stack trace
- `PASS [POST /api/log-error]`: HTTP `400`, no stack trace
- Overall: `OK: Live security smoke passed against https://sitereadyai.vercel.app`
- Post-`148b4da` Lighthouse `gatherMode: "snapshot"` check (user-reported): `label-content-name-mismatch` **PASS** (`score: 1`, `0` failing items). Note: `categories.performance.score: 0` is a `gatherMode: "snapshot"` artifact (no navigation metrics collected), not a code regression.

## 3. Recent Shipped Milestones (Up to `148b4da`)
- `148b4da`: Fixed WCAG 2.5.3 `label-content-name-mismatch` on `#actionsExportMenu` summary and `.js-mark-complete-btn`, bumped `app.js?v=111&r=6`, guarded redundant `.value` writes in `populateSettingsForm()`, and deferred boot `populateSettingsForm()`, `switchSection()` scroll reset, and `requireAccess()` focus via `requestAnimationFrame` (`sw.js` verified network-first, untouched).
- `6acfa22`: Recorded live Supabase pre-migration RLS findings in `docs/PROGRESS.md`.
- `874a33b`: Drafted `supabase/migrations/20261227_consolidate_rls_policies.sql` (consolidates legacy/duplicate policies, removes standalone `OR user_id = auth.uid()` fallback on tenant tables, enforces `ENABLE` + `FORCE RLS`, keeps `audit_events` strictly append-only).
- `519311c`: Added 6-doc context pack (`docs/PRD.md`, `APP_FLOW.md`, `TRD.md`, `UI.md`, `RULES.md`, `PROGRESS.md`) and synced `README.md` + `docs/security-verification-checklist.md` to `b227821`.
- `b227821`: Fail-closed prod auth (`platform`, `transcribe`), `x-vercel-forwarded-for` precedence (all 7 routes), `/api/monitor` rate limit + `timingSafeEqual`, trigger identity/role binding, strict purge `companyId`, audio magic-byte validation, `escapeHtml()` polish, explicit photo `accept` attributes.
- `90902ec`: `360px` button wrapping fix, `>= 12px` floor on 9 labels, `og:image`/`twitter:card` on `index.html`, `privacy.html`, `cookies.html`, `refunds.html`.
- `a3f2fae`: Fixed `sitemap.xml` `/demo` -> `/demo.html` canonical match.
- `bd71e9c` / `49d34f3` / `eb23728`: Pre-paint role hydration (`mizanhse.lastRoleBucket`), JWT `authenticated`/`anon` short-circuit fix, `252px` mobile `.status-strip`, floating `#syncLocalPrompt`.
- `d8666e9`: Standalone `privacy.html`, `cookies.html`, `refunds.html` + updated `terms.html`.
- `8eed8f5` / `96e869a`: OpenRouter `google/gemma-4-31b-it:free` primary backend, offline rule fallback, 429 retry + inflight dedupe + caching.

## 4. Final Manual Pre-Pilot Checklist (`b227821` / `519311c` / `874a33b`)
| # | Item | Status | Action Needed |
|---|---|---|---|
| 1a | Supabase SQL Editor — `company_id IS NULL` backfill check | `NEEDS_DASHBOARD_CHECK` | Live pre-migration snapshot (before `20261227_consolidate_rls_policies.sql`): `audit_events` has **`7` rows** with `company_id IS NULL` (`hazards`: `0`, `corrective_actions`: `0`). Backfill (or confirm intentional invisibility) before applying. |
| 1b | Supabase SQL Editor — `pg_class` RLS/FORCE check | `NEEDS_DASHBOARD_CHECK` | Live pre-migration snapshot: `rls_enabled = true`, **`rls_forced = false`** across all 6 tables (`companies`, `company_members`, `profiles`, `hazards`, `corrective_actions`, `audit_events`). Re-verify `rls_forced = true` after applying migration. |
| 1c | Supabase SQL Editor — `pg_policies` & `audit_events` check | `NEEDS_DASHBOARD_CHECK` | Live pre-migration snapshot: **`27` `pg_policies` rows** still active (legacy/duplicate policies not yet dropped); `audit_events_append_only` trigger is active (`O`); `authenticated` grants on `audit_events` still include `REFERENCES`, `TRIGGER`, and `TRUNCATE`. Re-verify after applying migration. |
| 1d | Live two-tenant staging verification | `NEEDS_DASHBOARD_CHECK` | Run `node scripts/verify-supabase-staging.mjs --live` with staging anon key and two tenant JWTs. |
| 2 | Vercel Production Env Vars | `NEEDS_DASHBOARD_CHECK` | Confirm `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `CRON_SECRET`, and `OPENROUTER_API_KEY` are set in **Production** (plus optional `OPENAI_API_KEY`, `GEMINI_API_KEY`, `UPSTASH_REDIS_*`) and verify latest deployment is live. |
| 3 | Supabase Dashboard Auth & Backup Settings | `NEEDS_DASHBOARD_CHECK` | Confirm **Email Verification** is enabled, Auth **Redirect URLs** include `https://sitereadyai.vercel.app/**`, Auth GoTrue rate limits are enabled, and **Daily Backups / PITR** are active. |
| 4a | Google Search Console & Bing Webmaster Tools | `NEEDS_DASHBOARD_CHECK` | Submit `https://sitereadyai.vercel.app/sitemap.xml` in both consoles. |
| 4b | Real-phone QA (iOS Safari & Android Chrome) | `NEEDS_DEVICE_QA` | Run 6-step mobile check: (1) cold-load CLS & zero horizontal overflow; (2) sign-in + reload role stability; (3) sign-out `mizanhse.lastRoleBucket` reset; (4) footer legal links (`privacy.html`, `terms.html`, `cookies.html`, `refunds.html`); (5) photo upload (`image/jpeg,image/png,image/webp`) + voice dictation manual review; (6) HITL `#hseVerifyModal` closure gate + UAE `997`/`998`/`999` visibility. |
| 5 | External pen-test & UAE legal/VAT/DPO/hosting review | `NEEDS_DASHBOARD_CHECK` | Independent security audit and commercial legal review (outside repo scope). |

## 5. Known Doc Discrepancies to Reconcile Later
- `styles.css:2377-2384` still has 4 minor sub-`12px` status-strip rules (`11px` / `11.5px`) outside the `12px` override list at `styles.css:10574` (intentionally deferred to preserve `748.70 KB / 750 KB` shell headroom).
- *Reconciled at `b227821` doc sync:* `README.md` (updated to `https://sitereadyai.vercel.app` and OpenRouter `google/gemma-4-31b-it:free` primary / `offline_rules` fallback) and `docs/security-verification-checklist.md` (rate limiting updated to all `7/7` API routes including `api/monitor.mjs`).
