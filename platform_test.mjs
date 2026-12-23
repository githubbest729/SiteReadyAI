import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { parseSimpleYaml, loadGlossaryMappings, mapNoisySpeechToActions } from "./lib/glossary-mapper.mjs";
import { createAdapterRegistry } from "./lib/ai-adapters/registry.mjs";
import { createRuleFallbackAdapter } from "./lib/ai-adapters/rule-fallback-adapter.mjs";
import { evaluateAudioConfidence, createAudioFallbackQueue } from "./lib/audio-fallback-queue.mjs";
import { createFacilityTriggerGate } from "./lib/facility-trigger-gate.mjs";
import { ingestLegacyBatch, runLegacyIngestionInWorker } from "./workers/legacy-ingestion-worker.mjs";
import platformHandler from "./api/platform.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function makeMockRes() {
  const headers = {};
  let body = "";
  return {
    statusCode: 200,
    headers,
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    end(chunk) { if (chunk) body += String(chunk); },
    getJson() { return body ? JSON.parse(body) : null; },
  };
}

test("YAML/JSON glossary-to-action mapper preserves raw text and flags HITL", () => {
  const loaded = loadGlossaryMappings({ reload: true });
  assert.ok(loaded.mappings.length >= 10);
  assert.equal(loaded.autoClosure, false);
  assert.equal(loaded.needs_human_approval, true);

  const raw = "Loose bhara near gen yard and taar exposed!";
  const res = mapNoisySpeechToActions(raw, { siteId: "al-maryah-tower" });
  assert.equal(res.rawText, raw);
  assert.equal(res.rawTextPreserved, true);
  assert.equal(res.suggestedSeverity, "Critical");
  assert.ok(res.matches.some((m) => m.term === "bhara"));
  assert.ok(res.matches.some((m) => m.term === "taar"));
  assert.ok(res.suggestedZones.includes("Generator Compound"));
  assert.ok(res.mappedActions.length >= 2);
  assert.equal(res.autoClosure, false);
  assert.equal(res.needs_human_approval, true);

  const parsedYaml = parseSimpleYaml('version: "2.0"\nmappings:\n  - term: "test"\n    aliases: ["t1", "t2"]\n    severityHint: "High"\n');
  assert.equal(parsedYaml.version, "2.0");
  assert.deepEqual(parsedYaml.mappings[0].aliases, ["t1", "t2"]);
});

test("Modular AI adapter registry falls back anthropic -> gemini -> rule-fallback", async () => {
  const failingAnthropic = {
    name: "anthropic",
    isConfigured: () => true,
    async analyzeHazard() { const e = new Error("502"); e.code = "UPSTREAM_ERROR"; throw e; },
  };
  const workingGemini = {
    name: "gemini",
    isConfigured: () => true,
    async analyzeHazard() {
      return {
        provider: "gemini",
        model: "gemini-test",
        mode: "live",
        hazardCategory: "Electrical Hazard",
        severity: "Critical",
        confidence: 88,
        recommendedActions: ["Isolate circuit immediately"],
        requiresEscalation: true,
        escalationReason: "High voltage risk",
        outOfScope: false,
        autoClosure: false,
        needs_human_approval: true,
        humanApprovalRequired: true,
      };
    },
  };
  const reg1 = createAdapterRegistry({}, { adapters: [failingAnthropic, workingGemini, createRuleFallbackAdapter()] });
  const r1 = await reg1.analyzeHazardWithFallback({ reportText: "Exposed live cable at Tower B" });
  assert.equal(r1.provider, "gemini");
  assert.equal(r1.attempts[0].status, "failed");
  assert.equal(r1.attempts[1].status, "ok");
  assert.equal(r1.autoClosure, false);
  assert.equal(r1.needs_human_approval, true);

  const reg2 = createAdapterRegistry({});
  const r2 = await reg2.analyzeHazardWithFallback({ reportText: "bhara loose near b1" });
  assert.equal(r2.provider, "rule-fallback");
  assert.equal(r2.mode, "fallback");
  assert.equal(r2.autoClosure, false);
  assert.equal(r2.needs_human_approval, true);
  assert.equal(JSON.stringify(reg2.getRegistryStatus()).includes("sk-"), false);
});

