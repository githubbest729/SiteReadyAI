(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.SiteReadyAgentModule = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  function buildAuthRoutingPayload(event, session, demoModeOn) {
    const user = session && session.user ? session.user : null;
    if (!user || event === "SIGNED_OUT") {
      return { signedIn: false, roleOrSession: "viewer", opts: { isDemoMode: Boolean(demoModeOn), isAdminOverride: false } };
    }
    return { signedIn: true, roleOrSession: user, opts: { isDemoMode: Boolean(demoModeOn), isAdminOverride: false } };
  }
  return { buildAuthRoutingPayload: buildAuthRoutingPayload };
});