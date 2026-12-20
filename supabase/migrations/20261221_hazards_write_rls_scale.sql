-- Scale indexes and write RLS policies for public.hazards
create index if not exists idx_hazards_company_site
  on public.hazards (company_id, site_id);

drop policy if exists "hazards_role_insert" on public.hazards;
create policy "hazards_role_insert"
  on public.hazards for insert
  with check (
    auth.uid() is not null
    and (
      public.is_manager_or_hse(public.hazards.company_id::text)
      or exists (
        select 1
        from public.profiles p
        where p.id = auth.uid()
          and p.company_id = public.hazards.company_id::text
          and (p.site_id is null or p.site_id = public.hazards.site_id)
      )
    )
  );

drop policy if exists "hazards_role_update" on public.hazards;
create policy "hazards_role_update"
  on public.hazards for update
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
  )
  with check (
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

drop policy if exists "hazards_manager_delete" on public.hazards;
create policy "hazards_manager_delete"
  on public.hazards for delete
  using (public.is_manager_or_hse(public.hazards.company_id::text));
