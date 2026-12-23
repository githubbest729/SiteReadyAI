/**
 * Decoupled SiteReady AI / MizanHSE Platform Hub Module
 * Adds:
 *  1. In-App Documentation (System Boundaries, Field Reporting Protocols, Escalation Triggers)
 *  2. Low-Confidence Audio Fallback Queue (preserves raw clips locally for HSE review)
 *  3. Live Multilingual Glossary-to-Action Hints inside #hazardModal (preserves raw text)
 *  4. Human-in-the-Loop Verification Gate before facility-wide triggers
 *  5. Separate Legacy PDF/Excel Batch Ingestion Pipeline behind validation gate
 *
 * Strictly advisory: autoClosure: false, needs_human_approval: true.
 */
(function initMizanPlatformHub() {
  if (typeof document === "undefined") return;

  const GLOSSARY_ACTIONS = [
    { term: "bhara", aliases: ["bara", "bhaara", "scaff", "scafold", "skafold"], category: "Working at Height / Fall Hazard", severity: "High", action: "Inspect scaffold planking, guardrails, and green tag before resuming work.", ref: "ADOSH-SF CoP 26.0" },
    { term: "taar", aliases: ["tar", "bijli", "biddyut", "cable", "live wire", "db box"], category: "Electrical Hazard", severity: "Critical", action: "Isolate power via LOTO (CoP 21.0), cordon zone, notify electrician & HSE Officer.", ref: "ADOSH-SF CoP 47.0" },
    { term: "aag", aliases: ["agun", "fire", "smoke", "حريق", "دخان"], category: "Fire & Emergency Access Hazard", severity: "Critical", action: "Active emergency? Evacuate and call 997/998/999 immediately. Log post-event damage.", ref: "Dubai Res. 112/2026" },
    { term: "سقالة", aliases: ["سقاله", "bhar", "scaffold"], category: "Working at Height / Fall Hazard", severity: "High", action: "Stop unverified scaffold work, check toe-boards and harness tie-off points.", ref: "ADOSH-SF CoP 26.0" },
    { term: "كابل مكشوف", aliases: ["كهرباء", "كابل"], category: "Electrical Hazard", severity: "Critical", action: "Barricade exposed cable, apply LOTO isolation, assign licensed electrician.", ref: "ADOSH-SF CoP 47.0" },
    { term: "مخرج طوارئ", aliases: ["blocked exit", "emergency exit"], category: "Fire & Emergency Access Hazard", severity: "Critical", action: "Clear egress obstructions immediately and verify fire doors remain unlocked.", ref: "Dubai Res. 112/2026" },
    { term: "تسرب", aliases: ["spill", "oil spill", "chemical leak", "gas leak", "khabar pani"], category: "Chemical Exposure", severity: "High", action: "Isolate ignition sources, deploy spill containment kit, check SDS.", ref: "ADOSH-SF CoP 53.1" },
    { term: "topi", aliases: ["helmet", "hard hat", "خوذة", "chasmah", "goggles", "juta", "ppe"], category: "PPE Compliance Issue", severity: "Medium", action: "Issue compliant PPE and brief crew during toolbox talk.", ref: "ADOSH-SF CoP 53.1" },
  ];

  const AUDIO_QUEUE_KEY = "mizanhse_audio_fallback_queue_v1";
  const TRIGGER_GATE_KEY = "mizanhse_trigger_gate_v1";
  const ALLOWED_TRIGGER_SCOPES = {
    stop_work_zone: "Zone Stop-Work Order",
    site_wide_evacuation_advisory: "Site-Wide Evacuation Advisory",
    emergency_muster_alert: "Emergency Muster Alert",
    utility_isolation_advisory: "Utility / Power Isolation Advisory",
  };

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function redactPii(text) {
    return String(text || "")
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
      .replace(/\b784[- ]?\d{4}[- ]?\d{7}[- ]?\d\b/g, "[REDACTED_EID]")
      .replace(/\b(passport|emirates\s*id|eid|badge|visa)\s*[:#-]?\s*[A-Z0-9-]{5,18}\b/gi, "$1: [REDACTED_ID]")
      .replace(/(?:\+?\d[\d\s\-().]{7,}\d)/g, "[REDACTED_PHONE]");
  }

  function neutralizeFormula(val) {
    const s = String(val ?? "").trim();
    return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  }

  function isAr() {
    return document.documentElement.lang === "ar" || document.documentElement.dir === "rtl";
  }

  function loadJsonList(key) {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch (_e) {
      return [];
    }
  }

  function saveJsonList(key, list) {
    try {
      localStorage.setItem(key, JSON.stringify(Array.isArray(list) ? list : []));
    } catch (_e) {}
  }

  function mapGlossaryHints(text) {
    const norm = String(text || "").normalize("NFKC").toLowerCase();
    const hits = [];
    for (const entry of GLOSSARY_ACTIONS) {
      const cands = [entry.term].concat(entry.aliases);
      if (cands.some((c) => norm.includes(c.toLowerCase()))) {
        hits.push(entry);
      }
    }
    return hits;
  }

  function getActiveRoleBucket() {
    return String(document.body && document.body.dataset && document.body.dataset.roleBucket || "worker").toLowerCase();
  }

  function isHseOfficer() {
    const b = getActiveRoleBucket();
    return b === "hse_officer" || b === "manager" || b === "admin";
  }

  function getCurrentActorId() {
    const st = document.getElementById("sidebarAuthStatus");
    const txt = st && st.textContent ? st.textContent.replace(/^Signed in as\s*/i, "").trim() : "";
    if (txt) return txt;
    const nameEl = document.getElementById("sidebarOfficerName");
    return (nameEl && nameEl.textContent && nameEl.textContent.trim()) || "local-officer";
  }

  // Client-side mirror of legacy batch validation gate (matches workers/legacy-ingestion-worker.mjs)
  function validateClientBatch(format, content) {
    const raw = String(content || "").trim();
    if (!raw) return { ok: false, message: "Batch content is empty." };
    const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let parsed = [];
    if (format === "csv") {
      const header = (lines[0] || "").split(",").map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_"));
      for (let i = 1; i < lines.length; i++) {
        const vals = lines[i].split(",").map((v) => v.trim().replace(/^"|"$/g, ""));
        const row = {};
        header.forEach((h, idx) => { row[h] = vals[idx] || ""; });
        parsed.push({
          rowNumber: i + 1,
          desc: row.hazard || row.hazard_description || row.hazarddescription || row.description || "",
          loc: row.location || row.site_location || row.sitelocation || row.site || "",
          priority: row.priority || row.severity || "Medium",
          dueDate: row.due_date || row.duedate || "",
        });
      }
    } else if (format === "excel_xml") {
      const rowMatches = raw.match(/<Row\b[^>]*>[\s\S]*?<\/Row>/gi) || [];
      const extract = (rXml) => (rXml.match(/<Data\b[^>]*>([\s\S]*?)<\/Data>/gi) || []).map((c) => c.replace(/<[^>]+>/g, "").trim());
      const header = rowMatches[0] ? extract(rowMatches[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, "_")) : [];
      for (let i = 1; i < rowMatches.length; i++) {
        const vals = extract(rowMatches[i]);
        const row = {};
        header.forEach((h, idx) => { row[h] = vals[idx] || ""; });
        parsed.push({
          rowNumber: i + 1,
          desc: row.hazard || row.hazard_description || row.hazarddescription || row.description || "",
          loc: row.location || row.site_location || row.sitelocation || row.site || "",
          priority: row.priority || row.severity || "Medium",
          dueDate: row.due_date || row.duedate || "",
        });
      }
    } else {
      parsed = lines
        .filter((l) => !/^(page\s+\d+|site\s+inspection\s+report)/i.test(l))
        .map((l, idx) => {
          const p = l.split(/\s*\|\s*|\t+/).map((x) => x.trim());
          return { rowNumber: idx + 1, desc: p[0] || "", loc: p[1] || "Unspecified Legacy Site", priority: p[2] || "Medium", dueDate: p[3] || "" };
        });
    }

    const validPrios = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };
    const staged = [];
    const rejected = [];
    const seen = new Set();

    for (const r of parsed.slice(0, 250)) {
      const errors = [];
      const desc = neutralizeFormula(redactPii(r.desc));
      const loc = neutralizeFormula(redactPii(r.loc));
      const pKey = String(r.priority || "").trim().toLowerCase();
      const prio = validPrios[pKey] || (pKey === "" ? "Medium" : null);
      if (desc.length < 8) errors.push("hazard_description_too_short");
      if (!loc) errors.push("missing_site_location");
      if (!prio) errors.push("invalid_priority");
      if (r.dueDate && Number.isNaN(Date.parse(r.dueDate))) errors.push("invalid_due_date");
      const dKey = `${desc.toLowerCase()}::${loc.toLowerCase()}`;
      if (!errors.length && seen.has(dKey)) errors.push("duplicate_row_in_batch");
      if (errors.length) {
        rejected.push({ rowNumber: r.rowNumber, errors, preview: desc.slice(0, 60) });
      } else {
        seen.add(dKey);
        const hits = mapGlossaryHints(desc);
        staged.push({
          rowNumber: r.rowNumber,
          desc,
          loc,
          priority: prio,
          category: hits[0] ? hits[0].category : "General Site Safety Hazard",
          stageStatus: "pending_hse_import_approval",
          autoClosure: false,
          needs_human_approval: true,
        });
      }
    }
    return { ok: true, staged, rejected };
  }

  let audioQueue = loadJsonList(AUDIO_QUEUE_KEY);
  let triggerRequests = loadJsonList(TRIGGER_GATE_KEY);
  let hubOverlay = null;
  let activeRecorder = null;
  let activeChunks = [];

  function buildHubDom() {
    if (document.getElementById("platformHubOverlay")) return;

    const overlay = document.createElement("div");
    overlay.id = "platformHubOverlay";
    overlay.className = "platform-hub-overlay hidden";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "platformHubTitle");

    overlay.innerHTML = `
      <div class="platform-hub-dialog">
        <div class="platform-hub-header">
          <div>
            <h2 id="platformHubTitle" class="platform-hub-title">Docs &amp; Safety Pipelines</h2>
            <p class="platform-hub-sub">System Boundaries · Field Reporting Protocols · Escalation Triggers · HITL Pipelines</p>
          </div>
          <button type="button" id="closePlatformHubBtn" class="modal-close-btn" aria-label="Close Docs and Safety Pipelines">✕</button>
        </div>

        <div class="platform-hub-tabs" role="tablist" aria-label="Platform hub sections">
          <button type="button" class="platform-tab-btn active" role="tab" aria-selected="true" data-platform-tab="docs">Documentation</button>
          <button type="button" class="platform-tab-btn" role="tab" aria-selected="false" data-platform-tab="audio">Audio Fallback Queue <span id="audioQueueCountBadge" class="platform-badge platform-badge--warn">0</span></button>
          <button type="button" class="platform-tab-btn" role="tab" aria-selected="false" data-platform-tab="triggers">Facility Trigger Gate</button>
          <button type="button" class="platform-tab-btn" role="tab" aria-selected="false" data-platform-tab="batch">Legacy PDF/Excel Worker</button>
        </div>

        <div class="platform-hub-body">
          <!-- TAB 1: IN-APP DOCUMENTATION -->
          <section id="platformDocsTab" class="platform-panel" role="tabpanel">
            <div class="platform-alert">
              <strong>Emergency Notice:</strong> Active fire, gas leak, or earthquake emergency? Evacuate immediately and call UAE Civil Defence (<strong>997</strong>), Ambulance (<strong>998</strong>), or Police (<strong>999</strong>) — or your local emergency number. MizanHSE never dispatches emergency services automatically.
            </div>
            <div class="platform-grid">
              <article class="platform-card">
                <h3>System Boundaries</h3>
                <ul>
                  <li><strong>Advisory AI Only:</strong> Modular adapters (Anthropic, Gemini, deterministic Rule Fallback) draft suggestions; humans decide.</li>
                  <li><strong>Zero Auto-Closure:</strong> <code>autoClosure: false</code> and <code>needs_human_approval: true</code> are enforced across every API and queue.</li>
                  <li><strong>No Autonomous Hardware Control:</strong> No sensor-to-action shutdowns, IoT floor-plan routing, or unguarded dispatch.</li>
                  <li><strong>Privacy &amp; Audio:</strong> PII (emails, phones, Emirates IDs) is scrubbed before outbound AI calls. Opt-in server transcription deletes raw audio immediately; fallback review clips stay device-local.</li>
                  <li><strong>Decoupled Backend:</strong> API routes (<code>/api/analyze</code>, <code>/api/transcribe</code>, <code>/api/platform</code>) isolate provider keys server-side.</li>
                </ul>
              </article>
              <article class="platform-card">
                <h3>Field Reporting Protocols</h3>
                <ul>
                  <li><strong>Multimodal Intake:</strong> Capture hazard reports via text, photo evidence, or EN/AR voice dictation.</li>
                  <li><strong>Location Tagging:</strong> Optional browser GPS <code>geoTag</code> attaches automatically when permitted; manual <code>#siteLocation</code> remains authoritative.</li>
                  <li><strong>Glossary-to-Action Mapping:</strong> JSON/YAML multilingual glossaries normalize noisy speech (EN, AR, HI/UR, BN) into advisory categories and action drafts without altering raw text.</li>
                  <li><strong>Low-Confidence Fallback:</strong> Ambiguous, noisy, or short voice clips are preserved in the Audio Fallback Queue for manual HSE Officer review before draft creation.</li>
                </ul>
              </article>
              <article class="platform-card">
                <h3>Escalation Triggers</h3>
                <ul>
                  <li><strong>Critical / High SLA:</strong> Electrical, fall, fire, and gas/spill risks highlight for priority HSE triage and stop-work review.</li>
                  <li><strong>HITL Facility Gate:</strong> Zone stop-work, muster, evacuation advisories, and utility isolation requests require an authorized HSE Officer, separation of duties (<code>approver !== requester</code>), 3-point checklist, and written rationale.</li>
                  <li><strong>Manual Dispatch:</strong> Approved triggers mark <code>approved_ready_for_dispatch</code> only — site leadership performs real-world execution and 997/998/999 calls.</li>
                  <li><strong>Legacy Batch Gate:</strong> PDF/Excel/CSV imports run through a separate worker pipeline (schema, PII scrub, formula neutralization, dedupe) before HSE import sign-off.</li>
                </ul>
              </article>
            </div>
          </section>

          <!-- TAB 2: LOW-CONFIDENCE AUDIO FALLBACK QUEUE -->
          <section id="platformAudioQueueTab" class="platform-panel hidden" role="tabpanel">
            <div class="platform-card">
              <h3>Record &amp; Queue Low-Confidence Audio Clip (Device-Local Review)</h3>
              <p class="platform-hub-sub" style="margin-bottom:10px;">Preserves raw audio clips locally for HSE Officer review when speech recognition confidence is low or site noise is high. Never auto-approves or uploads raw clips to a permanent server vault.</p>
              <div class="platform-form-row">
                <div class="platform-field">
                  <label for="audioQueueTranscriptInput">Raw transcript / spoken note</label>
                  <input id="audioQueueTranscriptInput" type="text" placeholder="e.g., bhara loose near gen yard..." />
                </div>
                <div class="platform-field" style="flex:0 1 150px;">
                  <label for="audioQueueConfidenceInput">Confidence (0–1)</label>
                  <input id="audioQueueConfidenceInput" type="number" min="0" max="1" step="0.05" value="0.55" />
                </div>
                <button type="button" id="audioQueueRecordBtn" class="btn-outline-subtle" style="min-height:44px;">🎙 Record Clip</button>
                <button type="button" id="audioQueueAddBtn" class="btn-primary" style="min-height:44px;">Queue for HSE Review</button>
              </div>
              <div id="audioQueueStatus" class="platform-hub-sub" style="margin-top:6px;"></div>
            </div>
            <div id="audioQueueList" class="platform-list"></div>
          </section>

          <!-- TAB 3: HITL FACILITY-WIDE TRIGGER GATE -->
          <section id="platformTriggerGateTab" class="platform-panel hidden" role="tabpanel">
            <div class="platform-alert">
              <strong>Mandatory Human-in-the-Loop Gate:</strong> No facility-wide trigger executes automatically. Approver must differ from requester, hold HSE Officer role, complete all 3 checks, and enter a rationale (&ge; 12 chars). Active emergencies still require calling <strong>997 / 998 / 999</strong> directly.
            </div>
            <div class="platform-card">
              <h3>Request Facility-Wide Trigger (Staged for Verification)</h3>
              <div class="platform-form-row">
                <div class="platform-field" style="flex:0 1 240px;">
                  <label for="triggerScopeSelect">Trigger Scope</label>
                  <select id="triggerScopeSelect" aria-label="Facility-wide trigger scope">
                    <option value="stop_work_zone">Zone Stop-Work Order</option>
                    <option value="site_wide_evacuation_advisory">Site-Wide Evacuation Advisory</option>
                    <option value="emergency_muster_alert">Emergency Muster Alert</option>
                    <option value="utility_isolation_advisory">Utility / Power Isolation Advisory</option>
                  </select>
                </div>
                <div class="platform-field">
                  <label for="triggerSummaryInput">Verified Hazard Summary</label>
                  <input id="triggerSummaryInput" type="text" placeholder="e.g., Exposed energized cable at Tower B L4 substation" />
                </div>
                <button type="button" id="submitTriggerRequestBtn" class="btn-primary" style="min-height:44px;">Submit to Verification Gate</button>
              </div>
              <div id="triggerGateStatus" class="platform-hub-sub" style="margin-top:6px;"></div>
            </div>
            <div id="triggerGateList" class="platform-list"></div>
          </section>

          <!-- TAB 4: LEGACY PDF / EXCEL BATCH INGESTION WORKER -->
          <section id="platformBatchIngestTab" class="platform-panel hidden" role="tabpanel">
            <div class="platform-card">
              <h3>Separate Legacy PDF / Excel Batch Ingestion Pipeline</h3>
              <p class="platform-hub-sub" style="margin-bottom:10px;">Runs behind a strict validation gate (2 MB / 250 rows max, PII scrubbing, formula neutralization, schema check, deduplication). Staged rows remain <code>pending_hse_import_approval</code> (<code>autoClosure: false</code>).</p>
              <div class="platform-form-row">
                <div class="platform-field" style="flex:0 1 180px;">
                  <label for="batchFormatSelect">Legacy Format</label>
                  <select id="batchFormatSelect" aria-label="Legacy batch format">
                    <option value="csv">Excel / CSV (.csv)</option>
                    <option value="excel_xml">Excel SpreadsheetML (.xml)</option>
                    <option value="pdf_text">PDF Text Extract (.txt / paste)</option>
                  </select>
                </div>
                <div class="platform-field">
                  <label for="batchFileInput">Upload file (optional)</label>
                  <input id="batchFileInput" type="file" accept=".csv,.xml,.txt,.tsv" />
                </div>
                <button type="button" id="runBatchValidateBtn" class="btn-primary" style="min-height:44px;">Validate &amp; Stage Batch</button>
              </div>
              <div class="platform-field" style="margin-top:8px;">
                <label for="batchContentInput">Batch content (CSV, Excel XML, or pipe-separated PDF text lines)</label>
                <textarea id="batchContentInput" rows="4" placeholder="hazardDescription,siteLocation,priority,dueDate&#10;Loose bhara guardrail on level 4,Tower B — Level 4,High,2026-12-30"></textarea>
              </div>
              <div id="batchIngestStatus" class="platform-hub-sub" style="margin-top:6px;"></div>
            </div>
            <div id="batchIngestResults"></div>
          </section>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
    hubOverlay = overlay;

    // Tab switching
    overlay.querySelectorAll(".platform-tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.getAttribute("data-platform-tab");
        overlay.querySelectorAll(".platform-tab-btn").forEach((b) => {
          const active = b === btn;
          b.classList.toggle("active", active);
          b.setAttribute("aria-selected", String(active));
        });
        overlay.querySelector("#platformDocsTab").classList.toggle("hidden", target !== "docs");
        overlay.querySelector("#platformAudioQueueTab").classList.toggle("hidden", target !== "audio");
        overlay.querySelector("#platformTriggerGateTab").classList.toggle("hidden", target !== "triggers");
        overlay.querySelector("#platformBatchIngestTab").classList.toggle("hidden", target !== "batch");
      });
    });

    overlay.querySelector("#closePlatformHubBtn").addEventListener("click", closeHub);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) closeHub();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && hubOverlay && !hubOverlay.classList.contains("hidden")) {
        closeHub();
      }
    });

    // Audio queue events
    let lastRecordedDataUrl = "";
    let lastRecordedMime = "audio/webm";
    const recBtn = overlay.querySelector("#audioQueueRecordBtn");
    const statusEl = overlay.querySelector("#audioQueueStatus");
    recBtn.addEventListener("click", async () => {
      if (activeRecorder && activeRecorder.state === "recording") {
        activeRecorder.stop();
        recBtn.textContent = "🎙 Record Clip";
        return;
      }
      if (!navigator.mediaDevices || typeof MediaRecorder === "undefined") {
        statusEl.textContent = "MediaRecorder not supported in this browser — you can still queue the transcript text.";
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        activeChunks = [];
        activeRecorder = new MediaRecorder(stream);
        activeRecorder.ondataavailable = (ev) => { if (ev.data && ev.data.size) activeChunks.push(ev.data); };
        activeRecorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(activeChunks, { type: activeRecorder.mimeType || "audio/webm" });
          lastRecordedMime = blob.type || "audio/webm";
          const reader = new FileReader();
          reader.onload = () => {
            lastRecordedDataUrl = typeof reader.result === "string" ? reader.result : "";
            statusEl.textContent = `Raw clip captured locally (${Math.round(blob.size / 1024)} KB). Click "Queue for HSE Review" to preserve.`;
          };
          reader.readAsDataURL(blob);
        };
        activeRecorder.start();
        recBtn.textContent = "⏹ Stop Clip";
        statusEl.textContent = "Recording local clip… press Stop when finished.";
      } catch (_err) {
        statusEl.textContent = "Microphone access unavailable or denied — transcript-only fallback ready.";
      }
    });

    overlay.querySelector("#audioQueueAddBtn").addEventListener("click", () => {
      const text = overlay.querySelector("#audioQueueTranscriptInput").value.trim();
      const conf = Number(overlay.querySelector("#audioQueueConfidenceInput").value);
      const hints = mapGlossaryHints(text);
      const entry = {
        clipId: `aud-${Date.now()}`,
        rawTranscript: text,
        confidence: Number.isFinite(conf) ? Math.max(0, Math.min(1, conf)) : 0.55,
        clipDataUrl: lastRecordedDataUrl,
        mimeType: lastRecordedMime,
        glossaryHints: hitsSummary(hints),
        status: "pending_hse_audio_review",
        createdAt: new Date().toISOString(),
        autoClosure: false,
        needs_human_approval: true,
      };
      audioQueue.unshift(entry);
      saveJsonList(AUDIO_QUEUE_KEY, audioQueue.slice(0, 25));
      lastRecordedDataUrl = "";
      overlay.querySelector("#audioQueueTranscriptInput").value = "";
      statusEl.textContent = "Queued locally for manual HSE Officer review.";
      renderAudioQueue();
    });

    // Trigger gate events
    overlay.querySelector("#submitTriggerRequestBtn").addEventListener("click", () => {
      const scope = overlay.querySelector("#triggerScopeSelect").value;
      const summary = overlay.querySelector("#triggerSummaryInput").value.trim();
      const tStatus = overlay.querySelector("#triggerGateStatus");
      if (summary.length < 8) {
        tStatus.textContent = "Please enter a hazard summary (min 8 characters).";
        return;
      }
      const req = {
        triggerId: `trg-${Date.now()}`,
        scope,
        summary,
        requesterId: getCurrentActorId(),
        status: "pending_hse_verification",
        executed: false,
        createdAt: new Date().toISOString(),
        autoClosure: false,
        needs_human_approval: true,
      };
      triggerRequests.unshift(req);
      saveJsonList(TRIGGER_GATE_KEY, triggerRequests.slice(0, 25));
      overlay.querySelector("#triggerSummaryInput").value = "";
      tStatus.textContent = "Trigger staged as pending_hse_verification. Requires HSE Officer approval + 3-point checklist.";
      renderTriggerGate();
    });

    // Batch ingestion events
    overlay.querySelector("#batchFileInput").addEventListener("change", (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        overlay.querySelector("#batchContentInput").value = String(reader.result || "");
        if (/\.xml$/i.test(file.name)) overlay.querySelector("#batchFormatSelect").value = "excel_xml";
        else if (/\.csv$/i.test(file.name)) overlay.querySelector("#batchFormatSelect").value = "csv";
        else overlay.querySelector("#batchFormatSelect").value = "pdf_text";
      };
      reader.readAsText(file);
    });

    overlay.querySelector("#runBatchValidateBtn").addEventListener("click", () => {
      const fmt = overlay.querySelector("#batchFormatSelect").value;
      const content = overlay.querySelector("#batchContentInput").value;
      const res = validateClientBatch(fmt, content);
      const bStatus = overlay.querySelector("#batchIngestStatus");
      const outEl = overlay.querySelector("#batchIngestResults");
      if (!res.ok) {
        bStatus.textContent = res.message;
        outEl.innerHTML = "";
        return;
      }
      bStatus.textContent = `Validation Gate: ${res.staged.length} staged (pending_hse_import_approval) · ${res.rejected.length} rejected. autoClosure: false.`;
      let html = "";
      if (res.staged.length) {
        html += `<div class="platform-table-wrap"><table class="platform-table"><thead><tr><th>Row</th><th>Hazard (PII Redacted)</th><th>Location</th><th>Priority</th><th>Suggested Category</th><th>Status</th></tr></thead><tbody>`;
        for (const s of res.staged) {
          html += `<tr><td>${s.rowNumber}</td><td>${esc(s.desc)}</td><td>${esc(s.loc)}</td><td>${esc(s.priority)}</td><td>${esc(s.category)}</td><td><span class="platform-badge platform-badge--ok">${esc(s.stageStatus)}</span></td></tr>`;
        }
        html += `</tbody></table></div>`;
      }
      if (res.rejected.length) {
        html += `<div class="platform-table-wrap" style="margin-top:8px;"><table class="platform-table"><thead><tr><th>Row</th><th>Rejected Reasons</th><th>Preview</th></tr></thead><tbody>`;
        for (const r of res.rejected) {
          html += `<tr><td>${r.rowNumber}</td><td><span class="platform-badge platform-badge--err">${esc(r.errors.join(", "))}</span></td><td>${esc(r.preview)}</td></tr>`;
        }
        html += `</tbody></table></div>`;
      }
      outEl.innerHTML = html;
    });

    renderAudioQueue();
    renderTriggerGate();
  }

  function hitsSummary(hits) {
    return hits.map((h) => ({ term: h.term, category: h.category, severity: h.severity, action: h.action, ref: h.ref }));
  }

  function renderAudioQueue() {
    const badge = document.getElementById("audioQueueCountBadge");
    const pendingCount = audioQueue.filter((it) => it.status === "pending_hse_audio_review").length;
    if (badge) badge.textContent = String(pendingCount);
    const listEl = document.getElementById("audioQueueList");
    if (!listEl) return;
    if (!audioQueue.length) {
      listEl.innerHTML = `<div class="platform-card"><p class="platform-hub-sub">No low-confidence audio clips queued right now.</p></div>`;
      return;
    }
    listEl.innerHTML = audioQueue.map((item) => {
      const badgeCls = item.status === "approved_to_draft" ? "platform-badge--ok" : (item.status === "dismissed" ? "platform-badge--err" : "platform-badge--warn");
      const hintsHtml = (item.glossaryHints || []).map((h) => `<li><strong>${esc(h.term)}</strong> → ${esc(h.category)} (${esc(h.ref)}): ${esc(h.action)}</li>`).join("");
      return `
        <div class="platform-item" data-clip-id="${esc(item.clipId)}">
          <div class="platform-item-head">
            <span><strong>${esc(item.clipId)}</strong> · Confidence: ${esc(item.confidence)}</span>
            <span class="platform-badge ${badgeCls}">${esc(item.status)}</span>
          </div>
          <div>Raw transcript: <bdi dir="auto">${esc(item.rawTranscript || "(empty — audio clip preserved)")}</bdi></div>
          ${item.clipDataUrl ? `<audio controls src="${esc(item.clipDataUrl)}" style="width:100%;max-width:420px;"></audio>` : ""}
          ${hintsHtml ? `<ul style="margin:4px 0 0;padding-inline-start:18px;font-size:12.5px;">${hintsHtml}</ul>` : ""}
          ${item.status === "pending_hse_audio_review" ? `
            <div class="platform-form-row" style="margin-top:4px;">
              <button type="button" class="btn-primary js-audio-approve" data-clip-id="${esc(item.clipId)}" style="min-height:38px;">Verify &amp; Fill Draft</button>
              <button type="button" class="btn-outline-subtle js-audio-dismiss" data-clip-id="${esc(item.clipId)}" style="min-height:38px;">Dismiss</button>
            </div>
          ` : `<div class="platform-hub-sub">Reviewed by ${esc(item.reviewedBy || "HSE Officer")} · ${esc(item.rationale || "")}</div>`}
        </div>
      `;
    }).join("");

    listEl.querySelectorAll(".js-audio-approve").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-clip-id");
        const rec = audioQueue.find((x) => x.clipId === id);
        if (!rec) return;
        if (!isHseOfficer()) {
          alert("Only an authorized HSE Officer may verify queued audio clips.");
          return;
        }
        rec.status = "approved_to_draft";
        rec.reviewedBy = getCurrentActorId();
        rec.rationale = "Verified and loaded into hazard report draft.";
        saveJsonList(AUDIO_QUEUE_KEY, audioQueue);
        renderAudioQueue();
        const desc = document.getElementById("hazardDescription");
        if (desc && rec.rawTranscript) {
          desc.value = rec.rawTranscript;
          desc.dispatchEvent(new Event("input", { bubbles: true }));
        }
        closeHub();
        const openBtn = document.getElementById("openModalBtn");
        if (openBtn) openBtn.click();
      });
    });

    listEl.querySelectorAll(".js-audio-dismiss").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-clip-id");
        const rec = audioQueue.find((x) => x.clipId === id);
        if (!rec) return;
        if (!isHseOfficer()) {
          alert("Only an authorized HSE Officer may dismiss queued audio clips.");
          return;
        }
        rec.status = "dismissed";
        rec.reviewedBy = getCurrentActorId();
        rec.rationale = "Dismissed after manual audio review.";
        saveJsonList(AUDIO_QUEUE_KEY, audioQueue);
        renderAudioQueue();
      });
    });
  }

  function renderTriggerGate() {
    const listEl = document.getElementById("triggerGateList");
    if (!listEl) return;
    if (!triggerRequests.length) {
      listEl.innerHTML = `<div class="platform-card"><p class="platform-hub-sub">No facility-wide triggers awaiting HSE verification.</p></div>`;
      return;
    }
    listEl.innerHTML = triggerRequests.map((tr) => {
      const badgeCls = tr.status === "approved_ready_for_dispatch" ? "platform-badge--ok" : (tr.status === "rejected" ? "platform-badge--err" : "platform-badge--warn");
      return `
        <div class="platform-item" data-trigger-id="${esc(tr.triggerId)}">
          <div class="platform-item-head">
            <span><strong>${esc(ALLOWED_TRIGGER_SCOPES[tr.scope] || tr.scope)}</strong> · Requester: ${esc(tr.requesterId)}</span>
            <span class="platform-badge ${badgeCls}">${esc(tr.status)}</span>
          </div>
          <div>${esc(tr.summary)}</div>
          ${tr.status === "pending_hse_verification" ? `
            <div class="platform-check-list">
              <label><input type="checkbox" class="js-chk-hazard" /> Hazard visually/verbally verified on site</label>
              <label><input type="checkbox" class="js-chk-scope" /> Affected facility zone/scope confirmed</label>
              <label><input type="checkbox" class="js-chk-997" /> Active emergencies escalated manually via 997 / 998 / 999</label>
            </div>
            <div class="platform-form-row">
              <div class="platform-field">
                <label>HSE Verification Rationale (min 12 chars)</label>
                <input type="text" class="js-trg-rationale" placeholder="Reason for authorizing or rejecting trigger..." />
              </div>
              <button type="button" class="btn-primary js-trg-approve" data-trigger-id="${esc(tr.triggerId)}" style="min-height:38px;">Verify &amp; Authorize</button>
              <button type="button" class="btn-outline-subtle js-trg-reject" data-trigger-id="${esc(tr.triggerId)}" style="min-height:38px;">Reject</button>
            </div>
          ` : `<div class="platform-hub-sub">Verified by ${esc(tr.verifiedBy || "HSE Officer")} · ${esc(tr.rationale || "")} · executed: false (manual dispatch only)</div>`}
        </div>
      `;
    }).join("");

    listEl.querySelectorAll(".js-trg-approve").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-trigger-id");
        const card = btn.closest(".platform-item");
        const tr = triggerRequests.find((x) => x.triggerId === id);
        if (!tr || !card) return;
        const st = document.getElementById("triggerGateStatus");
        if (!isHseOfficer()) {
          st.textContent = "Blocked: Only an authorized HSE Officer can approve facility-wide triggers.";
          return;
        }
        const approver = getCurrentActorId();
        if (approver.toLowerCase() === String(tr.requesterId).toLowerCase()) {
          st.textContent = "Blocked (Separation of Duties): Approver cannot be the same user who requested the trigger.";
          return;
        }
        const c1 = card.querySelector(".js-chk-hazard")?.checked;
        const c2 = card.querySelector(".js-chk-scope")?.checked;
        const c3 = card.querySelector(".js-chk-997")?.checked;
        const rationale = card.querySelector(".js-trg-rationale")?.value.trim() || "";
        if (!c1 || !c2 || !c3) {
          st.textContent = "Blocked: Complete all 3 HSE verification checks before authorizing.";
          return;
        }
        if (rationale.length < 12) {
          st.textContent = "Blocked: Verification rationale must be at least 12 characters.";
          return;
        }
        tr.status = "approved_ready_for_dispatch";
        tr.executed = false;
        tr.verifiedBy = approver;
        tr.rationale = rationale;
        saveJsonList(TRIGGER_GATE_KEY, triggerRequests);
        st.textContent = "Trigger verified and marked approved_ready_for_dispatch (manual execution only).";
        renderTriggerGate();
      });
    });

    listEl.querySelectorAll(".js-trg-reject").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-trigger-id");
        const card = btn.closest(".platform-item");
        const tr = triggerRequests.find((x) => x.triggerId === id);
        if (!tr || !card) return;
        const rationale = card.querySelector(".js-trg-rationale")?.value.trim() || "Rejected by HSE Officer";
        tr.status = "rejected";
        tr.verifiedBy = getCurrentActorId();
        tr.rationale = rationale;
        saveJsonList(TRIGGER_GATE_KEY, triggerRequests);
        renderTriggerGate();
      });
    });
  }

  function openHub(tabName = "docs") {
    buildHubDom();
    hubOverlay.classList.remove("hidden");
    const targetBtn = hubOverlay.querySelector(`[data-platform-tab="${tabName}"]`);
    if (targetBtn) targetBtn.click();
    hubOverlay.querySelector("#closePlatformHubBtn")?.focus();
  }

  function closeHub() {
    if (hubOverlay) hubOverlay.classList.add("hidden");
    document.getElementById("openPlatformHubBtn")?.focus();
  }

  function attachHeaderButton() {
    const actions = document.querySelector(".page-actions");
    if (!actions || document.getElementById("openPlatformHubBtn")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "openPlatformHubBtn";
    btn.className = "btn-outline-subtle platform-hub-trigger";
    btn.textContent = isAr() ? "الوثائق والمسارات" : "Docs & Pipelines";
    btn.setAttribute("aria-label", "Open System Documentation and Safety Pipelines");
    btn.addEventListener("click", () => openHub("docs"));
    const reportBtn = document.getElementById("openModalBtn");
    actions.insertBefore(btn, reportBtn || null);
  }

  function attachGlossaryHintsToModal() {
    const desc = document.getElementById("hazardDescription");
    if (!desc || document.getElementById("platformGlossaryHint")) return;
    const hint = document.createElement("div");
    hint.id = "platformGlossaryHint";
    hint.className = "platform-glossary-hint hidden";
    hint.setAttribute("aria-live", "polite");
    desc.insertAdjacentElement("afterend", hint);

    const update = () => {
      const hits = mapGlossaryHints(desc.value);
      if (!hits.length) {
        hint.classList.add("hidden");
        hint.textContent = "";
        return;
      }
      hint.classList.remove("hidden");
      hint.innerHTML = `<strong>Glossary Action Hint (advisory — raw text preserved):</strong> ` +
        hits.slice(0, 2).map((h) => `${esc(h.term)} → ${esc(h.category)} [${esc(h.severity)}, ${esc(h.ref)}]`).join(" · ");
    };
    desc.addEventListener("input", update);
    desc.addEventListener("change", update);
  }

  function init() {
    attachHeaderButton();
    attachGlossaryHintsToModal();
    const langBtn = document.getElementById("languageToggleBtn");
    if (langBtn) {
      langBtn.addEventListener("click", () => {
        setTimeout(() => {
          const b = document.getElementById("openPlatformHubBtn");
          if (b) b.textContent = isAr() ? "الوثائق والمسارات" : "Docs & Pipelines";
        }, 20);
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  window.MizanPlatformHub = { openHub, closeHub, mapGlossaryHints, validateClientBatch };
})();
