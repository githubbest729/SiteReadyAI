-- ============================================================================
-- Migration: 20261227_consolidate_rls_policies.sql
-- Status:    DRAFT FOR REVIEW — do NOT auto-apply without staging verification.
-- Purpose:
--   1. Drop duplicate/legacy permissive RLS policies accumulated across
--      supabase_rls.sql, multi_tenant_rls.sql, 20261220_role_rls.sql,
--      20261221_hazards_write_rls_scale.sql, 20261221_role_buckets_and_rls.sql,
--      and 20261223_audit_append_only_and_tenant_rls_hardening.sql.
--   2. Recreate ONE canonical tenant-scoped + HITL policy set across:
--      companies, company_members, profiles (if present), hazards,
--      corrective_actions, and audit_events.
--   3. Keep ENABLE + FORCE ROW LEVEL SECURITY on all tenant/identity tables.
--   4. Keep public.audit_events strictly append-only (no UPDATE/DELETE/ALL
--      policies, REVOKE UPDATE/DELETE/TRUNCATE, BEFORE UPDATE OR DELETE trigger).
--
-- IMPORTANT — user_id = auth.uid() FALLBACK DECISION:
--   * REMOVED as a standalone `OR user_id = auth.uid()` fallback on tenant
--     business tables (public.hazards, public.corrective_actions,
--     public.audit_events). Rationale: Postgres OR's permissive policies, so a
--     standalone user_id fallback allows a user removed from company_members to
--     keep reading or updating former company rows.
--   * RETAINED ONLY as an `AND user_id = (select auth.uid())` ownership guard
--     inside tenant-scoped INSERT/UPDATE checks (preventing spoofing another
--     user's author id) and on self-identity tables (public.company_members,
--     public.profiles).
--   * Prerequisite: backfill any legacy rows where company_id IS NULL before
--     applying if those rows must remain visible in cloud sync.
--
-- Safe to re-run (idempotent). Wrapped in a single transaction.
-- ============================================================================

begin;

-- 1. ENABLE & FORCE ROW LEVEL SECURITY ----------------------------------------
alter table public.companies          enable row level security;
alter table public.companies          force row level security;

alter table public.company_members    enable row level security;
alter table public.company_members    force row level security;

alter table public.hazards            enable row level security;
alter table public.hazards            force row level security;

alter table public.corrective_actions enable row level security;
alter table public.corrective_actions force row level security;

alter table public.audit_events       enable row level security;
alter table public.audit_events       force row level security;

do $$
begin
  if to_regclass('public.profiles') is not null then
    execute 'alter table public.profiles enable row level security';
    execute 'alter table public.profiles force row level security';
  end if;
end $$;

-- 2. LEAST-PRIVILEGE GRANTS ---------------------------------------------------
revoke all on public.companies, public.company_members,
              public.hazards, public.corrective_actions,
              public.audit_events from public, anon;

revoke insert, update, delete on public.companies, public.company_members from authenticated;
grant select on public.companies, public.company_members to authenticated;

revoke update, delete, truncate on public.audit_events from authenticated;
grant select, insert on public.audit_events to authenticated;

grant select, insert, update, delete on public.hazards, public.corrective_actions to authenticated;

do $$
begin
  if to_regclass('public.profiles') is not null then
    execute 'revoke all on public.profiles from public, anon';
    execute 'revoke insert, update, delete on public.profiles from authenticated';
    execute 'grant select on public.profiles to authenticated';
  end if;
end $$;

-- 3. APPEND-ONLY TRIGGER ON public.audit_events -------------------------------
create or replace function public.audit_events_block_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'audit_events is append-only';
end;
$$;

drop trigger if exists audit_events_append_only on public.audit_events;
create trigger audit_events_append_only
  before update or delete on public.audit_events
  for each row execute function public.audit_events_block_mutation();

-- 4. public.companies (1 canonical policy) ------------------------------------
drop policy if exists "companies_select_member" on public.companies;

create policy "companies_select_member" on public.companies
  for select to authenticated
  using (id in (select public.user_company_ids()));

-- 5. public.company_members (1 canonical self-read policy) --------------------
-- user_id = (select auth.uid()) retained here intentionally: membership lookup table.
drop policy if exists "company_members_select_self" on public.company_members;
drop policy if exists "company_members_select_own"  on public.company_members;
drop policy if exists "company_members_insert_own"  on public.company_members;
drop policy if exists "company_members_update_own"  on public.company_members;
drop policy if exists "company_members_delete_own"  on public.company_members;

create policy "company_members_select_self" on public.company_members
  for select to authenticated
  using (user_id = (select auth.uid()));

-- 6. public.profiles (1 canonical self-read policy, if table exists) ----------
-- id = (select auth.uid()) retained here intentionally: self-profile lookup table.
do $$
begin
  if to_regclass('public.profiles') is not null then
    execute 'drop policy if exists "profiles_self_read" on public.profiles';
    execute 'drop policy if exists "profiles_select_self" on public.profiles';
    execute 'drop policy if exists "profiles_select_own" on public.profiles';
    execute 'drop policy if exists "profiles_insert_own" on public.profiles';
    execute 'drop policy if exists "profiles_update_own" on public.profiles';
    execute 'drop policy if exists "profiles_delete_own" on public.profiles';
    execute $p$
      create policy "profiles_select_self" on public.profiles
        for select to authenticated
        using (id = (select auth.uid()))
    $p$;
  end if;
end $$;

