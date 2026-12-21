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
    safety_manager: "hse_officer",
    manager: "hse_officer",
    admin: "hse_officer"
  };

  const ALLOWED_NAV_BY_ROLE = {
    worker: ["hazard-reports", "hazards", "reports"],
    supervisor: ["overview", "hazard-reports", "hazards", "corrective-actions", "actions"],
    hse_officer: [
      "overview",
      "hazard-reports",
      "hazards",
      "corrective-actions",
      "actions",
      "safety-analytics",
      "analytics",
      "agent-command-center",
      "agent",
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
      return JSON.parse(atob(b64));
    } catch {
      return {};
    }
  }

  function applyRoleRouting(session) {
    const claims = decodeJwtClaims(session);
    const rawRole =
      claims?.app_metadata?.role ||
      session?.user?.app_metadata?.role ||
      claims?.role ||
      "worker";
    const bucketRole = normalizeRole(rawRole);

    document.body.dataset.roleBucket = bucketRole;
    document.body.dataset.uiMode = bucketRole === "hse_officer" ? "manager" : bucketRole;

    const allowed = new Set(ALLOWED_NAV_BY_ROLE[bucketRole] || ALLOWED_NAV_BY_ROLE.worker);
    const navItems = document.querySelectorAll("[data-nav-section], nav a[href^='#'], .sidebar [data-view], .nav-item[data-tab]");

    navItems.forEach((el) => {
      const key = (
        el.dataset.navSection ||
        el.dataset.view ||
        el.dataset.tab ||
        el.getAttribute("href") ||
        el.textContent ||
        ""
      )
        .replace(/^#/, "")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "-");

      const matchedKey = [...allowed].find((k) => key === k || key.includes(k));
      const visible = Boolean(matchedKey);
      el.style.display = visible ? "" : "none";
      el.setAttribute("aria-hidden", String(!visible));
    });

    return bucketRole;
  }

  window.SiteReadyRoleRouting = {
    normalizeRole,
    applyRoleRouting,
    ALLOWED_NAV_BY_ROLE
  };

  if (window.__supabaseSession) {
    applyRoleRouting(window.__supabaseSession);
  }
})();
