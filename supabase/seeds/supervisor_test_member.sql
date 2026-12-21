-- Idempotent supervisor test-member seed (re-runnable; mirrors lead HSE company_id)
-- Prerequisite: supervisor@siteready.local must already exist in auth.users.
-- Run in Supabase SQL Editor. After running, sign out and sign back in as
-- supervisor@siteready.local so the JWT receives updated app_metadata claims.

do $$
declare
  v_sup_email   text := 'supervisor@siteready.local';
  v_ref_email   text := 'xtn2k21@gmail.com';        -- existing tenant owner/HSE account
  v_site_id     text := 'al-maryah-tower';           -- adjust to active test site_id if needed
  v_sup_uid     uuid;
  v_company_id  uuid;
begin
  select id into v_sup_uid
  from auth.users
  where lower(email) = lower(v_sup_email)
  limit 1;

  if v_sup_uid is null then
    raise exception 'Auth user % not found. Create it in Supabase Auth -> Users first.', v_sup_email;
  end if;

  -- Reuse the same tenant company_id as the Lead HSE test account
  select cm.company_id into v_company_id
  from public.company_members cm
  join auth.users u on u.id = cm.user_id
  where lower(u.email) = lower(v_ref_email)
  order by cm.created_at asc
  limit 1;

  if v_company_id is null then
    raise exception 'No company_id found for reference user %.', v_ref_email;
  end if;

  -- 1) public.site_members (source of truth for custom_access_token_hook -> JWT app_metadata.role)
  update public.site_members
     set role = 'supervisor',
         company_id = v_company_id
   where user_id = v_sup_uid
     and (site_id = v_site_id or site_id is null);

  if not found then
    insert into public.site_members (user_id, company_id, site_id, role)
    values (v_sup_uid, v_company_id, v_site_id, 'supervisor');
  end if;

  -- 2) public.company_members (non-HSE tenant membership so verified_by_hse=true stays blocked by RLS)
  insert into public.company_members (user_id, company_id, role)
  values (v_sup_uid, v_company_id, 'inspector')
  on conflict (user_id, company_id) do update
    set role = excluded.role;

  -- 3) public.profiles (if 20261220_role_rls.sql table is present)
  if to_regclass('public.profiles') is not null then
    insert into public.profiles (id, role, company_id, site_id)
    values (v_sup_uid, 'supervisor', v_company_id::text, v_site_id)
    on conflict (id) do update
      set role = excluded.role,
          company_id = excluded.company_id,
          site_id = excluded.site_id,
          updated_at = now();
  end if;

  -- 4) Sync raw_app_meta_data for immediate JWT parity (sign out & sign back in to refresh token)
  update auth.users
     set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
       || jsonb_build_object('role', 'supervisor', 'company_id', v_company_id::text)
   where id = v_sup_uid;
end $$;