-- 7. public.hazards (4 canonical tenant-scoped policies) ----------------------
-- Standalone `OR user_id = auth.uid()` fallback REMOVED; membership is required.
drop policy if exists "hazards_select_own"     on public.hazards;
drop policy if exists "hazards_insert_own"     on public.hazards;
drop policy if exists "hazards_update_own"     on public.hazards;
drop policy if exists "hazards_delete_own"     on public.hazards;
drop policy if exists "hazards_role_select"    on public.hazards;
drop policy if exists "hazards_role_insert"    on public.hazards;
drop policy if exists "hazards_role_update"    on public.hazards;
drop policy if exists "hazards_manager_delete" on public.hazards;
drop policy if exists "hazards_tenant_read"    on public.hazards;
drop policy if exists "hazards_tenant_update"  on public.hazards;
drop policy if exists "hazards_tenant_delete"  on public.hazards;
drop policy if exists "hazards_select_tenant"  on public.hazards;
drop policy if exists "hazards_insert_tenant"  on public.hazards;
drop policy if exists "hazards_update_tenant"  on public.hazards;
drop policy if exists "hazards_delete_tenant"  on public.hazards;

create policy "hazards_select_tenant" on public.hazards
  for select to authenticated
  using (company_id in (select public.user_company_ids()));

create policy "hazards_insert_tenant" on public.hazards
  for insert to authenticated
  with check (
    company_id in (select public.user_company_ids())
    and user_id = (select auth.uid())
  );

create policy "hazards_update_tenant" on public.hazards
  for update to authenticated
  using (
    company_id in (select public.user_company_ids())
    and (
      user_id = (select auth.uid())
      or public.user_company_role(company_id) in ('owner', 'hse')
    )
  )
  with check (
    company_id in (select public.user_company_ids())
    and (
      user_id = (select auth.uid())
      or public.user_company_role(company_id) in ('owner', 'hse')
    )
  );

create policy "hazards_delete_tenant" on public.hazards
  for delete to authenticated
  using (
    company_id in (select public.user_company_ids())
    and public.user_company_role(company_id) in ('owner', 'hse')
  );

-- 8. public.corrective_actions (4 canonical tenant + HITL closure policies) ---
-- Standalone `OR user_id = auth.uid()` fallback REMOVED; membership is required.
-- HITL closure rule: only 'owner' or 'hse' may insert/update verified_by_hse = true
-- or status = 'Verified Closed'.
drop policy if exists "corrective_actions_select_own"        on public.corrective_actions;
drop policy if exists "corrective_actions_insert_own"        on public.corrective_actions;
drop policy if exists "corrective_actions_update_own"        on public.corrective_actions;
drop policy if exists "corrective_actions_delete_own"        on public.corrective_actions;
drop policy if exists "corrective_actions_hse_closure_update" on public.corrective_actions;
drop policy if exists "corrective_actions_select_tenant"     on public.corrective_actions;
drop policy if exists "corrective_actions_insert_tenant"     on public.corrective_actions;
drop policy if exists "corrective_actions_update_tenant"     on public.corrective_actions;
drop policy if exists "corrective_actions_delete_tenant"     on public.corrective_actions;

create policy "corrective_actions_select_tenant" on public.corrective_actions
  for select to authenticated
  using (company_id in (select public.user_company_ids()));

create policy "corrective_actions_insert_tenant" on public.corrective_actions
  for insert to authenticated
  with check (
    company_id in (select public.user_company_ids())
    and user_id = (select auth.uid())
    and (
      (
        coalesce(verified_by_hse, false) = false
        and coalesce(status, '') <> 'Verified Closed'
      )
      or public.user_company_role(company_id) in ('owner', 'hse')
    )
  );

create policy "corrective_actions_update_tenant" on public.corrective_actions
  for update to authenticated
  using (
    company_id in (select public.user_company_ids())
    and (
      user_id = (select auth.uid())
      or public.user_company_role(company_id) in ('owner', 'hse')
    )
  )
  with check (
    company_id in (select public.user_company_ids())
    and (
      user_id = (select auth.uid())
      or public.user_company_role(company_id) in ('owner', 'hse')
    )
    and (
      (
        coalesce(verified_by_hse, false) = false
        and coalesce(status, '') <> 'Verified Closed'
      )
      or public.user_company_role(company_id) in ('owner', 'hse')
    )
  );

create policy "corrective_actions_delete_tenant" on public.corrective_actions
  for delete to authenticated
  using (
    company_id in (select public.user_company_ids())
    and public.user_company_role(company_id) in ('owner', 'hse')
  );

-- 9. public.audit_events (2 canonical append-only tenant policies) ------------
-- Standalone `OR user_id = auth.uid()` fallback REMOVED; membership is required.
-- NO UPDATE, DELETE, or ALL policies are created on public.audit_events.
drop policy if exists "audit_events_select_own"    on public.audit_events;
drop policy if exists "audit_events_insert_own"    on public.audit_events;
drop policy if exists "audit_events_update_own"    on public.audit_events;
drop policy if exists "audit_events_delete_own"    on public.audit_events;
drop policy if exists "audit_events_tenant_select" on public.audit_events;
drop policy if exists "audit_events_tenant_insert" on public.audit_events;
drop policy if exists "audit_events_select_tenant" on public.audit_events;
drop policy if exists "audit_events_insert_tenant" on public.audit_events;

create policy "audit_events_select_tenant" on public.audit_events
  for select to authenticated
  using (company_id in (select public.user_company_ids()));

create policy "audit_events_insert_tenant" on public.audit_events
  for insert to authenticated
  with check (
    company_id in (select public.user_company_ids())
    and user_id = (select auth.uid())
  );

commit;
