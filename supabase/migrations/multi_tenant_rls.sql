-- ============================================================================
-- SiteReady AI — Multi-tenant schema + RLS (migration, safe to re-run)
--
-- Run AFTER supabase_rls.sql (it extends that schema; it does not replace it).
-- Judge/demo mode keeps working: anonymous and local-only use never touches
-- these tables, and existing user-scoped rows keep their user_id.
--
-- Tenant model
--   companies          one row per customer company
--   company_members    user_id <-> company_id with a role (owner | hse | inspector | viewer)
--   every business row carries company_id, so a query can be filtered by tenant
--
-- Scale notes (100k MAU)
--   auth.uid() is wrapped in (select auth.uid()) so Postgres evaluates it once
--   per statement (initPlan) instead of once per row.
--   Composite B-tree indexes lead with company_id so tenant reads stay index-only.
-- ============================================================================

-- 1. TENANT TABLES -----------------------------------------------------------

create table if not exists public.companies (
  id          uuid        primary key default gen_random_uuid(),
  name        text        not null,
  created_at  timestamptz not null default now()
);

create table if not exists public.company_members (
  user_id     uuid        not null references auth.users (id) on delete cascade,
  company_id  uuid        not null references public.companies (id) on delete cascade,
  role        text        not null default 'inspector'
              check (role in ('owner', 'hse', 'inspector', 'viewer')),
  created_at  timestamptz not null default now(),
  primary key (user_id, company_id)
);

create index if not exists company_members_company_idx on public.company_members (company_id);

-- 2. TENANT COLUMNS ----------------------------------------------------------
-- company_id is nullable so existing rows (pre-tenant demo data) still load.
-- New writes from the app always set it; see the backfill note at the bottom.

alter table public.hazards            add column if not exists company_id uuid references public.companies (id) on delete cascade;
alter table public.corrective_actions add column if not exists company_id uuid references public.companies (id) on delete cascade;
alter table public.audit_events       add column if not exists company_id uuid references public.companies (id) on delete cascade;

alter table public.hazards            add column if not exists site_id text;
alter table public.corrective_actions add column if not exists site_id text;
alter table public.audit_events       add column if not exists site_id text;

-- 3. INDEXES (composite B-tree, company first) -------------------------------

create index if not exists hazards_company_created_idx
  on public.hazards (company_id, created_at desc);
create index if not exists hazards_company_site_idx
  on public.hazards (company_id, site_id);

create index if not exists corrective_actions_company_created_idx
  on public.corrective_actions (company_id, created_at desc);
create index if not exists corrective_actions_company_site_idx
  on public.corrective_actions (company_id, site_id);

create index if not exists audit_events_company_created_idx
  on public.audit_events (company_id, created_at desc);
create index if not exists audit_events_company_site_idx
  on public.audit_events (company_id, site_id);

-- 4. MEMBERSHIP HELPERS (security definer, cached per statement) -------------
-- Helper functions run as the owner so policies do not need direct SELECT on
-- company_members, and they return a set so the planner caches the result.

create or replace function public.user_company_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select cm.company_id
  from public.company_members cm
  where cm.user_id = (select auth.uid());
$$;

create or replace function public.user_company_role(p_company uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select cm.role
  from public.company_members cm
  where cm.user_id = (select auth.uid())
    and cm.company_id = p_company
  limit 1;
$$;

revoke all on function public.user_company_ids() from public, anon;
revoke all on function public.user_company_role(uuid) from public, anon;
grant execute on function public.user_company_ids() to authenticated;
grant execute on function public.user_company_role(uuid) to authenticated;

-- 5. ROW LEVEL SECURITY ON EVERY PUBLIC TABLE --------------------------------
-- Drop the single-user policies from supabase_rls.sql. Policies are OR'd, so
-- keeping them would let a removed member keep reading their own old rows.
-- Pre-tenant rows (company_id is null) are not visible to the cloud app after this.
drop policy if exists "hazards_select_own" on public.hazards;
drop policy if exists "hazards_insert_own" on public.hazards;
drop policy if exists "hazards_update_own" on public.hazards;
drop policy if exists "hazards_delete_own" on public.hazards;
drop policy if exists "corrective_actions_select_own" on public.corrective_actions;
drop policy if exists "corrective_actions_insert_own" on public.corrective_actions;
drop policy if exists "corrective_actions_update_own" on public.corrective_actions;
drop policy if exists "corrective_actions_delete_own" on public.corrective_actions;
drop policy if exists "audit_events_select_own" on public.audit_events;
drop policy if exists "audit_events_insert_own" on public.audit_events;

alter table public.companies          enable row level security;
alter table public.company_members    enable row level security;
alter table public.hazards            enable row level security;
alter table public.corrective_actions enable row level security;
alter table public.audit_events       enable row level security;

-- companies: members can read their own company. Only the service role creates companies.
drop policy if exists "companies_select_member" on public.companies;
create policy "companies_select_member" on public.companies
  for select to authenticated
  using (id in (select public.user_company_ids()));

-- company_members: a user can read only their own membership rows.
drop policy if exists "company_members_select_self" on public.company_members;
create policy "company_members_select_self" on public.company_members
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Tenant tables: a user sees and writes only rows of companies they belong to,
-- and the row's user_id must be the caller (no writing as another user).
-- Hazards ------------------------------------------------------------------
drop policy if exists "hazards_select_tenant" on public.hazards;
drop policy if exists "hazards_insert_tenant" on public.hazards;
drop policy if exists "hazards_update_tenant" on public.hazards;
drop policy if exists "hazards_delete_tenant" on public.hazards;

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

-- Corrective actions ----------------------------------------------------------
drop policy if exists "corrective_actions_select_tenant" on public.corrective_actions;
drop policy if exists "corrective_actions_insert_tenant" on public.corrective_actions;
drop policy if exists "corrective_actions_update_tenant" on public.corrective_actions;
drop policy if exists "corrective_actions_delete_tenant" on public.corrective_actions;

create policy "corrective_actions_select_tenant" on public.corrective_actions
  for select to authenticated
  using (company_id in (select public.user_company_ids()));
create policy "corrective_actions_insert_tenant" on public.corrective_actions
  for insert to authenticated
  with check (
    company_id in (select public.user_company_ids())
    and user_id = (select auth.uid())
  );
-- Closing an action (verified_by_hse = true) needs the HSE role in that company.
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
      verified_by_hse = false
      or public.user_company_role(company_id) in ('owner', 'hse')
    )
  );
