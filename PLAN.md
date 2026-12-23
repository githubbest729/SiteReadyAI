# SiteReady AI / MizanHSE — Implementation Plan for Remaining 30% Autonomy Upgrade

**Status:** Draft — awaiting approval before modifying any application code.  
**Scope:** Decoupled modular orchestrator, strict tool schemas with idempotency/audit/privacy, bounded reflection/verification loop, safety contradiction blocks, and isolated legacy batch worker queue.  
**Rule:** Zero UI/app code changes are made until the user approves this plan and each stop gate passes.

---

## 1. Executive Summary & Current 70% Baseline

### Already Built & Verified in Repo
- **Deterministic safety & governance baseline:**
  - `gate_test.js`: **642 / 642** passing
  - `logic_test.mjs`: **80 / 80** passing
  - `platform_test.mjs`: **6 / 6** passing
  - `verify_role_rollout.mjs`: **OK**
  - Core 5-file shell (`index.html`, `styles.css`, `app.js`, `sw.js`, `region-presets.js`): **740.70 KB / 750 KB**
  - Vercel `api/` functions: **7 / 12** (`agent.mjs`, `analyze.mjs`, `log-error.mjs`, `monitor.mjs`, `platform.mjs`, `transcribe.mjs`, `tts.mjs`)
- **Existing decoupled modules (kept intact):**
  - Glossary rules: `data/glossary-actions.yaml`, `jargon-dictionary.json`, `lib/glossary-mapper.mjs`
  - Modular AI adapters: `lib/ai-adapters/base-adapter.mjs`, `anthropic-adapter.mjs`, `gemini-adapter.mjs`, `rule-fallback-adapter.mjs`, `registry.mjs`
  - Safety queues & gates: `lib/audio-fallback-queue.mjs`, `lib/facility-trigger-gate.mjs`
  - Legacy ingestion worker: `workers/legacy-ingestion-worker.mjs`
  - Backend platform endpoint: `api/platform.mjs`
  - Decoupled client hub: `platform-module.js`, `platform.css` (linked from `demo.html`)

