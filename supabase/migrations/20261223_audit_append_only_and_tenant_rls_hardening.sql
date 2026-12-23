-- ============================================================================
-- Migration: 20261223_audit_append_only_and_tenant_rls_hardening.sql
-- Purpose:
--   1. Enable AND FORCE Row Level Security on hazards, corrective_actions, and
--      audit_events so policies apply even to table-owner sessions.
--   2. Revoke all anonymous/public privileges and revoke UPDATE/DELETE/TRUNCATE
--      on public.audit_events from authenticated (append-only audit log).
--   3. Scope audit_events SELECT/INSERT by user_id and JWT tenant company_id.
--   4. Refresh the BEFORE UPDATE OR DELETE trigger on public.audit_events.
--   5. Restrict Verified Closed / verified_by_hse = true updates on
--      public.corrective_actions to the hse_officer JWT role bucket.
--
-- Safe to re-run (idempotent). Apply on staging first before production.
-- ============================================================================

-- 1. ENABLE & FORCE ROW LEVEL SECURITY ----------------------------------------
alter table public.hazards            enable row level security;
alter table public.hazards            force row level security;

alter table public.corrective_actions enable row level security;
alter table public.corrective_actions force row level security;

alter table public.audit_events       enable row level security;
alter table public.audit_events       force row level security;

-- 2. PRIVILEGE HARDENING (LEAST PRIVILEGE / APPEND-ONLY AUDIT) ----------------
revoke all on public.hazards, public.corrective_actions, public.audit_events from public, anon;
revoke update, delete, truncate on public.audit_events from authenticated;
grant select, insert on public.audit_events to authenticated;
grant select, insert, update, delete on public.hazards, public.corrective_actions to authenticated;

-- 3. TENANT + USER-SCOPED APPEND-ONLY AUDIT POLICIES --------------------------
drop policy if exists "audit_events_select_own"    on public.audit_events;
drop policy if exists "audit_events_insert_own"    on public.audit_events;
drop policy if exists "audit_events_update_own"    on public.audit_events;
drop policy if exists "audit_events_delete_own"    on public.audit_events;
drop policy if exists "audit_events_tenant_select" on public.audit_events;
drop policy if exists "audit_events_tenant_insert" on public.audit_events;

create policy "audit_events_tenant_select" on public.audit_events
  for select to authenticated
  using (
    user_id = auth.uid()
    or (
      company_id is not null
      and company_id::text = (select public.jwt_company_id())
    )
  );

create policy "audit_events_tenant_insert" on public.audit_events
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and (
      company_id is null
      or company_id::text = (select public.jwt_company_id())
    )
  );

-- No UPDATE or DELETE policy on public.audit_events => denied under RLS.

-- 4. APPEND-ONLY TRIGGER (BLOCKS UPDATE & DELETE ON AUDIT ROWS) ---------------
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

-- 5. HSE OFFICER CLOSURE GATE ON CORRECTIVE ACTIONS ---------------------------
drop policy if exists "corrective_actions_hse_closure_update" on public.corrective_actions;
create policy "corrective_actions_hse_closure_update" on public.corrective_actions
  for update to authenticated
  using (
    user_id = auth.uid()
    or (
      company_id is not null
      and company_id::text = (select public.jwt_company_id())
    )
  )
  with check (
    (
      user_id = auth.uid()
      or (
        company_id is not null
        and company_id::text = (select public.jwt_company_id())
      )
    )
    and (
      (
        coalesce(verified_by_hse, false) = false
        and coalesce(status, '') <> 'Verified Closed'
      )
      or (select public.jwt_company_role()) = 'hse_officer'
    )
  );

-- ============================================================================
-- POST-APPLY VERIFICATION QUERIES (run in Supabase SQL Editor on staging)
-- ----------------------------------------------------------------------------
-- 1. Confirm RLS is enabled AND forced on all three tables:
--    select relname, relrowsecurity, relforcerowsecurity
--    from pg_class
--    where relname in ('hazards', 'corrective_actions', 'audit_events');
--
-- 2. Confirm authenticated has only SELECT/INSERT on audit_events (no UPDATE/DELETE/TRUNCATE):
--    select grantee, privilege_type
--    from information_schema.role_table_grants
--    where table_schema = 'public' and table_name = 'audit_events'
--    order by grantee, privilege_type;
--
-- 3. Confirm active policies and absence of UPDATE/DELETE policies on audit_events:
--    select tablename, policyname, cmd, roles
--    from pg_policies
--    where schemaname = 'public'
--      and tablename in ('hazards', 'corrective_actions', 'audit_events')
--    order by tablename, policyname;
--
-- 4. Confirm append-only trigger is registered:
--    select tgname, tgenabled
--    from pg_trigger
--    where tgrelid = 'public.audit_events'::regclass and not tgisinternal;
-- ============================================================================
