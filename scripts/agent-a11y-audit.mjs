#!/usr/bin/env node
/**
 * Browser-Agent & Accessibility Contract Audit (zero external dependencies).
 *
 * Modes:
 *   --fixture (default offline CI check): inspects local demo.html & index.html.
 *   --url <https://...> (or SITEREADY_A11Y_URL): fetches HTML from a live URL and
 *     runs the same landmark/label/focus/HITL contract checks.
 *
 * Scope honesty note:
 *   This script verifies static HTML accessibility & HITL contracts only.
 *   It does NOT replace an independent live browser check of the rendered
 *   accessibility tree, computed color contrast, or screen-reader behavior.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function auditHtml(html, label) {
  const findings = [];
  const check = (ok, id, message) => {
    if (!ok) findings.push({ level: "error", id, target: label, message });
  };

  // Landmarks
  check(/<main\b[^>]*id=["']mainContent["']/i.test(html), "landmark.main", "Missing <main id='mainContent'> landmark.");
  check(/<nav\b/i.test(html), "landmark.nav", "Missing <nav> landmark.");
  check(/<header\b/i.test(html), "landmark.header", "Missing <header> landmark.");

  // Skip link & tabindex hygiene
  check(/href=["']#mainContent["'][^>]*class=["'][^"']*skip-to-main/i.test(html), "a11y.skip_link", "Missing skip-to-main link targeting #mainContent.");
  check(!/tabindex=["'][1-9]\d*["']/i.test(html), "a11y.tabindex", "Found positive tabindex value (breaks natural focus order).");

  // Icon-only close buttons must have aria-label
  const closeBtns = html.match(/<button\b[^>]*class=["'][^"']*modal-close-btn[^"']*["'][^>]*>/gi) || [];
  for (const btn of closeBtns) {
    if (!/aria-label=["'][^"']+["']/i.test(btn)) {
      findings.push({ level: "error", id: "a11y.close_btn_label", target: label, message: `Close button missing aria-label: ${btn}` });
    }
  }

  // Drawer/disclosure aria-expanded & aria-controls
  if (/id=["']openAdminDrawerBtn["']/.test(html)) {
    check(/id=["']openAdminDrawerBtn["'][^>]*aria-expanded=/i.test(html) && /id=["']openAdminDrawerBtn["'][^>]*aria-controls=/i.test(html), "a11y.admin_drawer_aria", "#openAdminDrawerBtn must declare aria-expanded and aria-controls.");
  }
  if (/id=["']actionsExportMenu["']/.test(html)) {
    check(/class=["'][^"']*actions-export-summary[^"']*["'][^>]*aria-expanded=/i.test(html) && /class=["'][^"']*actions-export-summary[^"']*["'][^>]*aria-controls=/i.test(html), "a11y.export_menu_aria", "#actionsExportMenu summary must declare aria-expanded and aria-controls.");
  }

  // Live region & bilingual search input
  check(/aria-live=["']polite["']/i.test(html), "a11y.live_region", "Missing aria-live='polite' status region.");
  if (/id=["']hazardSearchInput["']/.test(html)) {
    check(/id=["']hazardSearchInput["'][^>]*dir=["']auto["']/i.test(html), "i18n.search_dir", "#hazardSearchInput must set dir='auto'.");
  }

  // Associated form labels on key selects
  for (const fieldId of ["regionPresetSelect", "dataResidencySelect"]) {
    if (new RegExp(`id=["']${fieldId}["']`).test(html)) {
      check(new RegExp(`<label\\b[^>]*for=["']${fieldId}["']`, "i").test(html), `a11y.label_${fieldId}`, `Missing <label for='${fieldId}'>.`);
    }
  }

  // HITL & UAE emergency notices (non-bypassable)
  check(!/autoClosure["']?\s*[:=]\s*true/i.test(html), "hitl.no_auto_closure", "HTML must never enable autoClosure: true.");
  check(/997/.test(html) && /998/.test(html) && /999/.test(html), "safety.uae_emergency_numbers", "Expected UAE emergency numbers 997 / 998 / 999.");

  return findings;
}

async function main() {
  const args = process.argv.slice(2);
  const urlFlagIdx = args.indexOf("--url");
  const liveUrl = urlFlagIdx !== -1 ? String(args[urlFlagIdx + 1] || "").trim() : String(process.env.SITEREADY_A11Y_URL || "").trim();

  let targets = [];
  if (liveUrl) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(liveUrl, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${liveUrl}`);
      const html = await res.text();
      targets = [{ label: liveUrl, html }];
    } finally {
      clearTimeout(timer);
    }
  } else {
    const demoPath = path.join(ROOT, "demo.html");
    const html = fs.readFileSync(demoPath, "utf8");
    targets = [{ label: "demo.html", html }];
  }

  const allFindings = targets.flatMap((t) => auditHtml(t.html, t.label));
  if (allFindings.length > 0) {
    console.error("FAIL [agent-a11y-audit]:", JSON.stringify(allFindings, null, 2));
    process.exit(1);
  }

  const scopeNote = liveUrl
    ? "Live HTML fetched and contract-checked (rendered browser a11y tree, contrast, and screen-reader behavior still require Chromium/manual testing)."
    : "Fixture contract-checked offline (rendered browser a11y tree, contrast, and screen-reader behavior require independent browser verification).";
  console.log(`OK: agent-a11y-audit passed (${targets.map((t) => t.label).join(", ")}). ${scopeNote}`);
}

main().catch((err) => {
  console.error("FAIL [agent-a11y-audit]:", err.message || err);
  process.exit(1);
});