### Protected Invariants (Non-Negotiable)
1. `autoClosure: false` and `needs_human_approval: true` across every adapter, tool, queue, reflection output, and API response.
2. Separation of duties (`approverId !== requesterId` / `verifierId !== requesterId`) on all facility-wide triggers and remediation closures.
3. Manual emergency escalation copy preserved (`997` Civil Defence, `998` Ambulance, `999` Police). Never auto-dispatch hardware, BMS, or emergency services.
4. Zero hardcoded API keys (`ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, Supabase keys read exclusively from `process.env`).
5. Mandatory PII redaction (emails, phone numbers, Emirates IDs `784-...`, passport/badge numbers) before outbound AI calls and audit log persistence.
6. Keep existing `app.js` safety hooks untouched (`rec.onresult`, `reconcileGeolocationPermission`, `captureOptionalGeoTag`, `#siteLocation` GPS leak sanitization, `renderHazardsTable()`, `openHazardDetail()`).
7. Keep core 5-file shell `<= 750 KB` and Vercel `api/` function count `<= 12` (remains **7 / 12** by routing through `api/platform.mjs`).
8. Keep `gate_test.js` (642/642), `logic_test.mjs` (80/80), `platform_test.mjs` (6/6), and `verify_role_rollout.mjs` (OK) green at every stop gate.

### What the Remaining 30% Adds
- A provider-agnostic **Orchestrator Runner** adapter (`native`, optional `LangChain`, optional `AutoGen`) completely decoupled from the UI.
- Four **strictly typed, idempotent, audited, privacy-filtered tools** (`submit_report`, `check_sensor_context`, `route_for_hse_signoff`, `verify_remediation`).
- A **bounded reflection/verification loop** that feeds tool outputs back to the model and deterministically blocks facility-wide actions on low ASR confidence or sensor contradictions.
- A **worker-thread job queue** isolating legacy PDF/Excel batch ingestion from real-time orchestrator turns.

---

## 2. Modular Orchestrator Adapter Design (Decoupled from UI)

```text
  API Caller (/api/platform, action: "orchestrate_autonomy")
                             │
                             ▼
            lib/orchestrator/contracts.mjs
    (OrchestratorRunner interface + hard execution bounds)
      MAX_STEPS=5 | MAX_TOOL_CALLS=6 | MAX_REFLECTION_PASSES=2 | TIMEOUT_MS=8000
                             │
         ┌───────────────────┼───────────────────┐
         ▼                   ▼                   ▼
   native-runner.mjs   langchain-adapter.mjs  autogen-adapter.mjs
  (default, zero-dep)   (optional thin wrap)   (optional thin wrap)
         │                   │                   │
         └───────────────────┴───────────────────┘
                             │
                             ▼
              lib/orchestrator/reflection-loop.mjs
     (feeds sanitized tool outputs back; applies hard blocks)
                             │
          ┌──────────────────┼──────────────────┐
          ▼                  ▼                  ▼
    tool-schemas.mjs   idempotency-store.mjs  audit-logger.mjs
```

### Files to Create
- **`lib/orchestrator/contracts.mjs`**
  - Exports hard execution constants: `MAX_STEPS = 5`, `MAX_TOOL_CALLS = 6`, `MAX_REFLECTION_PASSES = 2`, `TIMEOUT_MS = 8000`.
  - Defines the `OrchestratorRunner` contract:
    - `name`: `"native" | "langchain" | "autogen"`
    - `isAvailable()`: boolean
    - `run({ goal, report, context, idempotencyKey, tools, env })`: returns `{ runId, runner, status, steps, toolTrace, reflections, proposedActions, blockedReasons, clarifyingQuestions, needs_human_approval: true, autoClosure: false, executed: false }`
  - Provides `assertSafetyInvariants(output)` which throws or coerces any illegal attempt to set `autoClosure: true`, `needs_human_approval: false`, or `executed: true`.
- **`lib/orchestrator/native-runner.mjs`** (default zero-dependency runner)
  - Uses existing `lib/ai-adapters/registry.mjs` (`anthropic -> gemini -> rule-fallback`) + `lib/glossary-mapper.mjs`.
  - Executes the bounded plan → tool calls → reflection → HSE sign-off routing flow without introducing heavy runtime dependencies.
- **`lib/orchestrator/langchain-adapter.mjs`** (optional provider-agnostic LangChain adapter)
  - Lazy/optional binding (`isAvailable()` checks whether `@langchain/core` is installed; never breaks default builds when absent).
  - Wraps the exact 4 tool schemas as `StructuredTool` equivalents and enforces `MAX_STEPS`, `MAX_TOOL_CALLS`, `TIMEOUT_MS`, and `assertSafetyInvariants()`.
- **`lib/orchestrator/autogen-adapter.mjs`** (optional AutoGen-compatible runner adapter)
  - Adapts multi-turn tool/message exchanges into the same `OrchestratorRunner` output contract, reusing the exact same reflection loop and deterministic stop gates.
- **`api/platform.mjs`** (minimal additive action — no new Vercel function)
  - Add `action: "orchestrate_autonomy"` selecting `native` (default), `langchain`, or `autogen` runner based on request/env config (falling back to `native` cleanly if optional adapter is unavailable).
  - Vercel function count remains **7 / 12**.

---

## 3. Strict Tool Schemas, Idempotency, Audit Logging & Data Privacy

### Files to Create
- **`lib/orchestrator/tool-schemas.mjs`**
  - JSON Schema definitions + strict runtime input/output validators rejecting unknown fields, oversized strings, invalid enums, and missing `idempotencyKey`:

| Tool | Required Inputs | Optional Inputs | Output & Guarantees |
| --- | --- | --- | --- |
| `submit_report` | `idempotencyKey` (8–128 chars), `siteId`, `rawText` (3–4000 chars), `location`, `modality` (`text \| photo \| voice \| multimodal`) | `asrConfidence` (0–1), `geoTag` (`{ lat, lng, accuracyMeters, capturedAt }`), `photoRef`, `glossaryHints` | Preserves `rawText` untouched; scrubs PII in `sanitizedText`; runs `mapNoisySpeechToActions()`; evaluates `evaluateAudioConfidence()` for voice/multimodal; returns `{ reportId, stageStatus: "intake_recorded", lowConfidenceAudio, glossaryHints, autoClosure: false, needs_human_approval: true }`. |
| `check_sensor_context` | `idempotencyKey`, `siteId`, `zone`, `hazardCategory`, `reportedAt` (ISO-8601) | `sensorProvider` (read-only adapter ref) | **Strictly read-only.** When no live telemetry adapter is configured, returns honest `{ status: "no_telemetry_configured", agreement: "unavailable", readings: [], advisoryOnly: true }` (never fabricates readings). When a test/configured read-only feed returns data, computes `agreement: "corroborated" | "inconclusive" | "contradicted"` plus `contradictions[]`. Never commands IoT/BMS hardware. |
| `route_for_hse_signoff` | `idempotencyKey`, `reportId`, `siteId`, `severity` (`Low \| Medium \| High \| Critical`), `proposedAction`, `requesterId` | `triggerScope` (`stop_work_zone \| site_wide_evacuation_advisory \| emergency_muster_alert \| utility_isolation_advisory`), `asrConfidence`, `sensorAgreement`, `clipMeta` | Delegates to `lib/facility-trigger-gate.mjs` and (when low ASR) `lib/audio-fallback-queue.mjs`. Hard-blocks facility-wide trigger escalation when `asrConfidence < 0.75` or `sensorAgreement === "contradicted"`. Always returns `{ routed: true, status: "pending_hse_verification", executed: false, facilityTriggerBlocked, blockReasons[], manualEmergencyReminder: "997/998/999", autoClosure: false, needs_human_approval: true }`. |
| `verify_remediation` | `idempotencyKey`, `actionId`, `siteId`, `verifierId`, `verifierRole`, `requesterId`, `rationale` (min 12 chars) | `afterPhotoRef`, `gpsStamp` | Enforces authorized HSE role (`UNAUTHORIZED_ROLE`), separation of duties `verifierId !== requesterId` (`SOD_VIOLATION`), and evidence check (`afterPhotoRef` recommended/flagged). Records signed verification receipt; never auto-closes on AI output (`autoClosure: false`, `needs_human_approval: true`). |

- **`lib/orchestrator/idempotency-store.mjs`**
  - In-memory TTL store (default 24h TTL, bounded max size with LRU/expiry pruning) keyed by `${toolName}:${siteId}:${idempotencyKey}`.
  - Duplicate retries return `{ ...storedResult, replay: true }` without re-executing tool side effects or duplicating queue entries.
  - Pluggable storage interface (`get`, `set`, `purgeExpired`) ready for future Redis/Supabase backing without changing tool code.
- **`lib/orchestrator/audit-logger.mjs`**
  - Append-only structured trace logger recording `{ traceId, runId, step, tool, idempotencyKeyHash, actorRole, siteId, status, durationMs, blockReasons, timestamp }`.
  - Enforces **data-privacy safeguards**:
    - Scrubs emails, phone numbers, Emirates IDs (`784-...`), and passport/badge IDs before logging.
    - Never logs raw audio bytes, data URLs, JWT tokens, or API keys.
    - Hashes `idempotencyKey` if it may contain user-derived identifiers.
    - Exposes `getAuditEntries({ runId?, siteId? })` with read-only frozen copies.

---

## 4. Reflection & Verification Loop + Deterministic Safety Blocks

### File to Create
- **`lib/orchestrator/reflection-loop.mjs`**
  - Reads sanitized outputs from completed tool calls (`submit_report`, `check_sensor_context`, `route_for_hse_signoff`) and feeds a compact structured summary back to the orchestrator model for up to `MAX_REFLECTION_PASSES = 2`.
  - Validates every reflected recommendation against the strict tool allowlist and schemas.
  - Enforces **deterministic safety blocks that the LLM cannot override**:
    1. **Low ASR Confidence Block:** If `asrConfidence !== null && asrConfidence < 0.75` or `audioEvaluation.lowConfidence === true`:
       - Sets `facilityTriggerBlocked: true`, appends `"LOW_ASR_CONFIDENCE"` to `blockReasons[]`.
       - Forces raw clip routing into `lib/audio-fallback-queue.mjs` (`pending_hse_audio_review`).
       - Generates clarifying question for manual HSE Officer listening/verification.
    2. **Sensor Contradiction Block:** If `sensorContext.agreement === "contradicted"`:
       - Sets `facilityTriggerBlocked: true`, appends `"SENSOR_CONTRADICTION"` to `blockReasons[]`.
       - Does **not** discard the human report (human hazard report remains preserved for inspection).
       - Appends targeted clarifying question (e.g., verify zone, check sensor fault/offline status, inspect visually).
    3. **Anti-Override & Prompt-Injection Guard:**
       - Strips/blocks any model output attempting `autoClosure: true`, `needs_human_approval: false`, `executed: true`, or calling an unregistered tool (`BLOCKED_UNSAFE_OVERRIDE`).
    4. **Emergency Honesty Reminder:**
       - Preserves UAE `997` / `998` / `999` manual emergency escalation guidance whenever severity is `Critical` or a fire/gas/evacuation scope is referenced.

---

## 5. Isolated Legacy PDF/Excel Batch Ingestion Worker Queue

### File to Create
- **`workers/batch-queue.mjs`**
  - Wraps the existing `workers/legacy-ingestion-worker.mjs` (`runLegacyIngestionInWorker` via `node:worker_threads`) in a strictly isolated sequential job queue (`concurrency = 1`, `MAX_QUEUED_JOBS = 20`) so heavy CSV / Excel XML / PDF text jobs never block real-time hazard intake or orchestrator turns.
  - Enforces validation gate invariants:
    - `MAX_BATCH_BYTES = 2 * 1024 * 1024`, `MAX_BATCH_ROWS = 250`.
    - Formula injection neutralization (`^[=+\-@\t\r]`).
    - Mandatory PII redaction before staging.
    - Deduplication and canonical schema check.
  - Separates `stagedRecords[]` (`stageStatus: "pending_hse_import_approval"`) from `rejectedRows[]` (quarantine report with `rowNumber` and `errors[]`).
  - **Hard isolation rule:** Staged legacy records never auto-invoke `route_for_hse_signoff` for facility-wide triggers and always retain `autoClosure: false`, `needs_human_approval: true`.
  - Wire optional `action: "legacy_batch_enqueue"` / `action: "legacy_batch_status"` in `api/platform.mjs` (keeping Vercel function count at **7 / 12**).

---

## 6. Numbered Implementation Checklist (Files, Tests & Stop Gates)

1. **Create orchestrator contracts & invariant guards**
   - File: `lib/orchestrator/contracts.mjs`
   - Verification: Unit checks for `MAX_STEPS = 5`, `MAX_REFLECTION_PASSES = 2`, `assertSafetyInvariants()` rejecting `autoClosure: true` / `needs_human_approval: false`.
   - **Stop Gate SG-1:** Halt if any contract weakens existing HITL flags or hardcodes secrets.

2. **Create idempotency store & privacy-safe audit logger**
   - Files: `lib/orchestrator/idempotency-store.mjs`, `lib/orchestrator/audit-logger.mjs`
   - Verification: Duplicate key replay test (`replay: true`, zero double execution), TTL expiry purge test, PII/raw-audio/secret redaction test.
   - **Stop Gate SG-2:** Halt if any email, phone, Emirates ID (`784-...`), raw audio URL, or API key pattern appears in audit log entries.

3. **Create strict tool schemas & runtime validators**
   - File: `lib/orchestrator/tool-schemas.mjs`
   - Tools: `submit_report`, `check_sensor_context` (read-only, honest `"unavailable"` default), `route_for_hse_signoff`, `verify_remediation`.
   - Verification: Schema rejection of missing `idempotencyKey`, unknown fields, invalid enums, self-approval (`verifierId === requesterId`), and non-HSE roles.
   - **Stop Gate SG-3:** Halt if `check_sensor_context` fabricates readings when unconfigured or if `verify_remediation` permits self-approval.

4. **Create bounded reflection/verification loop**
   - File: `lib/orchestrator/reflection-loop.mjs`
   - Verification: Test low ASR confidence (`0.42 < 0.75`) blocks facility-wide triggers + queues raw audio; test `sensorAgreement: "contradicted"` blocks facility-wide triggers + emits clarifying questions while preserving human report; test anti-override rejects `autoClosure: true` from simulated compromised LLM output.
   - **Stop Gate SG-4:** Halt if any simulated model output can bypass `LOW_ASR_CONFIDENCE`, `SENSOR_CONTRADICTION`, or `needs_human_approval: true`.

5. **Create modular orchestrator runners**
   - Files: `lib/orchestrator/native-runner.mjs`, `lib/orchestrator/langchain-adapter.mjs`, `lib/orchestrator/autogen-adapter.mjs`
   - Verification: Test `native` runner end-to-end with `anthropic -> gemini -> rule-fallback` chain; test `langchain` and `autogen` adapter contracts via injected mock runners (graceful fallback when optional packages are absent).

6. **Create isolated legacy PDF/Excel batch worker queue**
   - File: `workers/batch-queue.mjs` (wraps existing `workers/legacy-ingestion-worker.mjs`)
   - Verification: Enqueue multiple CSV/Excel XML/PDF text batches concurrently; assert `concurrency === 1` worker isolation, PII scrub, formula neutralization, quarantine report, and zero auto-trigger invocation.

7. **Wire additive actions into existing `/api/platform`**
   - File: `api/platform.mjs` (no new file in `api/` — count stays **7 / 12**)
   - Actions: `orchestrate_autonomy`, `legacy_batch_enqueue`, `legacy_batch_status`.
   - Verification: HTTP contract checks (`405` on bad method, `400` on invalid payload/action, `413` on oversized body, `200` with `autoClosure: false`, `needs_human_approval: true`).
   - **Stop Gate SG-5:** Halt if `api/` file count exceeds 12 or any secret leaks in JSON responses.

8. **Write comprehensive automated test suite**
   - File: `orchestrator_test.mjs`
   - Covers: Contracts, idempotency replay/TTL, audit PII/secret redaction, all 4 tool schemas, reflection loop + low ASR & sensor contradiction blocks, anti-override guard, native/LangChain/AutoGen adapters, isolated `worker_threads` batch queue, `/api/platform` integration, and zero-hardcoded-key scan across all new files.

9. **Run full regression & budget verification**
   - Commands:
     - `node --check app.js` & `node --check platform-module.js`
     - `node gate_test.js` (must remain **642 / 642**)
     - `node --test logic_test.mjs` (must remain **80 / 80**)
     - `node --test platform_test.mjs` (must remain **6 / 6**)
     - `node --test orchestrator_test.mjs` (must pass **100%**)
     - `node verify_role_rollout.mjs` (must output **OK**)
     - Core 5-file shell size check (must remain **<= 750 KB**; currently **740.70 KB**)
     - Vercel `api/` function count check (must remain **<= 12**; **7 / 12**)
   - **Stop Gate SG-6 (Final Approval Gate):** Halt and report any failure, regression, or budget breach immediately. Do not commit or push until all checks pass and user approves.

10. **Optional follow-up (post-approval, separate PR/commit)**
    - Expose read-only orchestrator trace & sensor contradiction warnings in `platform-module.js` (outside the 5-file core shell) only after backend Steps 1–9 pass SG-6.