create policy "corrective_actions_delete_tenant" on public.corrective_actions
  for delete to authenticated
  using (
    company_id in (select public.user_company_ids())
    and public.user_company_role(company_id) in ('owner', 'hse')
  );

-- Audit events: append-only, tenant-scoped ----------------------------------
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
-- No update/delete policy: audit rows stay append-only (trigger from supabase_rls.sql).

-- 6. PRIVILEGES: anon gets nothing -------------------------------------------
revoke all on public.companies, public.company_members from anon;
revoke insert, update, delete on public.companies, public.company_members from authenticated;
grant select on public.companies, public.company_members to authenticated;

-- 6b. SELF-SERVICE TENANT ONBOARDING RPC (SECURITY DEFINER) ------------------
-- Allows a newly authenticated user with no company membership to create their
-- own isolated company workspace and become its 'owner' without loosening direct
-- INSERT privileges on public.companies or public.company_members.
create or replace function public.create_company_workspace(p_company_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := nullif(btrim(coalesce(p_company_name, '')), '');
  v_company_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required to create a company workspace.';
  end if;
  if v_name is null or char_length(v_name) < 2 then
    raise exception 'Company or project name must be at least 2 characters.';
  end if;
  insert into public.companies (name)
  values (left(v_name, 120))
  returning id into v_company_id;

  insert into public.company_members (user_id, company_id, role)
  values (v_uid, v_company_id, 'owner')
  on conflict (user_id, company_id) do nothing;

  return v_company_id;
end;
$$;

revoke all on function public.create_company_workspace(text) from public, anon;
grant execute on function public.create_company_workspace(text) to authenticated;

-- 6c. OWNER TEAM INVITE RPC (SECURITY DEFINER) -------------------------------
-- Allows a workspace 'owner' to add an existing authenticated user by email
-- with role 'hse' | 'inspector' | 'viewer' without loosening table RLS.
create or replace function public.invite_company_member(p_company_id uuid, p_email text, p_role text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller_role text := public.user_company_role(p_company_id);
  v_target_uid uuid;
begin
  if v_caller_role is distinct from 'owner' then
    raise exception 'Only workspace owners can invite team members.';
  end if;
  if p_role not in ('hse', 'inspector', 'viewer') then
    raise exception 'Role must be hse, inspector, or viewer.';
  end if;
  select id into v_target_uid from auth.users where lower(email) = lower(btrim(p_email)) limit 1;
  if v_target_uid is null then
    return 'pending_signup';
  end if;
  insert into public.company_members (user_id, company_id, role)
  values (v_target_uid, p_company_id, p_role)
  on conflict (user_id, company_id) do update set role = excluded.role;
  return 'added';
end;
$$;

revoke all on function public.invite_company_member(uuid, text, text) from public, anon;
grant execute on function public.invite_company_member(uuid, text, text) to authenticated;

-- 7. STORAGE: private "hazard-photos" bucket, company-prefixed paths --------
-- Object path: <company_id>/<user_id>/<hazard_id>-<filename>.
-- Access requires the first folder to be a company the caller belongs to.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hazard-photos', 'hazard-photos', false, 524288,
        array['image/jpeg'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "hazard_photos_select_company" on storage.objects;
drop policy if exists "hazard_photos_insert_company" on storage.objects;
drop policy if exists "hazard_photos_update_company" on storage.objects;
drop policy if exists "hazard_photos_delete_company" on storage.objects;

create policy "hazard_photos_select_company" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'hazard-photos'
    and (storage.foldername(name))[1] in (select public.user_company_ids()::text)
  );
create policy "hazard_photos_insert_company" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'hazard-photos'
    and (storage.foldername(name))[1] in (select public.user_company_ids()::text)
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );
create policy "hazard_photos_update_company" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'hazard-photos'
    and (storage.foldername(name))[1] in (select public.user_company_ids()::text)
    and (storage.foldername(name))[2] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'hazard-photos'
    and (storage.foldername(name))[1] in (select public.user_company_ids()::text)
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );
create policy "hazard_photos_delete_company" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'hazard-photos'
    and (storage.foldername(name))[1] ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    and (storage.foldername(name))[1] in (select public.user_company_ids()::text)
    and public.user_company_role(((storage.foldername(name))[1])::uuid) in ('owner', 'hse')
  );

-- 8. BACKFILL (optional, run once per tenant after creating its company) ----
-- insert into public.companies (id, name) values ('<uuid>', 'Acme Builders');
-- insert into public.company_members (user_id, company_id, role)
--   values ('<auth user uuid>', '<uuid>', 'owner');
-- update public.hazards            set company_id = '<uuid>' where user_id = '<auth user uuid>' and company_id is null;
-- update public.corrective_actions set company_id = '<uuid>' where user_id = '<auth user uuid>' and company_id is null;
-- update public.audit_events       set company_id = '<uuid>' where user_id = '<auth user uuid>' and company_id is null;
