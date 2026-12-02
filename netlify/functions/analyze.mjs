/**
 * Netlify Function: /netlify/functions/analyze.mjs
 * Endpoint: POST /.netlify/functions/analyze
 */

const CORS_HEADERS = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(statusCode, bodyObj) {
  return {
    statusCode,
    headers: CORS_HEADERS,
    body: JSON.stringify(bodyObj),
  };
}

export async function handler(event, context) {
  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers: CORS_HEADERS, body: "" };
  }

  const startTime = Date.now();

  // ---- 1. Parse & validate the inbound payload -----------------------------
  let payload = null;
  try {
    const rawBody = event.body || "";
    payload = JSON.parse(typeof rawBody === "string" ? rawBody : JSON.stringify(rawBody));
  } catch (err) {
    return cleanError("invalid_payload", "Request body must be valid JSON.", startTime, undefined, 400);
  }

  const { reportText, location, reporter } = payload || {};
  if (typeof reportText !== "string" || reportText.trim().length < 3) {
    return cleanError(
      "invalid_payload",
      "reportText (min 3 chars) is required.",
      startTime,
      undefined,
      400
    );
  }

  const hazardText = reportText.trim();
  const siteLocation = (location && typeof location === "string" ? location.trim() : "") || "—";
  const reporterName = (reporter && typeof reporter === "string" ? reporter.trim() : "") || "HSE Officer";

  // ---- 2. Configuration ----------------------------------------------------
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return cleanError(
      "missing_api_key",
      "ANTHROPIC_API_KEY is not configured on this function.",
      startTime,
      undefined,
      500
    );
  }

  const baseUrl = (process.env.ANTHROPIC_BASE_URL || "https://api.mwapi.dev").replace(/\/+$/, "");
  const model = "claude-haiku-4-5-20251001";

  // ---- 3. Anthropic messages call with a strict JSON response schema -------
  const systemPrompt =
    "You are a construction-safety HSE assistant. Classify hazards and recommend corrective actions.";

  const userPrompt =
    `Hazard report (site: ${siteLocation}, reporter: ${reporterName}):\n${hazardText}\n\n` +
    "Return a single JSON object ONLY (no markdown fences) with these exact fields:\n" +
    "  hazardCategory (string) - e.g. 'Electrical Hazard', 'Falling Object / Struck-by', 'Chemical Exposure', etc.\n" +
    "  severity (string, enum: Low, Medium, High, Critical)\n" +
    "  confidence (number, 0-100)\n" +
    "  recommendedActions (array of strings)\n" +
    "  requiresEscalation (boolean) - true when a qualified human must review before any action is created.\n" +
    "  escalationReason (string) - explain the escalation trigger.\n" +
    "  outOfScope (boolean) - true when the report is not a construction/industrial safety hazard (e.g. a poem, a joke, a non-safety request).\n" +
    "Do not include any text outside the JSON object.";

  const anthropicBody = {
    model,
    max_tokens: 1024,
    system: systemPrompt,
    messages: [{ role: "user", content: userPrompt }],
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "hazard_analysis",
        description:
          "Strict hazard classification and corrective-action recommendation for construction safety.",
        schema: {
          type: "object",
          additionalProperties: false,
          required: [
            "hazardCategory",
            "severity",
            "confidence",
            "recommendedActions",
            "requiresEscalation",
            "escalationReason",
            "outOfScope",
          ],
          properties: {
            hazardCategory: { type: "string" },
            severity: {
              type: "string",
              enum: ["Low", "Medium", "High", "Critical"],
            },
            confidence: { type: "number", minimum: 0, maximum: 100 },
            recommendedActions: { type: "array", items: { type: "string" } },
            requiresEscalation: { type: "boolean" },
            escalationReason: { type: "string" },
            outOfScope: { type: "boolean" },
          },
        },
      },
    },
  };

  let apiResponse = null;
  try {
    const apiUrl = `${baseUrl}/v1/messages`;
    const res = await fetch(apiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(anthropicBody),
    });

    if (!res.ok) {
      let errBody = null;
      try {
        errBody = await res.json();
      } catch (_) {
        errBody = null;
      }
      return cleanError(
        "api_error",
        `Anthropic API responded HTTP ${res.status}`,
        startTime,
        errBody,
        502
      );
    }

    apiResponse = await res.json();
  } catch (err) {
    if (err.name === "AbortError" || (err.message && err.message.includes("timeout"))) {
      return cleanError("timeout", "AI analysis request timed out.", startTime, undefined, 504);
    }
    return cleanError("api_error", "AI analysis request failed.", startTime, err?.message, 502);
  }

  // ---- 4. Parse + validate the AI's JSON response --------------------------
  if (!apiResponse || !Array.isArray(apiResponse.content)) {
    return cleanError("invalid_response", "Anthropic response missing content.", startTime, apiResponse, 502);
  }

  let analysis = null;
  for (const block of apiResponse.content) {
    if (block.type === "text" && block.text) {
      try {
        const cleaned = block.text
          .trim()
          .replace(/^```(?:json)?\s*/i, "")
          .replace(/\s*```$/i, "");
        const parsed = JSON.parse(cleaned);
        analysis = normalizeAnalysis(parsed);
      } catch (err) {
        return cleanError(
          "invalid_response",
          "AI response was not valid JSON.",
          startTime,
          { raw: block.text },
          502
        );
      }
      break;
    }
  }

  if (!analysis || !analysis.hazardCategory) {
    return cleanError("invalid_response", "AI response missing hazardCategory.", startTime, apiResponse, 502);
  }

  // ---- 5. Build the result payload -----------------------------------------
  const latencyMs = Date.now() - startTime;
  const INPUT_COST_PER_MTUSD = 0.10;
  const OUTPUT_COST_PER_MTUSD = 0.40;

  const inputTokens =
    apiResponse.usage?.input_tokens ?? apiResponse.usage?.inputTokens ?? 0;
  const outputTokens =
    apiResponse.usage?.output_tokens ?? apiResponse.usage?.outputTokens ?? 0;
  const estimatedCostUsd =
    (inputTokens / 1_000_000) * INPUT_COST_PER_MTUSD +
    (outputTokens / 1_000_000) * OUTPUT_COST_PER_MTUSD;

  return jsonResponse(200, {
    ok: true,
    analysis,
    latency_ms: latencyMs,
    tokenUsage: {
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      total_tokens: inputTokens + outputTokens,
    },
    estimated_cost_usd: estimatedCostUsd,
    model,
    endpoint: baseUrl,
  });
}

