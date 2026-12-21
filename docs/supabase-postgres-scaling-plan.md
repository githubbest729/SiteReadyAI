# SiteReady AI (MizanHSE) — Supabase / Postgres Scaling Plan

> Status: **Design Specification Only** (do not apply blindly to production). All migrations should be staged and verified with `EXPLAIN (ANALYZE, BUFFERS)` and cross-tenant RLS tests first.

## 1. Partitioning Key & Zero-Downtime Rollout

- **Target tables:** `public.hazards`, `public.corrective_actions`, `public.audit_events` (high-growth append/update tables).
- **Partition strategy:** Monthly `RANGE (created_at)` partitioning once a table exceeds ~10M rows or ~20 GB.
  - Primary key constraint must include the partition key: `PRIMARY KEY (company_id, created_at, id)`.
  - Automating creation/archival with `pg_partman` (pre-create 3 future partitions, detach partitions older than 24–36 months into cold archive storage per client retention policy).
- **Zero-downtime migration path:**
  1. Create shadow partitioned table (`public.hazards_p`) with matching columns, defaults, RLS policies, and triggers.
  2. Attach a lightweight dual-write trigger from `public.hazards` → `public.hazards_p`.
  3. Backfill historical rows in bounded batches (e.g., 10k rows per transaction by `created_at`) to avoid lock contention or WAL spikes.
  4. Verify row counts and SHA-256 checksums per `(company_id, date_trunc('month', created_at))`.
  5. Swap tables inside a single brief `ACCESS EXCLUSIVE` transaction (`ALTER TABLE ... RENAME`), keeping the old table read-only for rollback during one release cycle.

## 2. Composite & Partial Indexes

Create concurrently (`CREATE INDEX CONCURRENTLY`) outside a transaction block:

```sql
-- Core board/filter queries (tenant + status + priority + newest first)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_hazards_tenant_status_priority_created
  ON public.hazards (company_id, status, priority, created_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_actions_tenant_status_priority_created
  ON public.corrective_actions (company_id, status, priority, created_at DESC);

-- Partial hot-set index for active/open/overdue queues (excludes closed history)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_actions_tenant_active_due
  ON public.corrective_actions (company_id, due_date ASC, priority)
  WHERE status <> 'Verified Closed';

-- Site-scoped listing & pagination
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_hazards_tenant_site_created
  ON public.hazards (company_id, site_id, created_at DESC);

-- Append-only audit log scans
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_audit_tenant_created
  ON public.audit_events (company_id, created_at DESC);
```

Replace offset pagination (`OFFSET N`) with keyset/cursor pagination (`WHERE (created_at, id) < ($1, $2) ORDER BY created_at DESC, id DESC LIMIT 25`).

## 3. Pre-Computed Metrics Table (`public.site_kpi_rollups`)

Avoid full-table `COUNT(*)` scans for Overview KPIs, Control Tower, and Safety Analytics:

```sql
CREATE TABLE IF NOT EXISTS public.site_kpi_rollups (
  company_id        uuid        NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  site_id           text        NOT NULL,
  open_hazards      integer     NOT NULL DEFAULT 0,
  high_critical     integer     NOT NULL DEFAULT 0,
  open_actions      integer     NOT NULL DEFAULT 0,
  in_progress       integer     NOT NULL DEFAULT 0,
  awaiting_hse      integer     NOT NULL DEFAULT 0,
  overdue_actions   integer     NOT NULL DEFAULT 0,
  verified_closed   integer     NOT NULL DEFAULT 0,
  updated_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, site_id)
);

ALTER TABLE public.site_kpi_rollups ENABLE ROW LEVEL SECURITY;

CREATE POLICY site_kpi_rollups_tenant_read ON public.site_kpi_rollups
  FOR SELECT TO authenticated
  USING (company_id = (SELECT public.jwt_company_id()::uuid));
```

- Maintain incrementally via `AFTER INSERT OR UPDATE OR DELETE` row/statement triggers (for counts) plus a nightly `pg_cron` reconciliation job that recomputes `overdue_actions` (which depends on `CURRENT_DATE`) and heals any drift.

## 4. Connection Pooling (Supavisor / PgBouncer)

- Route all serverless API handlers and background workers through **Supavisor transaction pooling** on port **`6543`** (`DATABASE_URL`).
- Required client settings for transaction mode:
  - Disable prepared statements (`prepare: false`).
  - Cap per-lambda pool size (`max: 1`).
  - Never rely on session-level `SET` statements; always use `SET LOCAL` inside an explicit transaction block so tenant/JWT context never leaks across pooled connections.
- Keep direct port **`5432`** exclusively for schema migrations and `pg_dump` backups.

## 5. Read Replicas

- **Read replica traffic:** Safety Analytics breakdowns, Portfolio Control Tower rollups, Audit Pack PDF/CSV exports, and historical archive queries.
- **Primary-only traffic (strong consistency required):** Hazard submissions, AI triage writebacks, HSE approval/rejection decisions, and `Verified Closed` verification writes.
- Handle brief replication lag (`< 200 ms` typical) by reading freshly mutated records from primary or updating client state optimistically after primary commit.

## 6. Async AI Triage Queue

- Decouple bursty live AI requests from synchronous HTTP timeouts:
  - Use **Supabase Queues (`pgmq`)** or the existing optional `AI_QUEUE_WEBHOOK_URL` hook for bulk/burst imports or retries after upstream `429`/`5xx`.
  - Include an **idempotency key** (`company_id + hazard_id + payload_hash`) so retries never double-bill or overwrite a newer HSE-edited draft.
  - Configure exponential backoff (max 3 attempts) and a dead-letter queue (`ai_triage_dlq`) that routes failed reports directly to **Manual Safety Mode**.
  - **Hard safety invariant:** Queued/background AI jobs may only attach draft triage metadata and set status to pending human review — **never** set `autoClosure = true`, **never** create approved corrective actions, and **never** mark `verified_by_hse = true`.

## 7. Multi-Tenant Isolation Notes

- Wrap all JWT claim helper calls in scalar subqueries so Postgres evaluates them once per statement (`initPlan`) instead of per row:
  - `company_id::text = (SELECT public.jwt_company_id())`
  - `(SELECT public.jwt_company_role())`
- Enforce `company_id NOT NULL` on all tenant business tables once legacy pre-tenant rows are backfilled or isolated.
- Require tenant-prefixed paths in private Storage buckets (`<company_id>/<user_id>/<hazard_id>-<filename>`) with policies checking `(storage.foldername(name))[1]`.
- Keep `public.audit_events` append-only (no `UPDATE`/`DELETE` policies; immutability trigger enforced).
- Maintain an automated cross-tenant RLS test matrix verifying:
  - Tenant A cannot `SELECT`/`INSERT`/`UPDATE`/`DELETE` Tenant B rows or storage objects.
  - `worker` cannot read/modify `corrective_actions` closure fields or delete hazards.
  - `supervisor` cannot set `review_status = 'approved_closed'` or `verified_by_hse = true` or `DELETE` hazards.
  - `hse_officer` closure requires explicit human verification and stays logged in `audit_events`.
