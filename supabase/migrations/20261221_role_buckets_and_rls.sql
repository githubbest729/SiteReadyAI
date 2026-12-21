-- 1. Seed common job-title aliases -> functional buckets
insert into public.job_title_role_map (normalized_title, access_role)
values
  ('worker', 'worker'),
  ('field_worker', 'worker'),
  ('laborer', 'worker'),
  ('helper', 'worker'),
  ('rigger', 'worker'),
  ('scaffolder', 'worker'),
  ('viewer', 'worker'),
  ('supervisor', 'supervisor'),
  ('site_supervisor', 'supervisor'),
  ('foreman', 'supervisor'),
  ('area_lead', 'supervisor'),
  ('coordinator', 'supervisor'),
  ('hse_officer', 'hse_officer'),
  ('lead_hse_officer', 'hse_officer'),
  ('safety_manager', 'hse_officer'),
  ('manager', 'hse_officer'),
  ('admin', 'hse_officer')
on conflict (normalized_title) do update
set access_role = excluded.access_role;

-- 2. Normalize role claims inside jwt_company_role()
create or replace function public.jwt_company_role()
returns text
language sql
stable
as $$
  select case lower(trim(coalesce(
    nullif(auth.jwt() -> 'app_metadata' ->> 'role', ''),
    nullif(auth.jwt() ->> 'role', ''),
    'worker'
  )))
    when 'field_worker' then 'worker'
    when 'laborer' then 'worker'
    when 'helper' then 'worker'
    when 'rigger' then 'worker'
    when 'scaffolder' then 'worker'
    when 'viewer' then 'worker'
    when 'worker' then 'worker'
    when 'site_supervisor' then 'supervisor'
    when 'foreman' then 'supervisor'
    when 'area_lead' then 'supervisor'
    when 'coordinator' then 'supervisor'
    when 'supervisor' then 'supervisor'
    when 'lead_hse_officer' then 'hse_officer'
    when 'safety_manager' then 'hse_officer'
    when 'manager' then 'hse_officer'
    when 'admin' then 'hse_officer'
    when 'hse_officer' then 'hse_officer'
    else 'worker'
  end;
$$;

-- 3. Enforce tenant + role checks on UPDATE and DELETE for public.hazards
alter table public.hazards enable row level security;

drop policy if exists hazards_tenant_update on public.hazards;
create policy hazards_tenant_update on public.hazards
  for update to authenticated
  using (
    company_id::text = (select public.jwt_company_id())
    and (
      (select public.jwt_company_role()) in ('supervisor', 'hse_officer')
      or reported_by = auth.uid()
    )
  )
  with check (
    company_id::text = (select public.jwt_company_id())
    and (
      case (select public.jwt_company_role())
        when 'hse_officer' then true
        when 'supervisor' then coalesce(review_status, '') <> 'approved_closed'
        else coalesce(review_status, 'draft') in ('draft', 'open', 'submitted')
      end
    )
  );

drop policy if exists hazards_tenant_delete on public.hazards;
create policy hazards_tenant_delete on public.hazards
  for delete to authenticated
  using (
    company_id::text = (select public.jwt_company_id())
    and (select public.jwt_company_role()) = 'hse_officer'
  );
