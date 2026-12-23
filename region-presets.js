/**
 * Canonical Region & Regulatory Preset configuration for SiteReady AI.
 * Decouples UAE/GCC assumptions so the same build can serve other jurisdictions
 * without rewriting the app or changing the /api/analyze response schema.
 */
(function initSiteReadyRegionPresets(root) {
  const REGION_PRESETS = {
    "uae-adosh": {
      regionId: "uae-adosh",
      label: "UAE / GCC (ADOSH-SF v4.1 & Dubai Res. 112/2026)",
      shortLabel: "UAE / GCC",
      standard: "ADOSH-SF CoPs v4.1 (Feb 2026) & Dubai Municipality Res. 112/2026",
      hazardAnalysisTerm: "OSH-CMP / RAMS",
      correctiveActionTerm: "Corrective Action (CAPA)",
      permitTerm: "Permit-to-Work (PTW)",
      signOffRole: "HSE Officer",
      locale: "en-AE",
      currency: "AED",
      supportedLocales: ["en", "ar"],
      defaultDirection: "ltr",
      dataResidency: {
        id: "uae-regional",
        cloudLabelEn: "UAE / Regional Cloud",
        cloudLabelAr: "سحابة الإمارات / إقليمية",
        localLabelEn: "Offline / Local Only",
        localLabelAr: "محلي فقط / غير متصل",
      },
      sampleMeta: {
        defaultSiteName: "Al Reem Tower — Zone B",
        defaultLocation: "Level 4 Slab Edge",
        sampleOfficer: "Lead HSE Officer",
      },
      aiContextBlock:
        "Jurisdiction: UAE (Abu Dhabi ADOSH-SF v4.1 Feb 2026 & Dubai Municipality Res. 112/2026). Cite applicable CoPs (21.0, 23.0, 26.0, 42.0, 44.0, 47.0, 53.1). Never auto-close hazards; require manual HSE Officer sign-off.",
    },
    "us-osha": {
      regionId: "us-osha",
      label: "United States (OSHA 29 CFR 1926 + JHA)",
      shortLabel: "US / OSHA",
      standard: "OSHA 29 CFR 1926 (Construction Safety & Health)",
      hazardAnalysisTerm: "JHA (Job Hazard Analysis)",
      correctiveActionTerm: "Corrective Action (OSHA Abatement)",
      permitTerm: "Safe Work Permit / LOTO",
      signOffRole: "Competent Person / Safety Manager",
      locale: "en-US",
      currency: "USD",
      supportedLocales: ["en", "ar"],
      defaultDirection: "ltr",
      dataResidency: {
        id: "us-regional",
        cloudLabelEn: "US Regional Cloud (Local-First)",
        cloudLabelAr: "سحابة الولايات المتحدة الإقليمية",
        localLabelEn: "Offline / Local Only",
        localLabelAr: "محلي فقط / غير متصل",
      },
      sampleMeta: {
        defaultSiteName: "Midtown Tower — Sector 4",
        defaultLocation: "Level 4 Deck Edge",
        sampleOfficer: "Site Safety Manager",
      },
      aiContextBlock:
        "Jurisdiction: United States (OSHA 29 CFR 1926 Construction Standards & JHA). Cite applicable subparts (1926.501 Fall Protection, 1926.451 Scaffolding, 1926.405 Electrical, 1926.651 Excavations, 1926.1400 Cranes, 1926.20 General Safety). Never auto-close hazards; require manual Competent Person / Safety Manager sign-off.",
    },
  };

  function getSiteReadyRegionPreset(regionId) {
    return REGION_PRESETS[regionId] || REGION_PRESETS["uae-adosh"];
  }

  function formatRegionTerms(regionId, lang) {
    const preset = getSiteReadyRegionPreset(regionId);
    const isAr = lang === "ar";
    return {
      regionId: preset.regionId,
      standard: preset.standard,
      hazardAnalysisTerm: preset.hazardAnalysisTerm,
      correctiveActionTerm: preset.correctiveActionTerm,
      permitTerm: preset.permitTerm,
      signOffRole: preset.signOffRole,
      currency: preset.currency || "AED",
      residencyCloud: isAr ? preset.dataResidency.cloudLabelAr : preset.dataResidency.cloudLabelEn,
      residencyLocal: isAr ? preset.dataResidency.localLabelAr : preset.dataResidency.localLabelEn,
      aiContextBlock: preset.aiContextBlock,
    };
  }

  function formatCurrency(amount, regionId) {
    const preset = getSiteReadyRegionPreset(regionId);
    const code = preset.currency || "AED";
    const num = Number(amount);
    if (!Number.isFinite(num)) return `${code} 0.00`;
    try {
      return new Intl.NumberFormat(preset.locale || "en-AE", {
        style: "currency",
        currency: code,
        currencyDisplay: "code",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
        .format(num)
        .replace(/\u00a0/g, " ");
    } catch (_e) {
      return `${code} ${num.toFixed(2)}`;
    }
  }

  if (root) {
    root.SITEREADY_REGION_PRESETS = REGION_PRESETS;
    root.getSiteReadyRegionPreset = getSiteReadyRegionPreset;
    root.formatRegionTerms = formatRegionTerms;
    root.formatCurrency = formatCurrency;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { REGION_PRESETS, getSiteReadyRegionPreset, formatRegionTerms, formatCurrency };
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
