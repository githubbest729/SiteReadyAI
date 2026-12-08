/**
 * Canonical Region & Regulatory Preset configuration for SiteReady AI.
 * Default preset: "dubai-dm" (Dubai Municipality Safety Framework).
 * Also selectable: "uae-adosh" (Abu Dhabi ADOSH-SF) and "us-osha" (US OSHA 29 CFR 1926).
 */
(function initSiteReadyRegionPresets(root) {
  const REGION_PRESETS = {
    "dubai-dm": {
      regionId: "dubai-dm",
      label: "Dubai, UAE (Dubai Municipality Safety Framework)",
      shortLabel: "Dubai / DM",
      standard: "Dubai Decree No. (19) of 2025 Concerning Safety in Construction Work & Dubai Municipality Code of Construction Safety Practice (specific clause numbers to be verified)",
      hazardAnalysisTerm: "RAMS / Method Statement",
      correctiveActionTerm: "Corrective Action (CAPA)",
      permitTerm: "Permit-to-Work (PTW)",
      signOffRole: "HSE Officer",
      locale: "en-AE",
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
        defaultSiteName: "Dubai Marina Tower — Zone B",
        defaultLocation: "Level 4 Podium Edge",
        sampleOfficer: "Lead HSE Officer",
      },
      aiContextBlock:
        "Jurisdiction: Dubai, UAE (Dubai Decree No. (19) of 2025 Concerning Safety in Construction Work & Dubai Municipality Code of Construction Safety Practice; mark unverified clause numbers 'to be verified'). Never auto-close hazards; require manual HSE Officer sign-off.",
    },
    "uae-adosh": {
      regionId: "uae-adosh",
      label: "Abu Dhabi, UAE (ADOSH-SF CoPs)",
      shortLabel: "UAE / ADOSH",
      standard: "ADOSH-SF Codes of Practice (specific v4.1 clause numbers to be verified)",
      hazardAnalysisTerm: "OSH-CMP / RAMS",
      correctiveActionTerm: "Corrective Action (CAPA)",
      permitTerm: "Permit-to-Work (PTW)",
      signOffRole: "HSE Officer",
      locale: "en-AE",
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
        "Jurisdiction: Abu Dhabi, UAE (ADOSH-SF Codes of Practice; mark unverified clause numbers 'to be verified'). Never auto-close hazards; require manual HSE Officer sign-off.",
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
        "Jurisdiction: United States (OSHA 29 CFR 1926 Construction Standards & JHA). Cite applicable 1926 subparts (1926.501, 1926.451, 1926.405, 1926.651, 1926.1400, 1926.20). Never auto-close hazards; require manual Competent Person / Safety Manager sign-off.",
    },
  };

  function getSiteReadyRegionPreset(regionId) {
    return REGION_PRESETS[regionId] || REGION_PRESETS["dubai-dm"];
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
      residencyCloud: isAr ? preset.dataResidency.cloudLabelAr : preset.dataResidency.cloudLabelEn,
      residencyLocal: isAr ? preset.dataResidency.localLabelAr : preset.dataResidency.localLabelEn,
      aiContextBlock: preset.aiContextBlock,
    };
  }

  if (root) {
    root.SITEREADY_REGION_PRESETS = REGION_PRESETS;
    root.getSiteReadyRegionPreset = getSiteReadyRegionPreset;
    root.formatRegionTerms = formatRegionTerms;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { REGION_PRESETS, getSiteReadyRegionPreset, formatRegionTerms };
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
