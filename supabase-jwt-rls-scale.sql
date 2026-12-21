-- Optional multi-million-user scale helper (apply in Supabase SQL Editor after testing)
-- Uses scalar-wrapped auth.jwt() claims to avoid per-row joins on public.site_members.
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