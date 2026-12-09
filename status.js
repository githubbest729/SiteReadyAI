(function () {
  "use strict";

  var PROD_ORIGIN = "https://sitereadyai.vercel.app";
  var PROBE_TIMEOUT_MS = 8000;
  var isRunning = false;

  var refreshBtn = document.getElementById("refreshStatusBtn");
  var overallBanner = document.getElementById("overallBanner");
  var overallText = document.getElementById("overallText");
  var lastChecked = document.getElementById("lastChecked");

  var nodes = {
    web: {
      badge: document.getElementById("badgeWeb"),
      label: document.getElementById("labelWeb"),
      detail: document.getElementById("detailWeb")
    },
    analyze: {
      badge: document.getElementById("badgeAnalyze"),
      label: document.getElementById("labelAnalyze"),
      detail: document.getElementById("detailAnalyze")
    },
    monitor: {
      badge: document.getElementById("badgeMonitor"),
      label: document.getElementById("labelMonitor"),
      detail: document.getElementById("detailMonitor")
    },
    offline: {
      badge: document.getElementById("badgeOffline"),
      label: document.getElementById("labelOffline"),
      detail: document.getElementById("detailOffline")
    }
  };

  function setServiceState(key, state, labelText, detailText) {
    var target = nodes[key];
    if (!target) return;
    target.badge.setAttribute("data-state", state);
    target.label.textContent = labelText;
    target.detail.textContent = detailText;
  }

  function setOverallState(state, message) {
    overallBanner.setAttribute("data-state", state);
    overallText.textContent = message;
  }

  function getApiBase() {
    var host = window.location.hostname || "";
    var proto = window.location.protocol || "";
    if (proto === "file:" || host === "localhost" || host === "127.0.0.1") {
      return { base: "", isLocalStatic: true };
    }
    if (host === "githubbest729.github.io") {
      return { base: PROD_ORIGIN, isLocalStatic: false };
    }
    return { base: "", isLocalStatic: false };
  }

  function fetchWithTimeout(url, options) {
    var controller = typeof AbortController === "function" ? new AbortController() : null;
    var timer = null;
    var reqOptions = Object.assign({ cache: "no-store" }, options || {});
    if (controller) {
      reqOptions.signal = controller.signal;
      timer = window.setTimeout(function () {
        controller.abort();
      }, PROBE_TIMEOUT_MS);
    }

    var started = Date.now();
    return fetch(url, reqOptions)
      .then(function (res) {
        var latencyMs = Date.now() - started;
        return res.json()
          .catch(function () { return null; })
          .then(function (data) {
            return { ok: res.ok, status: res.status, latencyMs: latencyMs, data: data };
          });
      })
      .finally(function () {
        if (timer !== null) {
          window.clearTimeout(timer);
        }
      });
  }

  function checkAnalyze(base, isLocalStatic) {
    var url = base + "/api/analyze";
    return fetchWithTimeout(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "probe" })
    })
      .then(function (res) {
        if (res.ok && res.data && (res.data.ok !== false)) {
          var parts = ["HTTP " + res.status, res.latencyMs + " ms"];
          if (res.data.provider) parts.push("provider: " + res.data.provider);
          if (res.data.model) parts.push("model: " + res.data.model);
          if (res.data.deploymentEnv) parts.push("env: " + res.data.deploymentEnv);
          setServiceState("analyze", "ok", "Operational", parts.join(" · "));
          return "ok";
        }
        if (isLocalStatic && (res.status === 404 || res.status === 405 || res.status === 501)) {
          setServiceState(
            "analyze",
            "warn",
            "Local Preview",
            "Serverless /api/analyze is inactive on a local static server. Check sitereadyai.vercel.app/status.html for live probes."
          );
          return "local";
        }
        var reason = (res.data && (res.data.error || res.data.reason))
          ? String(res.data.error || res.data.reason)
          : "HTTP " + res.status;
        setServiceState(
          "analyze",
          "warn",
          "Fallback Active",
          "Live AI probe returned " + reason + " (" + res.latencyMs + " ms). Offline Backup Rules remain ready."
        );
        return "warn";
      })
      .catch(function (err) {
        if (isLocalStatic) {
          setServiceState(
            "analyze",
            "warn",
            "Local Preview",
            "Serverless /api/analyze does not run on a static file server. Test live on sitereadyai.vercel.app."
          );
          return "local";
        }
        var msg = err && err.name === "AbortError"
          ? "Timed out after 8 s"
          : "Network or endpoint unreachable";
        setServiceState(
          "analyze",
          "err",
          "Degraded",
          msg + " — deterministic Offline Backup Rules handle triage."
        );
        return "err";
      });
  }

  function checkMonitor(base, isLocalStatic) {
    var url = base + "/api/monitor";
    return fetchWithTimeout(url, { method: "GET" })
      .then(function (res) {
        if (res.ok && res.data && res.data.ok) {
          var parts = ["HTTP " + res.status, res.latencyMs + " ms"];
          if (res.data.autoClosure === false && res.data.humanApprovalRequired === true) {
            parts.push("HITL gate verified");
          }
          if (res.data.deploymentEnv) parts.push("env: " + res.data.deploymentEnv);
          if (res.data.commitSha) parts.push("sha: " + String(res.data.commitSha).slice(0, 7));
          setServiceState("monitor", "ok", "Operational", parts.join(" · "));
          return "ok";
        }
        if (isLocalStatic && (res.status === 404 || res.status === 405 || res.status === 501)) {
          setServiceState(
            "monitor",
            "warn",
            "Local Preview",
            "Serverless /api/monitor is inactive on a local static server. Check sitereadyai.vercel.app/status.html for live probes."
          );
          return "local";
        }
        setServiceState(
          "monitor",
          "warn",
          "Degraded",
          "Monitor returned HTTP " + res.status + " (" + res.latencyMs + " ms)."
        );
        return "warn";
      })
      .catch(function (err) {
        if (isLocalStatic) {
          setServiceState(
            "monitor",
            "warn",
            "Local Preview",
            "Serverless /api/monitor does not run on a static file server. Test live on sitereadyai.vercel.app."
          );
          return "local";
        }
        var msg = err && err.name === "AbortError"
          ? "Timed out after 8 s"
          : "Network or endpoint unreachable";
        setServiceState("monitor", "err", "Degraded", msg + ".");
        return "err";
      });
  }

  function runChecks() {
    if (isRunning) return;
    isRunning = true;
    if (refreshBtn) refreshBtn.disabled = true;

    setOverallState("neutral", "Checking live services...");
    setServiceState("analyze", "neutral", "Checking", "Sending zero-cost readiness probe...");
    setServiceState("monitor", "neutral", "Checking", "Querying read-only health endpoint...");

    var nowLabel = "Last checked: " + new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });

    if (navigator.onLine === false) {
      setServiceState("web", "warn", "Offline Mode", "Browser is offline. Cached app shell and local storage remain usable.");
      setServiceState("analyze", "warn", "Offline", "Cannot reach live AI while offline.");
      setServiceState("monitor", "warn", "Offline", "Cannot reach monitor endpoint while offline.");
      setServiceState("offline", "ok", "Active Fail-Safe", "Offline Backup Rules are ready for local hazard triage.");
      setOverallState("warn", "Browser Offline — Deterministic Backup Rules Ready");
      lastChecked.textContent = nowLabel;
      isRunning = false;
      if (refreshBtn) refreshBtn.disabled = false;
      return;
    }

    var swNote = "serviceWorker" in navigator ? "Service Worker supported" : "Standard browser mode";
    setServiceState(
      "web",
      "ok",
      "Operational",
      "Host: " + (window.location.host || "local file") + " · " + swNote
    );
    setServiceState(
      "offline",
      "ok",
      "Standby Ready",
      "Always available locally · 8 s API fail-safe timeout enforced."
    );

    var env = getApiBase();
    Promise.all([
      checkAnalyze(env.base, env.isLocalStatic),
      checkMonitor(env.base, env.isLocalStatic)
    ])
      .then(function (results) {
        var analyzeState = results[0];
        var monitorState = results[1];

        if (analyzeState === "ok" && monitorState === "ok") {
          setOverallState("ok", "All Checked Systems Operational");
        } else if (analyzeState === "local" && monitorState === "local") {
          setOverallState("warn", "Local Static Preview — Deploy to Vercel to Test Live APIs");
        } else if (analyzeState === "err" && monitorState === "err") {
          setOverallState("err", "Live API Endpoints Degraded — Offline Backup Rules Ready");
        } else {
          setOverallState("warn", "Partial Service Degradation — Offline Backup Rules Ready");
        }
        lastChecked.textContent = nowLabel;
      })
      .finally(function () {
        isRunning = false;
        if (refreshBtn) refreshBtn.disabled = false;
      });
  }

  if (refreshBtn) {
    refreshBtn.addEventListener("click", runChecks);
  }
  window.addEventListener("online", runChecks);
  window.addEventListener("offline", runChecks);

  runChecks();
})();