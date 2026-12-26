# TRD — Technical Architecture, APIs, Security & RLS

> Source baseline: commit `b227821` (`main`). Live infra/dashboard states not readable from git are marked `NEEDS_DASHBOARD_CHECK`.

## 1. Stack Overview
- **Frontend:** Vanilla HTML/CSS/JS (zero runtime npm build dependencies). Five-file core shell (`index.html`, `styles.css`, `app.js`, `sw.js`, `region-presets.js`) budgeted at `<= 750 KB` (`748.70 KB / 750 KB` at `b227821`).
- **Hosting & Serverless:** Vercel static hosting + Vercel Serverless Functions (`api/*.mjs`, `7 / 12` limit) + Vercel Cron (`0 6 * * *` -> `/api/monitor` in `vercel.json:110-115`).
- **Auth, DB & Storage:** Supabase JS v2 pinned to `@supabase/supabase-js@2.49.1` (`demo.html:80`), Postgres Row Level Security (`supabase/migrations/`), private `hazard-photos` Storage bucket.
- **AI / Speech Backends (env-var configured, never hardcoded):**
  - Primary LLM (`api/analyze.mjs`, `api/agent.mjs`): OpenRouter Chat Completions (`https://openrouter.ai/api/v1/chat/completions`, default `google/gemma-4-31b-it:free`, override `OPENROUTER_MODEL`, key `OPENROUTER_API_KEY`). Legacy env vars checked in `api/analyze.mjs`: `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`.
  - Optional Upstash Redis rate-limit/cache in `api/analyze.mjs` (`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`).
  - Optional STT (`api/transcribe.mjs`): `OPENAI_API_KEY` (`STT_MODEL`, default `whisper-1`) or `GEMINI_API_KEY` (`GEMINI_STT_MODEL` / `GEMINI_MODEL`, default `gemini-3.5-flash-lite`).
  - Optional TTS (`api/tts.mjs`): `OPENAI_API_KEY`.
  - Cron auth (`api/monitor.mjs`): `CRON_SECRET`.
  - Auth verification (`api/platform.mjs`, `api/transcribe.mjs`): `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `PLATFORM_REQUIRE_AUTH`, `PLATFORM_ALLOW_ANON_DEMO`.
  - *Live Vercel env var presence:* `NEEDS_DASHBOARD_CHECK`.

## 2. Repository Layout
```text
/                       Static shell (index.html, demo.html, styles.css, app.js, sw.js, region-presets.js,
                        role-routing.js, platform-module.js, jargon-normalizer.js, legal HTML, tests)
api/                    7 Vercel functions (agent, analyze, log-error, monitor, platform, transcribe, tts)
lib/                    ai-adapters/, glossary-mapper.mjs, audio-fallback-queue.mjs,
                        facility-trigger-gate.mjs, orchestrator/
workers/                legacy-ingestion-worker.mjs, batch-queue.mjs (isolated worker_threads queue)
supabase/migrations/    6 SQL migrations (multi-tenant & role-bucket RLS + append-only audit hardening)
scripts/                security-audit.mjs, security-smoke.mjs, verify-supabase-staging.mjs,
                        run-evaluation.mjs, eval-live-smoke.mjs, agent-a11y-audit.mjs
