(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.SiteReadyManagerModule = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const MANAGER_ROLES = new Set([
    "lead_hse_officer", "lead hse officer", "hse_officer", "hse officer",
    "hse_inspector", "hse inspector", "admin", "manager", "site_supervisor", "site supervisor"
  ]);
  function canOpenCommandCenter(role) {
    return MANAGER_ROLES.has(String(role || "").trim().toLowerCase());
  }
  return { canOpenCommandCenter: canOpenCommandCenter };
});