// ---- Helpers ---------------------------------------------------------------

function cleanError(code, message, startTime, detail, statusCode = 500) {
  const latencyMs = Date.now() - startTime;
  return jsonResponse(statusCode, {
    ok: false,
    error: code,
    message,
    latency_ms: latencyMs,
    ...(detail !== undefined && { detail }),
  });
}

function normalizeAnalysis(raw) {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const severity =
      raw.severity && ["Low", "Medium", "High", "Critical"].includes(raw.severity)
        ? raw.severity
        : "Medium";
    const confidence =
      typeof raw.confidence === "number" && raw.confidence >= 0 && raw.confidence <= 100
        ? Math.round(raw.confidence)
        : 0;
    // Deterministic escalation: force requiresEscalation when severity is High/Critical,
    // confidence drops below 75, or the report is out of scope.
    const forcedEscalation =
      severity === "High" || severity === "Critical" || confidence < 75 || raw.outOfScope === true;
    const requiresEscalation = Boolean(raw.requiresEscalation) || forcedEscalation;
    const escalationReason = String(raw.escalationReason || "").trim();
    const escalationReasonFinal =
      requiresEscalation && !escalationReason
        ? forcedEscalation
          ? severity === "High" || severity === "Critical"
            ? "High/Critical severity hazard requires mandatory HSE escalation."
            : confidence < 75
              ? "Confidence below 75% threshold."
              : "Out-of-scope input routed for manual review."
          : "Escalation required per policy."
        : escalationReason;
    return {
      hazardCategory: String(raw.hazardCategory || "General Site Safety Hazard"),
      severity,
      confidence: Math.max(0, Math.min(100, confidence)),
      recommendedActions: Array.isArray(raw.recommendedActions)
        ? raw.recommendedActions.map((a) => String(a)).filter(Boolean)
        : ["Inspect the reported location, assign a corrective-action owner, and verify locally."],
      requiresEscalation,
      escalationReason: escalationReasonFinal,
      outOfScope: Boolean(raw.outOfScope),
    };
  }
  throw new Error("invalid analysis shape");
}
