# OWASP Top 10 & Security Verification Checklist

This checklist tracks what is **verified automatically in CI**, what requires **live staging / opt-in smoke checks**, and what requires an **independent external audit or penetration test**.

## Status Matrix

| Area | Control Implemented in Repo | CI-Verified (Offline) | Live Staging / Opt-In Smoke | External Audit / Pen-Test |
|---|---|---|---|---|
| **A01: Broken Access Control** | Supabase tenant + user RLS (`supabase/migrations/20261223_audit_append_only_and_tenant_rls_hardening.sql`), HSE-only `Verified Closed` policy, SoD (`verifierId !== requesterId`), worker UI decluttering | SQL dry-run (`verify-supabase-staging.mjs --dry-run`), `orchestrator_test.mjs`, `security_test.mjs`, `verify_role_rollout.mjs` | `node scripts/verify-supabase-staging.mjs --live` | Pending external multi-tenant RBAC pen-test |
| **A02: Cryptographic Failures** | TLS enforced by Vercel/Supabase edge, HSTS (`max-age=63072000; includeSubDomains`) in `vercel.json`, PBKDF2 local passcode hashing, SHA-256 hash-chained audit entries, cloud-managed encryption at rest | `security-audit.mjs` verifies HSTS & zero hardcoded keys/service_role JWTs | `node scripts/security-smoke.mjs` verifies live HTTPS HSTS header | Pending external TLS/cipher review |
| **A03: Injection** | Strict escaping (`escapeHtml`), CSV formula neutralization, `<untrusted_hazard_report>` / `<untrusted_site_context>` prompt delimiters, `PROMPT_INJECTION_RE` guards, parameterized Supabase client | `gate_test.js`, `platform_test.mjs`, `security_test.mjs`, `run-evaluation.mjs --offline` | `SITEREADY_LIVE_EVAL_URL=... node scripts/eval-live-smoke.mjs` | Pending DAST/fuzzing against live API |
| **A04: Insecure Design** | Non-bypassable HITL invariants (`autoClosure: false`, `needs_human_approval: true`, `executed: false`), manual `997`/`998`/`999` emergency escalation, bounded step/tool/reflection caps | `gate_test.js`, `orchestrator_test.mjs`, `agent-a11y-audit.mjs --fixture` | `eval-live-smoke.mjs` | Pending architecture threat-model review |
| **A05: Security Misconfiguration** | `vercel.json` CSP (`default-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'self'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `COOP`, strict CORS allowlist (no wildcard), `Cache-Control: no-store` on all APIs | `security-audit.mjs` & `security_test.mjs` | `node scripts/security-smoke.mjs` (headers + unknown-origin CORS check) | Pending full header/infra review |
| **A06: Vulnerable Components** | Zero runtime npm dependencies for core shell & serverless handlers; non-blocking `npm audit --audit-level=high` step in CI | `.github/workflows/ci.yml` | N/A | Periodic supply-chain review when deps added |
| **A07: Auth & Identification** | Bearer JWT validation on `/api/transcribe`, `/api/monitor` (`CRON_SECRET`), and mutating `/api/platform` actions when configured or header supplied; local browser access-code clearly separated from cloud RBAC | `security_test.mjs` (`401`/`403` tests) | `security-smoke.mjs` (`401` on `/api/transcribe`) + `verify-supabase-staging.mjs --live` | Pending OAuth/JWT rotation pen-test |
| **A08: Software & Data Integrity** | Append-only, tamper-evident hash-chained audit log in browser + `audit_events` `REVOKE UPDATE/DELETE/TRUNCATE` & trigger in Postgres migration; strict tool-name allowlists | `gate_test.js`, `orchestrator_test.mjs`, `verify-supabase-staging.mjs --dry-run` | `verify-supabase-staging.mjs --live` (`PATCH`/`DELETE` rejected) | Not hardware WORM; formal audit pending |
| **A09: Logging & Monitoring** | PII scrubbing (`scrubPii` / `redactPiiForAi`) across `api/analyze.mjs`, `api/agent.mjs`, `api/transcribe.mjs`, `api/log-error.mjs`, `api/tts.mjs`, and `audit-logger.mjs`; generic error messages (zero stack traces) | `security_test.mjs`, `orchestrator_test.mjs`, `security-audit.mjs` | `security-smoke.mjs` asserts zero stack traces on errors | Pending centralized SIEM/alerting audit |
| **A10: Server-Side Request Forgery** | Endpoint URLs allowlisted or read from server env vars; client cannot supply arbitrary upstream fetch targets in `/api/analyze`, `/api/transcribe`, `/api/tts`, or `/api/agent` | Code review + `gate_test.js` + `security_test.mjs` | N/A | Pending external pen-test |

## API Security Summary (`api/*.mjs`, `7 / 12`)
All 7 handlers enforce:
- Explicit HTTP method allowlist (`405` otherwise; `204` on `OPTIONS`)
- Strict CORS origin allowlist (no wildcard `*`) + `Vary: Origin`
- `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`, `Referrer-Policy: no-referrer`
- Request payload size caps (`413`) and per-IP rate limiting (`429`, preferring `x-vercel-forwarded-for`) across all `7/7` API routes (including `api/monitor.mjs`)
- Fail-closed production auth (`503 auth_not_configured`) in `api/platform.mjs` & `api/transcribe.mjs` when `SUPABASE_URL`/`SUPABASE_ANON_KEY` are missing
- Trigger action identity/role binding to `verifiedUser` (`api/platform.mjs`), `crypto.timingSafeEqual` `CRON_SECRET` comparison (`api/monitor.mjs`), and audio magic-byte validation (`415 invalid_audio_signature`, `api/transcribe.mjs`)
- Generic JSON errors with zero stack traces or secret leakage

## Running Opt-In Live Security Smoke
```bash
SITEREADY_SECURITY_SMOKE_URL="https://sitereadyai.vercel.app" node scripts/security-smoke.mjs
```
(Default offline CI skips `security-smoke.mjs` cleanly when `SITEREADY_SECURITY_SMOKE_URL` is unset.)

## Honest Disclaimer
- Automated CI checks validate source contracts, SQL migrations, mocked handlers, and offline guardrails.
- **No external penetration test or live production database security audit has been completed yet.**
