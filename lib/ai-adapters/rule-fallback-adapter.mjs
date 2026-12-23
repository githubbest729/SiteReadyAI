/**
 * Deterministic Offline Rule-Fallback Adapter enriched with JSON/YAML glossary mappings.
 * Always available even when external LLM providers fail or no API keys are set.
 */
import { mapNoisySpeechToActions } from "../glossary-mapper.mjs";
import { normalizeAnalysisResult } from "./base-adapter.mjs";

const HIGH_RISK_RULES = [
  { re: /\b(fire|smoke|explosion|blast|gas leak|fuel leak|حريق|دخان)\b/i, category: "Fire & Emergency Access Hazard", severity: "Critical", ref: "Dubai Res. 112/2026" },
  { re: /\b(electrical|cable|live wire|substation|generator|energized|loto|كهرباء|كابل)\b/i, category: "Electrical Hazard", severity: "Critical", ref: "ADOSH-SF CoP 47.0 / CoP 21.0" },
  { re: /\b(fall|guardrail|scaffold|roof|height|harness|ladder|سقالة|حزام)\b/i, category: "Working at Height / Fall Hazard", severity: "High", ref: "ADOSH-SF CoP 23.0 / CoP 26.0" },
  { re: /\b(crane|lifting|rebar|falling object|forklift|excavat|trench)\b/i, category: "Falling Object / Struck-by", severity: "High", ref: "ADOSH-SF CoP 42.0 / CoP 53.1" },
  { re: /\b(chemical|diesel|acid|solvent|oil spill|تسرب)\b/i, category: "Chemical Exposure", severity: "High", ref: "ADOSH-SF CoP 53.1" },
  { re: /\b(ppe|helmet|hard hat|vest|goggles|boots|خوذة)\b/i, category: "PPE Compliance Issue", severity: "Medium", ref: "ADOSH-SF CoP 53.1" },
  { re: /\b(water spill|wet floor|slip|trip|housekeeping|debris)\b/i, category: "Housekeeping & Access Hazard", severity: "Medium", ref: "ADOSH-SF CoP 44.0" },
];

export function createRuleFallbackAdapter() {
  function isConfigured() {
    return true;
  }

  async function analyzeHazard(input = {}) {
    const text = String(input.reportText || "");
    const glossary = mapNoisySpeechToActions(text, { siteId: input.siteId || input.location || "default" });
    const ruleHit = HIGH_RISK_RULES.find((r) => r.re.test(text));

    const hazardCategory = glossary.matches.length
      ? glossary.suggestedCategory
      : (ruleHit ? ruleHit.category : "General Site Safety Hazard");
    const severity = glossary.matches.length
      ? glossary.suggestedSeverity
      : (ruleHit ? ruleHit.severity : "Medium");
    const regRefs = [];
    if (ruleHit && ruleHit.ref) regRefs.push(ruleHit.ref);
    for (const m of glossary.matches) {
      if (m.regulationRef && !regRefs.includes(m.regulationRef)) regRefs.push(m.regulationRef);
    }

    const recommendedActions = glossary.mappedActions.map((a) => a.action);
    if (!recommendedActions.length) {
      recommendedActions.push("Cordon off the area if unsafe, inspect with qualified HSE Officer, and record corrective action before resuming work.");
    }

    return normalizeAnalysisResult(
      {
        hazardCategory,
        severity,
        confidence: glossary.matches.length || ruleHit ? 72 : 45,
        recommendedActions,
        requiresEscalation: true,
        escalationReason: severity === "Critical"
          ? "Critical hazard detected by deterministic fallback rules — mandatory HSE Officer verification required. For active emergencies, call 997/998/999."
          : "Deterministic rule-fallback analysis — manual HSE Officer review required before action creation.",
        outOfScope: false,
        regulationRefs: regRefs,
      },
      {
        provider: "rule-fallback",
        model: "deterministic-glossary-v1",
        mode: "fallback",
        glossaryHints: glossary,
      }
    );
  }

  function healthCheck() {
    return { name: "rule-fallback", configured: true, model: "deterministic-glossary-v1" };
  }

  return { name: "rule-fallback", isConfigured, analyzeHazard, healthCheck };
}
