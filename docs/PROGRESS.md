# PROGRESS — Status at Commit `b227821`

> Baseline commit: `b227821d4f8f1204c9bc0cb278700591981d7352` (`b227821`), pushed to `origin/main` (`90902ec..b227821`).

## 1. Verified Test & Audit Results (`b227821`)
| Check | Result | Notes |
|---|---|---|
| `node scripts/security-audit.mjs` | **PASS** | `84 files scanned`, zero hardcoded secrets/EIDs, CSP & headers valid, 5-file shell **`748.70 KB / 750 KB`**, `api/ 7/12` |
| `node gate_test.js` | **642 passed** | Exit code `0` |
| `node --test logic_test.mjs` | **81/81 pass** | `0` fail (updated synthetic WebM test fixtures with EBML magic bytes) |
| `node --test security_test.mjs` | **18/18 pass** | `0` fail (includes prod fail-closed `503`, `x-vercel-forwarded-for`, `/api/monitor` `429` + `timingSafeEqual`, trigger user/role binding, purge tenant check, audio magic bytes) |
| `node --test orchestrator_test.mjs` | **10/10 pass** | `0` fail |
| `node --test platform_test.mjs` | **6/6 pass** | `0` fail |

## 2. Verified Live Smoke Check (`https://sitereadyai.vercel.app`)
Run immediately after pushing `b227821`:
- `PASS [root security headers]`: CSP, HSTS, `nosniff`, `Referrer-Policy` present
- `PASS [CORS rejection]`: HTTP `204`, `ACAO=(none)`
- `PASS [GET /api/analyze]`: HTTP `405`, no stack trace
- `PASS [POST /api/transcribe]`: HTTP `401`, no stack trace
- `PASS [POST /api/log-error]`: HTTP `400`, no stack trace
- Overall: `OK: Live security smoke passed against https://sitereadyai.vercel.app`

## 3. Recent Shipped Milestones (Up to `b227821`)
- `b227821`: Fail-closed prod auth (`platform`, `transcribe`), `x-vercel-forwarded-for` precedence (all 7 routes), `/api/monitor` rate limit + `timingSafeEqual`, trigger identity/role binding, strict purge `companyId`, audio magic-byte validation, `escapeHtml()` polish, explicit photo `accept` attributes.
- `90902ec`: `360px` button wrapping fix, `>= 12px` floor on 9 labels, `og:image`/`twitter:card` on `index.html`, `privacy.html`, `cookies.html`, `refunds.html`.
- `a3f2fae`: Fixed `sitemap.xml` `/demo` -> `/demo.html` canonical match.
- `bd71e9c` / `49d34f3` / `eb23728`: Pre-paint role hydration (`mizanhse.lastRoleBucket`), JWT `authenticated`/`anon` short-circuit fix, `252px` mobile `.status-strip`, floating `#syncLocalPrompt`.
- `d8666e9`: Standalone `privacy.html`, `cookies.html`, `refunds.html` + updated `terms.html`.
- `8eed8f5` / `96e869a`: OpenRouter `google/gemma-4-31b-it:free` primary backend, offline rule fallback, 429 retry + inflight dedupe + caching.

## 4. Remaining Manual / Dashboard Checks
| Item | Status | Action Needed |
|---|---|---|
| Vercel production env vars & active deploy for `b227821` | `NEEDS_DASHBOARD_CHECK` | Confirm `OPENROUTER_API_KEY`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `CRON_SECRET`, and optional `OPENAI_API_KEY`/`GEMINI_API_KEY`/`UPSTASH_REDIS_*` in Vercel Dashboard. |
| Supabase RLS consolidation & live two-tenant check | `NEEDS_DASHBOARD_CHECK` | Consolidate overlapping policies across migration generations, review `user_id = auth.uid()` fallback for removed members, confirm `relrowsecurity`/`relforcerowsecurity`, check Auth GoTrue rate limits, and run `node scripts/verify-supabase-staging.mjs --live`. |
| Search Console / Bing Webmaster Tools | `NEEDS_DASHBOARD_CHECK` | Submit `https://sitereadyai.vercel.app/sitemap.xml`. |
| Real-phone QA (iOS Safari / Android Chrome) | `NEEDS_DASHBOARD_CHECK` | Verify cold-load CLS, sign-out `mizanhse.lastRoleBucket` reset, legal links, camera/voice/HITL flow. |
| External pen-test & UAE legal/VAT/DPO/hosting review | `NEEDS_DASHBOARD_CHECK` | Independent security audit and commercial legal review (outside repo scope). |

## 5. Known Doc Discrepancies to Reconcile Later
- `styles.css:2377-2384` still has 4 minor sub-`12px` status-strip rules (`11px` / `11.5px`) outside the `12px` override list at `styles.css:10574` (intentionally deferred to preserve `748.70 KB / 750 KB` shell headroom).
- *Reconciled at `b227821` doc sync:* `README.md` (updated to `https://sitereadyai.vercel.app` and OpenRouter `google/gemma-4-31b-it:free` primary / `offline_rules` fallback) and `docs/security-verification-checklist.md` (rate limiting updated to all `7/7` API routes including `api/monitor.mjs`).
