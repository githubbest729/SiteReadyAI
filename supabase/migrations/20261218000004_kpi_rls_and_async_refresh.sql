-- KPI RLS policies, queued async refresh path, and locked refresh function
-- Aligned with public.user_company_ids() in supabase/migrations/multi_tenant_rls.sql.

-- 1. Tenant-scoped SELECT policies on site_kpi_summaries and hazards_archive
DROP POLICY IF EXISTS "site_kpi_summaries_select_tenant" ON public.site_kpi_summaries;
CREATE POLICY "site_kpi_summaries_select_tenant"
  ON public.site_kpi_summaries
  FOR SELECT
  TO authenticated
  USING (company_id IN (SELECT public.user_company_ids()));

DROP POLICY IF EXISTS "hazards_archive_select_tenant" ON public.hazards_archive;
CREATE POLICY "hazards_archive_select_tenant"
  ON public.hazards_archive
  FOR SELECT
  TO authenticated
  USING (company_id IN (SELECT public.user_company_ids()));

-- 2. Lightweight async refresh queue (no heavy synchronous rollup on every write)
CREATE TABLE IF NOT EXISTS public.kpi_refresh_queue (
  company_id uuid NOT NULL,
  site_id text NOT NULL,
  queued_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  PRIMARY KEY (company_id, site_id)
);

CREATE INDEX IF NOT EXISTS idx_kpi_refresh_queue_queued_at
  ON public.kpi_refresh_queue (queued_at ASC);

ALTER TABLE public.kpi_refresh_queue ENABLE ROW LEVEL SECURITY;

