(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.SiteReadyWorkerModule = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  function filterWorkerQueue(actions, demoModeOn) {
    const list = Array.isArray(actions) ? actions : [];
    return list
      .filter((a) => a && (typeof demoModeOn === "undefined" || demoModeOn || !a.isDemo) && a.status !== "Verified Closed")
      .slice(0, 5);
  }
  return { filterWorkerQueue: filterWorkerQueue };
});