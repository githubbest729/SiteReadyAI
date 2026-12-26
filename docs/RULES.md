# RULES — Engineering Guardrails & Forbidden Edits

> Source baseline: commit `b227821` (`main`). Applies to every human and AI agent edit.

## 1. Read Before Edit & Evidence Discipline
- Read the exact file section, CSS rule, SQL migration, or test assertion before modifying it.
- Report only verified file paths, line numbers, commit SHAs, and command outputs.
- Never invent metrics, test counts, Lighthouse scores, or live database states; mark anything requiring Vercel/Supabase dashboard inspection or a real phone as `NEEDS_DASHBOARD_CHECK`.
- Do not commit or push unless explicitly requested.

## 2. Hard Budgets (Enforced by `scripts/security-audit.mjs`)
- **5-file core shell (`<= 750 KB`):** `index.html`, `styles.css`, `app.js`, `sw.js`, `region-presets.js`.
  - Current size at `b227821`: **`748.70 KB / 750 KB`** (`~1.30 KB` headroom). Trim dead/duplicate bytes before adding code to these files.
- **Vercel serverless functions (`<= 12`):** `api/*.mjs`.
  - Current count at `b227821`: **`7 / 12`**. Extend existing handlers rather than adding new `api/*.mjs` files unnecessarily.

## 3. Protected Invariants & Forbidden Edits
Do NOT weaken, bypass, or delete without explicit user authorization:
- **HITL safety gates:** `autoClosure: false`, `needs_human_approval: true`, `humanApprovalRequired: true`, `executed: false` on facility triggers/orchestrator, separation of duties (`approverId !== requesterId`), and UAE manual emergency numbers **`997` / `998` / `999`**.
- **Privacy & audio guarantees:** `"MizanHSE does not store audio"` permanently; opt-in voice/audio checkboxes remain unchecked by default; raw audio buffer zeroing (`fill(0)`) and magic-byte sniffing in `api/transcribe.mjs`; PII scrubbing across all APIs and audit logs.
- **Auth & security:** Production fail-closed `503` in `api/platform.mjs` & `api/transcribe.mjs`, `x-vercel-forwarded-for` IP keying, `timingSafeEqual` `CRON_SECRET` comparison in `api/monitor.mjs`, CSP/HSTS headers in `vercel.json`.
- **Service worker & DOM contracts:** `sw.js` precache pins, DOM IDs locked by `gate_test.js`, `#siteLocation` GPS leak sanitization, `reconcileGeolocationPermission`, `captureOptionalGeoTag`, `renderHazardsTable()`, `openHazardDetail()`.
- **Database & secrets:** Do not loosen `supabase/migrations/` RLS policies or append-only `audit_events` protections; never commit `.env*` files, private keys, API keys, or `service_role` JWTs; never run destructive or live exploit scripts against production.

## 4. Standard Verification Suite
Run on Windows PowerShell 5.1 (use `;` and check `$LASTEXITCODE`, never `&&`):
```powershell
node --check app.js; node --check api/platform.mjs; node --check api/transcribe.mjs
node scripts/security-audit.mjs
node gate_test.js
node --test logic_test.mjs
node --test platform_test.mjs
node --test orchestrator_test.mjs
node --test security_test.mjs
node verify_role_rollout.mjs
node scripts/agent-a11y-audit.mjs --fixture
```
Optional live checks (read-only / non-destructive):
```powershell
$env:SITEREADY_SECURITY_SMOKE_URL = "https://sitereadyai.vercel.app"
node scripts/security-smoke.mjs
```
