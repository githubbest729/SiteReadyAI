/**
 * SiteReady AI / MizanHSE — JSON/YAML Glossary-to-Action Mapper
 * Zero-dependency YAML subset parser + jargon-dictionary.json merger.
 *
 * Strictly advisory: preserves raw worker text untouched, never auto-approves,
 * and never auto-closes hazards (autoClosure: false, needs_human_approval: true).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

const SEVERITY_RANK = { Low: 1, Medium: 2, High: 3, Critical: 4 };

function stripYamlScalar(raw) {
  const val = String(raw || "").trim();
  if (!val) return "";
  if (val === "true") return true;
  if (val === "false") return false;
  if (val.startsWith("[") && val.endsWith("]")) {
    const inner = val.slice(1, -1).trim();
    if (!inner) return [];
    return inner
      .split(",")
      .map((s) => stripYamlScalar(s))
      .filter((s) => s !== "");
  }
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    return val.slice(1, -1);
  }
  return val;
}

/**
 * Parses the structured glossary-actions.yaml format without external deps.
 */
export function parseSimpleYaml(yamlText) {
  const root = { mappings: [] };
  let inMappings = false;
  let currentItem = null;
  const lines = String(yamlText || "").split(/\r?\n/);

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    if (trimmed === "mappings:") {
      inMappings = true;
      continue;
    }

    if (inMappings && /^-\s+/.test(trimmed)) {
      currentItem = {};
      root.mappings.push(currentItem);
      const rest = trimmed.replace(/^-\s+/, "");
      const idx = rest.indexOf(":");
      if (idx > 0) {
        currentItem[rest.slice(0, idx).trim()] = stripYamlScalar(rest.slice(idx + 1));
      }
      continue;
    }

    const idx = trimmed.indexOf(":");
    if (idx <= 0) continue;
    const key = trimmed.slice(0, idx).trim();
    const val = stripYamlScalar(trimmed.slice(idx + 1));

    if (inMappings && currentItem && /^\s{2,}/.test(rawLine)) {
      currentItem[key] = val;
    } else {
      inMappings = false;
      currentItem = null;
      root[key] = val;
    }
  }
  return root;
}

let cachedGlossary = null;

export function loadGlossaryMappings({ reload = false } = {}) {
  if (cachedGlossary && !reload) return cachedGlossary;
  let yamlData = { version: "1.0.0", defaultSite: "default", mappings: [] };
  try {
    const yamlPath = path.join(ROOT_DIR, "data", "glossary-actions.yaml");
    yamlData = parseSimpleYaml(fs.readFileSync(yamlPath, "utf8"));
  } catch (_err) {
    // Fallback to empty YAML mappings if file missing
  }

  let jsonSites = {};
  try {
    const jsonPath = path.join(ROOT_DIR, "jargon-dictionary.json");
    const parsed = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
    if (parsed && parsed.sites && typeof parsed.sites === "object") {
      jsonSites = parsed.sites;
    }
  } catch (_err) {
    // Fallback gracefully
  }

  cachedGlossary = {
    version: String(yamlData.version || "1.0.0"),
    defaultSite: String(yamlData.defaultSite || "default"),
    mappings: Array.isArray(yamlData.mappings) ? yamlData.mappings : [],
    sites: jsonSites,
    autoClosure: false,
    needs_human_approval: true,
  };
  return cachedGlossary;
}

export function normalizeNoisySpeechText(text) {
  return String(text || "")
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670]/g, "") // strip Arabic diacritics
    .replace(/[إأآا]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}\s/-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsToken(haystack, needle) {
  const n = normalizeNoisySpeechText(needle);
  if (!n || !haystack) return false;
  const re = new RegExp(`(?:^|[^\\p{L}\\p{N}_])${escapeRegExp(n)}(?=$|[^\\p{L}\\p{N}_])`, "iu");
  return re.test(haystack);
}

/**
 * Maps noisy multilingual speech text to advisory corrective actions & escalation hints.
 * Preserves rawText untouched.
 */
export function mapNoisySpeechToActions(rawText, options = {}) {
  const originalText = String(rawText ?? "");
  const siteId = String(options.siteId || "default").trim().toLowerCase() || "default";
  const glossary = options.glossaryOverride || loadGlossaryMappings();
  const normalized = normalizeNoisySpeechText(originalText);

  const matches = [];
  const seenKeys = new Set();
  const mappedActions = [];
  const seenActions = new Set();
  let suggestedCategory = "";
  let suggestedSeverity = "";
  let escalationCandidate = "";

  const entries = Array.isArray(glossary.mappings) ? glossary.mappings : [];
  for (const entry of entries) {
    if (!entry || !entry.term) continue;
    const candidates = [entry.term].concat(Array.isArray(entry.aliases) ? entry.aliases : []);
    const matchedAlias = candidates.find((c) => containsToken(normalized, c));
    if (!matchedAlias) continue;

    const dedupeKey = String(entry.term).toLowerCase();
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    matches.push({
      term: String(entry.term),
      matchedToken: String(matchedAlias),
      lang: String(entry.lang || "en"),
      canonical: String(entry.canonical || entry.term),
      category: String(entry.category || "General Site Safety Hazard"),
      severityHint: String(entry.severityHint || "Medium"),
      regulationRef: String(entry.regulationRef || ""),
      escalationTrigger: String(entry.escalationTrigger || ""),
    });

    if (!suggestedCategory && entry.category) {
      suggestedCategory = String(entry.category);
    }
    const rank = SEVERITY_RANK[entry.severityHint] || 0;
    if (rank > (SEVERITY_RANK[suggestedSeverity] || 0)) {
      suggestedSeverity = String(entry.severityHint);
    }
    if (!escalationCandidate && entry.escalationTrigger) {
      escalationCandidate = String(entry.escalationTrigger);
    }
    if (entry.recommendedAction && !seenActions.has(entry.recommendedAction)) {
      seenActions.add(entry.recommendedAction);
      mappedActions.push({
        action: String(entry.recommendedAction),
        sourceTerm: String(entry.term),
        regulationRef: String(entry.regulationRef || ""),
        requiresHumanApproval: true,
      });
    }
  }

  // Merge per-site JSON jargon dictionary hints (zones + additional site terms)
  const sites = glossary.sites || {};
  const defaultSite = sites[glossary.defaultSite || "default"] || {};
  const specificSite = sites[siteId] || {};
  const locationTerms = []
    .concat(Array.isArray(specificSite.locationTerms) ? specificSite.locationTerms : [])
    .concat(Array.isArray(defaultSite.locationTerms) ? defaultSite.locationTerms : []);
  const suggestedZones = [];
  for (const loc of locationTerms) {
    if (loc && loc.term && containsToken(normalized, loc.term) && loc.zone && !suggestedZones.includes(loc.zone)) {
      suggestedZones.push(String(loc.zone));
    }
  }

  return {
    rawText: originalText,
    rawTextPreserved: true,
    siteId,
    matches,
    mappedActions,
    suggestedZones,
    suggestedCategory: suggestedCategory || "General Site Safety Hazard",
    suggestedSeverity: suggestedSeverity || "Medium",
    escalationCandidate: escalationCandidate || null,
    advisoryOnly: true,
    autoClosure: false,
    needs_human_approval: true,
  };
}
