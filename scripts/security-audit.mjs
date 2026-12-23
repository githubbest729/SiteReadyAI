#!/usr/bin/env node
/**
 * Repo-scoped Security, PII, CSP & Budget Audit (zero external dependencies).
 *
 * Verifies:
 *   1. No hardcoded API keys or cloud credentials in repository source files.
 *   2. No raw Emirates IDs in production runtime code.
 *   3. PII scrubbing helpers exist across server handlers and audit logger.
 *   4. vercel.json defines required CSP and security headers.
 *   5. 5-file core shell stays <= 750 KB and Vercel api/ count stays <= 12.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const SKIP_DIRS = new Set([".git", "node_modules", ".temp", ".next", "dist", "coverage"]);
const SCAN_EXTS = new Set([".js", ".mjs", ".cjs", ".html", ".css", ".json", ".sql", ".yml", ".yaml"]);

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (SCAN_EXTS.has(path.extname(entry.name))) out.push(full);
  }
  return out;
}

const files = walk(ROOT);
const secretPatterns = [
  ["Anthropic key", /\bsk-ant-[A-Za-z0-9_-]{16,}\b/],
  ["OpenAI project key", /\bsk-proj-[A-Za-z0-9_-]{16,}\b/],
  ["Google AI key", /\bAIzaSy[A-Za-z0-9_-]{25,}\b/],
  ["AWS access key", /\bAKIA[0-9A-Z]{16}\b/],
  ["Hardcoded service_role JWT", /service_role["']?\s*[:=]\s*["']eyJ[A-Za-z0-9_-]{20,}/i],
];

for (const file of files) {
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");
  // Exclude this audit script's regex declarations.
  if (rel === "scripts/security-audit.mjs") continue;
  const text = fs.readFileSync(file, "utf8");
  for (const [label, re] of secretPatterns) {
    assert.doesNotMatch(text, re, `Potential hardcoded ${label} found in ${rel}`);
  }
}

// Check production runtime files for raw Emirates IDs (784-xxxx-xxxxxxx-x).
const prodPaths = [
  "app.js",
  "platform-module.js",
  "region-presets.js",
  "sw.js",
  "role-routing.js",
  ...walk(path.join(ROOT, "api")).map((f) => path.relative(ROOT, f).replace(/\\/g, "/")),
  ...walk(path.join(ROOT, "lib")).map((f) => path.relative(ROOT, f).replace(/\\/g, "/")),
  ...walk(path.join(ROOT, "workers")).map((f) => path.relative(ROOT, f).replace(/\\/g, "/")),
];

for (const rel of prodPaths) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) continue;
  const text = fs.readFileSync(full, "utf8");
  assert.doesNotMatch(text, /\b784-\d{4}-\d{7}-\d\b/, `Hardcoded Emirates ID found in production file ${rel}`);
}

// Confirm PII scrubbers exist across API handlers and orchestrator audit logger.
const scrubChecks = [
  ["api/analyze.mjs", /redactPiiForAi|scrubPii/],
  ["api/agent.mjs", /scrubPii/],
  ["api/transcribe.mjs", /scrubPii/],
  ["api/log-error.mjs", /scrubPii/],
  ["lib/orchestrator/audit-logger.mjs", /redact|scrub/i],
];
for (const [rel, re] of scrubChecks) {
  const text = fs.readFileSync(path.join(ROOT, rel), "utf8");
  assert.match(text, re, `Missing PII scrubbing helper in ${rel}`);
}

// Verify vercel.json CSP and security headers.
const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
const globalHeaders = (vercel.headers || []).find((h) => h.source === "/(.*)");
assert.ok(globalHeaders, "Missing global /(.*) headers rule in vercel.json");
const headerMap = new Map((globalHeaders.headers || []).map((h) => [h.key.toLowerCase(), String(h.value || "")]));

const csp = headerMap.get("content-security-policy") || "";
for (const directive of ["default-src 'self'", "object-src 'none'", "base-uri 'self'", "frame-ancestors 'self'"]) {
  assert.ok(csp.includes(directive), `CSP missing directive: ${directive}`);
}
assert.equal(headerMap.get("x-content-type-options"), "nosniff", "Missing X-Content-Type-Options: nosniff");
assert.ok(headerMap.get("referrer-policy"), "Missing Referrer-Policy header");
assert.ok(headerMap.get("cross-origin-opener-policy"), "Missing Cross-Origin-Opener-Policy header");
assert.ok((headerMap.get("strict-transport-security") || "").includes("max-age="), "Missing Strict-Transport-Security header");

// Verify all api/*.mjs handlers set X-Content-Type-Options and Cache-Control.
const apiDir = path.join(ROOT, "api");
for (const entry of fs.readdirSync(apiDir).filter((f) => f.endsWith(".mjs"))) {
  const src = fs.readFileSync(path.join(apiDir, entry), "utf8");
  assert.match(src, /X-Content-Type-Options/i, `Missing X-Content-Type-Options in api/${entry}`);
  assert.match(src, /Cache-Control/i, `Missing Cache-Control in api/${entry}`);
}

// Verify 5-file core shell budget (<= 750 KB) and Vercel api/ function limit (<= 12).
const shellFiles = ["index.html", "styles.css", "app.js", "sw.js", "region-presets.js"];
const shellBytes = shellFiles.reduce((sum, f) => sum + fs.statSync(path.join(ROOT, f)).size, 0);
const shellKb = shellBytes / 1024;
assert.ok(shellBytes <= 750 * 1024, `5-file core shell exceeds 750 KB: ${shellKb.toFixed(2)} KB`);

const apiCount = fs.readdirSync(path.join(ROOT, "api")).filter((f) => f.endsWith(".mjs")).length;
assert.ok(apiCount <= 12, `Vercel api/ count exceeds 12: ${apiCount}`);

console.log(
  `OK: security audit passed (${files.length} files scanned, zero hardcoded secrets/EIDs, CSP & headers valid, 5-file shell ${shellKb.toFixed(2)} KB / 750 KB, api/ ${apiCount}/12).`
);
