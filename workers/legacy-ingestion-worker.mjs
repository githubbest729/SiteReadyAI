/**
 * Separate Legacy PDF / Excel Batch Ingestion Worker Pipeline.
 * Dual-mode:
 *  1. Pure exported pipeline functions for tests/serverless routes.
 *  2. True Node.js worker_threads execution via runLegacyIngestionInWorker().
 *
 * Strict validation gate:
 *  - Size & row limits (2 MB / 250 rows)
 *  - Spreadsheet formula injection neutralization
 *  - PII redaction before staging
 *  - Schema validation + deduplication
 *  - Output staged as pending_hse_import_approval (autoClosure: false, needs_human_approval: true)
 */
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { fileURLToPath } from "node:url";
import { mapNoisySpeechToActions } from "../lib/glossary-mapper.mjs";

export const MAX_BATCH_BYTES = 2 * 1024 * 1024;
export const MAX_BATCH_ROWS = 250;
const VALID_PRIORITIES = new Map([
  ["critical", "Critical"],
  ["high", "High"],
  ["medium", "Medium"],
  ["low", "Low"],
]);

function redactPii(text) {
  return String(text || "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .replace(/\b784[- ]?\d{4}[- ]?\d{7}[- ]?\d\b/g, "[REDACTED_EID]")
    .replace(/\b(passport|emirates\s*id|eid|badge|visa)\s*[:#-]?\s*[A-Z0-9-]{5,18}\b/gi, "$1: [REDACTED_ID]")
    .replace(/(?:\+?\d[\d\s\-().]{7,}\d)/g, "[REDACTED_PHONE]");
}

function neutralizeFormula(val) {
  const s = String(val ?? "").trim();
  if (/^[=+\-@\t\r]/.test(s)) return `'${s}`;
  return s;
}

function splitCsvLine(line) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"' && inQuotes && line[i + 1] === '"') {
      cur += '"';
      i++;
    } else if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

export function parseLegacyCsv(csvText) {
  const lines = String(csvText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return [];
  const header = splitCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, "_"));
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const vals = splitCsvLine(lines[i]);
    const raw = {};
    header.forEach((h, idx) => { raw[h] = vals[idx] || ""; });
    rows.push({
      rowNumber: i + 1,
      hazardDescription: raw.hazard || raw.hazard_description || raw.hazarddescription || raw.description || "",
      siteLocation: raw.location || raw.site_location || raw.sitelocation || raw.site || "",
      priority: raw.priority || raw.severity || "Medium",
      dueDate: raw.due_date || raw.duedate || "",
      assignedTo: raw.assigned_to || raw.assignedto || raw.owner || raw.assignee || "",
    });
  }
  return rows;
}

export function parseLegacyExcelXml(xmlText) {
  const rowMatches = String(xmlText || "").match(/<Row\b[^>]*>[\s\S]*?<\/Row>/gi) || [];
  if (rowMatches.length < 2) return [];
  const extractCells = (rowXml) => {
    const cells = rowXml.match(/<Data\b[^>]*>([\s\S]*?)<\/Data>/gi) || [];
    return cells.map((c) => c.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim());
  };
  const header = extractCells(rowMatches[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, "_"));
  const rows = [];
  for (let i = 1; i < rowMatches.length; i++) {
    const vals = extractCells(rowMatches[i]);
    const raw = {};
    header.forEach((h, idx) => { raw[h] = vals[idx] || ""; });
    rows.push({
      rowNumber: i + 1,
      hazardDescription: raw.hazard || raw.hazard_description || raw.hazarddescription || raw.description || "",
      siteLocation: raw.location || raw.site_location || raw.sitelocation || raw.site || "",
      priority: raw.priority || raw.severity || "Medium",
      dueDate: raw.due_date || raw.duedate || "",
      assignedTo: raw.assigned_to || raw.assignedto || raw.owner || raw.assignee || "",
    });
  }
  return rows;
}

export function parseLegacyPdfText(pdfText) {
  const lines = String(pdfText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^(page\s+\d+|site\s+inspection\s+report|generated\s+on)/i.test(line)) continue;
    const parts = line.split(/\s*\|\s*|\t+/).map((p) => p.trim());
    rows.push({
      rowNumber: i + 1,
      hazardDescription: parts[0] || "",
      siteLocation: parts[1] || "Unspecified Legacy Site",
      priority: parts[2] || "Medium",
      dueDate: parts[3] || "",
      assignedTo: parts[4] || "",
    });
  }
  return rows;
}

