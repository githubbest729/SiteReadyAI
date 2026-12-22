/**
 * MizanHSE — Per-Site Multilingual Jargon Normalizer & GeoTag Sanitizer
 * Dual Browser UMD + Node CJS module.
 *
 * Strictly advisory: never modifies raw worker report text, never auto-approves,
 * and never auto-closes hazards (autoClosure: false, needs_human_approval: true).
 */
(function initMizanJargonNormalizer(root) {
  const EMBEDDED_DEFAULT_DICTIONARY = {
    version: "1.0.0",
    defaultSite: "default",
    sites: {
      default: {
        label: "Shared UAE Construction Glossary",
        hazardTerms: [
          { term: "bhara", lang: "hi/ur", category: "Working at Height / Fall Hazard", canonical: "scaffolding" },
          { term: "jalli", lang: "hi/ur", category: "Working at Height / Fall Hazard", canonical: "scaffold grating / floor opening mesh" },
          { term: "sariya", lang: "hi/ur", category: "Falling Object / Struck-by", canonical: "exposed rebar / reinforcement steel" },
          { term: "taar", lang: "hi/ur", category: "Electrical Hazard", canonical: "electrical cable / live wire" },
          { term: "bijli", lang: "hi/ur", category: "Electrical Hazard", canonical: "electricity / energized power" },
          { term: "aag", lang: "hi/ur", category: "Fire & Emergency Access Hazard", canonical: "fire / flame hazard" },
          { term: "khadda", lang: "hi/ur", category: "Working at Height / Fall Hazard", canonical: "excavation / unprotected pit" },
          { term: "chasmah", lang: "hi/ur", category: "PPE Compliance Issue", canonical: "safety goggles / eye protection" },
          { term: "topi", lang: "hi/ur", category: "PPE Compliance Issue", canonical: "hard hat / safety helmet" },
          { term: "juta", lang: "hi/ur", category: "PPE Compliance Issue", canonical: "safety boots / steel-toe footwear" },
          { term: "bhar", lang: "bn", category: "Working at Height / Fall Hazard", canonical: "scaffolding / elevated work platform" },
          { term: "agun", lang: "bn", category: "Fire & Emergency Access Hazard", canonical: "fire hazard" },
          { term: "biddyut", lang: "bn", category: "Electrical Hazard", canonical: "electricity / electrical hazard" },
          { term: "khabar pani", lang: "bn", category: "Housekeeping & Access Hazard", canonical: "water spill / wet floor area" },
          { term: "سقالة", lang: "ar", category: "Working at Height / Fall Hazard", canonical: "scaffolding" },
          { term: "كابل مكشوف", lang: "ar", category: "Electrical Hazard", canonical: "exposed electrical cable" },
          { term: "كهرباء", lang: "ar", category: "Electrical Hazard", canonical: "electrical hazard" },
          { term: "حريق", lang: "ar", category: "Fire & Emergency Access Hazard", canonical: "fire hazard" },
          { term: "مخرج طوارئ", lang: "ar", category: "Fire & Emergency Access Hazard", canonical: "emergency exit" },
          { term: "خوذة", lang: "ar", category: "PPE Compliance Issue", canonical: "hard hat / safety helmet" },
          { term: "حزام أمان", lang: "ar", category: "Working at Height / Fall Hazard", canonical: "safety harness / fall arrest" },
          { term: "تسرب", lang: "ar", category: "Chemical Exposure", canonical: "chemical / fuel leak or spill" },
          { term: "scaff", lang: "en", category: "Working at Height / Fall Hazard", canonical: "scaffolding" },
          { term: "db box", lang: "en", category: "Electrical Hazard", canonical: "electrical distribution board" },
          { term: "loto", lang: "en", category: "Electrical Hazard", canonical: "lockout / tagout isolation" },
          { term: "ptw", lang: "en", category: "General Site Safety Hazard", canonical: "permit-to-work" },
          { term: "housekeeping", lang: "en", category: "Housekeeping & Access Hazard", canonical: "housekeeping / slip-trip hazard" }
        ],
        locationTerms: [
          { term: "gen yard", lang: "en", zone: "Generator Compound" },
          { term: "substation", lang: "en", zone: "Substation" },
          { term: "podium", lang: "en", zone: "Podium Deck" },
          { term: "b1", lang: "en", zone: "Basement 1" },
          { term: "b2", lang: "en", zone: "Basement 2" },
          { term: "بدروم", lang: "ar", zone: "Basement" },
          { term: "مولد", lang: "ar", zone: "Generator Compound" },
          { term: "بوابة 2", lang: "ar", zone: "Gate 2" }
        ]
      }
    }
  };

  let activeDictionary = EMBEDDED_DEFAULT_DICTIONARY;

  // In Node.js, hydrate directly from jargon-dictionary.json next to this module
  if (typeof require === "function" && typeof __dirname === "string") {
    try {
      const fs = require("node:fs");
      const path = require("node:path");
      const rawJson = fs.readFileSync(path.join(__dirname, "jargon-dictionary.json"), "utf8");
      const parsed = JSON.parse(rawJson);
      if (parsed && typeof parsed === "object" && parsed.sites && parsed.sites.default) {
        activeDictionary = parsed;
      }
    } catch (_err) {
      // Keep embedded fallback dictionary if file cannot be read
    }
  }

  function escapeRegExp(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function slugSiteId(siteId) {
    return String(siteId || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  function matchesTerm(text, term) {
    if (!text || !term) return false;
    const pattern = new RegExp(`(?:^|[^\\p{L}\\p{N}_])${escapeRegExp(term)}(?=$|[^\\p{L}\\p{N}_])`, "iu");
    return pattern.test(text);
  }

  function normalizeSiteJargon(rawText, siteId, dictOverride) {
    const dict = (dictOverride && dictOverride.sites) ? dictOverride : activeDictionary;
    const text = String(rawText || "");
    const sites = (dict && dict.sites) ? dict.sites : {};
    const defaultKey = (dict && dict.defaultSite) || "default";
    const defaultSite = sites[defaultKey] || { hazardTerms: [], locationTerms: [] };

    const rawSiteKey = String(siteId || "").trim().toLowerCase();
    const slugKey = slugSiteId(siteId);
    const resolvedKey = Object.prototype.hasOwnProperty.call(sites, rawSiteKey)
      ? rawSiteKey
      : (Object.prototype.hasOwnProperty.call(sites, slugKey) ? slugKey : defaultKey);
    const specificSite = resolvedKey !== defaultKey ? (sites[resolvedKey] || {}) : {};

    const hazardEntries = []
      .concat(Array.isArray(specificSite.hazardTerms) ? specificSite.hazardTerms : [])
      .concat(Array.isArray(defaultSite.hazardTerms) ? defaultSite.hazardTerms : []);
    const locationEntries = []
      .concat(Array.isArray(specificSite.locationTerms) ? specificSite.locationTerms : [])
      .concat(Array.isArray(defaultSite.locationTerms) ? defaultSite.locationTerms : []);

    const matchedTerms = [];
    const seen = new Set();
    const suggestedCategories = [];
    const suggestedZones = [];

    for (const entry of hazardEntries) {
      if (matchedTerms.length >= 10) break;
      if (!entry || !entry.term) continue;
      const dedupeKey = `h:${String(entry.term).toLowerCase()}`;
      if (seen.has(dedupeKey)) continue;
      if (matchesTerm(text, entry.term)) {
        seen.add(dedupeKey);
        matchedTerms.push({
          term: String(entry.term),
          lang: String(entry.lang || "en"),
          kind: "hazard",
          category: String(entry.category || "General Site Safety Hazard"),
          canonical: String(entry.canonical || entry.term),
        });
        if (entry.category && !suggestedCategories.includes(entry.category)) {
          suggestedCategories.push(String(entry.category));
        }
      }
    }

    for (const entry of locationEntries) {
      if (matchedTerms.length >= 10) break;
      if (!entry || !entry.term) continue;
      const dedupeKey = `l:${String(entry.term).toLowerCase()}`;
      if (seen.has(dedupeKey)) continue;
      if (matchesTerm(text, entry.term)) {
        seen.add(dedupeKey);
        matchedTerms.push({
          term: String(entry.term),
          lang: String(entry.lang || "en"),
          kind: "location",
          zone: String(entry.zone || entry.term),
        });
        if (entry.zone && !suggestedZones.includes(entry.zone)) {
          suggestedZones.push(String(entry.zone));
        }
      }
    }

    return {
      siteId: resolvedKey,
      matchedTerms,
      suggestedCategories,
      suggestedZones,
      advisoryOnly: true,
      autoClosure: false,
      needs_human_approval: true,
    };
  }

  function sanitizeGeoTag(raw) {
    if (!raw || typeof raw !== "object") return null;
    const lat = Number(raw.lat);
    const lng = Number(raw.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    const accRaw = Number(raw.accuracyMeters);
    const accuracyMeters = Number.isFinite(accRaw) && accRaw >= 0 ? Math.min(100000, Math.round(accRaw)) : null;
    const capturedAtRaw = typeof raw.capturedAt === "string" ? raw.capturedAt.trim() : "";
    const capturedAt = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(capturedAtRaw)
      ? capturedAtRaw
      : new Date().toISOString();
    return {
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      accuracyMeters,
      capturedAt,
    };
  }

  async function loadSiteJargonDictionary(url = "./jargon-dictionary.json") {
    if (typeof fetch !== "function") return activeDictionary;
    try {
      const res = await fetch(url, { cache: "no-cache" });
      if (res && res.ok) {
        const parsed = await res.json();
        if (parsed && typeof parsed === "object" && parsed.sites && parsed.sites.default) {
          activeDictionary = parsed;
        }
      }
    } catch (_err) {
      // Offline / file:// fallback: retain embedded dictionary
    }
    return activeDictionary;
  }

  function getDictionary() {
    return activeDictionary;
  }

  // Hydrate live JSON dictionary in browser contexts without blocking initial render
  if (typeof window !== "undefined" && typeof fetch === "function" && /^https?:$/.test(window.location?.protocol || "")) {
    loadSiteJargonDictionary("./jargon-dictionary.json").catch(() => {});
  }

  const api = {
    normalizeSiteJargon,
    sanitizeGeoTag,
    loadSiteJargonDictionary,
    getDictionary,
  };

  if (root) {
    root.MizanJargonNormalizer = api;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
