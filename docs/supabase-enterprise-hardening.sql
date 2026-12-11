-- SiteReady AI — Enterprise Concurrency & RLS Hardening
-- Note: For any direct server-side Postgres connections (DATABASE_URL),
-- always use Supabase's Supavisor transaction pooler (port 6543), not direct port 5432.

-- 1. Composite B-tree indexes aligned with tenant/user RLS & pagination queries
CREATE INDEX IF NOT EXISTS idx_hazards_tenant_user_created
  ON public.hazards (company_id, user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_hazards_tenant_site
  ON public.hazards (company_id, site_id);

CREATE INDEX IF NOT EXISTS idx_corrective_actions_tenant_user_created
  ON public.corrective_actions (company_id, user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant_user_created
  ON public.audit_logs (company_id, user_id, created_at DESC);

-- 2. Prevent runaway queries from exhausting pooled database connections
ALTER ROLE authenticated SET statement_timeout = '8s';
ALTER ROLE anon SET statement_timeout = '5s';