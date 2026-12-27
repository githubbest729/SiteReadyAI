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
            <h2 id="platformHubTitle" class="platform-hub-title">Help &amp; Safety Tools</h2>
            <p class="platform-hub-sub">What this app does · How to report · When to call for help</p>
          </div>
          <button type="button" id="closePlatformHubBtn" class="modal-close-btn" aria-label="Close Help and Safety Tools">✕</button>
        </div>

        <div class="platform-hub-tabs" role="tablist" aria-label="Help and safety tool sections">
          <button type="button" class="platform-tab-btn active" role="tab" aria-selected="true" data-platform-tab="docs">Safety Rules &amp; Help</button>
          <button type="button" class="platform-tab-btn" role="tab" aria-selected="false" data-platform-tab="audio">Unclear Voice Notes <span id="audioQueueCountBadge" class="platform-badge platform-badge--warn">0</span></button>
          <button type="button" class="platform-tab-btn" role="tab" aria-selected="false" data-platform-tab="triggers">Site-Wide Alerts</button>
          <button type="button" class="platform-tab-btn" role="tab" aria-selected="false" data-platform-tab="batch">Upload Old Files</button>
        </div>

        <div class="platform-hub-body">
          <!-- TAB 1: SAFETY RULES & HELP -->
          <section id="platformDocsTab" class="platform-panel" role="tabpanel">
            <div class="platform-alert">
              <strong>Emergency?</strong> If there is a fire, gas leak, or earthquake right now, leave the area immediately. Call Civil Defence (<strong>997</strong>), Ambulance (<strong>998</strong>), or Police (<strong>999</strong>) — or your local emergency number. This app never calls emergency services for you.
            </div>
            <div class="platform-grid">
              <article class="platform-card">
                <h3>What This App Can &amp; Cannot Do</h3>
                <ul>
                  <li><strong>Suggestions Only:</strong> Smart tips help draft reports, but a real person always decides what to do.</li>
                  <li><strong>No Automatic Closing:</strong> A safety officer must check and close every report by hand.</li>
                  <li><strong>No Automatic Alarms:</strong> This app never shuts off machines, changes maps, or calls emergency services.</li>
                  <li><strong>Your Privacy:</strong> Emails, phone numbers, and ID numbers are hidden before text is checked. Saved voice notes stay on this phone or computer.</li>
                  <li><strong>Works Offline:</strong> Even without internet, simple safety rules still help check your report.</li>
                </ul>
              </article>
              <article class="platform-card">
                <h3>How to Report a Hazard</h3>
                <ul>
                  <li><strong>Pick How You Report:</strong> Type a short note, add a photo, or speak in English or Arabic.</li>
                  <li><strong>Add the Place:</strong> Phone location can help fill in the spot, but always type the exact area name if you can.</li>
                  <li><strong>Everyday Site Words:</strong> Common words in English, Arabic, Hindi, Urdu, and Bengali are matched to helpful safety tips. Your original note stays the same.</li>
                  <li><strong>Noisy or Unclear Audio:</strong> If a voice note is hard to hear, save it in <strong>Unclear Voice Notes</strong> so a safety officer can listen to it first.</li>
                </ul>
              </article>
              <article class="platform-card">
                <h3>When to Stop Work &amp; Call Help</h3>
                <ul>
                  <li><strong>Serious Risks First:</strong> Live wires, fall risks, fires, and gas or chemical leaks are marked urgent for the safety team.</li>
                  <li><strong>Site-Wide Alerts Need Two People:</strong> Asking to stop a zone or clear a site needs a different safety officer to check 3 safety boxes and write a short reason.</li>
                  <li><strong>Real Calls Are Always Manual:</strong> Approving an alert marks it ready only. Site leaders make the real call and dial 997 / 998 / 999 when needed.</li>
                  <li><strong>Old Files Are Checked First:</strong> Uploaded spreadsheets or lists are checked for errors and hidden personal details before an officer adds them.</li>
                </ul>
              </article>
            </div>
          </section>

          <!-- TAB 2: UNCLEAR VOICE NOTES -->
          <section id="platformAudioQueueTab" class="platform-panel hidden" role="tabpanel">
            <div class="platform-card">
              <h3>Save a Hard-to-Hear Voice Note</h3>
              <p class="platform-hub-sub" style="margin-bottom:10px;">If the site is loud or the words look wrong, save your voice note here. It stays on this device so a safety officer can listen before adding a report.</p>
              <div class="platform-form-row">
                <div class="platform-field">
                  <label for="audioQueueTranscriptInput">What was said (even if messy)</label>
                  <input id="audioQueueTranscriptInput" type="text" placeholder="e.g., bhara loose near gen yard..." />
                </div>
                <div class="platform-field" style="flex:0 1 220px;">
                  <label for="audioQueueConfidenceInput">How clear? (0 = noisy, 1 = clear)</label>
                  <input id="audioQueueConfidenceInput" type="number" min="0" max="1" step="0.05" value="0.55" />
                </div>
                <button type="button" id="audioQueueRecordBtn" class="btn-outline-subtle">🎙 Record Note</button>
                <button type="button" id="audioQueueAddBtn" class="btn-primary">Send for Officer Check</button>
              </div>
              <div id="audioQueueStatus" class="platform-hub-sub" style="margin-top:6px;"></div>
            </div>
            <div id="audioQueueList" class="platform-list"></div>
          </section>

          <!-- TAB 3: SITE-WIDE ALERTS -->
          <section id="platformTriggerGateTab" class="platform-panel hidden" role="tabpanel">
            <div class="platform-alert">
              <strong>Officer Check Required:</strong> Nothing sends automatically. A different safety officer must check all 3 boxes and write a short reason before an alert is ready. In a real emergency, call <strong>997 / 998 / 999</strong> right away.
            </div>
            <div class="platform-card">
              <h3>Ask for a Site-Wide Alert</h3>
              <div class="platform-form-row">
                <div class="platform-field" style="flex:0 1 240px;">
                  <label for="triggerScopeSelect">Type of Alert</label>
                  <select id="triggerScopeSelect" aria-label="Type of site-wide alert">
                    <option value="stop_work_zone">Stop Work in One Area</option>
                    <option value="site_wide_evacuation_advisory">Leave the Site Warning</option>
                    <option value="emergency_muster_alert">Go to Assembly Point</option>
                    <option value="utility_isolation_advisory">Shut Off Power or Water</option>
                  </select>
                </div>
                <div class="platform-field">
                  <label for="triggerSummaryInput">What is the danger?</label>
                  <input id="triggerSummaryInput" type="text" placeholder="e.g., Live cable on floor at Tower B Level 4" />
                </div>
                <button type="button" id="submitTriggerRequestBtn" class="btn-primary">Send for Officer Check</button>
              </div>
              <div id="triggerGateStatus" class="platform-hub-sub" style="margin-top:6px;"></div>
            </div>
            <div id="triggerGateList" class="platform-list"></div>
          </section>

          <!-- TAB 4: UPLOAD OLD FILES -->
          <section id="platformBatchIngestTab" class="platform-panel hidden" role="tabpanel">
            <div class="platform-card">
              <h3>Upload Old Safety Lists</h3>
              <p class="platform-hub-sub" style="margin-bottom:10px;">Upload old spreadsheet or text lists (up to 2 MB or 250 lines). Personal details are hidden, bad lines are flagged, duplicates are skipped, and a safety officer checks every item first.</p>
              <div class="platform-form-row">
                <div class="platform-field" style="flex:0 1 180px;">
                  <label for="batchFormatSelect">File Type</label>
                  <select id="batchFormatSelect" aria-label="File type">
                    <option value="csv">Spreadsheet (.csv)</option>
                    <option value="excel_xml">Excel XML (.xml)</option>
                    <option value="pdf_text">Copied PDF Text (.txt)</option>
                  </select>
                </div>
                <div class="platform-field">
                  <label for="batchFileInput">Choose a file (optional)</label>
                  <input id="batchFileInput" type="file" accept=".csv,.xml,.txt,.tsv" />
                </div>
                <button type="button" id="runBatchValidateBtn" class="btn-primary">Check File</button>
              </div>
              <div class="platform-field" style="margin-top:8px;">
                <label for="batchContentInput">Or paste your list below</label>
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
      if (!hubOverlay || hubOverlay.classList.contains("hidden")) return;
      if (e.key === "Escape") {
        closeHub();
        return;
      }
      if (e.key === "Tab") {
        const dialog = hubOverlay.querySelector(".platform-hub-dialog");
        if (!dialog) return;
        const focusables = Array.from(
          dialog.querySelectorAll('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')
        ).filter((el) => el.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });

    const tabBtns = Array.from(overlay.querySelectorAll('[role="tablist"] .platform-tab-btn'));
    tabBtns.forEach((tb, idx) => {
      tb.addEventListener("keydown", (e) => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        e.preventDefault();
        const dir = e.key === "ArrowRight" ? 1 : -1;
        const next = tabBtns[(idx + dir + tabBtns.length) % tabBtns.length];
        if (next) {
          next.focus();
          next.click();
        }
      });
    });

    // Audio queue events
    let lastRecordedDataUrl = "";
    let lastRecordedMime = "audio/webm";
    const recBtn = overlay.querySelector("#audioQueueRecordBtn");
    const statusEl = overlay.querySelector("#audioQueueStatus");
    recBtn.addEventListener("click", async () => {
      if (activeRecorder && activeRecorder.state === "recording") {
        activeRecorder.stop();
        recBtn.textContent = "🎙 Record Note";
        return;
      }
      if (!navigator.mediaDevices || typeof MediaRecorder === "undefined") {
        statusEl.textContent = "This browser cannot record voice. You can still type your note above.";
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
            statusEl.textContent = `Voice note saved here (${Math.round(blob.size / 1024)} KB). Click "Send for Officer Check" to keep it.`;
          };
          reader.readAsDataURL(blob);
        };
        activeRecorder.start();
        recBtn.textContent = "⏹ Stop Recording";
        statusEl.textContent = "Recording… click Stop when done.";
      } catch (_err) {
        statusEl.textContent = "Microphone is blocked or not available. You can still type your note above.";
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
      statusEl.textContent = "Saved on this device for a safety officer to listen to.";
      renderAudioQueue();
    });

    // Trigger gate events
    overlay.querySelector("#submitTriggerRequestBtn").addEventListener("click", () => {
      const scope = overlay.querySelector("#triggerScopeSelect").value;
      const summary = overlay.querySelector("#triggerSummaryInput").value.trim();
      const tStatus = overlay.querySelector("#triggerGateStatus");
      if (summary.length < 8) {
        tStatus.textContent = "Please write a short description of the danger first.";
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
      tStatus.textContent = "Alert sent. A different safety officer must check all 3 boxes and approve it.";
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
      bStatus.textContent = `File checked: ${res.staged.length} ready for officer check · ${res.rejected.length} skipped due to errors.`;
      let html = "";
      if (res.staged.length) {
        html += `<div class="platform-table-wrap"><table class="platform-table"><thead><tr><th>Line</th><th>Hazard (private info hidden)</th><th>Place</th><th>Priority</th><th>Type</th><th>Status</th></tr></thead><tbody>`;
        for (const s of res.staged) {
          html += `<tr><td>${s.rowNumber}</td><td>${esc(s.desc)}</td><td>${esc(s.loc)}</td><td>${esc(s.priority)}</td><td>${esc(s.category)}</td><td><span class="platform-badge platform-badge--ok">Waiting for Officer</span></td></tr>`;
        }
        html += `</tbody></table></div>`;
      }
      if (res.rejected.length) {
        html += `<div class="platform-table-wrap" style="margin-top:8px;"><table class="platform-table"><thead><tr><th>Line</th><th>Problem</th><th>Text</th></tr></thead><tbody>`;
        for (const r of res.rejected) {
          html += `<tr><td>${r.rowNumber}</td><td><span class="platform-badge platform-badge--err">${esc(r.errors.join(", ").replace(/_/g, " "))}</span></td><td>${esc(r.preview)}</td></tr>`;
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
      listEl.innerHTML = `<div class="platform-card"><p class="platform-hub-sub">No unclear voice notes waiting right now.</p></div>`;
      return;
    }
    const audioStatusLabel = (st) => st === "approved_to_draft" ? "Added to Draft" : (st === "dismissed" ? "Dismissed" : "Waiting for Officer");
    listEl.innerHTML = audioQueue.map((item) => {
      const badgeCls = item.status === "approved_to_draft" ? "platform-badge--ok" : (item.status === "dismissed" ? "platform-badge--err" : "platform-badge--warn");
      const hintsHtml = (item.glossaryHints || []).map((h) => `<li><strong>${esc(h.term)}</strong> → ${esc(h.category)} (${esc(h.ref)}): ${esc(h.action)}</li>`).join("");
      return `
        <div class="platform-item" data-clip-id="${esc(item.clipId)}">
          <div class="platform-item-head">
            <span><strong>Voice Note</strong> · Clarity: ${esc(item.confidence)}</span>
            <span class="platform-badge ${badgeCls}">${esc(audioStatusLabel(item.status))}</span>
          </div>
          <div>Saved words: <bdi dir="auto">${esc(item.rawTranscript || "(empty — voice recording saved)")}</bdi></div>
          ${item.clipDataUrl ? `<audio controls src="${esc(item.clipDataUrl)}" style="width:100%;max-width:420px;"></audio>` : ""}
          ${hintsHtml ? `<ul style="margin:4px 0 0;padding-inline-start:18px;font-size:12.5px;">${hintsHtml}</ul>` : ""}
          ${item.status === "pending_hse_audio_review" ? `
            <div class="platform-form-row" style="margin-top:4px;">
              <button type="button" class="btn-primary js-audio-approve" data-clip-id="${esc(item.clipId)}">Use in Report</button>
              <button type="button" class="btn-outline-subtle js-audio-dismiss" data-clip-id="${esc(item.clipId)}">Ignore Note</button>
            </div>
          ` : `<div class="platform-hub-sub">Checked by ${esc(item.reviewedBy || "Safety Officer")} · ${esc(item.rationale || "")}</div>`}
        </div>
      `;
    }).join("");

    listEl.querySelectorAll(".js-audio-approve").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-clip-id");
        const rec = audioQueue.find((x) => x.clipId === id);
        if (!rec) return;
        if (!isHseOfficer()) {
          alert("Only a safety officer can approve voice notes.");
          return;
        }
        rec.status = "approved_to_draft";
        rec.reviewedBy = getCurrentActorId();
        rec.rationale = "Checked and copied into a hazard report.";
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
          alert("Only a safety officer can remove voice notes.");
          return;
        }
        rec.status = "dismissed";
        rec.reviewedBy = getCurrentActorId();
        rec.rationale = "Removed after listening.";
        saveJsonList(AUDIO_QUEUE_KEY, audioQueue);
        renderAudioQueue();
      });
    });
  }

  function renderTriggerGate() {
    const listEl = document.getElementById("triggerGateList");
    if (!listEl) return;
    if (!triggerRequests.length) {
      listEl.innerHTML = `<div class="platform-card"><p class="platform-hub-sub">No site-wide alerts waiting right now.</p></div>`;
      return;
    }
    const triggerStatusLabel = (st) => st === "approved_ready_for_dispatch" ? "Ready for Manual Action" : (st === "rejected" ? "Rejected" : "Waiting for Officer");
    listEl.innerHTML = triggerRequests.map((tr) => {
      const badgeCls = tr.status === "approved_ready_for_dispatch" ? "platform-badge--ok" : (tr.status === "rejected" ? "platform-badge--err" : "platform-badge--warn");
      return `
        <div class="platform-item" data-trigger-id="${esc(tr.triggerId)}">
          <div class="platform-item-head">
            <span><strong>${esc(ALLOWED_TRIGGER_SCOPES[tr.scope] || tr.scope)}</strong> · Asked by: ${esc(tr.requesterId)}</span>
            <span class="platform-badge ${badgeCls}">${esc(triggerStatusLabel(tr.status))}</span>
          </div>
          <div>${esc(tr.summary)}</div>
          ${tr.status === "pending_hse_verification" ? `
            <div class="platform-check-list">
              <label><input type="checkbox" class="js-chk-hazard" /> I checked this danger in person or by radio</label>
              <label><input type="checkbox" class="js-chk-scope" /> I confirmed which area is affected</label>
              <label><input type="checkbox" class="js-chk-997" /> If urgent, I called 997 / 998 / 999 myself</label>
            </div>
            <div class="platform-form-row">
              <div class="platform-field">
                <label>Short reason (at least 12 letters)</label>
                <input type="text" class="js-trg-rationale" placeholder="Write why you approve or reject this alert..." />
              </div>
              <button type="button" class="btn-primary js-trg-approve" data-trigger-id="${esc(tr.triggerId)}">Approve Alert</button>
              <button type="button" class="btn-outline-subtle js-trg-reject" data-trigger-id="${esc(tr.triggerId)}">Reject</button>
            </div>
          ` : `<div class="platform-hub-sub">Checked by ${esc(tr.verifiedBy || "Safety Officer")} · ${esc(tr.rationale || "")} · No automatic alarm sent</div>`}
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
          st.textContent = "Only a safety officer can approve site-wide alerts.";
          return;
        }
        const approver = getCurrentActorId();
        if (approver.toLowerCase() === String(tr.requesterId).toLowerCase()) {
          st.textContent = "A different safety officer must approve this alert.";
          return;
        }
        const c1 = card.querySelector(".js-chk-hazard")?.checked;
        const c2 = card.querySelector(".js-chk-scope")?.checked;
        const c3 = card.querySelector(".js-chk-997")?.checked;
        const rationale = card.querySelector(".js-trg-rationale")?.value.trim() || "";
        if (!c1 || !c2 || !c3) {
          st.textContent = "Please check all 3 safety boxes first.";
          return;
        }
        if (rationale.length < 12) {
          st.textContent = "Please write a short reason (at least 12 letters).";
          return;
        }
        tr.status = "approved_ready_for_dispatch";
        tr.executed = false;
        tr.verifiedBy = approver;
        tr.rationale = rationale;
        saveJsonList(TRIGGER_GATE_KEY, triggerRequests);
        st.textContent = "Alert approved. Site leaders must act on it by hand.";
        renderTriggerGate();
      });
    });

    listEl.querySelectorAll(".js-trg-reject").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-trigger-id");
        const card = btn.closest(".platform-item");
        const tr = triggerRequests.find((x) => x.triggerId === id);
        if (!tr || !card) return;
        const rationale = card.querySelector(".js-trg-rationale")?.value.trim() || "Rejected by safety officer";
        tr.status = "rejected";
        tr.verifiedBy = getCurrentActorId();
        tr.rationale = rationale;
        saveJsonList(TRIGGER_GATE_KEY, triggerRequests);
        renderTriggerGate();
      });
    });
  }

  let lastHubTrigger = null;

  function openHub(tabName = "docs") {
    lastHubTrigger = document.activeElement;
    buildHubDom();
    hubOverlay.classList.remove("hidden");
    hubOverlay.setAttribute("aria-hidden", "false");
    const triggerBtn = document.getElementById("openPlatformHubBtn");
    if (triggerBtn) triggerBtn.setAttribute("aria-expanded", "true");
    const targetBtn = hubOverlay.querySelector(`[data-platform-tab="${tabName}"]`);
    if (targetBtn) targetBtn.click();
    hubOverlay.querySelector("#closePlatformHubBtn")?.focus();
  }

  function closeHub() {
    if (hubOverlay) {
      if (hubOverlay.contains(document.activeElement) && typeof document.activeElement.blur === "function") {
        document.activeElement.blur();
      }
      hubOverlay.classList.add("hidden");
      hubOverlay.setAttribute("aria-hidden", "true");
    }
    const triggerBtn = document.getElementById("openPlatformHubBtn");
    if (triggerBtn) triggerBtn.setAttribute("aria-expanded", "false");
    const restoreEl = lastHubTrigger && typeof lastHubTrigger.focus === "function" ? lastHubTrigger : triggerBtn;
    if (restoreEl) restoreEl.focus();
  }

  function attachHeaderButton() {
    const utilities = document.querySelector(".page-actions-utilities");
    const actions = document.querySelector(".page-actions");
    const existing = document.getElementById("openPlatformHubBtn");
    if (existing) {
      const label = isAr() ? "المساعدة وأدوات السلامة" : "Help & Safety Tools";
      if (existing.textContent.trim() !== label) existing.textContent = label;
      if (existing.dataset.hubBound !== "1") {
        existing.dataset.hubBound = "1";
        existing.addEventListener("click", () => openHub("docs"));
      }
      return;
    }
    const container = utilities || actions;
    if (!container) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "openPlatformHubBtn";
    btn.className = "btn-ghost platform-hub-trigger";
    btn.textContent = isAr() ? "المساعدة وأدوات السلامة" : "Help & Safety Tools";
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-controls", "platformHubOverlay");
    btn.dataset.hubBound = "1";
    btn.addEventListener("click", () => openHub("docs"));
    if (utilities) {
      utilities.appendChild(btn);
    } else {
      const reportBtn = document.getElementById("openModalBtn");
      actions.insertBefore(btn, reportBtn || null);
    }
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
      hint.innerHTML = `<strong>Helpful safety tip (your note stays unchanged):</strong> ` +
        hits.slice(0, 2).map((h) => `${esc(h.term)} → ${esc(h.category)} [${esc(h.severity)}, ${esc(h.ref)}]`).join(" · ");
    };
    desc.addEventListener("input", update);
    desc.addEventListener("change", update);
  }

  function init() {
    attachHeaderButton();
    const modalOpen = !document.getElementById("hazardModal")?.classList.contains("hidden");
    const run = () => {
      attachGlossaryHintsToModal();
      const langBtn = document.getElementById("languageToggleBtn");
      if (langBtn) {
        langBtn.addEventListener("click", () => {
          setTimeout(() => {
            const b = document.getElementById("openPlatformHubBtn");
            if (b) b.textContent = isAr() ? "المساعدة وأدوات السلامة" : "Help & Safety Tools";
          }, 20);
        });
      }
    };
    if (modalOpen) run();
    else (window.requestIdleCallback || ((fn) => setTimeout(fn, 0)))(run);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  window.MizanPlatformHub = { openHub, closeHub, mapGlossaryHints, validateClientBatch };
})();
