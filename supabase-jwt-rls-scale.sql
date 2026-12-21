-- Supabase JWT-Claim RLS Rollout & 1M+ Scale Blueprint
-- Apply in Supabase SQL Editor (staging first), keeping Redis deferred unless write/rate bottlenecks appear.

create or replace function public.jwt_company_role()
returns text
language sql
stable
as $$
  select coalesce(
    (select auth.jwt() -> 'app_metadata' ->> 'role'),
    (select auth.jwt() ->> 'user_role'),
    'viewer'
  );
$$;

create or replace function public.jwt_company_id()
returns text
language sql
stable
as $$
  select coalesce(
    (select auth.jwt() -> 'app_metadata' ->> 'company_id'),
    ''
  );
$$;

-- Custom Access Token Hook (register in Supabase Dashboard -> Authentication -> Hooks)
create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
as $$
declare
  claims jsonb;
  v_user_id uuid;
  v_role text;
  v_company_id text;
begin
  v_user_id := (event->>'user_id')::uuid;
  claims := coalesce(event->'claims', '{}'::jsonb);

  select sm.role::text, sm.company_id::text
    into v_role, v_company_id
  from public.site_members sm
  where sm.user_id = v_user_id
  order by sm.updated_at desc nulls last
  limit 1;

  claims := jsonb_set(
    claims,
    '{app_metadata}',
    coalesce(claims->'app_metadata', '{}'::jsonb)
      || jsonb_build_object(
           'role', coalesce(v_role, 'viewer'),
           'company_id', coalesce(v_company_id, '')
         ),
    true
  );

  return jsonb_set(event, '{claims}', claims, true);
end;
$$;

-- Composite indexes for tenant/site lookups
create index if not exists idx_site_members_user_site
  on public.site_members (user_id, site_id);

create index if not exists idx_site_members_company_site
  on public.site_members (company_id, site_id);

-- Example scalar-wrapped RLS policy pattern (adjust table/column names to match schema):
-- alter table public.hazards enable row level security;
-- create policy hazards_tenant_read on public.hazards
--   for select to authenticated
--   using (
--     company_id::text = (select public.jwt_company_id())
--     and (
--       (select public.jwt_company_role()) in ('lead_hse_officer', 'hse_officer', 'admin', 'manager')
--       or assigned_role in ('worker', 'viewer')
--     )
--   );