export function validateLegacyBatch(rows, { siteId = "default" } = {}) {
  const stagedRecords = [];
  const rejectedRows = [];
  const seenKeys = new Set();

  if (!Array.isArray(rows)) {
    return { stagedRecords, rejectedRows: [{ rowNumber: 0, errors: ["invalid_batch_structure"] }] };
  }

  for (const r of rows) {
    const rowNumber = Number(r && r.rowNumber) || 0;
    const errors = [];
    const rawDesc = neutralizeFormula(redactPii(r && r.hazardDescription));
    const rawLoc = neutralizeFormula(redactPii(r && r.siteLocation));
    const prioKey = String((r && r.priority) || "").trim().toLowerCase();
    const canonicalPriority = VALID_PRIORITIES.get(prioKey) || (prioKey === "" ? "Medium" : null);
    const dueDate = String((r && r.dueDate) || "").trim();

    if (rawDesc.length < 8) errors.push("hazard_description_too_short");
    if (!rawLoc) errors.push("missing_site_location");
    if (!canonicalPriority) errors.push("invalid_priority");
    if (dueDate && Number.isNaN(Date.parse(dueDate))) errors.push("invalid_due_date");

    const dedupeKey = `${rawDesc.toLowerCase()}::${rawLoc.toLowerCase()}`;
    if (!errors.length && seenKeys.has(dedupeKey)) {
      errors.push("duplicate_row_in_batch");
    }

    if (errors.length) {
      rejectedRows.push({ rowNumber, errors, rawPreview: rawDesc.slice(0, 80) });
      continue;
    }
    seenKeys.add(dedupeKey);

    const glossaryHints = mapNoisySpeechToActions(rawDesc, { siteId });
    stagedRecords.push({
      rowNumber,
      hazardDescription: rawDesc,
      siteLocation: rawLoc,
      priority: canonicalPriority,
      dueDate: dueDate || null,
      assignedTo: neutralizeFormula(redactPii((r && r.assignedTo) || "HSE Officer")),
      category: glossaryHints.suggestedCategory,
      glossaryHints,
      source: "legacy_batch_worker",
      stageStatus: "pending_hse_import_approval",
      autoClosure: false,
      needs_human_approval: true,
    });
  }

  return { stagedRecords, rejectedRows };
}

export function ingestLegacyBatch(payload = {}) {
  const format = String(payload.format || "csv").trim().toLowerCase();
  const content = String(payload.content || "");
  const siteId = String(payload.siteId || "default");

  const byteLength = Buffer.byteLength(content, "utf8");
  if (byteLength > MAX_BATCH_BYTES) {
    return { ok: false, code: "BATCH_TOO_LARGE", message: `Batch exceeds ${MAX_BATCH_BYTES} bytes.` };
  }
  if (!content.trim()) {
    return { ok: false, code: "EMPTY_BATCH", message: "Batch content is empty." };
  }

  let parsedRows;
  if (format === "csv") parsedRows = parseLegacyCsv(content);
  else if (format === "excel_xml" || format === "xml") parsedRows = parseLegacyExcelXml(content);
  else if (format === "pdf_text" || format === "pdf" || format === "text") parsedRows = parseLegacyPdfText(content);
  else return { ok: false, code: "UNSUPPORTED_FORMAT", message: "Use csv, excel_xml, or pdf_text format." };

  if (parsedRows.length > MAX_BATCH_ROWS) {
    return { ok: false, code: "TOO_MANY_ROWS", message: `Batch exceeds ${MAX_BATCH_ROWS} rows.` };
  }

  const { stagedRecords, rejectedRows } = validateLegacyBatch(parsedRows, { siteId });
  return {
    ok: true,
    format,
    pipeline: "legacy_batch_worker",
    totalRows: parsedRows.length,
    stagedCount: stagedRecords.length,
    rejectedCount: rejectedRows.length,
    stagedRecords,
    rejectedRows,
    validationGatePassed: stagedRecords.length > 0 && rejectedRows.length === 0,
    autoClosure: false,
    needs_human_approval: true,
  };
}

/**
 * Runs legacy PDF/Excel batch ingestion in an isolated Node.js worker thread.
 */
export function runLegacyIngestionInWorker(payload) {
  const workerPath = fileURLToPath(import.meta.url);
  return new Promise((resolve, reject) => {
    const worker = new Worker(workerPath, { workerData: payload });
    let settled = false;
    worker.once("message", (msg) => {
      settled = true;
      resolve(msg);
      worker.terminate().catch(() => {});
    });
    worker.once("error", (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
    worker.once("exit", (code) => {
      if (!settled) {
        settled = true;
        reject(new Error(`Legacy ingestion worker exited with code ${code}`));
      }
    });
  });
}

// Worker-thread entrypoint
if (!isMainThread && parentPort) {
  import("node:worker_threads").then(({ workerData }) => {
    try {
      const result = ingestLegacyBatch(workerData || {});
      parentPort.postMessage(result);
    } catch (err) {
      parentPort.postMessage({ ok: false, code: "WORKER_ERROR", message: String(err && err.message || err) });
    }
  });
}