netlify/functions/      escalation-alert.mjs (reused by api/monitor.mjs)
docs/                   Architecture, compliance, pitch, QA, and context documentation
assets/, data/, pilot-notes/
```

## 3. API Hardening Baseline (`b227821`)
All 7 `api/*.mjs` routes enforce explicit HTTP methods (`405`), strict origin allowlists (no `*` wildcard), `Vary: Origin`, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, bounded payload sizes (`413`), and zero stack-trace leakage.

| Route | Key Controls Verified at `b227821` |
|---|---|
| `api/platform.mjs` | Fail-closed prod auth (`503 auth_not_configured` if `VERCEL_ENV === "production"` and `SUPABASE_URL`/`SUPABASE_ANON_KEY` missing). `MUTATING_ACTIONS` verified via Bearer token; trigger actions (`facility_trigger_request`, `verify`, `reject`) bind `requesterId`/`requesterRole`/`approverId`/`approverRole` to `verifiedUser` (`id` + `app_metadata.role`). Rate limited by `x-vercel-forwarded-for`. |
| `api/transcribe.mjs` | Fail-closed prod auth (`503 auth_not_configured`). Requires explicit `consent: true` (`403`), valid `companyId` (`400`), and strict `403 tenant_mismatch` on `action: "purge"` if `!authUser.companyId` when prod or Supabase auth is active. `matchesAudioMagicBytes()` verifies WebM/EBML (`1A 45 DF A3`), Ogg (`OggS`), MP4 (`ftyp`), MP3 (`ID3`/`FF E0`), and WAV (`RIFF`+`WAVE`) -> `415 invalid_audio_signature` on mismatch. Raw audio buffers are zeroed (`buffer.fill(0)`) on reject and completion. Rate limited by `x-vercel-forwarded-for`. |
| `api/monitor.mjs` | `GET`/`POST`, per-IP rate limit (60 req/60s default, `429` + `Retry-After: 60`, `x-vercel-forwarded-for` preferred), `crypto.timingSafeEqual` equal-length buffer comparison for `CRON_SECRET`, `autoClosure: false`, `humanApprovalRequired: true`. |
| `api/analyze.mjs` | Prompt-injection guard (`isPromptInjectionAttempt`), delimiter stripping (`<untrusted_hazard_report>`, `<untrusted_site_context>`), PII scrubbing (`redactPiiForAi`), bounded 429 retry + inflight dedupe + caching for `agent_cycle`, OpenRouter primary with `offline_rules` fallback. Rate limited by `x-vercel-forwarded-for` (optional Upstash Redis). |
| `api/agent.mjs` | PII scrubbing (`scrubPii`), bounded goal/context lengths, `<untrusted_goal>`/`<untrusted_context>` tags, strict tool allowlist, forced `needs_human_approval: true` & `autoClosure: false`. Rate limited by `x-vercel-forwarded-for`. |
| `api/log-error.mjs` | `POST` only, `<= 4 KB`, `400` on invalid JSON, PII scrubbed, rate limited by `x-vercel-forwarded-for`. |
| `api/tts.mjs` | `POST` only, `<= 8 KB`, `<= 1500` chars, voice allowlist, rate limited by `x-vercel-forwarded-for`. |

*Note:* 6 of 7 routes use per-instance in-memory `Map` rate-limit buckets (reset on serverless cold starts); only `api/analyze.mjs` supports optional Upstash Redis.

## 4. Supabase RLS & Storage Schema (`supabase/migrations/`)
- **Tables:** `companies`, `company_members` (`owner | hse | inspector | viewer`), `profiles`, `hazards`, `corrective_actions`, `audit_events`.
- **Append-only audit:** `20261223_audit_append_only_and_tenant_rls_hardening.sql` enables + forces RLS on `hazards`, `corrective_actions`, `audit_events`, revokes `UPDATE/DELETE/TRUNCATE` on `audit_events` from `authenticated`, adds `audit_events_append_only` trigger, and restricts `Verified Closed` / `verified_by_hse = true` updates on `corrective_actions` to `jwt_company_role() = 'hse_officer'`.
- **Storage:** Private `hazard-photos` bucket (`public = false`, `524288` bytes / `512 KB`, `allowed_mime_types = ['image/jpeg']`), path `<company_id>/<user_id>/<hazard_id>-<filename>`.
- **Live DB state:** Policy consolidation across overlapping migration generations (`hazards_select_tenant` vs `hazards_role_select`, `hazards_update_tenant` vs `hazards_role_update` vs `hazards_tenant_update`, `corrective_actions_update_tenant` vs `corrective_actions_hse_closure_update`), `user_id = auth.uid()` removal-member semantics, and Supabase Auth GoTrue rate limits are `NEEDS_DASHBOARD_CHECK`.