test("Low-confidence audio fallback queue preserves raw clips and enforces HSE role", () => {
  const evalLow = evaluateAudioConfidence({ transcript: "taar", providerConfidence: 0.48, noiseFlag: true });
  assert.equal(evalLow.lowConfidence, true);
  assert.ok(evalLow.reasons.includes("provider_confidence_below_0.75"));
  assert.ok(evalLow.reasons.includes("high_ambient_noise_flagged"));

  const q = createAudioFallbackQueue();
  const added = q.enqueue({
    clipId: "clip-1",
    rawTranscript: "bhara loose",
    confidence: 0.5,
    mimeType: "audio/webm",
    byteLength: 4096,
    clipDataRef: "idb://clip-1",
  });
  assert.equal(added.status, "pending_hse_audio_review");
  assert.equal(q.listPending().length, 1);

  const denied = q.reviewItem("clip-1", { reviewerRole: "worker", decision: "approve_to_draft" });
  assert.equal(denied.ok, false);
  assert.equal(denied.code, "UNAUTHORIZED_ROLE");

  const missingRationale = q.reviewItem("clip-1", { reviewerRole: "hse_officer", decision: "dismiss", rationale: "no" });
  assert.equal(missingRationale.ok, false);
  assert.equal(missingRationale.code, "RATIONALE_REQUIRED");

  const ok = q.reviewItem("clip-1", {
    reviewerRole: "lead_hse_officer",
    reviewerId: "hse@site.ae",
    decision: "approve_to_draft",
    verifiedTranscript: "Loose scaffold bhara at Tower B",
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.item.status, "approved_to_draft");
  assert.equal(ok.item.autoClosure, false);
  assert.equal(q.listPending().length, 0);
});

test("HITL facility-wide trigger gate enforces role, SoD, checklist, and rationale", () => {
  const gate = createFacilityTriggerGate();
  const req = gate.requestTrigger({
    scope: "stop_work_zone",
    siteId: "tower-b",
    summary: "Exposed 11kV cable in Tower B substation",
    requesterId: "worker-1",
    requesterRole: "worker",
  });
  assert.equal(req.ok, true);
  assert.equal(req.trigger.executed, false);
  assert.equal(req.trigger.status, "pending_hse_verification");
  assert.match(req.trigger.manualEmergencyReminder, /997.*998.*999/);

  const badRole = gate.verifyAndApproveTrigger(req.trigger.triggerId, { approverId: "sup-1", approverRole: "supervisor" });
  assert.equal(badRole.code, "UNAUTHORIZED_ROLE");

  const sod = gate.verifyAndApproveTrigger(req.trigger.triggerId, {
    approverId: "worker-1",
    approverRole: "hse_officer",
    rationale: "Trying self approval here",
    checklist: { hazardVerified: true, scopeConfirmed: true, emergencyServicesNotifiedIfActive: true },
  });
  assert.equal(sod.code, "SOD_VIOLATION");

  const badChecklist = gate.verifyAndApproveTrigger(req.trigger.triggerId, {
    approverId: "hse-1",
    approverRole: "hse_officer",
    rationale: "Verified on site by lead officer",
    checklist: { hazardVerified: true, scopeConfirmed: false, emergencyServicesNotifiedIfActive: true },
  });
  assert.equal(badChecklist.code, "CHECKLIST_INCOMPLETE");

  const approved = gate.verifyAndApproveTrigger(req.trigger.triggerId, {
    approverId: "hse-1",
    approverRole: "lead_hse_officer",
    rationale: "Verified energized cable hazard and isolated zone perimeter.",
    checklist: { hazardVerified: true, scopeConfirmed: true, emergencyServicesNotifiedIfActive: true },
  });
  assert.equal(approved.ok, true);
  assert.equal(approved.trigger.status, "approved_ready_for_dispatch");
  assert.equal(approved.trigger.executed, false);
  assert.equal(approved.trigger.autoClosure, false);
});

test("Separate legacy PDF/Excel batch ingestion worker validates, scrubs PII, and neutralizes formulas", async () => {
  const csv = [
    "hazardDescription,siteLocation,priority,dueDate",
    "\"=CMD('calc') loose bhara email test@example.com\",Tower B Level 4,High,2026-12-30",
    "\"=CMD('calc') loose bhara email test@example.com\",Tower B Level 4,High,2026-12-30",
    "short,Tower B,Urgent,not-a-date",
  ].join("\n");

  const res = await runLegacyIngestionInWorker({ format: "csv", content: csv, siteId: "al-maryah-tower" });
  assert.equal(res.ok, true);
  assert.equal(res.stagedCount, 1);
  assert.equal(res.rejectedCount, 2);
  assert.ok(res.stagedRecords[0].hazardDescription.startsWith("'="));
  assert.ok(res.stagedRecords[0].hazardDescription.includes("[REDACTED_EMAIL]"));
  assert.equal(res.stagedRecords[0].stageStatus, "pending_hse_import_approval");
  assert.equal(res.stagedRecords[0].autoClosure, false);

  const xml = `<Table><Row><Cell><Data>hazardDescription</Data></Cell><Cell><Data>siteLocation</Data></Cell><Cell><Data>priority</Data></Cell></Row><Row><Cell><Data>Exposed electrical cable near gate</Data></Cell><Cell><Data>Gate 2</Data></Cell><Cell><Data>Critical</Data></Cell></Row></Table>`;
  const xmlRes = ingestLegacyBatch({ format: "excel_xml", content: xml });
  assert.equal(xmlRes.ok, true);
  assert.equal(xmlRes.stagedCount, 1);
  assert.equal(xmlRes.stagedRecords[0].priority, "Critical");

  const pdfRes = ingestLegacyBatch({ format: "pdf_text", content: "Page 1\nBlocked fire exit door | Tower B Stairwell | Critical | 2026-12-28" });
  assert.equal(pdfRes.ok, true);
  assert.equal(pdfRes.stagedCount, 1);
});

test("Decoupled /api/platform route enforces methods, actions, and HITL flags", async () => {
  const getRes = makeMockRes();
  await platformHandler({ method: "GET", url: "/api/platform?action=adapters", headers: {} }, getRes, { env: {} });
  assert.equal(getRes.statusCode, 200);
  assert.equal(getRes.getJson().autoClosure, false);

  const badMethod = makeMockRes();
  await platformHandler({ method: "DELETE", headers: {} }, badMethod, { env: {} });
  assert.equal(badMethod.statusCode, 405);

  const mapRes = makeMockRes();
  await platformHandler({ method: "POST", headers: {}, body: JSON.stringify({ action: "glossary_map", text: "taar live wire at b1" }) }, mapRes, { env: {} });
  assert.equal(mapRes.statusCode, 200);
  assert.equal(mapRes.getJson().suggestedSeverity, "Critical");

  const analyzeRes = makeMockRes();
  await platformHandler({ method: "POST", headers: {}, body: JSON.stringify({ action: "analyze_modular", reportText: "Missing guardrail on scaffold" }) }, analyzeRes, { env: {} });
  assert.equal(analyzeRes.statusCode, 200);
  assert.equal(analyzeRes.getJson().result.autoClosure, false);
  assert.equal(analyzeRes.getJson().result.needs_human_approval, true);

  // Zero hardcoded API keys across all new files
  const newFiles = [
    "api/platform.mjs",
    "lib/glossary-mapper.mjs",
    "lib/audio-fallback-queue.mjs",
    "lib/facility-trigger-gate.mjs",
    "lib/ai-adapters/base-adapter.mjs",
    "lib/ai-adapters/anthropic-adapter.mjs",
    "lib/ai-adapters/gemini-adapter.mjs",
    "lib/ai-adapters/rule-fallback-adapter.mjs",
    "lib/ai-adapters/registry.mjs",
    "workers/legacy-ingestion-worker.mjs",
    "platform-module.js",
  ];
  for (const rel of newFiles) {
    const src = fs.readFileSync(path.join(__dirname, rel), "utf8");
    assert.equal(/\bsk-[A-Za-z0-9_-]{20,}|\bAIza[0-9A-Za-z_-]{20,}/.test(src), false, `Secret pattern in ${rel}`);
  }
});
