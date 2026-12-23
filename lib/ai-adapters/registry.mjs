/**
 * Modular AI Adapter Registry with ordered fallback and clean health reporting.
 * Provider order: anthropic -> gemini -> rule-fallback (never exposes API keys).
 */
import { createAnthropicAdapter } from "./anthropic-adapter.mjs";
import { createGeminiAdapter } from "./gemini-adapter.mjs";
import { createRuleFallbackAdapter } from "./rule-fallback-adapter.mjs";
import { mapNoisySpeechToActions } from "../glossary-mapper.mjs";

export function createAdapterRegistry(env = process.env, deps = {}) {
  const adapters = Array.isArray(deps.adapters) && deps.adapters.length
    ? deps.adapters
    : [
        createAnthropicAdapter(env, deps),
        createGeminiAdapter(env, deps),
        createRuleFallbackAdapter(deps),
      ];

  const adapterStatus = new Map();
  for (const a of adapters) {
    adapterStatus.set(a.name, {
      name: a.name,
      configured: Boolean(a.isConfigured()),
      state: a.isConfigured() ? "ready" : "unconfigured",
      lastError: null,
      lastCheckedAt: null,
    });
  }

  async function analyzeHazardWithFallback(input = {}) {
    const attempts = [];
    const glossaryHints = mapNoisySpeechToActions(input.reportText || "", { siteId: input.siteId || input.location || "default" });

    for (const adapter of adapters) {
      if (!adapter.isConfigured()) {
        attempts.push({ provider: adapter.name, status: "skipped_unconfigured" });
        continue;
      }
      try {
        const result = await adapter.analyzeHazard(input);
        adapterStatus.set(adapter.name, {
          name: adapter.name,
          configured: true,
          state: adapter.name === "rule-fallback" ? "fallback_active" : "live",
          lastError: null,
          lastCheckedAt: new Date().toISOString(),
        });
        attempts.push({ provider: adapter.name, status: "ok" });
        return {
          ...result,
          glossaryHints: result.glossaryHints || glossaryHints,
          attempts,
          autoClosure: false,
          needs_human_approval: true,
          humanApprovalRequired: true,
        };
      } catch (err) {
        const safeReason = String(err && (err.code || err.status || err.name) || "error");
        adapterStatus.set(adapter.name, {
          name: adapter.name,
          configured: true,
          state: "degraded",
          lastError: safeReason,
          lastCheckedAt: new Date().toISOString(),
        });
        attempts.push({ provider: adapter.name, status: "failed", reason: safeReason });
      }
    }

    const emergencyFallback = await createRuleFallbackAdapter().analyzeHazard(input);
    return {
      ...emergencyFallback,
      glossaryHints,
      attempts,
      autoClosure: false,
      needs_human_approval: true,
      humanApprovalRequired: true,
    };
  }

  function getRegistryStatus() {
    return {
      adapters: Array.from(adapterStatus.values()),
      autoClosure: false,
      needs_human_approval: true,
    };
  }

  return { adapters, analyzeHazardWithFallback, getRegistryStatus };
}
