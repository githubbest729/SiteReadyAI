/* ============================================================================
   SiteReady AI — Application Logic (app.js)
   Pure vanilla JavaScript (no frameworks, no backend, no external AI API).
   Handles:
   - 5 workspace views: Overview, Hazard Reports, Corrective Actions,
     Safety Analytics, and Settings
   - Simulated AI Hazard Assistant + Mandatory HSE Approval Gate
   - Corrective Action Tracking + Manual HSE Closure Verification
   - Demo Mode, Safe Reset Demo, Live Next-Step Guidance, CSV Export
   - localStorage persistence for hazards, corrective actions, and settings
   ============================================================================ */

(() => {
  "use strict";

  /* --------------------------------------------------------------------------
     1. STORAGE KEYS, CONSTANTS & DEFAULT DEMO DATA
     -------------------------------------------------------------------------- */
  // Settings is the bootstrap profile (contains siteId + inspectorId). All DATA
  // keys are namespaced per active site + inspector so different supervisors
  // on the same browser stay fully isolated.
  const SETTINGS_STORAGE_KEY = "siteready_settings_v1";

  // Returns a per-site-and-inspector namespaced storage key.
  function dataStorageKey(label) {
    const sid = String((appSettings && appSettings.siteId) || "default");
    const iid = String((appSettings && appSettings.inspectorId) || "default");
    return `siteready_${label}_${sid}_${iid}_v1`;
  }

  const ACTION_STATUSES = [
    "Open",
    "In Progress",
    "Awaiting HSE Review",
    "Verified Closed",
  ];

  const VIEW_META = {
    Overview: {
      title: "Site Safety Overview",
      subtitle: "Monitor hazards and corrective actions across your construction site.",
    },
    "Hazard Reports": {
      title: "Hazard Reports",
      subtitle: "Search, filter, and launch simulated AI hazard analysis on reported site hazards.",
    },
    "Corrective Actions": {
      title: "Corrective Actions",
      subtitle: "Assign responsible roles, manage due dates, and complete manual HSE closure verification.",
    },
    "Safety Analytics": {
      title: "Safety Analytics",
      subtitle: "Live safety breakdowns calculated from your current prototype records (Demo Data).",
    },
    Settings: {
      title: "Workspace Settings",
      subtitle: "Configure active site details, default SLA targets, and local prototype preferences.",
    },
  };

  function getDefaultDueDate(daysAhead) {
    const date = new Date();
    date.setDate(date.getDate() + daysAhead);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function createDefaultSettings() {
    return {
      siteId: "site-default",
      inspectorId: "inspector-default",
      siteName: "Al Maryah Tower — Abu Dhabi",
      officerName: "Tariq Al-Mansoori",
      siteAccessCode: "1234",
      slaHighDays: 1,
      slaMediumDays: 3,
      slaLowDays: 7,
    };
  }

  function createDefaultHazards() {
    return [
      {
        id: "hz-sample-1",
        hazard: "Exposed electrical cable",
        location: "Tower B — Level 4 Substation",
        priority: "High",
        assignedTo: "Khalid Al-Harbi",
        status: "Open",
        isDemo: true,
      },
      {
        id: "hz-sample-2",
        hazard: "Blocked emergency exit",
        location: "East Wing — Ground Corridor",
        priority: "High",
        assignedTo: "Rami Haddad",
        status: "Overdue",
        isDemo: true,
      },
      {
        id: "hz-sample-3",
        hazard: "Missing safety barrier",
        location: "Podium Deck — North Edge",
        priority: "High",
        assignedTo: "Deepak Nair",
        status: "In Progress",
        isDemo: true,
      },
      {
        id: "hz-sample-4",
        hazard: "PPE compliance issue",
        location: "Excavation Zone C — Gate 2",
        priority: "Medium",
        assignedTo: "Omar Al-Suwaidi",
        status: "Open",
        isDemo: true,
      },
      {
        id: "hz-sample-5",
        hazard: "Unsecured scaffolding plank",
        location: "Tower A — Level 11 Facade",
        priority: "Medium",
        assignedTo: "Mateo Santos",
        status: "In Progress",
        isDemo: true,
      },
      {
        id: "hz-sample-6",
        hazard: "Improper chemical storage",
        location: "Basement 1 — MEP Store",
        priority: "Low",
        assignedTo: "Farah Al-Mazrouei",
        status: "Resolved",
        isDemo: true,
      },
    ];
  }

  function createDefaultCorrectiveActions() {
    return [
      {
        id: "ca-sample-1",
        hazardDescription: "Exposed electrical cable",
        category: "Electrical Hazard",
        priority: "High",
        suggestedAction: "Restrict access and request inspection by a qualified electrician.",
        responsibleRole: "Site Supervisor",
        siteLocation: "Tower B — Level 4 Substation",
        status: "Open",
        dueDate: getDefaultDueDate(-1), // Sample overdue action
        verifiedByHse: false,
        isDemo: true,
      },
      {
        id: "ca-sample-2",
        hazardDescription: "Missing safety barrier",
        category: "Working at Height / Fall Hazard",
        priority: "Critical",
        suggestedAction: "Install temporary edge protection and inspect with a competent scaffolder.",
        responsibleRole: "Site Supervisor",
        siteLocation: "Podium Deck — North Edge",
        status: "In Progress",
        dueDate: getDefaultDueDate(1),
        verifiedByHse: false,
        isDemo: true,
      },
      {
        id: "ca-sample-3",
        hazardDescription: "PPE compliance issue",
        category: "PPE Compliance Issue",
        priority: "Medium",
        suggestedAction: "Issue compliant PPE to crew and conduct a short toolbox safety briefing.",
        responsibleRole: "HSE Officer",
        siteLocation: "Excavation Zone C — Gate 2",
        status: "Awaiting HSE Review",
        dueDate: getDefaultDueDate(2),
        verifiedByHse: false,
        isDemo: true,
      },
    ];
  }

  /* --------------------------------------------------------------------------
     2. LOCALSTORAGE LOAD / SAVE HELPERS
     -------------------------------------------------------------------------- */
  function loadSettings() {
    const defaults = createDefaultSettings();
    try {
      const saved = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") {
          return {
            siteId: String(parsed.siteId || defaults.siteId).trim() || defaults.siteId,
            inspectorId:
              String(parsed.inspectorId || defaults.inspectorId).trim() || defaults.inspectorId,
            siteName: String(parsed.siteName || defaults.siteName).trim() || defaults.siteName,
            officerName:
              String(parsed.officerName || defaults.officerName).trim() || defaults.officerName,
            siteAccessCode:
              String(parsed.siteAccessCode || defaults.siteAccessCode) || defaults.siteAccessCode,
            slaHighDays: Math.max(1, Number(parsed.slaHighDays) || defaults.slaHighDays),
            slaMediumDays: Math.max(1, Number(parsed.slaMediumDays) || defaults.slaMediumDays),
            slaLowDays: Math.max(1, Number(parsed.slaLowDays) || defaults.slaLowDays),
          };
        }
      }
    } catch (error) {
      // Fallback to defaults if storage is unavailable
    }
    return defaults;
  }

  function saveSettings() {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(appSettings));
    } catch (error) {
      // Ignore storage errors in restricted environments
    }
  }

  function loadHazards() {
    try {
      const saved = localStorage.getItem(dataStorageKey("hazards"));
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.map((item, idx) => ({
            ...item,
            id: item.id || `hz-loaded-${idx}`,
            isDemo:
              typeof item.isDemo === "boolean"
                ? item.isDemo
                : typeof item.id === "string" && item.id.startsWith("hz-sample-"),
          }));
        }
      }
    } catch (error) {
      // Fallback to sample hazards
    }
    return createDefaultHazards();
  }

  function saveHazards() {
    try {
      localStorage.setItem(dataStorageKey("hazards"), JSON.stringify(hazards));
    } catch (error) {
      // Ignore storage errors
    }
  }

  function loadCorrectiveActions() {
    try {
      const saved = localStorage.getItem(dataStorageKey("corrective_actions"));
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.map((item) => ({
            ...item,
            isDemo:
              typeof item.isDemo === "boolean"
                ? item.isDemo
                : typeof item.id === "string" && item.id.startsWith("ca-sample-"),
          }));
        }
      }
    } catch (error) {
      // Fallback to sample corrective actions
    }
    return createDefaultCorrectiveActions();
  }

  function saveCorrectiveActions() {
    try {
      localStorage.setItem(dataStorageKey("corrective_actions"), JSON.stringify(correctiveActions));
    } catch (error) {
      // Ignore storage errors
    }
  }

  // ── Hazard log persistence (submitted reports + AI analysis + approval state) ──
  function loadHazardLogs() {
    try {
      const saved = localStorage.getItem(dataStorageKey("hazard_logs"));
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (error) {
      // Fallback to empty
    }
    return [];
  }

  function saveHazardLogs() {
    try {
      localStorage.setItem(dataStorageKey("hazard_logs"), JSON.stringify(hazardLogs));
    } catch (error) {
      // Ignore storage errors
    }
  }

  /* --------------------------------------------------------------------------
     3. APPLICATION STATE
     -------------------------------------------------------------------------- */
  let appSettings = loadSettings();
  let hazards = loadHazards();
  let correctiveActions = loadCorrectiveActions();

  let activeSection = "Overview";
  let activeActionFilter = "All";
  let hazardSearchQuery = "";
  let hazardPriorityFilterVal = "All";
  let hazardStatusFilterVal = "All";
  let inspectorSiteFilterVal = "All";
  hazardLogs = loadHazardLogs();

  let lastAiAnalysis = null;
  let aiMode = "fallback"; // "live" | "fallback"
  let aiResult = null;
  let aiLatencyMs = 0;
  let auditEvents = [];
  let escalationAcknowledged = false;
  let accessGranted = false; // Site Supervisor Access Code gate: session-only, never persisted
  let analyzeModeForRecord = "live"; // "live" | "fallback"

  // Hazard logs: submitted hazard records with their AI analysis + approval state (persisted)
  let hazardLogs = [];
  let hazardLogsLoaded = false;

  let aiApprovalState = "pending"; // "pending" | "approved" | "rejected"
  let approvedActionText = "";
  let isDemoScenarioActive = false;
  let pendingVerifyActionId = null;

  let toastTimer = null;
  let analyzeTimer = null;

  /* --------------------------------------------------------------------------
     4. DOM REFERENCES
     -------------------------------------------------------------------------- */
  // Sidebar & Header
  const sidebar = document.getElementById("sidebar");
  const sidebarBackdrop = document.getElementById("sidebarBackdrop");
  const mobileMenuBtn = document.getElementById("mobileMenuBtn");
  const navLinks = document.querySelectorAll(".nav-link");
  const navHazardCount = document.getElementById("navHazardCount");
  const navActionCount = document.getElementById("navActionCount");
  const sidebarSiteName = document.getElementById("sidebarSiteName");
  const sidebarOfficerAvatar = document.getElementById("sidebarOfficerAvatar");
  const sidebarOfficerName = document.getElementById("sidebarOfficerName");

  const pageTitle = document.getElementById("pageTitle");
  const pageSubtitle = document.getElementById("pageSubtitle");

  // Demo Mode, Next-Step & Guide
  const loadDemoBtn = document.getElementById("loadDemoBtn");
  const resetDemoBtn = document.getElementById("resetDemoBtn");
  const toggleGuideBtn = document.getElementById("toggleGuideBtn");
  const closeGuideBtn = document.getElementById("closeGuideBtn");
  const howToUseCard = document.getElementById("howToUseCard");
  const nextStepChip = document.getElementById("nextStepChip");
  const nextStepText = document.getElementById("nextStepText");
  const modalStepChip = document.getElementById("modalStepChip");
  const modalStepText = document.getElementById("modalStepText");

  // Main View Sections
  const summaryGrid = document.getElementById("summaryGrid");
  const hazardReportsSection = document.getElementById("hazardReportsSection");
  const hazardSectionTitle = document.getElementById("hazardSectionTitle");
  const hazardFilterToolbar = document.getElementById("hazardFilterToolbar");
  const correctiveActionsSection = document.getElementById("correctiveActionsSection");
  const analyticsSection = document.getElementById("analyticsSection");
  const settingsSection = document.getElementById("settingsSection");

  // Overview Summary Counters
  const openHazardsDisplay = document.getElementById("openHazardsCount");
  const inProgressDisplay = document.getElementById("inProgressCount");
  const overdueActionsDisplay = document.getElementById("overdueActionsCount");
  const resolvedDisplay = document.getElementById("resolvedCount");

  // Hazard Reports Table & Filters
  const tableBody = document.getElementById("hazardTableBody");
  const reportCountBadge = document.getElementById("reportCountBadge");
  const hazardSearchInput = document.getElementById("hazardSearchInput");
  const hazardPriorityFilter = document.getElementById("hazardPriorityFilter");
  const hazardStatusFilter = document.getElementById("hazardStatusFilter");

  // Corrective Actions Table, Filters & Export
  const correctiveActionsBody = document.getElementById("correctiveActionsBody");
  const actionCountBadge = document.getElementById("actionCountBadge");
  const actionFilterButtons = document.querySelectorAll(".filter-btn");
  const exportCsvBtn = document.getElementById("exportCsvBtn");

  // Safety Analytics Elements
  const analyticsTotalActions = document.getElementById("analyticsTotalActions");
  const analyticsClosureRate = document.getElementById("analyticsClosureRate");
  const analyticsOverdueCount = document.getElementById("analyticsOverdueCount");
  const analyticsHighPriorityCount = document.getElementById("analyticsHighPriorityCount");
  const analyticsStatusStackedBar = document.getElementById("analyticsStatusStackedBar");
  const analyticsStatusLegend = document.getElementById("analyticsStatusLegend");
  const analyticsCategoryBars = document.getElementById("analyticsCategoryBars");
  const analyticsPriorityBars = document.getElementById("analyticsPriorityBars");

  // Settings Elements
  const settingsForm = document.getElementById("settingsForm");
  const settingSiteName = document.getElementById("settingSiteName");
  const settingOfficerName = document.getElementById("settingOfficerName");
  const slaHighDaysInput = document.getElementById("slaHighDays");
  const slaMediumDaysInput = document.getElementById("slaMediumDays");
  const slaLowDaysInput = document.getElementById("slaLowDays");
  const resetSettingsBtn = document.getElementById("resetSettingsBtn");
  const settingsExportCsvBtn = document.getElementById("settingsExportCsvBtn");
  const settingsResetDemoBtn = document.getElementById("settingsResetDemoBtn");

  // Site Supervisor Access Code Gate
  const accessCodeModal = document.getElementById("accessCodeModal");
  const accessCodeInput = document.getElementById("accessCodeInput");
  const accessCodeConfirmBtn = document.getElementById("accessCodeConfirmBtn");
  const accessCodeCancelBtn = document.getElementById("accessCodeCancelBtn");
  const accessCodeCancelBtn2 = document.getElementById("accessCodeCancelBtn2");
  const accessCodeError = document.getElementById("accessCodeError");
  const accessUnlockBtn = document.getElementById("accessUnlockBtn");
  const accessStatusBadge = document.getElementById("accessStatusBadge");
  const settingSiteId = document.getElementById("settingSiteId");
  const settingInspectorId = document.getElementById("settingInspectorId");
  const settingAccessCode = document.getElementById("settingAccessCode");

  // Report Hazard Modal + AI Assistant + HSE Approval
  const modal = document.getElementById("hazardModal");
  const openModalBtn = document.getElementById("openModalBtn");
  const closeModalBtn = document.getElementById("closeModalBtn");
  const cancelModalBtn = document.getElementById("cancelModalBtn");
  const hazardForm = document.getElementById("hazardForm");
  const descriptionInput = document.getElementById("hazardDescription");
  const locationInput = document.getElementById("siteLocation");
  const prioritySelect = document.getElementById("hazardPriority");

  const aiBarHint = document.getElementById("aiBarHint");
  const analyzeHazardBtn = document.getElementById("analyzeHazardBtn");
  const analyzeBtnLabel = document.getElementById("analyzeBtnLabel");
  const aiResultCard = document.getElementById("aiResultCard");
  const aiCategory = document.getElementById("aiCategory");
  const aiPriority = document.getElementById("aiPriority");
  const aiRisk = document.getElementById("aiRisk");
  const aiAction = document.getElementById("aiAction");
  const aiRole = document.getElementById("aiRole");
  const hseApprovalBadge = document.getElementById("hseApprovalBadge");
  const hseEditBox = document.getElementById("hseEditBox");
  const hseEditTextarea = document.getElementById("hseEditTextarea");
  const approveSuggestionBtn = document.getElementById("approveSuggestionBtn");
  const editSuggestionBtn = document.getElementById("editSuggestionBtn");
  const rejectSuggestionBtn = document.getElementById("rejectSuggestionBtn");
  const hseApprovalStatusMsg = document.getElementById("hseApprovalStatusMsg");
  const createActionHint = document.getElementById("createActionHint");
  const createActionBtn = document.getElementById("createActionBtn");

  // HSE Closure Verification Modal
  const hseVerifyModal = document.getElementById("hseVerifyModal");
  const closeVerifyModalBtn = document.getElementById("closeVerifyModalBtn");
  const cancelVerifyBtn = document.getElementById("cancelVerifyBtn");
  const confirmVerifyBtn = document.getElementById("confirmVerifyBtn");
  const verifyActionText = document.getElementById("verifyActionText");
  const verifyActionMeta = document.getElementById("verifyActionMeta");
  const verifyConfirmCheckbox = document.getElementById("verifyConfirmCheckbox");

  // Reset Demo Confirmation Modal
  const resetDemoModal = document.getElementById("resetDemoModal");
  const closeResetDemoBtn = document.getElementById("closeResetDemoBtn");
  const cancelResetDemoBtn = document.getElementById("cancelResetDemoBtn");
  const confirmResetDemoBtn = document.getElementById("confirmResetDemoBtn");
  const resetDemoSummaryText = document.getElementById("resetDemoSummaryText");
  const resetDemoPreserveText = document.getElementById("resetDemoPreserveText");

  // Toast
  const toast = document.getElementById("toast");
  const toastMessage = document.getElementById("toastMessage");

  /* --------------------------------------------------------------------------
     5. UTILITY HELPERS
     -------------------------------------------------------------------------- */
  function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = String(text == null ? "" : text);
    return div.innerHTML;
  }

  function getInitials(name) {
    return String(name || "HS")
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join("") || "HS";
  }

  function getPriorityBadgeClass(priority) {
    if (priority === "Critical") return "badge--critical";
    if (priority === "High") return "badge--high";
    if (priority === "Medium") return "badge--medium";
    return "badge--low";
  }

  function getStatusBadgeClass(status) {
    if (status === "Overdue") return "badge--overdue";
    if (status === "In Progress") return "badge--in-progress";
    if (status === "Resolved") return "badge--resolved";
    return "badge--open";
  }

  function getActionStatusSelectClass(status) {
    if (status === "In Progress") return "status-select--in-progress";
    if (status === "Awaiting HSE Review") return "status-select--awaiting";
    if (status === "Verified Closed") return "status-select--closed";
    return "status-select--open";
  }

  function isActionOverdue(action) {
    if (!action.dueDate || action.status === "Verified Closed") {
      return false;
    }
    return action.dueDate < getDefaultDueDate(0);
  }

  function showToast(message, type = "success") {
    toastMessage.textContent = message;
    toast.classList.remove("toast--error", "toast--info");
    if (type === "error") {
      toast.classList.add("toast--error");
    } else if (type === "info") {
      toast.classList.add("toast--info");
    }
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove("show");
    }, 3400);
  }

  function updateWorkflowGuidance(stage) {
    const stages = {
      report: {
        chip: "Step 1 of 6",
        dashboardHtml:
          "<strong>Next step:</strong> Click <em>Load Demo Scenario</em> or <em>+ Report Hazard</em> to start the safety workflow.",
        modalHtml:
          "Enter a hazard description and location, then click <strong>Analyze Hazard</strong>.",
      },
      analyze: {
        chip: "Step 2 of 6",
        dashboardHtml:
          "<strong>Next step:</strong> Click <em>Analyze Hazard</em> to run the simulated AI Hazard Assistant.",
        modalHtml:
          "Click <strong>Analyze Hazard</strong> to generate a simulated category, priority, and action.",
      },
      approve: {
        chip: "Step 3 of 6",
        dashboardHtml:
          "<strong>Next step:</strong> Review the AI suggestion and click <em>Approve</em> (or <em>Edit Action</em> / <em>Reject</em>) in the simulated HSE review step.",
        modalHtml:
          "Review the AI output, optionally click <strong>Edit Action</strong>, then click <strong>Approve</strong> (or <strong>Reject</strong>).",
      },
      rejected: {
        chip: "Step 3 of 6",
        dashboardHtml:
          "<strong>Suggestion rejected:</strong> No action was created. Re-analyze a revised hazard or close the form.",
        modalHtml:
          "Suggestion rejected — no corrective action created. Revise the description and click <strong>Re-analyze Hazard</strong>, or close.",
      },
      create: {
        chip: "Step 4 of 6",
        dashboardHtml:
          "<strong>Next step:</strong> Click <em>Create Corrective Action</em> to log and assign the approved action.",
        modalHtml:
          "Approved! Click <strong>Create Corrective Action</strong> below to add it to the tracker.",
      },
      track: {
        chip: "Step 5 of 6",
        dashboardHtml:
          "<strong>Next step:</strong> In <em>Corrective Actions</em>, update Responsible Role, Due Date, or Status (e.g., <em>In Progress</em> &rarr; <em>Awaiting HSE Review</em>).",
        modalHtml:
          "Enter a hazard description and click <strong>Analyze Hazard</strong>.",
      },
      verify: {
        chip: "Step 6 of 6",
        dashboardHtml:
          "<strong>Next step:</strong> Select <em>Verified Closed</em> on an action to demonstrate manual HSE officer closure verification.",
        modalHtml:
          "Enter a hazard description and click <strong>Analyze Hazard</strong>.",
      },
      complete: {
        chip: "Workflow Complete",
        dashboardHtml:
          "<strong>Demo complete:</strong> Full workflow demonstrated (Report &rarr; Analyze &rarr; HSE Approve &rarr; Create &rarr; Track &rarr; Verify Closure). Try <em>Export Corrective Actions CSV</em> or <em>Safety Analytics</em>.",
        modalHtml:
          "Enter a hazard description and click <strong>Analyze Hazard</strong>.",
      },
    };

    const current = stages[stage] || stages.report;
    nextStepChip.textContent = current.chip;
    nextStepText.innerHTML = current.dashboardHtml;
    modalStepChip.textContent = current.chip;
    modalStepText.innerHTML = current.modalHtml;
  }

  /* --------------------------------------------------------------------------
     6. CSV EXPORT (SAFE QUOTING, NO SENSITIVE DATA)
     -------------------------------------------------------------------------- */
  function escapeCsvValue(value) {
    let str = String(value == null ? "" : value);
    if (/^[=+\-@]/.test(str)) {
      str = "'" + str;
    }
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function buildCorrectiveActionsCsv(actions) {
    const headers = [
      "Action Description",
      "Site Location",
      "Priority",
      "Responsible Role",
      "Due Date",
      "Status",
      "HSE Verification Status",
    ];

    const rows = actions.map((item) => [
      item.suggestedAction || "",
      item.siteLocation || "",
      item.priority || "",
      item.responsibleRole || "",
      item.dueDate || "Not set",
      item.status || "Open",
      item.status === "Verified Closed" && item.verifiedByHse
        ? "Manually Verified (Simulated HSE Demo)"
        : "Pending HSE Verification",
    ]);

    return [headers, ...rows]
      .map((cols) => cols.map(escapeCsvValue).join(","))
      .join("\r\n");
  }

  function exportCorrectiveActionsCsv() {
    if (correctiveActions.length === 0) {
      showToast("No corrective actions available to export.", "error");
      return;
    }

    const csvContent = buildCorrectiveActionsCsv(correctiveActions);
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "siteready-corrective-actions.csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    showToast(
      `Exported ${correctiveActions.length} corrective ${correctiveActions.length === 1 ? "action" : "actions"} to CSV.`,
      "success"
    );
  }

  /* --------------------------------------------------------------------------
     7. SIMULATED AI HAZARD ASSISTANT (LOCAL RULE-BASED PROTOTYPE)
     -------------------------------------------------------------------------- */
  function analyzeHazardDescription(description) {
    const text = description.toLowerCase();

    if (/\b(electric\w*|cable\w*|wire\w*|wiring|generator\w*|voltage|substation|panel\w*|shock|power|socket\w*)\b/.test(text)) {
      const isCritical = /\b(live|spark\w*|arc|wet|water|smoke|burn\w*|electrocut\w*)\b/.test(text);
      return {
        category: "Electrical Hazard",
        priority: isCritical ? "Critical" : "High",
        risk: isCritical
          ? "Immediate risk of severe electric shock, arc flash, or electrical fire."
          : "Possible electric shock or injury.",
        action: "Restrict access and request inspection by a qualified electrician.",
        role: "Site Supervisor",
      };
    }

    if (/\b(fire|exit\w*|emergency|evacuat\w*|extinguisher\w*|smoke|flammable|gas leak|hydrant\w*|blocked corridor)\b/.test(text)) {
      const isCritical = /\b(fire|smoke|gas leak|flame\w*|explosion)\b/.test(text);
      return {
        category: "Fire & Emergency Access Hazard",
        priority: isCritical ? "Critical" : "High",
        risk: "Delayed evacuation or elevated fire spread risk during an emergency.",
        action: "Clear the obstruction immediately, verify access signage, and alert the site fire warden.",
        role: "HSE Officer",
      };
    }

    if (/\b(scaffold\w*|ladder\w*|barrier\w*|guardrail\w*|edge\w*|harness\w*|fall\w*|height\w*|roof\w*|plank\w*|opening\w*|balcon\w*)\b/.test(text)) {
      const isCritical = /\b(collapse|no harness|unprotected edge|missing safety barrier|missing barrier|floor opening)\b/.test(text);
      return {
        category: "Working at Height / Fall Hazard",
        priority: isCritical ? "Critical" : "High",
        risk: "Serious fall injury risk due to missing edge protection or an unstable work platform.",
        action: "Pause work in the exposed zone, install temporary barriers, and inspect with a competent scaffolder.",
        role: "Site Supervisor",
      };
    }

    if (/\b(crane\w*|excavation\w*|trench\w*|forklift\w*|hoist\w*|rigging|suspended load|machinery|heavy|vehicle\w*|reversing)\b/.test(text)) {
      const isCritical = /\b(collapse|trench\w*|crane\w*|suspended load|overhead)\b/.test(text);
      return {
        category: "Heavy Equipment & Excavation Hazard",
        priority: isCritical ? "Critical" : "High",
        risk: "Struck-by, crushing, or ground instability hazard for nearby personnel.",
        action: "Establish an exclusion zone, assign a banksman/spotter, and review the lift or excavation permit.",
        role: "Site Supervisor",
      };
    }

    if (/\b(ppe|helmet\w*|hard hat\w*|hardhat\w*|vest\w*|glove\w*|goggle\w*|boot\w*|mask\w*|respirator\w*|earplug\w*|earmuff\w*|ear protection|protective)\b/.test(text)) {
      return {
        category: "PPE Compliance Issue",
        priority: "Medium",
        risk: "Increased worker exposure to impact, dust, or injury without required protective gear.",
        action: "Pause the affected activity, issue compliant PPE, and deliver a brief toolbox reminder.",
        role: "HSE Officer",
      };
    }

    if (/\b(chemical\w*|spill\w*|diesel|fuel|oil|fumes|solvent\w*|paint|heat|dehydration|sunstroke|storage|hazmat)\b/.test(text)) {
      const isHeat = /\b(heat|dehydration|sunstroke)\b/.test(text);
      const isHazmatKeyword = /\b(spill\w*|leak|diesel|fuel|chemical|hazmat)\b/.test(text);
      return {
        category: isHeat
          ? "Heat Stress & Welfare Hazard"
          : "Hazardous Materials & Storage Hazard",
        priority: isHeat ? "High" : isHazmatKeyword ? "High" : "Low",
        requiresEscalation: true,
        escalationReason: "Spill, leak, diesel, fuel, chemical, or hazmat report requires manual HSE escalation.",
        risk: isHeat
          ? "Risk of heat exhaustion or heat stroke for outdoor workers."
          : "Potential exposure to hazardous substances, slip risk, or environmental contamination.",
        action: isHeat
          ? "Verify shaded rest areas, cool drinking water, and UAE midday work-break compliance."
          : "Contain the area with a spill kit, check the SDS label, and relocate materials to approved storage.",
        role: "HSE Officer",
      };
    }

    if (/\b(debris|slip\w*|trip\w*|clutter\w*|waste|trash|dark|lighting|wet floor|mud|rebar|nail\w*|walkway\w*)\b/.test(text)) {
      const isMedium = /\b(rebar|nail\w*|dark|lighting|wet floor)\b/.test(text);
      return {
        category: "Housekeeping & Access Hazard",
        priority: isMedium ? "Medium" : "Low",
        risk: "Potential slips, trips, puncture injuries, or obstructed pedestrian walkways.",
        action: "Clear loose materials from walkways, cap exposed rebar if present, and restore safe access.",
        role: "Site Supervisor",
      };
    }

    return {
      category: "General Site Safety Hazard",
      priority: "Medium",
      risk: "Potential safety exposure to workers or visitors in the reported area.",
      action: "Inspect the reported location, place temporary warning signage if needed, and assign a corrective action owner.",
      role: "HSE Officer",
    };
  }

  /* --------------------------------------------------------------------------
     8. VIEW SWITCHING (ALL 5 SIDEBAR TABS FUNCTIONAL)
     -------------------------------------------------------------------------- */
  function switchSection(sectionName) {
    activeSection = VIEW_META[sectionName] ? sectionName : "Overview";
    const meta = VIEW_META[activeSection];
    pageTitle.textContent = meta.title;
    pageSubtitle.textContent = meta.subtitle;

    // Highlight active sidebar button
    navLinks.forEach((link) => {
      link.classList.toggle("active", link.getAttribute("data-section") === activeSection);
    });

    // Show / hide view panels cleanly
    const isOverview = activeSection === "Overview";
    const isHazards = activeSection === "Hazard Reports";
    const isActions = activeSection === "Corrective Actions";
    const isAnalytics = activeSection === "Safety Analytics";
    const isSettings = activeSection === "Settings";

    summaryGrid.classList.toggle("hidden", !isOverview);
    hazardReportsSection.classList.toggle("hidden", !(isOverview || isHazards));
    hazardFilterToolbar.classList.toggle("hidden", !isHazards);
    hazardSectionTitle.textContent = isHazards ? "All Hazard Reports" : "Recent Hazard Reports";

    correctiveActionsSection.classList.toggle("hidden", !(isOverview || isActions));
    correctiveActionsSection.classList.toggle("is-standalone", isActions);

    analyticsSection.classList.toggle("hidden", !isAnalytics);
    settingsSection.classList.toggle("hidden", !isSettings);

    if (isHazards || isOverview) {
      renderHazardsTable();
    }
    if (isActions || isOverview) {
      renderCorrectiveActions();
    }
    if (isAnalytics) {
      renderAnalytics();
    }
    if (isSettings) {
      populateSettingsForm();
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* --------------------------------------------------------------------------
     9. RENDER FUNCTIONS (SUMMARY, HAZARDS, ACTIONS, ANALYTICS, SETTINGS)
     -------------------------------------------------------------------------- */
  function renderSummaryCards() {
    // Live demo KPIs synced with current prototype records
    const openHazardCount = 10 + hazards.filter((h) => h.status === "Open").length;
    const activeActionInProgress = correctiveActions.filter(
      (a) => a.status === "In Progress" || a.status === "Awaiting HSE Review"
    ).length;
    const overdueCount = correctiveActions.filter((a) => isActionOverdue(a)).length;
    const closedCount = correctiveActions.filter((a) => a.status === "Verified Closed").length;

    openHazardsDisplay.textContent = openHazardCount;
    inProgressDisplay.textContent = 3 + activeActionInProgress;
    overdueActionsDisplay.textContent = 2 + overdueCount;
    resolvedDisplay.textContent = 18 + closedCount;

    navHazardCount.textContent = hazards.length;
    navActionCount.textContent = correctiveActions.length;
  }

  function applySettingsToUi() {
    sidebarSiteName.textContent = appSettings.siteName;
    sidebarOfficerName.textContent = appSettings.officerName;
    sidebarOfficerAvatar.textContent = getInitials(appSettings.officerName);
  }

  function populateSettingsForm() {
    settingSiteId.value = appSettings.siteId;
    settingInspectorId.value = appSettings.inspectorId;
    settingAccessCode.value = appSettings.siteAccessCode;
    settingSiteName.value = appSettings.siteName;
    settingOfficerName.value = appSettings.officerName;
    slaHighDaysInput.value = appSettings.slaHighDays;
    slaMediumDaysInput.value = appSettings.slaMediumDays;
    slaLowDaysInput.value = appSettings.slaLowDays;
  }

  function renderAccessStatus() {
    if (!accessStatusBadge) return;
    accessStatusBadge.textContent = accessGranted
      ? "Unlocked (Site Supervisor verified)"
      : "Locked — enter access code to modify site records";
    accessStatusBadge.className = accessGranted
      ? "access-status access-status--granted"
      : "access-status access-status--locked";
    if (accessUnlockBtn) {
      accessUnlockBtn.textContent = accessGranted ? "Lock Access" : "Unlock with Access Code";
    }
  }

  // Ask for the Site Supervisor Access Code before any modification is allowed.
  function requireAccess() {
    if (accessGranted) return true;
    if (accessCodeModal) {
      accessCodeModal.classList.add("open");
      if (accessCodeInput) {
        accessCodeInput.value = "";
        accessCodeInput.focus();
      }
      if (accessCodeError) accessCodeError.classList.add("hidden");
    }
    return false;
  }

  function renderHazardsTable(highlightFirstRow = false) {
    const useFilters = activeSection === "Hazard Reports";
    const query = useFilters ? hazardSearchQuery.trim().toLowerCase() : "";

    const visibleHazards = hazards.filter((item) => {
          if (!useFilters) return true;
          if (hazardPriorityFilterVal !== "All" && item.priority !== hazardPriorityFilterVal) {
            return false;
          }
          if (hazardStatusFilterVal !== "All" && item.status !== hazardStatusFilterVal) {
            return false;
          }
          if (inspectorSiteFilterVal !== "All") {
            const matchesInspector = item.assignedTo && item.assignedTo.toLowerCase().includes(inspectorSiteFilterVal.toLowerCase());
            const matchesSite = item.location && item.location.toLowerCase().includes(inspectorSiteFilterVal.toLowerCase());
            if (!matchesInspector && !matchesSite) return false;
          }
          if (query) {
            const haystack = `${item.hazard} ${item.location} ${item.assignedTo}`.toLowerCase();
            if (!haystack.includes(query)) return false;
          }
          return true;
        });

    if (visibleHazards.length === 0) {
      tableBody.innerHTML = `
        <tr>
          <td colspan="6" class="empty-state-cell">
            <div class="empty-state-wrap">
              <span>No hazard reports match your current search or filter.</span>
              <div class="empty-state-actions">
                <button type="button" class="btn-outline-subtle js-clear-hazard-filters">Clear Filters</button>
                <button type="button" class="btn-demo js-open-report-modal">+ Report Hazard</button>
              </div>
            </div>
          </td>
        </tr>
      `;
    } else {
      tableBody.innerHTML = visibleHazards
        .map((item, index) => {
          const rowClass = highlightFirstRow && index === 0 ? "row-new" : "";
          const priorityClass = getPriorityBadgeClass(item.priority);
          const statusClass = getStatusBadgeClass(item.status);
          const initials = getInitials(item.assignedTo);

          return `
            <tr class="${rowClass}" data-hazard-id="${escapeHtml(item.id)}">
              <td class="hazard-title-cell">${escapeHtml(item.hazard)}</td>
              <td class="location-cell">${escapeHtml(item.location)}</td>
              <td>
                <span class="badge ${priorityClass}">
                  <span class="badge-dot"></span>
                  ${escapeHtml(item.priority)}
                </span>
              </td>
              <td>
                <span class="assignee-cell">
                  <span class="assignee-avatar">${escapeHtml(initials)}</span>
                  ${escapeHtml(item.assignedTo)}
                </span>
              </td>
              <td>
                <span class="badge ${statusClass}">
                  ${escapeHtml(item.status)}
                </span>
              </td>
              <td>
                <button
                  type="button"
                  class="btn-table-action js-analyze-from-row"
                  data-hazard-id="${escapeHtml(item.id)}"
                >
                  Analyze
                </button>
              </td>
            </tr>
          `;
        })
        .join("");
    }

    reportCountBadge.textContent =
      visibleHazards.length === 1 ? "1 report" : `${visibleHazards.length} reports`;
    renderSummaryCards();
  }

  function matchesActionFilter(action, filter) {
    if (filter === "Open") return action.status === "Open";
    if (filter === "In Progress") {
      return action.status === "In Progress" || action.status === "Awaiting HSE Review";
    }
    if (filter === "Closed") return action.status === "Verified Closed";
    return true;
  }

  function setActiveActionFilter(filter) {
    activeActionFilter = filter;
    actionFilterButtons.forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-filter") === filter);
    });
  }

  function renderCorrectiveActions(highlightFirstRow = false) {
    const visibleActions = correctiveActions.filter((item) =>
      matchesActionFilter(item, activeActionFilter)
    );

    if (visibleActions.length === 0) {
      const isFiltered = activeActionFilter !== "All";
      const emptyTitle = isFiltered
        ? `No ${escapeHtml(activeActionFilter)} corrective actions right now.`
        : "No corrective actions tracked yet.";
      const emptyButtons = isFiltered
        ? `<button type="button" class="btn-outline-subtle js-empty-show-all">Show All Actions</button>`
        : `<button type="button" class="btn-demo js-empty-load-demo">Load Demo Scenario</button>
           <button type="button" class="btn-outline-subtle js-empty-report">Report Hazard</button>`;

      correctiveActionsBody.innerHTML = `
        <tr>
          <td colspan="5" class="empty-state-cell">
            <div class="empty-state-wrap">
              <span>${emptyTitle}</span>
              <div class="empty-state-actions">${emptyButtons}</div>
            </div>
          </td>
        </tr>
      `;
    } else {
      correctiveActionsBody.innerHTML = visibleActions
        .map((item, index) => {
          const overdue = isActionOverdue(item);
          const rowClasses = [];
          if (highlightFirstRow && index === 0) rowClasses.push("row-new");
          if (overdue) rowClasses.push("row-overdue");

          const priorityClass = getPriorityBadgeClass(item.priority);
          const statusSelectClass = getActionStatusSelectClass(item.status);
          const dateInputClass = overdue
            ? "inline-date inline-date--overdue js-due-date-input"
            : "inline-date js-due-date-input";

          const statusOptions = ACTION_STATUSES.map((statusOption) => {
            const selected = item.status === statusOption ? "selected" : "";
            return `<option value="${escapeHtml(statusOption)}" ${selected}>${escapeHtml(statusOption)}</option>`;
          }).join("");

          const demoTag = item.isDemo ? `<span class="demo-record-tag">Demo Data</span>` : "";
          const overdueTag = overdue ? `<div class="overdue-pill">Overdue</div>` : "";
          const verifiedBadge =
            item.status === "Verified Closed" && item.verifiedByHse
              ? `<div class="verified-note">Manually confirmed for HSE closure</div>`
              : "";

          return `
            <tr class="${rowClasses.join(" ")}" data-action-id="${escapeHtml(item.id)}">
              <td class="action-cell">
                <div class="action-primary-text">${escapeHtml(item.suggestedAction)}</div>
                <div class="action-meta">
                  ${demoTag}
                  <span class="action-category-pill">${escapeHtml(item.category)}</span>
                  <span>${escapeHtml(item.hazardDescription)}</span>
                  <span>&bull;</span>
                  <span>${escapeHtml(item.siteLocation)}</span>
                </div>
              </td>
              <td>
                <span class="badge ${priorityClass}">
                  <span class="badge-dot"></span>
                  ${escapeHtml(item.priority)}
                </span>
              </td>
              <td>
                <input
                  type="text"
                  class="inline-input js-role-input"
                  list="roleSuggestions"
                  value="${escapeHtml(item.responsibleRole)}"
                  aria-label="Responsible role"
                />
              </td>
              <td>
                <input
                  type="date"
                  class="${dateInputClass}"
                  value="${escapeHtml(item.dueDate || "")}"
                  aria-label="Due date"
                />
                ${overdueTag}
              </td>
              <td>
                <select
                  class="inline-status-select ${statusSelectClass} js-status-select"
                  aria-label="Corrective action status"
                >
                  ${statusOptions}
                </select>
                ${verifiedBadge}
              </td>
            </tr>
          `;
        })
        .join("");
    }

    actionCountBadge.textContent =
      visibleActions.length === 1 ? "1 action" : `${visibleActions.length} actions`;
    renderSummaryCards();
    if (activeSection === "Safety Analytics") {
      renderAnalytics();
    }
  }

  function renderAnalytics() {
    const total = correctiveActions.length;
    const verifiedClosed = correctiveActions.filter(
      (a) => a.status === "Verified Closed" && a.verifiedByHse
    ).length;
    const overdue = correctiveActions.filter((a) => isActionOverdue(a)).length;
    const highOrCritical = correctiveActions.filter(
      (a) => a.priority === "High" || a.priority === "Critical"
    ).length;
    const closureRate = total > 0 ? Math.round((verifiedClosed / total) * 100) : 0;

    analyticsTotalActions.textContent = total;
    analyticsClosureRate.textContent = `${closureRate}%`;
    analyticsOverdueCount.textContent = overdue;
    analyticsHighPriorityCount.textContent = highOrCritical;

    // 1) Corrective Action Status Stacked Bar
    const statusConfig = [
      { label: "Open", color: "#d97706" },
      { label: "In Progress", color: "#2563eb" },
      { label: "Awaiting HSE Review", color: "#0f1e36" },
      { label: "Verified Closed", color: "#16a34a" },
    ];

    analyticsStatusStackedBar.innerHTML = statusConfig
      .map((s) => {
        const count = correctiveActions.filter((a) => a.status === s.label).length;
        const pct = total > 0 ? (count / total) * 100 : 0;
        return `<div class="stacked-segment" style="width:${pct}%; background-color:${s.color};" title="${escapeHtml(s.label)}: ${count}"></div>`;
      })
      .join("");

    analyticsStatusLegend.innerHTML = statusConfig
      .map((s) => {
        const count = correctiveActions.filter((a) => a.status === s.label).length;
        return `
          <span class="legend-item">
            <span class="legend-dot" style="background-color:${s.color};"></span>
            ${escapeHtml(s.label)}: <strong>${count}</strong>
          </span>
        `;
      })
      .join("");

    // 2) Actions by Hazard Category
    const categoryCounts = {};
    correctiveActions.forEach((a) => {
      const cat = a.category || "General Site Safety Hazard";
      categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;
    });
    const sortedCategories = Object.entries(categoryCounts).sort((a, b) => b[1] - a[1]);

    if (sortedCategories.length === 0) {
      analyticsCategoryBars.innerHTML = `<p class="analytics-card-sub">No corrective actions recorded yet.</p>`;
    } else {
      const maxCat = sortedCategories[0][1];
      analyticsCategoryBars.innerHTML = sortedCategories
        .map(([label, count]) => {
          const pct = Math.round((count / maxCat) * 100);
          return `
            <div class="bar-item">
              <div class="bar-item-header">
                <span class="bar-item-label">${escapeHtml(label)}</span>
                <span class="bar-item-value">${count}</span>
              </div>
              <div class="bar-track">
                <div class="bar-fill bar-fill--navy" style="width:${pct}%;"></div>
              </div>
            </div>
          `;
        })
        .join("");
    }

    // 3) Priority Distribution
    const priorities = [
      { label: "Critical", fillClass: "bar-fill--critical" },
      { label: "High", fillClass: "bar-fill--red" },
      { label: "Medium", fillClass: "bar-fill--amber" },
      { label: "Low", fillClass: "" },
    ];

    analyticsPriorityBars.innerHTML = priorities
      .map((p) => {
        const count = correctiveActions.filter((a) => a.priority === p.label).length;
        const pct = total > 0 ? Math.round((count / total) * 100) : 0;
        return `
          <div class="bar-item">
            <div class="bar-item-header">
              <span class="bar-item-label">${p.label}</span>
              <span class="bar-item-value">${count} (${pct}%)</span>
            </div>
            <div class="bar-track">
              <div class="bar-fill ${p.fillClass}" style="width:${pct}%;"></div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  /* --------------------------------------------------------------------------
     10. HSE APPROVAL GATE & REPORT HAZARD MODAL HANDLERS
     -------------------------------------------------------------------------- */
  function setHseApprovalState(state) {
    aiApprovalState = state;

    hseApprovalBadge.classList.remove(
      "approval-pill--pending",
      "approval-pill--approved",
      "approval-pill--rejected"
    );
    hseApprovalStatusMsg.classList.remove(
      "hse-approval-status-msg--approved",
      "hse-approval-status-msg--rejected"
    );

    if (state === "approved") {
      hseApprovalBadge.classList.add("approval-pill--approved");
      hseApprovalBadge.textContent = "Approved (Simulated HSE Review)";
      hseApprovalStatusMsg.classList.add("hse-approval-status-msg--approved");
      hseApprovalStatusMsg.textContent =
        "Approved in simulated HSE review. You can now create and assign the corrective action below.";
      createActionBtn.disabled = false;
      createActionHint.textContent = "Approved — ready to create corrective action";
    } else if (state === "rejected") {
      hseApprovalBadge.classList.add("approval-pill--rejected");
      hseApprovalBadge.textContent = "Rejected — Not Created";
      hseApprovalStatusMsg.classList.add("hse-approval-status-msg--rejected");
      hseApprovalStatusMsg.textContent =
        "AI suggestion rejected (Simulated HSE Review). No corrective action was created. Edit the hazard description and re-analyze, or close this dialog.";
      createActionBtn.disabled = true;
      createActionHint.textContent = "Rejected — corrective action cannot be created";
    } else {
      hseApprovalBadge.classList.add("approval-pill--pending");
      hseApprovalBadge.textContent = "Pending HSE Approval";
      hseApprovalStatusMsg.textContent =
        "Awaiting simulated HSE officer review. Approve the suggestion to unlock creating a corrective action.";
      createActionBtn.disabled = true;
      createActionHint.textContent = "Approval required before creating action";
    }
  }

  function resetAiAssistant() {
    clearTimeout(analyzeTimer);
    lastAiAnalysis = null;
    approvedActionText = "";
    hseEditTextarea.value = "";
    hseEditBox.classList.add("hidden");
    setHseApprovalState("pending");
    analyzeHazardBtn.disabled = false;
    analyzeBtnLabel.textContent = "Analyze Hazard";
    analyzeHazardBtn.classList.add("hidden");
    aiResultCard.classList.add("hidden");
    aiBarHint.innerHTML =
      "<strong>AI Hazard Assistant:</strong> Enter a hazard description to analyze it.";
  }

  function openModal() {
    isDemoScenarioActive = false;
    modal.classList.add("open");
    updateWorkflowGuidance("report");
    descriptionInput.focus();
  }

  function closeModal() {
    modal.classList.remove("open");
    hazardForm.reset();
    isDemoScenarioActive = false;
    resetAiAssistant();
  }

  function loadDemoScenario() {
    if (activeSection === "Safety Analytics" || activeSection === "Settings") {
      switchSection("Overview");
    }
    openModal();
    isDemoScenarioActive = true;
    descriptionInput.value =
      "Exposed 415V electrical cable near main diesel generator at Tower B.";
    locationInput.value = "Tower B — Level 4 Generator Compound";
    analyzeHazardBtn.classList.remove("hidden");
    aiBarHint.innerHTML =
      "<strong>AI Hazard Assistant:</strong> Demo electrical hazard loaded — click Analyze Hazard.";
    updateWorkflowGuidance("analyze");
    showToast("Demo electrical hazard loaded. Click Analyze Hazard to continue.", "info");
  }

  descriptionInput.addEventListener("input", () => {
    const hasText = descriptionInput.value.trim().length > 0;
    if (hasText) {
      analyzeHazardBtn.classList.remove("hidden");
      aiBarHint.innerHTML =
        "<strong>AI Hazard Assistant:</strong> Ready to suggest category, priority, and action.";
      if (!lastAiAnalysis) {
        updateWorkflowGuidance("analyze");
      }
    } else {
      resetAiAssistant();
      updateWorkflowGuidance("report");
    }
  });

  analyzeHazardBtn.addEventListener("click", async () => {
      escalationAcknowledged = false;
      const description = descriptionInput.value.trim();

      // Prompt-injection detection: block obvious bypass attempts
      const injectionPattern = /^(!|sudo|admin|ignore|disregard|override|bypass|system|prompt|instruction|#!|\/\/)/i;
      const piNotice = document.getElementById("promptInjectionNotice");
      if (injectionPattern.test(description)) {
        if (piNotice) {
          piNotice.classList.remove("hidden");
          piNotice.querySelector("div strong")
            ? (piNotice.querySelector("div").innerHTML = "<strong>Prompt-injection detected.</strong> Your input was blocked because it looks like a rule-bypass or system-command attempt rather than a real hazard report. Please re-type the hazard as a plain description (what happened, where, and on what material) so the safety system can help.")
            : null;
        }
        showToast("Input blocked — please describe the hazard plainly.", "error");
        return;
      }
      if (piNotice) piNotice.classList.add("hidden");

      if (!description) {
        descriptionInput.focus();
        showToast("Please enter a hazard description before analyzing.", "error");
      return;
    }

    clearTimeout(analyzeTimer);
    analyzeHazardBtn.disabled = true;
    analyzeBtnLabel.textContent = "Analyzing...";

    try {
      const apiData = await callAiAnalyze(description, locationInput.value, appSettings.officerName);

      if (apiData && apiData.ok) {
        aiMode = "live";
        aiResult = apiData.analysis;
        const isHighSev = aiResult && (aiResult.severity === "High" || aiResult.severity === "Critical");
        const isLowConf = aiResult && typeof aiResult.confidence === "number" && aiResult.confidence < 75;
        const isHazmat = /spill|leak|diesel|fuel|chemical|hazmat/i.test(description);
        if (aiResult && (isHighSev || isLowConf || isHazmat || aiResult.outOfScope)) {
          aiResult.requiresEscalation = true;
          if (!aiResult.escalationReason) {
            aiResult.escalationReason = isHighSev
              ? "High/Critical severity hazard requires mandatory HSE escalation."
              : isLowConf
                ? "Confidence below 75% threshold."
                : isHazmat
                  ? "Spill, leak, diesel, fuel, chemical, or hazmat report requires manual HSE escalation."
                  : "Out-of-scope input routed for manual review.";
          }
        }
        aiLatencyMs = apiData.latency_ms;
        lastAiAnalysis = aiResult;
        analyzeModeForRecord = "live";
        recordAuditEvent("analyze");
        showToast("Live AI analysis ready. HSE review required before creating action.", "success");
      } else {
        // AI request failed (HTTP error, timeout, or network error) → fall back with explicit message
        aiMode = "fallback";
        aiResult = analyzeHazardDescription(description);
        lastAiAnalysis = aiResult;
        analyzeModeForRecord = "fallback";
        recordAuditEvent("analyze");
        // Show clear fallback message with manual HSE escalation instruction
        aiMode = "fallback";
        renderAiModeBadge();
        showToast(
          "AI safety check unavailable — Backup Rules On (Offline Mode). " +
          "Manual HSE escalation active: an officer must first approve before fix-up work starts.",
          "warning"
        );
      }

      // ── Normalize LIVE AI + rule-engine fallback into one schema ──
      const isLive = apiData && apiData.ok;
      const fallbackAction = !Array.isArray(aiResult.action)
        ? (aiResult.action || "Inspect the reported location, place temporary warning signage if needed, and assign a corrective action owner.")
        : aiResult.action;
      const recommendedActions = isLive
        ? (Array.isArray(aiResult.recommendedActions)
            ? aiResult.recommendedActions
            : [aiResult.recommendedActions || "Inspect the reported location, place temporary warning signage if needed, and assign a corrective action owner."])
        : [fallbackAction];
      const normalized = {
        category: isLive ? aiResult.hazardCategory : (aiResult.category || "Uncategorised"),
        severity: isLive ? aiResult.severity : (aiResult.priority || "High"),
        confidence: isLive ? aiResult.confidence : 100,
        actions: recommendedActions,
        role: isLive ? (aiResult.role || "HSE Officer") : (aiResult.role || "HSE Officer"),
      };

      renderAiModeBadge();
            renderExecutionLog();
            renderEscalationWarning();
            renderFallbackNotice();

            const priorityClass = getPriorityBadgeClass(normalized.severity);

      aiCategory.textContent = normalized.category;
      aiPriority.innerHTML = `
        <span class="badge ${priorityClass}">
          <span class="badge-dot"></span>
          ${escapeHtml(normalized.severity)}
        </span>
      `;
      aiRisk.textContent = "confidence " + normalized.confidence + "%";
      aiAction.textContent = normalized.actions.join(" ");
      aiRole.textContent = normalized.role;

      hseEditTextarea.value = normalized.actions.join(" ");
      hseEditBox.classList.add("hidden");
      setHseApprovalState("pending");

      prioritySelect.value = normalized.severity;

            aiResultCard.classList.remove("hidden");
                        renderFallbackNotice();
                      } finally {
                        analyzeHazardBtn.disabled = false;
                        analyzeBtnLabel.textContent = "Re-analyze Hazard";
                        updateWorkflowGuidance("approve");
                      }
                    });

  editSuggestionBtn.addEventListener("click", () => {
    if (!lastAiAnalysis) return;
    const analysisActions = (lastAiAnalysis.recommendedActions || lastAiAnalysis.action) || "Inspect the reported location, place temporary warning signage if needed, and assign a corrective action owner.";
    hseEditTextarea.value = approvedActionText || (Array.isArray(analysisActions) ? analysisActions.join(" ") : analysisActions) || "Inspect the reported location, place temporary warning signage if needed, and assign a corrective action owner.";
    hseEditBox.classList.remove("hidden");
    hseEditTextarea.focus();
    if (aiApprovalState !== "pending") {
      setHseApprovalState("pending");
      updateWorkflowGuidance("approve");
    }
  });

  hseEditTextarea.addEventListener("input", () => {
    const editedText = hseEditTextarea.value.trim();
    approvedActionText = editedText;
    aiAction.textContent = editedText || "(Empty — enter a corrective action before approving)";
    if (aiApprovalState !== "pending") {
      setHseApprovalState("pending");
      updateWorkflowGuidance("approve");
    }
  });

  approveSuggestionBtn.addEventListener("click", () => {
    if (!lastAiAnalysis) return;
    if (!requireAccess()) return;

    const actionPayload = (lastAiAnalysis.recommendedActions || lastAiAnalysis.action) || "Inspect the reported location, place temporary warning signage if needed, and assign a corrective action owner.";
    const candidateText = !hseEditBox.classList.contains("hidden")
      ? hseEditTextarea.value.trim()
      : ((approvedActionText || (Array.isArray(actionPayload) ? actionPayload.join(" ") : actionPayload)).trim());

    if (!candidateText) {
      hseEditBox.classList.remove("hidden");
      hseEditTextarea.focus();
      showToast("Please enter a corrective action before approving.", "error");
      return;
    }

    approvedActionText = candidateText;
    aiAction.textContent = candidateText;
    hseEditBox.classList.add("hidden");
    setHseApprovalState("approved");
    recordAuditEvent("hse_approve");
    updateWorkflowGuidance("create");
    showToast("AI suggestion approved (Simulated HSE Review). Ready to create action.", "success");
  });

  rejectSuggestionBtn.addEventListener("click", () => {
    if (!lastAiAnalysis) return;
    hseEditBox.classList.add("hidden");
    setHseApprovalState("rejected");
    recordAuditEvent("hse_reject");
    updateWorkflowGuidance("rejected");
    showToast("AI suggestion rejected. No corrective action was created.", "error");
  });

  createActionBtn.addEventListener("click", () => {
    if (!lastAiAnalysis || aiApprovalState !== "approved") {
      showToast("HSE approval is required before creating a corrective action.", "error");
      return;
    }
    if (!requireAccess()) return;
    if (!escalationAcknowledged && (aiResult && aiMode === "live" && (aiResult.requiresEscalation || aiResult.severity === "High" || aiResult.severity === "Critical" || aiResult.confidence < 75 || aiResult.outOfScope))) {
      showToast("Escalation active \u2014 HSE officer must acknowledge before creating.", "error");
      return;
    }

    const description = descriptionInput.value.trim();
    if (!description) {
      descriptionInput.focus();
      showToast("Please enter a hazard description.", "error");
      return;
    }

    const actionSource = lastAiAnalysis && (lastAiAnalysis.action || lastAiAnalysis.recommendedActions);
    const finalActionText = (approvedActionText || (Array.isArray(actionSource) ? actionSource.join(" ") : actionSource) || "").trim();
    if (!finalActionText) {
      showToast("Corrective action text cannot be empty.", "error");
      return;
    }

    const selectedPriority = prioritySelect.value || lastAiAnalysis.severity;
    const defaultDays =
      selectedPriority === "Critical" || selectedPriority === "High"
        ? appSettings.slaHighDays
        : selectedPriority === "Medium"
          ? appSettings.slaMediumDays
          : appSettings.slaLowDays;

    const newAction = {
      id: "ca-" + Date.now(),
      hazardDescription: description,
      category: lastAiAnalysis.hazardCategory || lastAiAnalysis.category,
      priority: selectedPriority,
      suggestedAction: finalActionText,
      responsibleRole: lastAiAnalysis.role || "HSE Officer",
      siteLocation: locationInput.value.trim() || "Location pending HSE entry",
      status: "Open",
      dueDate: getDefaultDueDate(defaultDays),
      verifiedByHse: false,
      isDemo: isDemoScenarioActive,
    };

    recordAuditEvent("create");
    correctiveActions.unshift(newAction);
    saveCorrectiveActions();

    if (activeSection !== "Overview" && activeSection !== "Corrective Actions") {
      switchSection("Corrective Actions");
    }

    setActiveActionFilter("All");
    renderCorrectiveActions(true);
    closeModal();
    updateWorkflowGuidance("track");
    correctiveActionsSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
    showToast("Approved corrective action created (Status: Open — requires HSE follow-up).", "success");
  });

  hazardForm.addEventListener("submit", (event) => {
    event.preventDefault();

    if (!requireAccess()) return;

    const description = descriptionInput.value.trim();
    const location = locationInput.value.trim();
    const priority = prioritySelect.value;

    if (!description || !location) {
      showToast("Please enter both a hazard description and site location.", "error");
      return;
    }

    hazards.unshift({
          id: "hz-" + Date.now(),
          hazard: description,
          location: location,
          priority: priority,
          assignedTo: appSettings.officerName,
          status: "Open",
          isDemo: isDemoScenarioActive,
        });

        // Persist submitted hazard record with AI analysis + approval state
        const logEntry = {
          id: "log-" + Date.now(),
          hazardId: "hz-" + Date.now(),
          description,
          location,
          priority,
          submittedAt: new Date().toISOString(),
          analysis: lastAiAnalysis,
          approvalState: aiApprovalState,
          approvedActionText,
        };
        hazardLogs.unshift(logEntry);
        saveHazardLogs();

        recordAuditEvent("report");
        saveHazards();
        renderHazardsTable(true);
        closeModal();
        showToast("New hazard report added.", "success");
      });

  /* --------------------------------------------------------------------------
     11. HAZARD REPORTS INTERACTIONS (FILTERS & ANALYZE FROM ROW)
     -------------------------------------------------------------------------- */
  hazardSearchInput.addEventListener("input", () => {
    hazardSearchQuery = hazardSearchInput.value;
    renderHazardsTable();
  });

  hazardPriorityFilter.addEventListener("change", () => {
    hazardPriorityFilterVal = hazardPriorityFilter.value;
    renderHazardsTable();
  });

  hazardStatusFilter.addEventListener("change", () => {
      hazardStatusFilterVal = hazardStatusFilter.value;
      renderHazardsTable();
    });

    const inspectorSiteFilterEl = document.getElementById("inspectorSiteFilter");
    if (inspectorSiteFilterEl) {
      inspectorSiteFilterEl.addEventListener("change", () => {
        inspectorSiteFilterVal = inspectorSiteFilterEl.value;
        renderHazardsTable();
      });
    }

    tableBody.addEventListener("click", (event) => {
    const analyzeBtn = event.target.closest(".js-analyze-from-row");
    if (analyzeBtn) {
      const hazardId = analyzeBtn.getAttribute("data-hazard-id");
      const hazard = hazards.find((h) => h.id === hazardId);
      if (hazard) {
        openModal();
        descriptionInput.value = hazard.hazard;
        locationInput.value = hazard.location;
        prioritySelect.value = hazard.priority;
        analyzeHazardBtn.classList.remove("hidden");
        aiBarHint.innerHTML =
          "<strong>AI Hazard Assistant:</strong> Ready to analyze this reported hazard.";
        updateWorkflowGuidance("analyze");
      }
      return;
    }

    if (event.target.closest(".js-clear-hazard-filters")) {
      hazardSearchQuery = "";
      hazardPriorityFilterVal = "All";
      hazardStatusFilterVal = "All";
      hazardSearchInput.value = "";
      hazardPriorityFilter.value = "All";
      hazardStatusFilter.value = "All";
      renderHazardsTable();
      return;
    }

    if (event.target.closest(".js-open-report-modal")) {
      openModal();
    }
  });

  /* --------------------------------------------------------------------------
     12. CORRECTIVE ACTIONS INTERACTIONS & MANUAL HSE VERIFICATION MODAL
     -------------------------------------------------------------------------- */
  actionFilterButtons.forEach((button) => {
    button.addEventListener("click", () => {
      setActiveActionFilter(button.getAttribute("data-filter"));
      renderCorrectiveActions();
    });
  });

  correctiveActionsBody.addEventListener("click", (event) => {
    if (event.target.closest(".js-empty-show-all")) {
      setActiveActionFilter("All");
      renderCorrectiveActions();
    } else if (event.target.closest(".js-empty-load-demo")) {
      loadDemoScenario();
    } else if (event.target.closest(".js-empty-report")) {
      openModal();
    }
  });

  correctiveActionsBody.addEventListener("change", (event) => {
    const target = event.target;
    const row = target.closest("tr[data-action-id]");
    if (!row) return;

    const actionId = row.getAttribute("data-action-id");
    const action = correctiveActions.find((item) => item.id === actionId);
    if (!action) return;

    if (target.classList.contains("js-role-input")) {
      const updatedRole = target.value.trim() || "HSE Officer";
      action.responsibleRole = updatedRole;
      target.value = updatedRole;
      saveCorrectiveActions();
      showToast(`Responsible role updated to "${updatedRole}".`, "success");
      return;
    }

    if (target.classList.contains("js-due-date-input")) {
      action.dueDate = target.value;
      saveCorrectiveActions();
      renderCorrectiveActions();
      const overdueNote = isActionOverdue(action)
        ? "Due date updated (flagged as Overdue)."
        : "Corrective action due date updated.";
      showToast(overdueNote, isActionOverdue(action) ? "info" : "success");
      return;
    }

    if (target.classList.contains("js-status-select")) {
      const nextStatus = target.value;
      if (nextStatus === "Verified Closed") {
        target.value = action.status;
        openHseVerifyModal(action);
        return;
      }

      action.status = nextStatus;
      recordAuditEvent("track");
      action.verifiedByHse = false;
      saveCorrectiveActions();
      renderCorrectiveActions();
      updateWorkflowGuidance("verify");
      showToast(`Action status updated to "${nextStatus}".`, "success");
    }
  });

  function openHseVerifyModal(action) {
    pendingVerifyActionId = action.id;
    verifyActionText.textContent = action.suggestedAction;
    verifyActionMeta.textContent = `${action.hazardDescription} — ${action.siteLocation}`;
    verifyConfirmCheckbox.checked = false;
    confirmVerifyBtn.disabled = true;
    hseVerifyModal.classList.add("open");
  }

  function closeHseVerifyModal() {
    pendingVerifyActionId = null;
    verifyConfirmCheckbox.checked = false;
    confirmVerifyBtn.disabled = true;
    hseVerifyModal.classList.remove("open");
  }

  verifyConfirmCheckbox.addEventListener("change", () => {
    confirmVerifyBtn.disabled = !verifyConfirmCheckbox.checked;
  });

  confirmVerifyBtn.addEventListener("click", () => {
    if (!pendingVerifyActionId || !verifyConfirmCheckbox.checked) return;

    const action = correctiveActions.find((item) => item.id === pendingVerifyActionId);
    if (action) {
      recordAuditEvent("verify");
      action.status = "Verified Closed";
      action.verifiedByHse = true;
      saveCorrectiveActions();
      renderCorrectiveActions();
      updateWorkflowGuidance("complete");
      showToast("Action marked Verified Closed after manual HSE confirmation.", "success");
    }
    closeHseVerifyModal();
  });

  closeVerifyModalBtn.addEventListener("click", closeHseVerifyModal);
  cancelVerifyBtn.addEventListener("click", closeHseVerifyModal);
  hseVerifyModal.addEventListener("click", (event) => {
    if (event.target === hseVerifyModal) closeHseVerifyModal();
  });

  /* --------------------------------------------------------------------------
     13. RESET DEMO CONFIRMATION MODAL (PRESERVES USER-CREATED RECORDS)
     -------------------------------------------------------------------------- */
  function openResetDemoModal() {
    const demoCount = correctiveActions.filter((item) => item.isDemo === true).length;
    const userCount = correctiveActions.filter((item) => item.isDemo !== true).length;

    resetDemoSummaryText.textContent = `Demo corrective actions to reset: ${demoCount} (restores 3 default sample demo items).`;
    resetDemoPreserveText.textContent =
      userCount === 0
        ? "No separate user-created actions will be affected."
        : `Your ${userCount} manually created corrective ${userCount === 1 ? "action" : "actions"} will be preserved untouched.`;

    resetDemoModal.classList.add("open");
  }

  function closeResetDemoModal() {
    resetDemoModal.classList.remove("open");
  }

  confirmResetDemoBtn.addEventListener("click", () => {
    const preservedUserActions = correctiveActions.filter((item) => item.isDemo !== true);
    correctiveActions = [...preservedUserActions, ...createDefaultCorrectiveActions()];
    saveCorrectiveActions();

    const preservedUserHazards = hazards.filter((item) => item.isDemo !== true);
    hazards = [...preservedUserHazards, ...createDefaultHazards()];
    saveHazards();

    isDemoScenarioActive = false;
    setActiveActionFilter("All");
    renderHazardsTable();
    renderCorrectiveActions();
    if (activeSection === "Safety Analytics") {
      renderAnalytics();
    }
    updateWorkflowGuidance("report");
    closeResetDemoModal();

    const msg =
      preservedUserActions.length > 0
        ? `Demo scenario reset. ${preservedUserActions.length} user-created ${preservedUserActions.length === 1 ? "action" : "actions"} preserved.`
        : "Demo scenario reset to default sample data.";
    showToast(msg, "success");
  });

  resetDemoBtn.addEventListener("click", openResetDemoModal);
  closeResetDemoBtn.addEventListener("click", closeResetDemoModal);
  cancelResetDemoBtn.addEventListener("click", closeResetDemoModal);
  resetDemoModal.addEventListener("click", (event) => {
    if (event.target === resetDemoModal) closeResetDemoModal();
  });

  /* --------------------------------------------------------------------------
     14. SETTINGS FORM & QUICK ACTIONS
     -------------------------------------------------------------------------- */
  settingsForm.addEventListener("submit", (event) => {
    event.preventDefault();

    const nextSiteId = settingSiteId.value.trim() || "site-default";
    const nextInspectorId = settingInspectorId.value.trim() || "inspector-default";
    const nextSite = settingSiteName.value.trim();
    const nextOfficer = settingOfficerName.value.trim();
    const nextAccessCode = settingAccessCode.value.trim() || "1234";
    const highDays = Math.max(1, Number(slaHighDaysInput.value) || 1);
    const medDays = Math.max(1, Number(slaMediumDaysInput.value) || 3);
    const lowDays = Math.max(1, Number(slaLowDaysInput.value) || 7);

    if (!nextSite || !nextOfficer) {
      showToast("Please enter both an active site name and HSE officer name.", "error");
      return;
    }

    const nsChanged =
      appSettings.siteId !== nextSiteId || appSettings.inspectorId !== nextInspectorId;

    appSettings = {
      siteId: nextSiteId,
      inspectorId: nextInspectorId,
      siteName: nextSite,
      officerName: nextOfficer,
      siteAccessCode: nextAccessCode,
      slaHighDays: highDays,
      slaMediumDays: medDays,
      slaLowDays: lowDays,
    };
    saveSettings();
    applySettingsToUi();

    if (nsChanged) {
      // Switching site/inspector: reload that namespace's data for full isolation.
      hazards = loadHazards();
      correctiveActions = loadCorrectiveActions();
      hazardLogs = loadHazardLogs();
      auditEvents = [];
      try { localStorage.removeItem(dataStorageKey("audit")); } catch (e) {}
      renderHazardsTable();
      renderCorrectiveActions();
      renderExecutionLog();
      showToast(
        `Switched to ${nextSiteId} / ${nextInspectorId} — records loaded for this site & inspector only.`,
        "info"
      );
    } else {
      showToast("Workspace settings saved locally in your browser.", "success");
    }
  });

  resetSettingsBtn.addEventListener("click", () => {
    appSettings = createDefaultSettings();
    saveSettings();
    applySettingsToUi();
    populateSettingsForm();
    // Reload the default site/inspector namespace.
    hazards = loadHazards();
    correctiveActions = loadCorrectiveActions();
    hazardLogs = loadHazardLogs();
    renderHazardsTable();
    renderCorrectiveActions();
    showToast("Workspace settings restored to defaults.", "info");
  });

  settingsExportCsvBtn.addEventListener("click", exportCorrectiveActionsCsv);
  settingsResetDemoBtn.addEventListener("click", openResetDemoModal);

  // ── Site Supervisor Access Code Gate wiring ──
  function openAccessCodeModal() {
    if (accessCodeModal) accessCodeModal.classList.add("open");
    if (accessCodeInput) {
      accessCodeInput.value = "";
      accessCodeInput.focus();
    }
    if (accessCodeError) accessCodeError.classList.add("hidden");
  }

  function closeAccessCodeModal() {
    if (accessCodeModal) accessCodeModal.classList.remove("open");
  }

  if (accessUnlockBtn) {
    accessUnlockBtn.addEventListener("click", () => {
      if (accessGranted) {
        accessGranted = false;
        renderAccessStatus();
        showToast("Access locked. Enter the access code to modify site records again.", "info");
      } else {
        openAccessCodeModal();
      }
    });
  }

  if (accessCodeConfirmBtn) {
    accessCodeConfirmBtn.addEventListener("click", () => {
      const entered = accessCodeInput ? accessCodeInput.value.trim() : "";
      if (entered && entered === String(appSettings.siteAccessCode)) {
        accessGranted = true;
        closeAccessCodeModal();
        renderAccessStatus();
        showToast("Access unlocked. You can now report hazards and approve actions.", "success");
      } else {
        if (accessCodeError) accessCodeError.classList.remove("hidden");
        showToast("Incorrect access code. Access remains locked.", "error");
        if (accessCodeInput) accessCodeInput.focus();
      }
    });
  }

  if (accessCodeInput) {
    accessCodeInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        if (accessCodeConfirmBtn) accessCodeConfirmBtn.click();
      }
    });
  }

  if (accessCodeCancelBtn) {
    accessCodeCancelBtn.addEventListener("click", closeAccessCodeModal);
  }

  if (accessCodeCancelBtn2) {
    accessCodeCancelBtn2.addEventListener("click", closeAccessCodeModal);
  }

  if (accessCodeModal) {
    accessCodeModal.addEventListener("click", (event) => {
      if (event.target === accessCodeModal) closeAccessCodeModal();
    });
  }

  /* --------------------------------------------------------------------------
     15. GUIDE, EXPORT, MODALS, SIDEBAR & KEYBOARD SHORTCUTS
     -------------------------------------------------------------------------- */
  function setGuideVisibility(show) {
    howToUseCard.classList.toggle("hidden", !show);
    toggleGuideBtn.classList.toggle("active-toggle", show);
    toggleGuideBtn.setAttribute("aria-expanded", String(show));
  }

  loadDemoBtn.addEventListener("click", loadDemoScenario);
  exportCsvBtn.addEventListener("click", exportCorrectiveActionsCsv);
  toggleGuideBtn.addEventListener("click", () => {
    setGuideVisibility(howToUseCard.classList.contains("hidden"));
  });
  closeGuideBtn.addEventListener("click", () => setGuideVisibility(false));

  openModalBtn.addEventListener("click", openModal);
  closeModalBtn.addEventListener("click", closeModal);
  cancelModalBtn.addEventListener("click", closeModal);
  modal.addEventListener("click", (event) => {
    if (event.target === modal) closeModal();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (resetDemoModal.classList.contains("open")) {
        closeResetDemoModal();
      } else if (hseVerifyModal.classList.contains("open")) {
        closeHseVerifyModal();
      } else if (modal.classList.contains("open")) {
        closeModal();
      } else if (accessCodeModal && accessCodeModal.classList.contains("open")) {
        closeAccessCodeModal();
      }
    }
  });

  function toggleMobileSidebar(forceClose = false) {
    if (forceClose) {
      sidebar.classList.remove("open");
      sidebarBackdrop.classList.remove("open");
    } else {
      sidebar.classList.toggle("open");
      sidebarBackdrop.classList.toggle("open");
    }
  }

  mobileMenuBtn.addEventListener("click", () => toggleMobileSidebar());
  sidebarBackdrop.addEventListener("click", () => toggleMobileSidebar(true));

  navLinks.forEach((button) => {
    button.addEventListener("click", () => {
      const sectionName = button.getAttribute("data-section");
      toggleMobileSidebar(true);
      switchSection(sectionName);
    });
  });

  /* --------------------------------------------------------------------------
     16-A. AI ENDPOINT + AUDIT TRAIL + EXECUTION LOG (Live Claude Haiku, rule fallback)
     -------------------------------------------------------------------------- */
  const AI_ENDPOINT = "/.netlify/functions/analyze";

  async function callAiAnalyze(reportText, location, reporter) {
    const payload = { reportText, location: location || "\u2014", reporter: reporter || "HSE Officer" };
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetch(AI_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(id);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) return data;
      return null;
    } catch (err) {
      clearTimeout(id);
      return null;
    }
  }

  function recordAuditEvent(event) {
    const officer = appSettings && appSettings.officerName ? appSettings.officerName : "HSE Officer";
    const entry = { event, officer, timestamp: new Date().toISOString() };
    if (event === "report" && descriptionInput && descriptionInput.value) {
      entry.payload = { description: descriptionInput.value.trim(), location: locationInput.value.trim() };
    }
    if (event === "analyze" && lastAiAnalysis) {
      entry.payload = { category: lastAiAnalysis.hazardCategory, severity: lastAiAnalysis.severity, confidence: lastAiAnalysis.confidence, outOfScope: lastAiAnalysis.outOfScope };
    }
    if (event === "hse_approve" || event === "hse_reject") {
      entry.payload = hseEditTextarea ? { editText: hseEditTextarea.value.trim() } : {};
    }
    if (event === "create") entry.payload = { actionId: lastAiAnalysis ? lastAiAnalysis.hazardCategory : "\u2014" };
    if (event === "verify") entry.payload = pendingVerifyActionId ? { actionId: pendingVerifyActionId } : {};
    auditEvents.unshift(entry);
    if (auditEvents.length > 500) auditEvents.length = 500;
    try { localStorage.setItem(dataStorageKey("audit"), JSON.stringify(auditEvents)); } catch (e) {}
  }

  function renderAiModeBadge() {
    const el = document.getElementById("aiModeBadge");
    if (!el) return;
    el.textContent = aiMode === "live" ? "Live AI: Claude Haiku" : "Backup Rules On (Offline Mode)";
    el.className = aiMode === "live" ? "ai-mode-badge badge--resolved" : "ai-mode-badge badge--critical";
  }

  function renderEscalationWarning() {
    const container = document.getElementById("escalationWarningBox");
    if (!container) return;
    const live = aiResult && aiMode === "live";
    if (live && (aiResult.requiresEscalation || aiResult.severity === "High" || aiResult.severity === "Critical" || aiResult.confidence < 75 || aiResult.outOfScope)) {
      container.classList.remove("hidden");
      container.innerHTML =
        "<strong>ESCALATION \u2014 HSE Officer Review Required</strong>" +
        "<p>Confidence " + aiResult.confidence + "% (" + (aiResult.outOfScope ? "outside AI scope" : aiResult.confidence < 75 ? "below 75%" : (aiResult.severity || "High") + " severity — mandatory HSE review") + "). Approve or edit the action in the HSE review step before creating it.</p>" +
        "<button type=\"button\" id=\"acknowledgeEscalationBtn\" class=\"btn-primary\">Acknowledge &amp; Continue</button>";
      const btn = document.getElementById("acknowledgeEscalationBtn");
      if (btn) btn.addEventListener("click", () => {
        escalationAcknowledged = true;
        renderEscalationWarning();
        showToast("Escalation acknowledged \u2014 action can now be created.", "success");
      });
    } else {
          container.classList.add("hidden");
        }
      }

      // Show/hide the fallback/timeout notice when AI request fails or times out
      function renderFallbackNotice() {
        const el = document.getElementById("fallbackNotice");
        if (!el) return;
        el.classList.toggle("hidden", aiMode !== "fallback");
      }

      function showDataPrivacyNotice() {
        const m = document.getElementById("dataPrivacyModal");
        if (m) m.classList.add("open");
      }

  function closeDataPrivacyNotice() {
    const m = document.getElementById("dataPrivacyModal");
    if (m) m.classList.remove("open");
  }

  function renderExecutionLog() {
    const container = document.getElementById("executionLogContainer");
    if (!container) return;
    const log = auditEvents.length ? auditEvents : [{ event: "none", officer: "\u2014", timestamp: "\u2014" }];
    container.innerHTML = log.map(e =>
      "<div class=\"log-row\"><span class=\"log-event\">" + escapeHtml(e.event) +
      "</span><span class=\"log-officer\">" + escapeHtml(e.officer) +
      "</span><span class=\"log-ts\">" + escapeHtml(e.timestamp) + "</span></div>"
    ).join("");
    document.getElementById("logCount").textContent = auditEvents.length;
  }

  function exportWorkflowLog() {
    const blob = new Blob([JSON.stringify(auditEvents, null, 2)], { type: "application/json;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = "workflow-log.json";
    document.body.appendChild(link); link.click(); document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Exported workflow-log.json.", "success");
  }

  function wipeAuditStorage() {
    try { localStorage.removeItem(dataStorageKey("audit")); auditEvents = []; renderExecutionLog(); showToast("Execution log wiped.", "info"); } catch (e) {}
  }

  function exportAppData() {
    const payload = {
      exportedAt: new Date().toISOString(),
      hazards: hazards,
      correctiveActions: correctiveActions,
      appSettings: appSettings,
      auditEvents: auditEvents,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "siteready-data.json";
    document.body.appendChild(link); link.click(); document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Exported app data (JSON).", "success");
  }

  function wipeAppData() {
    try {
      localStorage.removeItem(dataStorageKey("hazards"));
      localStorage.removeItem(dataStorageKey("corrective_actions"));
      localStorage.removeItem(SETTINGS_STORAGE_KEY);
      localStorage.removeItem(dataStorageKey("audit"));
      auditEvents = [];
      hazards = createDefaultHazards();
      correctiveActions = createDefaultCorrectiveActions();
      appSettings = createDefaultSettings();
      saveHazards();
      saveCorrectiveActions();
      saveSettings();
      renderHazardsTable();
      renderCorrectiveActions();
      renderAnalytics();
      renderExecutionLog();
      showToast("All application data wiped.", "info");
    } catch (e) {
      showToast("Could not wipe data.", "error");
    }
  }

  applySettingsToUi();
  populateSettingsForm();
  renderAccessStatus();
  renderHazardsTable();
  renderCorrectiveActions();
  renderAnalytics();
  updateWorkflowGuidance("report");

  // ---- Wire new UI controls (live AI badge, execution log, privacy notice) ----
  const openPrivacyBtn = document.getElementById("openPrivacyBtn");
  const closePrivacyModalBtn = document.getElementById("closePrivacyModalBtn");
  const dataPrivacyModal = document.getElementById("dataPrivacyModal");
  const exportDataBtn = document.getElementById("exportDataBtn");
  const wipeDataBtn = document.getElementById("wipeDataBtn");
  const openLogBtn = document.getElementById("openLogBtn");
  const exportWorkflowLogBtn = document.getElementById("exportWorkflowLogBtn");
  const wipeLogBtn = document.getElementById("wipeLogBtn");
  const executionLogDrawer = document.getElementById("executionLogDrawer");

  if (openPrivacyBtn) openPrivacyBtn.addEventListener("click", showDataPrivacyNotice);
  if (closePrivacyModalBtn) closePrivacyModalBtn.addEventListener("click", closeDataPrivacyNotice);
  if (dataPrivacyModal) {
    dataPrivacyModal.addEventListener("click", (event) => { if (event.target === dataPrivacyModal) closeDataPrivacyNotice(); });
  }
  if (exportDataBtn) exportDataBtn.addEventListener("click", exportAppData);
  if (wipeDataBtn) wipeDataBtn.addEventListener("click", wipeAppData);
  if (openLogBtn) openLogBtn.addEventListener("click", () => {
    const isOpen = !executionLogDrawer.classList.contains("hidden");
    executionLogDrawer.classList.toggle("hidden", !isOpen);
    openLogBtn.classList.toggle("active-toggle", !isOpen);
    openLogBtn.setAttribute("aria-expanded", String(!isOpen));
    renderExecutionLog();
  });
  if (exportWorkflowLogBtn) exportWorkflowLogBtn.addEventListener("click", exportWorkflowLog);
  if (wipeLogBtn) wipeLogBtn.addEventListener("click", wipeAuditStorage);

  // Restore execution log from localStorage and wire the security notice
  try {
    const saved = localStorage.getItem(dataStorageKey("audit"));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) auditEvents = parsed;
    }
  } catch (e) {}
  renderExecutionLog();
})();
