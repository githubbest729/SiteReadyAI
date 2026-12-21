window.checkSiteReadyAuthState = function checkSiteReadyAuthState() {
  const role =
    (window.__supabaseSession &&
      window.__supabaseSession.user &&
      window.__supabaseSession.user.app_metadata &&
      window.__supabaseSession.user.app_metadata.role) ||
    null;
  const payload = {
    uiMode: document.body && document.body.dataset ? document.body.dataset.uiMode : null,
    roleFromSession: role,
    hasRoleRouting: typeof window.SiteReadyRoleRouting === "object"
  };
  console.log(payload);
  return payload;
};