CREATE INDEX IF NOT EXISTS idx_hazards_tenant_status_priority_created
  ON public.hazards (company_id, site_id, status, priority, created_at DESC);