-- 3. Locked SECURITY DEFINER rollup function
CREATE OR REPLACE FUNCTION public.refresh_site_kpi_summary(
  p_company_id uuid,
  p_site_id text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_open_count integer := 0;
  v_awaiting_hse_count integer := 0;
  v_overdue_count integer := 0;
  v_closed_count integer := 0;
  v_critical_open_count integer := 0;
BEGIN
  IF p_company_id IS NULL OR COALESCE(btrim(p_site_id), '') = '' THEN
    RETURN;
  END IF;

  SELECT
    COUNT(*) FILTER (WHERE h.status IS DISTINCT FROM 'Verified Closed'),
    COUNT(*) FILTER (WHERE h.status = 'Awaiting HSE Review'),
    COUNT(*) FILTER (
      WHERE h.status IS DISTINCT FROM 'Verified Closed'
        AND h.priority IN ('High', 'Critical')
    ),
    COUNT(*) FILTER (WHERE h.status = 'Verified Closed')
  INTO
    v_open_count,
    v_awaiting_hse_count,
    v_critical_open_count,
    v_closed_count
  FROM public.hazards h
  WHERE h.company_id = p_company_id
    AND h.site_id::text = p_site_id;

  SELECT
    COUNT(*) FILTER (
      WHERE COALESCE(ca.verified_by_hse, false) = false
        AND COALESCE(ca.status, '') <> 'Verified Closed'
        AND ca.due_date IS NOT NULL
        AND ca.due_date < CURRENT_DATE
    )
  INTO v_overdue_count
  FROM public.corrective_actions ca
  WHERE ca.company_id = p_company_id
    AND ca.site_id::text = p_site_id;

  INSERT INTO public.site_kpi_summaries (
    company_id,
    site_id,
    open_count,
    awaiting_hse_count,
    overdue_count,
    closed_count,
    critical_open_count,
    refreshed_at
  )
  VALUES (
    p_company_id,
    p_site_id,
    v_open_count,
    v_awaiting_hse_count,
    v_overdue_count,
    v_closed_count,
    v_critical_open_count,
    now()
  )
  ON CONFLICT (company_id, site_id) DO UPDATE SET
    open_count = EXCLUDED.open_count,
    awaiting_hse_count = EXCLUDED.awaiting_hse_count,
    overdue_count = EXCLUDED.overdue_count,
    closed_count = EXCLUDED.closed_count,
    critical_open_count = EXCLUDED.critical_open_count,
    refreshed_at = now();
END;
$$;

-- 4. Enqueue trigger helper (coalesces concurrent writes per company_id + site_id)
CREATE OR REPLACE FUNCTION public.enqueue_kpi_refresh()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_company_id uuid;
  v_site_id text;
BEGIN
  v_company_id := COALESCE(NEW.company_id, OLD.company_id);
  v_site_id := COALESCE(NEW.site_id::text, OLD.site_id::text);

  IF v_company_id IS NOT NULL AND COALESCE(v_site_id, '') <> '' THEN
    INSERT INTO public.kpi_refresh_queue (company_id, site_id, queued_at, attempts, last_error)
    VALUES (v_company_id, v_site_id, now(), 0, NULL)
    ON CONFLICT (company_id, site_id) DO UPDATE SET
      queued_at = LEAST(kpi_refresh_queue.queued_at, EXCLUDED.queued_at),
      last_error = NULL;
  END IF;

  IF TG_OP = 'UPDATE'
     AND OLD.company_id IS NOT NULL
     AND OLD.site_id::text IS DISTINCT FROM NEW.site_id::text THEN
    INSERT INTO public.kpi_refresh_queue (company_id, site_id, queued_at, attempts, last_error)
    VALUES (OLD.company_id, OLD.site_id::text, now(), 0, NULL)
    ON CONFLICT (company_id, site_id) DO UPDATE SET
      queued_at = LEAST(kpi_refresh_queue.queued_at, EXCLUDED.queued_at),
      last_error = NULL;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_hazards_enqueue_kpi_refresh ON public.hazards;
CREATE TRIGGER trg_hazards_enqueue_kpi_refresh
  AFTER INSERT OR UPDATE OR DELETE ON public.hazards
  FOR EACH ROW
  EXECUTE FUNCTION public.enqueue_kpi_refresh();

DROP TRIGGER IF EXISTS trg_corrective_actions_enqueue_kpi_refresh ON public.corrective_actions;
CREATE TRIGGER trg_corrective_actions_enqueue_kpi_refresh
  AFTER INSERT OR UPDATE OR DELETE ON public.corrective_actions
  FOR EACH ROW
  EXECUTE FUNCTION public.enqueue_kpi_refresh();

-- 5. Batch drain helper for pg_cron, Supabase Edge Function, or Vercel Cron worker
CREATE OR REPLACE FUNCTION public.drain_kpi_refresh_queue(p_batch_size integer DEFAULT 50)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_item record;
  v_processed integer := 0;
BEGIN
  FOR v_item IN
    SELECT q.company_id, q.site_id
    FROM public.kpi_refresh_queue q
    ORDER BY q.queued_at ASC
    LIMIT GREATEST(1, LEAST(p_batch_size, 500))
    FOR UPDATE SKIP LOCKED
  LOOP
    BEGIN
      PERFORM public.refresh_site_kpi_summary(v_item.company_id, v_item.site_id);
      DELETE FROM public.kpi_refresh_queue
      WHERE company_id = v_item.company_id
        AND site_id = v_item.site_id;
      v_processed := v_processed + 1;
    EXCEPTION WHEN OTHERS THEN
      UPDATE public.kpi_refresh_queue
      SET attempts = attempts + 1,
          last_error = LEFT(SQLERRM, 500)
      WHERE company_id = v_item.company_id
        AND site_id = v_item.site_id;
    END;
  END LOOP;

  RETURN v_processed;
END;
$$;

-- 6. Tight EXECUTE permissions (prevent authenticated users from triggering arbitrary rebuilds)
REVOKE ALL ON FUNCTION public.refresh_site_kpi_summary(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_site_kpi_summary(uuid, text) TO service_role;

REVOKE ALL ON FUNCTION public.enqueue_kpi_refresh() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_kpi_refresh() TO service_role;

REVOKE ALL ON FUNCTION public.drain_kpi_refresh_queue(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.drain_kpi_refresh_queue(integer) TO service_role;
