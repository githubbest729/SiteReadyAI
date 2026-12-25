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

  // Unlabeled inputs that previously lacked accessible names
  for (const fieldId of ["newCompanyNameInput", "inviteEmailInput"]) {
    const match = html.match(new RegExp(`<input\\b[^>]*id=["']${fieldId}["'][^>]*>`, "i"));
    if (match) {
      check(/aria-label=["'][^"']+["']/i.test(match[0]), `a11y.aria_label_${fieldId}`, `#${fieldId} must have an aria-label.`);
    }
  }

  // WebMCP declarative form validation
  const toolForms = [...html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)];
  for (const m of toolForms) {
    const attrs = m[1];
    const body = m[2];
    if (!/\btoolname=/i.test(attrs)) continue;
    check(/\btooldescription=["'][^"']+["']/i.test(attrs), "webmcp.tooldescription", `Form missing tooldescription: <form${attrs}>`);
    check(!/\btoolautosubmit\b/i.test(attrs), "webmcp.no_autosubmit", `Form must not set toolautosubmit: <form${attrs}>`);
    const controls = [...body.matchAll(/<(input|select|textarea)\b([^>]*)>/gi)];
    for (const c of controls) {
      const cAttrs = c[2];
      if (/type=["']hidden["']|aria-hidden=["']true["']/i.test(cAttrs)) continue;
      const nameOk = /\bname=["'][^"']+["']/i.test(cAttrs);
      const descOk = /\btoolparamdescription=["'][^"']+["']/i.test(cAttrs);
      check(nameOk && descOk, "webmcp.control_schema", `WebMCP form control missing name or toolparamdescription: <${c[1]}${cAttrs}>`);
    }
  }

  return findings;
}

function auditAgenticArtifacts() {
  const findings = [];
  const check = (ok, id, target, message) => {
    if (!ok) findings.push({ level: "error", id, target, message });
  };

  // .well-known/ard.json (ARD v0.91)
  const ardPath = path.join(ROOT, ".well-known", "ard.json");
  if (!fs.existsSync(ardPath)) {
    findings.push({ level: "error", id: "ard.missing", target: ".well-known/ard.json", message: "Missing .well-known/ard.json manifest." });
  } else {
    try {
      const ard = JSON.parse(fs.readFileSync(ardPath, "utf8"));
      check(Array.isArray(ard.entries) && ard.entries.length > 0, "ard.entries", ".well-known/ard.json", "ard.json must contain a non-empty entries array.");
      if (Array.isArray(ard.entries)) {
        for (const [idx, entry] of ard.entries.entries()) {
          const t = `.well-known/ard.json#entries[${idx}]`;
          check(typeof entry.identifier === "string" && entry.identifier.startsWith("urn:air:sitereadyai.vercel.app:"), "ard.identifier", t, "Entry identifier must start with urn:air:sitereadyai.vercel.app:.");
          check(typeof entry.displayName === "string" && entry.displayName.trim().length > 0, "ard.displayName", t, "Entry must define displayName.");
          check(typeof entry.type === "string" && entry.type.includes("/"), "ard.type", t, "Entry must define IANA media type.");
          const hasUrl = typeof entry.url === "string" && entry.url.trim().length > 0;
          const hasData = Object.prototype.hasOwnProperty.call(entry, "data") && entry.data !== undefined;
          check(hasUrl !== hasData, "ard.location_xor", t, "Entry must define strictly one of url or data.");
          if (hasUrl && entry.url.endsWith("/llms.txt")) {
            check(entry.type.includes('profile="urn:air:agent-skills"'), "ard.llms_profile", t, 'llms.txt entry type must include profile="urn:air:agent-skills".');
          }
          const q = entry.representativeQueries;
          check(Array.isArray(q) && q.length >= 2 && q.length <= 5, "ard.representativeQueries", t, "Entry must define 2-5 representativeQueries.");
        }
      }
    } catch (err) {
      findings.push({ level: "error", id: "ard.json", target: ".well-known/ard.json", message: `Invalid JSON: ${err.message}` });
    }
  }

  // .well-known/agent-card.json
  const cardPath = path.join(ROOT, ".well-known", "agent-card.json");
  if (!fs.existsSync(cardPath)) {
    findings.push({ level: "error", id: "agent_card.missing", target: ".well-known/agent-card.json", message: "Missing .well-known/agent-card.json." });
  } else {
    try {
      const card = JSON.parse(fs.readFileSync(cardPath, "utf8"));
      const sb = card.safetyBoundaries || {};
      check(sb.autoClosure === false, "agent_card.autoClosure", ".well-known/agent-card.json", "safetyBoundaries.autoClosure must be false.");
      check(sb.needs_human_approval === true, "agent_card.hitl", ".well-known/agent-card.json", "safetyBoundaries.needs_human_approval must be true.");
    } catch (err) {
      findings.push({ level: "error", id: "agent_card.json", target: ".well-known/agent-card.json", message: `Invalid JSON: ${err.message}` });
    }
  }

  // robots.txt SEO hygiene (no unknown Agentmap: directive)
  const robotsPath = path.join(ROOT, "robots.txt");
  if (fs.existsSync(robotsPath)) {
    const robots = fs.readFileSync(robotsPath, "utf8");
    check(!/^\s*Agentmap:/im.test(robots), "robots.no_agentmap", "robots.txt", "robots.txt must not contain unknown Agentmap: directive (breaks SEO robots-txt audit).");
  } else {
    findings.push({ level: "error", id: "robots.missing", target: "robots.txt", message: "Missing robots.txt." });
  }

  // vercel.json HTTP Link header ARD discovery
  const vercelPath = path.join(ROOT, "vercel.json");
  if (fs.existsSync(vercelPath)) {
    const vercelSrc = fs.readFileSync(vercelPath, "utf8");
    check(vercelSrc.includes('</.well-known/ard.json>; rel=\\"ard\\"') || vercelSrc.includes('</.well-known/ard.json>; rel="ard"'), "vercel.ard_link_header", "vercel.json", 'vercel.json must send Link header with </.well-known/ard.json>; rel="ard".');
  }

  // <link rel="ard"> in demo.html and index.html
  for (const htmlFile of ["demo.html", "index.html"]) {
    const p = path.join(ROOT, htmlFile);
    if (fs.existsSync(p)) {
      const html = fs.readFileSync(p, "utf8");
      check(/<link\b[^>]*rel=["']ard["'][^>]*href=["']\/\.well-known\/ard\.json["']/i.test(html), "html.ard_link", htmlFile, `${htmlFile} must include <link rel="ard" href="/.well-known/ard.json">.`);
    }
  }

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
  if (!liveUrl) {
    allFindings.push(...auditAgenticArtifacts());
  }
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
