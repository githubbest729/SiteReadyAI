/**
 * SiteReady AI / MizanHSE — Isolated Legacy PDF/Excel Batch Worker Queue
 *
 * Wraps workers/legacy-ingestion-worker.mjs (Node.js worker_threads) with:
 *  - Strict sequential execution (concurrency = 1)
 *  - Bounded waiting queue (max 20 jobs)
 *  - Pre-enqueue limits (2 MB max; worker enforces 250 rows max)
 *  - Formula neutralization, PII redaction, and duplicate skipping via worker
 *  - Review staging only (pending_hse_import_approval; autoClosure: false,
 *    needs_human_approval: true, autoTriggersDisabled: true)
 */
import {
  runLegacyIngestionInWorker,
  MAX_BATCH_BYTES,
  MAX_BATCH_ROWS,
} from "./legacy-ingestion-worker.mjs";

export const MAX_CONCURRENCY = 1;
export const MAX_QUEUED_JOBS = 20;
export { MAX_BATCH_BYTES, MAX_BATCH_ROWS };

function cloneJobSummary(job) {
  if (!job) return null;
  return {
    jobId: job.jobId,
    format: job.format,
    siteId: job.siteId,
    submittedBy: job.submittedBy,
    status: job.status,
    createdAt: job.createdAt,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    result: job.result
      ? {
          ...job.result,
          stagedRecords: Array.isArray(job.result.stagedRecords)
            ? job.result.stagedRecords.map((r) => ({
                ...r,
                stageStatus: "pending_hse_import_approval",
                autoClosure: false,
                needs_human_approval: true,
              }))
            : [],
          rejectedRows: Array.isArray(job.result.rejectedRows)
            ? job.result.rejectedRows.map((r) => ({ ...r }))
            : [],
          autoClosure: false,
          needs_human_approval: true,
          autoTriggersDisabled: true,
        }
      : null,
    error: job.error,
    autoClosure: false,
    needs_human_approval: true,
    autoTriggersDisabled: true,
  };
}

export function createLegacyBatchQueue({
  maxQueuedJobs = MAX_QUEUED_JOBS,
  runner = runLegacyIngestionInWorker,
  maxHistory = 50,
} = {}) {
  const resolvedMaxQueued = Math.max(1, Math.min(MAX_QUEUED_JOBS, Math.floor(Number(maxQueuedJobs) || MAX_QUEUED_JOBS)));
  const resolvedMaxHistory = Math.max(1, Math.floor(Number(maxHistory) || 50));
  const pendingQueue = [];
  const jobs = new Map();

  let activeCount = 0;
  let maxActiveObserved = 0;
  let totalProcessed = 0;
  let draining = false;

  function pruneHistory() {
    while (jobs.size > resolvedMaxHistory) {
      let oldestCompleted = null;
      for (const [id, rec] of jobs.entries()) {
        if (rec.status === "completed" || rec.status === "failed") {
          oldestCompleted = id;
          break;
        }
      }
      if (!oldestCompleted) break;
      jobs.delete(oldestCompleted);
    }
  }

  async function drain() {
    if (draining) return;
    draining = true;
    try {
      while (pendingQueue.length > 0 && activeCount < MAX_CONCURRENCY) {
        const task = pendingQueue.shift();
        const job = task.job;
        activeCount += 1;
        if (activeCount > maxActiveObserved) maxActiveObserved = activeCount;
        job.status = "running";
        job.startedAt = new Date().toISOString();

        try {
          const rawResult = await runner(task.payload);
          const safeResult = rawResult && typeof rawResult === "object"
            ? {
                ...rawResult,
                stagedRecords: Array.isArray(rawResult.stagedRecords)
                  ? rawResult.stagedRecords.map((r) => ({
                      ...r,
                      stageStatus: "pending_hse_import_approval",
                      autoClosure: false,
                      needs_human_approval: true,
                    }))
                  : [],
                autoClosure: false,
                needs_human_approval: true,
                autoTriggersDisabled: true,
              }
            : { ok: false, code: "INVALID_WORKER_OUTPUT", autoClosure: false, needs_human_approval: true, autoTriggersDisabled: true };

          job.result = safeResult;
          job.status = safeResult.ok ? "completed" : "failed";
          if (!safeResult.ok) job.error = safeResult.message || safeResult.code || "batch_failed";
        } catch (err) {
          job.status = "failed";
          job.error = String((err && err.message) || err || "worker_error");
        } finally {
          job.finishedAt = new Date().toISOString();
          activeCount -= 1;
          totalProcessed += 1;
          pruneHistory();
          task.resolve(cloneJobSummary(job));
        }
      }
    } finally {
      draining = false;
    }
  }

  function enqueue(input = {}) {
    const format = String(input.format || "csv").trim().toLowerCase();
    const content = String(input.content || "");
    const siteId = String(input.siteId || "default").trim() || "default";
    const submittedBy = String(input.submittedBy || "hse-officer").trim() || "hse-officer";

    if (!content.trim()) {
      return { ok: false, code: "EMPTY_BATCH", message: "Batch content is empty." };
    }
    if (Buffer.byteLength(content, "utf8") > MAX_BATCH_BYTES) {
      return { ok: false, code: "BATCH_TOO_LARGE", message: `Batch exceeds ${MAX_BATCH_BYTES} bytes.` };
    }
    if (pendingQueue.length >= resolvedMaxQueued) {
      return { ok: false, code: "QUEUE_FULL", message: `Queue is full (max ${resolvedMaxQueued} waiting jobs).` };
    }

    const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const job = {
      jobId,
      format,
      siteId,
      submittedBy,
      status: "queued",
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
      result: null,
      error: null,
      autoClosure: false,
      needs_human_approval: true,
      autoTriggersDisabled: true,
    };
    jobs.set(jobId, job);

    let resolveFn;
    const promise = new Promise((resolve) => {
      resolveFn = resolve;
    });

    pendingQueue.push({
      job,
      payload: { format, content, siteId },
      resolve: resolveFn,
    });
    const queueDepth = pendingQueue.length;

    // Schedule asynchronous sequential drain
    queueMicrotask(() => {
      drain();
    });

    return {
      ok: true,
      jobId,
      status: "queued",
      queueDepth,
      autoClosure: false,
      needs_human_approval: true,
      autoTriggersDisabled: true,
      promise,
    };
  }

  function getJob(jobId) {
    const job = jobs.get(String(jobId || ""));
    return cloneJobSummary(job);
  }

  function listJobs() {
    return Array.from(jobs.values()).map((job) => ({
      jobId: job.jobId,
      format: job.format,
      siteId: job.siteId,
      submittedBy: job.submittedBy,
      status: job.status,
      createdAt: job.createdAt,
      finishedAt: job.finishedAt,
      stagedCount: job.result ? Number(job.result.stagedCount || 0) : 0,
      rejectedCount: job.result ? Number(job.result.rejectedCount || 0) : 0,
      autoClosure: false,
      needs_human_approval: true,
      autoTriggersDisabled: true,
    }));
  }

  function getStats() {
    return {
      activeCount,
      maxActiveObserved,
      queuedCount: pendingQueue.length,
      totalProcessed,
      maxQueuedJobs: resolvedMaxQueued,
      concurrency: MAX_CONCURRENCY,
      autoClosure: false,
      needs_human_approval: true,
      autoTriggersDisabled: true,
    };
  }

  return { enqueue, getJob, listJobs, getStats };
}
