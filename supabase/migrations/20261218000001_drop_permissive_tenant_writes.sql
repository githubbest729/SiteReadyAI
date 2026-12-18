-- Lock down legacy permissive tenant write/update/delete policies so only RBAC policies apply.
drop policy if exists "hazards_insert_policy" on public.hazards;
drop policy if exists "hazards_insert_tenant" on public.hazards;
drop policy if exists "hazards_update_tenant" on public.hazards;
drop policy if exists "hazards_delete_tenant" on public.hazards;
drop policy if exists "corrective_actions_insert_tenant" on public.corrective_actions;
drop policy if exists "corrective_actions_update_tenant" on public.corrective_actions;
drop policy if exists "corrective_actions_delete_tenant" on public.corrective_actions;
