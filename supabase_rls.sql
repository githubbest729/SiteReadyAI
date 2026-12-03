-- ============================================================================
-- SiteReady AI — Supabase schema + Row Level Security (run in SQL Editor)
--
-- Every row is owned by the signed-in user (user_id = auth.uid()). Primary keys
-- are (user_id, id), so two users with the same local id (e.g. "hz-sample-1")
-- never overwrite each other's records.
-- Safe to re-run: uses IF NOT EXISTS and drops policies before re-creating them.
-- ============================================================================

-- 1. TABLES -------------------------------------------------------------------

create table if not exists public.hazards (
  id            text        not null,
  user_id       uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  site_id       text        not null,
  inspector_id  text        not null,
  hazard        text,
  location      text,
  priority      text,
  assigned_to   text,
  status        text,
  is_demo       boolean     not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.corrective_actions (
  id                text        not null,
  user_id           uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  site_id           text        not null,
  inspector_id      text        not null,
  hazard_description text,
  category          text,
  priority          text,
  suggested_action  text,
  responsible_role  text,
  site_location     text,
  status            text,
  due_date          date,
  verified_by_hse   boolean     not null default false,
  is_demo           boolean     not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.audit_events (
  id            text        not null,
  user_id       uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  site_id       text        not null,
  inspector_id  text        not null,
  event_type    text        not null,
  record_id     text,
  details       jsonb       not null default '{}'::jsonb,
  officer       text,
  timestamp     timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  primary key (user_id, id)
);

-- Indexes for the per-site / per-inspector loads the app runs on sign-in
create index if not exists hazards_scope_idx
  on public.hazards (user_id, site_id, inspector_id);
create index if not exists corrective_actions_scope_idx
  on public.corrective_actions (user_id, site_id, inspector_id);
create index if not exists audit_events_scope_idx
  on public.audit_events (user_id, site_id, inspector_id, timestamp desc);

-- 2. ROW LEVEL SECURITY -------------------------------------------------------

alter table public.hazards             enable row level security;
alter table public.corrective_actions  enable row level security;
alter table public.audit_events        enable row level security;

-- Hazards -----------------------------------------------------------------
drop policy if exists "hazards_select_own" on public.hazards;
drop policy if exists "hazards_insert_own" on public.hazards;
drop policy if exists "hazards_update_own" on public.hazards;
drop policy if exists "hazards_delete_own" on public.hazards;

create policy "hazards_select_own" on public.hazards
  for select to authenticated using (user_id = auth.uid());
create policy "hazards_insert_own" on public.hazards
  for insert to authenticated with check (user_id = auth.uid());
create policy "hazards_update_own" on public.hazards
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "hazards_delete_own" on public.hazards
  for delete to authenticated using (user_id = auth.uid());

-- Corrective actions ------------------------------------------------------
drop policy if exists "corrective_actions_select_own" on public.corrective_actions;
drop policy if exists "corrective_actions_insert_own" on public.corrective_actions;
drop policy if exists "corrective_actions_update_own" on public.corrective_actions;
drop policy if exists "corrective_actions_delete_own" on public.corrective_actions;

create policy "corrective_actions_select_own" on public.corrective_actions
  for select to authenticated using (user_id = auth.uid());
create policy "corrective_actions_insert_own" on public.corrective_actions
  for insert to authenticated with check (user_id = auth.uid());
create policy "corrective_actions_update_own" on public.corrective_actions
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "corrective_actions_delete_own" on public.corrective_actions
  for delete to authenticated using (user_id = auth.uid());

-- Audit events (append-only: no update/delete policy => denied) -----------
drop policy if exists "audit_events_select_own" on public.audit_events;
drop policy if exists "audit_events_insert_own" on public.audit_events;
drop policy if exists "audit_events_update_own" on public.audit_events;

create policy "audit_events_select_own" on public.audit_events
  for select to authenticated using (user_id = auth.uid());
create policy "audit_events_insert_own" on public.audit_events
  for insert to authenticated with check (user_id = auth.uid());
-- The app upserts audit rows on re-sync, so UPDATE is needed for the same
-- owner. It is still scoped to the owner's own rows.
create policy "audit_events_update_own" on public.audit_events
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 3. PRIVILEGES ---------------------------------------------------------------
-- Anonymous (signed-out) clients get no access at all.
revoke all on public.hazards, public.corrective_actions, public.audit_events from anon;
grant select, insert, update, delete on public.hazards, public.corrective_actions to authenticated;
grant select, insert, update on public.audit_events to authenticated;
