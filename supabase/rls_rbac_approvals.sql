-- ============================================================================
-- SiteReady AI — Server-Side Role & Separation-of-Duties Approval RLS
--
-- How to apply (Pilot Deployments):
--   1. Open your Supabase project -> SQL Editor -> New Query.
--   2. Ensure `supabase_rls.sql` and `supabase/migrations/multi_tenant_rls.sql`
--      have already been applied.
--   3. Paste and run this file (idempotent; safe to re-run).
--   4. Insert pilot members into `public.site_members` with their assigned role
--      (`worker`, `inspector`, `site_supervisor`, `hse_officer`, or
--      `lead_hse_officer`). Client UI role pickers are locked when signed in.
--
-- Security guarantees enforced at the database layer:
--   - Authenticated `site_members` can INSERT hazard intake reports into
--     `public.hazards` with initial status `Awaiting HSE Review` and
--     `reported_by = auth.uid()` (never pre-approved).
--   - Only `hse_officer` and `lead_hse_officer` can approve hazards, create
--     corrective actions, or mark actions `Verified Closed`.
--   - Separation of duties: `approved_by IS DISTINCT FROM reported_by` is
--     enforced by RLS so a user cannot self-approve their own hazard report.
--   - `audit_events` remains append-only (INSERT/SELECT only; no UPDATE/DELETE).
-- ============================================================================

-- 1. SITE MEMBERSHIP & ROLE MAPPING ------------------------------------------

create table if not exists public.site_members (
  user_id     uuid        not null references auth.users (id) on delete cascade,
  site_id     text        not null,
  company_id  uuid        references public.companies (id) on delete cascade,
  role        text        not null default 'worker'
              check (role in ('worker', 'inspector', 'site_supervisor', 'hse_officer', 'lead_hse_officer')),
  created_at  timestamptz not null default now(),
  primary key (user_id, site_id)
);

create index if not exists site_members_site_role_idx
  on public.site_members (site_id, role);

alter table public.site_members enable row level security;

-- 2. GOVERNANCE & SEPARATION-OF-DUTIES COLUMNS -------------------------------

alter table public.hazards
  add column if not exists reported_by   uuid references auth.users (id),
  add column if not exists reporter_role text,
  add column if not exists approved_by   uuid references auth.users (id),
  add column if not exists approved_at   timestamptz,
  add column if not exists review_status text not null default 'Awaiting HSE Review';

alter table public.corrective_actions
  add column if not exists reported_by   uuid references auth.users (id),
  add column if not exists approved_by   uuid references auth.users (id),
  add column if not exists verified_by   uuid references auth.users (id),
  add column if not exists verified_at   timestamptz;

-- 3. SECURITY-DEFINER ROLE HELPERS -------------------------------------------

create or replace function public.user_site_role(p_site_id text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select sm.role
  from public.site_members sm
  where sm.user_id = (select auth.uid())
    and sm.site_id = p_site_id
  limit 1;
$$;

create or replace function public.is_hse_approver(p_site_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.site_members sm
    where sm.user_id = (select auth.uid())
      and sm.site_id = p_site_id
      and sm.role in ('hse_officer', 'lead_hse_officer')
  );
$$;

revoke all on function public.user_site_role(text) from public, anon;
revoke all on function public.is_hse_approver(text) from public, anon;
grant execute on function public.user_site_role(text) to authenticated;
grant execute on function public.is_hse_approver(text) to authenticated;

-- 4. SITE_MEMBERS POLICIES ---------------------------------------------------

drop policy if exists "site_members_select_own" on public.site_members;
create policy "site_members_select_own"
  on public.site_members
  for select
  to authenticated
  using (user_id = (select auth.uid()) or public.is_hse_approver(site_id));

drop policy if exists "site_members_manage_lead_hse" on public.site_members;
create policy "site_members_manage_lead_hse"
  on public.site_members
  for all
  to authenticated
  using (public.user_site_role(site_id) = 'lead_hse_officer')
  with check (public.user_site_role(site_id) = 'lead_hse_officer');

-- 5. HAZARDS POLICIES (WORKER INTAKE VS. HSE APPROVAL + SOD) -----------------

drop policy if exists "hazards_worker_insert_intake" on public.hazards;
create policy "hazards_worker_insert_intake"
  on public.hazards
  for insert
  to authenticated
  with check (
    public.user_site_role(site_id) is not null
    and reported_by = (select auth.uid())
    and approved_by is null
    and review_status = 'Awaiting HSE Review'
  );

drop policy if exists "hazards_hse_approve_update" on public.hazards;
create policy "hazards_hse_approve_update"
  on public.hazards
  for update
  to authenticated
  using (public.is_hse_approver(site_id))
  with check (
    public.is_hse_approver(site_id)
    and (
      approved_by is null
      or (
        approved_by = (select auth.uid())
        and approved_by is distinct from reported_by
      )
    )
  );

-- 6. CORRECTIVE ACTIONS POLICIES (HSE APPROVER ONLY + SOD + VERIFIED CLOSED) -

drop policy if exists "corrective_actions_hse_insert" on public.corrective_actions;
create policy "corrective_actions_hse_insert"
  on public.corrective_actions
  for insert
  to authenticated
  with check (
    public.is_hse_approver(site_id)
    and approved_by = (select auth.uid())
    and approved_by is distinct from reported_by
  );

drop policy if exists "corrective_actions_hse_update" on public.corrective_actions;
create policy "corrective_actions_hse_update"
  on public.corrective_actions
  for update
  to authenticated
  using (public.is_hse_approver(site_id))
  with check (
    public.is_hse_approver(site_id)
    and (
      approved_by is null
      or approved_by is distinct from reported_by
    )
    and (
      status <> 'Verified Closed'
      or (
        verified_by = (select auth.uid())
        and verified_by is distinct from reported_by
      )
    )
  );
