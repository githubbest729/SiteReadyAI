-- Role-based RLS for SiteReadyAI (Worker vs Manager/HSE Officer)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('worker', 'supervisor', 'hse_inspector', 'lead_hse_officer', 'manager')),
  company_id text not null,
  site_id text,
  updated_at timestamptz not null default now()
);

create index if not exists idx_profiles_role_company on public.profiles (company_id, role);
create index if not exists idx_profiles_site on public.profiles (site_id);

create or replace function public.is_manager_or_hse(target_company_id text default null)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role in ('hse_inspector', 'lead_hse_officer', 'manager')
      and (target_company_id is null or p.company_id = target_company_id)
  );
$$;

alter table public.profiles enable row level security;

drop policy if exists "profiles_self_read" on public.profiles;
create policy "profiles_self_read"
  on public.profiles for select
  using (id = auth.uid());

alter table public.hazards enable row level security;

drop policy if exists "hazards_role_select" on public.hazards;
create policy "hazards_role_select"
  on public.hazards for select
  using (
    public.is_manager_or_hse(public.hazards.company_id::text)
    or (
      auth.uid() is not null
      and exists (
        select 1
        from public.profiles p
        where p.id = auth.uid()
          and p.company_id = public.hazards.company_id::text
          and (p.site_id is null or p.site_id = public.hazards.site_id)
      )
    )
  );
