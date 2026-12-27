(function () {
  const ROLE_ALIASES = {
    worker: "worker",
    field_worker: "worker",
    laborer: "worker",
    helper: "worker",
    rigger: "worker",
    scaffolder: "worker",
    viewer: "worker",
    supervisor: "supervisor",
    site_supervisor: "supervisor",
    foreman: "supervisor",
    area_lead: "supervisor",
    coordinator: "supervisor",
    hse_officer: "hse_officer",
    lead_hse_officer: "hse_officer",
    hse: "hse_officer",
    owner: "hse_officer",
    safety_manager: "hse_officer",
    manager: "hse_officer",
    admin: "hse_officer"
  };

  const ALLOWED_SECTIONS_BY_ROLE = {
    worker: ["hazard-reports"],
    supervisor: ["overview", "hazard-reports", "corrective-actions"],
    hse_officer: [
      "overview",
      "hazard-reports",
      "corrective-actions",
      "safety-analytics",
      "agent-command-center",
      "settings"
    ]
  };

  function normalizeRole(rawRole) {
    const key = String(rawRole || "worker").trim().toLowerCase().replace(/[\s-]+/g, "_");
    return ROLE_ALIASES[key] || "worker";
  }

  function decodeJwtClaims(session) {
    const token = session?.access_token;
    if (!token || token.split(".").length < 2) return {};
    try {
      const b64 = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
      return JSON.parse(atob(padded));
    } catch {
      return {};
    }
  }

  function getStoredRoleHint(session) {
    if (!session || !(session.user || session.access_token || session.id)) return "";
    try { return localStorage.getItem("mizanhse.lastRoleBucket") || ""; } catch (_e) { return ""; }
  }

  function resolveUiModeFromRole(roleOrSession, fallback = "worker") {
    let rawRole = "";
    if (typeof roleOrSession === "string") {
      rawRole = roleOrSession;
    } else if (roleOrSession && typeof roleOrSession === "object") {
      const claims = decodeJwtClaims(roleOrSession);
      const claimRole = claims?.role && !/^(authenticated|anon)$/i.test(claims.role) ? claims.role : "";
      rawRole =
        claims?.app_metadata?.role ||
        roleOrSession?.user?.app_metadata?.role ||
        roleOrSession?.app_metadata?.role ||
        claimRole ||
        getStoredRoleHint(roleOrSession) ||
        "";
    }
    const bucketRole = normalizeRole(rawRole || fallback || "worker");
    return bucketRole === "hse_officer" ? "manager" : bucketRole;
  }

  function shouldShowManualRoleSwitcher(opts) {
    const o = opts || {};
    return Boolean(o.isDemoMode || o.isAdminOverride);
  }

  function applyRoleRouting(session) {
    const claims = decodeJwtClaims(session);
    const claimRole = claims?.role && !/^(authenticated|anon)$/i.test(claims.role) ? claims.role : "";
    const rawRole =
      claims?.app_metadata?.role ||
      session?.user?.app_metadata?.role ||
      session?.app_metadata?.role ||
      claimRole ||
      getStoredRoleHint(session) ||
      "worker";
    const bucketRole = normalizeRole(rawRole);

    if (typeof document === "undefined" || !document.body) {
      return bucketRole;
    }

    const nextUiMode = bucketRole === "hse_officer" ? "manager" : bucketRole;
    if (document.body.dataset.roleBucket !== bucketRole) {
      document.body.dataset.roleBucket = bucketRole;
    }
    if (document.body.dataset.uiMode !== nextUiMode) {
      document.body.dataset.uiMode = nextUiMode;
    }

    const allowed = new Set(ALLOWED_SECTIONS_BY_ROLE[bucketRole] || ALLOWED_SECTIONS_BY_ROLE.worker);
    const sectionItems = document.querySelectorAll("[data-section]");

    sectionItems.forEach((el) => {
      const normalizedKey = String(el.dataset.section || "")
        .trim()
        .toLowerCase()
        .replace(/[\s_]+/g, "-");
      const visible = allowed.has(normalizedKey);
      const nextDisp = visible ? "" : "none";
      const nextAria = String(!visible);
      if (el.style.display !== nextDisp) el.style.display = nextDisp;
      if (el.getAttribute("aria-hidden") !== nextAria) el.setAttribute("aria-hidden", nextAria);
    });

    return bucketRole;
  }

  window.SiteReadyRoleRouting = {
    normalizeRole,
    resolveUiModeFromRole,
    shouldShowManualRoleSwitcher,
    applyRoleRouting,
    ALLOWED_SECTIONS_BY_ROLE
  };

  if (window.__supabaseSession) {
    applyRoleRouting(window.__supabaseSession);
  }
})();
