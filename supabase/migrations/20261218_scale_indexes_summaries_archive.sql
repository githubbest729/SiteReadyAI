-- Scale foundation: tenant/filter indexes, pre-computed KPI summary table, and historical archive
-- Safe to run repeatedly (IF NOT EXISTS guards).

-- 1. High-frequency composite & partial indexes on hazards
CREATE INDEX IF NOT EXISTS idx_hazards_company_site_reported
  ON public.hazards (company_id, site_id, reported_at DESC);

CREATE INDEX IF NOT EXISTS idx_hazards_company_site_status_priority
  ON public.hazards (company_id, site_id, status, priority);

CREATE INDEX IF NOT EXISTS idx_hazards_awaiting_hse
  ON public.hazards (company_id, site_id, reported_at DESC)
  WHERE status = 'Awaiting HSE Review';

-- 2. Pre-computed overview KPI summary table (read by HSE overview instead of full scans)
CREATE TABLE IF NOT EXISTS public.site_kpi_summaries (
  company_id uuid NOT NULL,
  site_id text NOT NULL,
  open_count integer NOT NULL DEFAULT 0,
  awaiting_hse_count integer NOT NULL DEFAULT 0,
  overdue_count integer NOT NULL DEFAULT 0,
  closed_count integer NOT NULL DEFAULT 0,
  critical_open_count integer NOT NULL DEFAULT 0,
  refreshed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, site_id)
);

ALTER TABLE public.site_kpi_summaries ENABLE ROW LEVEL SECURITY;

-- 3. Historical archive table for closed records moved off the hot table
CREATE TABLE IF NOT EXISTS public.hazards_archive (
  LIKE public.hazards INCLUDING DEFAULTS INCLUDING CONSTRAINTS
);

CREATE INDEX IF NOT EXISTS idx_hazards_archive_company_site_reported
  ON public.hazards_archive (company_id, site_id, reported_at DESC);

ALTER TABLE public.hazards_archive ENABLE ROW LEVEL SECURITY;
