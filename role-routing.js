(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.SiteReadyRoleRouting = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const WORKER_ROLES = new Set(["viewer", "worker", "field_worker", "field worker"]);
  const MANAGER_ROLES = new Set([
    "lead_hse_officer",
    "lead hse officer",
    "hse_officer",
    "hse officer",
    "hse_inspector",
    "hse inspector",
    "admin",
    "manager",
    "site_supervisor",
    "site supervisor"
  ]);

  function normalizeRoleValue(role) {
    return String(role || "").trim().toLowerCase();
  }

  function extractRoleFromInput(input) {
    if (!input) return "";
    if (typeof input === "string") return input;
    if (input.role) return input.role;
    if (input.app_metadata && input.app_metadata.role) return input.app_metadata.role;
    if (input.user_metadata && input.user_metadata.role) return input.user_metadata.role;
    return "";
  }

  function resolveUiModeFromRole(roleOrSession, fallbackMode) {
    const raw = normalizeRoleValue(extractRoleFromInput(roleOrSession));
    if (WORKER_ROLES.has(raw)) return "worker";
    if (MANAGER_ROLES.has(raw)) return "manager";
    return fallbackMode === "worker" ? "worker" : "manager";
  }

  function shouldShowManualRoleSwitcher(options) {
    const opts = options || {};
    return Boolean(opts.isDemoMode || opts.isAdminOverride);
  }

  return {
    normalizeRoleValue: normalizeRoleValue,
    resolveUiModeFromRole: resolveUiModeFromRole,
    shouldShowManualRoleSwitcher: shouldShowManualRoleSwitcher
  };
});