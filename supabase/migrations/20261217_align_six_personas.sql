-- Align site_members role check and approver helper with all 6 GTM personas:
-- Field / Site execution (non-approver): worker, site_supervisor, site_engineer, inspector
-- HSE & Management approval/command: safety_officer, hse_engineer, hse_manager, lead_hse_officer, operations_manager

alter table if exists public.site_members
  drop constraint if exists site_members_role_check;

alter table if exists public.site_members
  add constraint site_members_role_check
  check (
    role in (
      'worker',
      'inspector',
      'site_supervisor',
      'site_engineer',
      'safety_officer',
      'hse_engineer',
      'hse_manager',
      'lead_hse_officer',
      'operations_manager'
    )
  );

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
      and sm.role in (
        'safety_officer',
        'hse_engineer',
        'hse_manager',
        'lead_hse_officer',
        'operations_manager'
      )
  );
$$;

revoke all on function public.is_hse_approver(text) from public, anon;
grant execute on function public.is_hse_approver(text) to authenticated;
