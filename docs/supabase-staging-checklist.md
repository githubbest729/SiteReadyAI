# Supabase Staging RLS & Append-Only Audit Checklist

Use this checklist to verify the Supabase schema, tenant/company Row Level Security (RLS), and append-only `audit_events` controls against a **staging** project before promoting to production.

## 1. Apply the Versioned Migration
Run the base schema (`supabase_rls.sql`), tenant migrations, and the hardening migration in order on your staging project:

```bash
# Option A: Supabase CLI
supabase link --project-ref <STAGING_PROJECT_REF>
supabase db push

# Option B: Supabase Dashboard -> SQL Editor
# 1. supabase_rls.sql
# 2. supabase/migrations/multi_tenant_rls.sql
# 3. supabase/migrations/20261221_role_buckets_and_rls.sql
# 4. supabase/migrations/20261223_audit_append_only_and_tenant_rls_hardening.sql
```

## 2. Verify Dashboard Auth Configuration
- In **Authentication -> Hooks**, confirm `public.custom_access_token_hook` is enabled so JWT `app_metadata.role` and `app_metadata.company_id` claims are populated for tenant policies.
- Confirm anonymous sign-ins are disabled unless explicitly intended for isolated demo sandboxes.
- Never expose `SUPABASE_SERVICE_ROLE_KEY` in client code (`index.html`, `demo.html`, `app.js`, `platform-module.js`).

## 3. Run SQL Editor Spot-Checks
Execute the commented verification queries at the bottom of [`supabase/migrations/20261223_audit_append_only_and_tenant_rls_hardening.sql`](../supabase/migrations/20261223_audit_append_only_and_tenant_rls_hardening.sql):
1. `relrowsecurity = true` **and** `relforcerowsecurity = true` for `hazards`, `corrective_actions`, and `audit_events`.
2. `authenticated` role has only `SELECT` and `INSERT` on `audit_events` (no `UPDATE`, `DELETE`, or `TRUNCATE`).
3. `anon` has zero grants on `hazards`, `corrective_actions`, and `audit_events`.
4. `audit_events` has zero `UPDATE`/`DELETE` policies and `audit_events_append_only` trigger is enabled (`tgenabled = 'O'`).
5. `corrective_actions_hse_closure_update` blocks non-`hse_officer` roles from setting `verified_by_hse = true` or `status = 'Verified Closed'`.

## 4. Run Automated Verification Script
```bash
# Static contract check (safe offline / CI)
node scripts/verify-supabase-staging.mjs --dry-run

# Live PostgREST verification against staging
SUPABASE_URL="https://<staging-ref>.supabase.co" \
SUPABASE_ANON_KEY="<staging-anon-key>" \
STAGING_USER_A_JWT="<jwt-for-tenant-a>" \
STAGING_USER_B_COMPANY_ID="<uuid-for-tenant-b>" \
STAGING_AUDIT_ID="<existing-audit-id>" \
node scripts/verify-supabase-staging.mjs --live
```

## 5. Honest Scope Note
- Running `--dry-run` in CI validates SQL migration contracts only; it is **not** a live database audit or penetration test.
- Record the date, staging project ref, and command output of `--live` runs before claiming live DB verification in external briefs.
