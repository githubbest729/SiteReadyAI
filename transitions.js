/* SiteReady AI — Auto-Wired UI Micro-Interactions (Zero app.js edits required) */
(function () {
  "use strict";

  const prefersReduced = () =>
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function replay(el, cls, ms) {
    if (!el || prefersReduced()) return;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    if (ms) {
      setTimeout(() => el.classList.remove(cls), ms);
    }
  }

  function createCheckSvg() {
    const span = document.createElement("span");
    span.className = "sr-inline-check";
    span.setAttribute("aria-hidden", "true");
    span.innerHTML =
      '<svg class="sr-check-svg" width="15" height="15" viewBox="0 0 20 20" fill="none">' +
      '<path d="M4 10.5L8 14.5L16 6.5" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>' +
      "</svg>";
    return span;
  }

  function flashSuccessCheck(btn) {
    if (!btn || prefersReduced()) return;
    const existing = btn.querySelector(".sr-inline-check");
    if (existing) existing.remove();
    const check = createCheckSvg();
    btn.appendChild(check);
    setTimeout(() => check.remove(), 1400);
  }

  function watchTextChange(ids, cls, ms) {
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      let lastText = el.textContent;
      const obs = new MutationObserver(() => {
        if (el.textContent !== lastText) {
          lastText = el.textContent;
          replay(el, cls, ms);
        }
      });
      obs.observe(el, { childList: true, characterData: true, subtree: true });
    });
  }

  function createSkeleton(label) {
    const box = document.createElement("div");
    box.className = "sr-skeleton-panel";
    box.setAttribute("aria-hidden", "true");
    box.innerHTML =
      `<div class="sr-shimmer-text" style="font-size:12.5px;font-weight:700;">${label}</div>` +
      '<div class="sr-skeleton-row"><div class="sr-skeleton-line"></div><div class="sr-skeleton-line"></div></div>' +
      '<div class="sr-skeleton-line" style="width:92%"></div>' +
      '<div class="sr-skeleton-line" style="width:74%"></div>';
    return box;
  }

  function init() {
    // #2 Number pop-in on all Overview, Analytics & Impact KPIs
    watchTextChange(
      [
        "openHazardsCount",
        "inProgressCount",
        "overdueActionsCount",
        "resolvedCount",
        "analyticsTotalActions",
        "analyticsClosureRate",
        "analyticsOverdueCount",
        "analyticsHighPriorityCount",
        "navHazardCount",
        "navActionCount",
        "impactAvgApprovalTime",
        "impactAutoTriagedCount",
        "impactOverdueFlaggedCount"
      ],
      "sr-pop-in",
      260
    );

    // Also pop visible KPI numbers when switching sidebar tabs
    document.querySelectorAll(".sidebar-nav .nav-link").forEach((navBtn) => {
      navBtn.addEventListener("click", () => {
        setTimeout(() => {
          document.querySelectorAll(".stat-value").forEach((el) => {
            if (el.offsetParent !== null) replay(el, "sr-pop-in", 260);
          });
        }, 30);
      });
    });

    // #3 Text state swaps on buttons, badges, and step chips
    watchTextChange(
      [
        "analyzeBtnLabel",
        "aiModeBadge",
        "hseApprovalBadge",
        "hseApprovalStatusMsg",
        "modalStepChip",
        "nextStepChip",
        "aiBarHint",
        "autonomousAgentStatus"
      ],
      "sr-text-swap",
      220
    );

    // #6 Icon swap feel on theme, language, and voice controls
    ["themeToggleBtn", "languageToggleBtn", "landingLangToggleBtn", "voiceInputBtn"].forEach((id) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.addEventListener("click", () => replay(btn, "sr-icon-swap", 240));
    });

    // #7 Self-drawing success check on approvals & exports
    [
      "approveSuggestionBtn",
      "confirmVerifyBtn",
      "exportCsvBtn",
      "exportAuditPackPdfBtn",
      "settingsExportCsvBtn",
      "exportOfflineBackupBtn",
      "exportCmmsJsonBtn",
      "exportCmmsCsvBtn",
      "exportWorkflowLogBtn"
    ].forEach((id) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.addEventListener("click", (e) => {
        if (e.isTrusted && !btn.disabled) flashSuccessCheck(btn);
      });
    });

    // #10 Error state shake when error/warning banners appear or form validation fails
    const errorTargets = [
      { alertId: "accessCodeError", shakeId: "accessCodeInput" },
      { alertId: "signInErrorMsg", shakeId: "cloudAuthBar" },
      { alertId: "verifyProofGateMsg", shakeId: "verifyProofGateMsg" },
      { alertId: "promptInjectionNotice", shakeId: "promptInjectionNotice" },
      { alertId: "escalationWarningBox", shakeId: "escalationWarningBox" }
    ];
    errorTargets.forEach(({ alertId, shakeId }) => {
      const alertEl = document.getElementById(alertId);
      if (!alertEl) return;
      let wasHidden = alertEl.classList.contains("hidden");
      const obs = new MutationObserver(() => {
        const isHidden = alertEl.classList.contains("hidden");
        if (wasHidden && !isHidden) {
          replay(document.getElementById(shakeId) || alertEl, "sr-shake", 340);
        }
        wasHidden = isHidden;
      });
      obs.observe(alertEl, { attributes: true, attributeFilter: ["class"] });
    });

    ["hazardForm", "settingsForm", "aiProblemForm"].forEach((formId) => {
      const form = document.getElementById(formId);
      if (!form) return;
      form.addEventListener(
        "invalid",
        (e) => replay(e.target, "sr-shake", 340),
        true
      );
    });

    // #11 Input clear with dissolve
    const hazardDesc = document.getElementById("hazardDescription");
    ["confirmClearDescBtn", "clearHazardDescBtn"].forEach((id) => {
      const btn = document.getElementById(id);
      if (btn && hazardDesc) {
        btn.addEventListener("click", () => replay(hazardDesc, "sr-dissolve", 240));
      }
    });

    // #12 Skeleton loader + #14 Shimmer text while /api/analyze runs
    const analyzeBtn = document.getElementById("analyzeHazardBtn");
    const analyzeLabel = document.getElementById("analyzeBtnLabel");
    const aiResultCard = document.getElementById("aiResultCard");
    let analyzeSkeleton = null;

    let lastAnalyzeLoading = false;
    function syncAnalyzeSkeleton() {
      if (!analyzeBtn || !aiResultCard) return;
      const labelText = (analyzeLabel ? analyzeLabel.textContent : analyzeBtn.textContent) || "";
      const isLoading = analyzeBtn.disabled && /analyz|check|scrub|load|running/i.test(labelText);
      if (isLoading === lastAnalyzeLoading) return;
      lastAnalyzeLoading = isLoading;

      if (isLoading) {
        if (analyzeLabel && !analyzeLabel.classList.contains("sr-shimmer-text")) {
          analyzeLabel.classList.add("sr-shimmer-text");
        }
        if (!analyzeSkeleton) {
          analyzeSkeleton = createSkeleton("Redacting PII & checking UAE safety rules…");
          aiResultCard.parentNode.insertBefore(analyzeSkeleton, aiResultCard);
        }
      } else {
        if (analyzeLabel && analyzeLabel.classList.contains("sr-shimmer-text")) {
          analyzeLabel.classList.remove("sr-shimmer-text");
        }
        if (analyzeSkeleton) {
          analyzeSkeleton.remove();
          analyzeSkeleton = null;
        }
      }
    }

    if (analyzeBtn) {
      new MutationObserver(syncAnalyzeSkeleton).observe(analyzeBtn, {
        attributes: true,
        attributeFilter: ["disabled"]
      });
      if (analyzeLabel) {
        new MutationObserver(syncAnalyzeSkeleton).observe(analyzeLabel, {
          childList: true,
          characterData: true,
          subtree: true
        });
      }
    }

    // Smooth reveal when AI result card or Autonomous output appears
    ["aiResultCard", "autonomousAgentOutput"].forEach((id) => {
      const card = document.getElementById(id);
      if (!card) return;
      let wasHidden = card.classList.contains("hidden");
      new MutationObserver(() => {
        const isHidden = card.classList.contains("hidden");
        if (wasHidden && !isHidden) {
          if (analyzeSkeleton) {
            analyzeSkeleton.remove();
            analyzeSkeleton = null;
          }
          replay(card, "sr-panel-reveal", 260);
        }
        wasHidden = isHidden;
      }).observe(card, { attributes: true, attributeFilter: ["class"] });
    });

    // Shimmer on initial AI connection badge while checking
    const aiModeBadge = document.getElementById("aiModeBadge");
    if (aiModeBadge) {
      const updateBadgeShimmer = () => {
        const checking = /checking/i.test(aiModeBadge.textContent || "");
        aiModeBadge.classList.toggle("sr-shimmer-text", checking);
      };
      updateBadgeShimmer();
      new MutationObserver(updateBadgeShimmer).observe(aiModeBadge, {
        childList: true,
        characterData: true,
        subtree: true
      });
    }

    // #17 Toast open/close animation
    const toast = document.getElementById("toast");
    const toastMsg = document.getElementById("toastMessage");
    if (toast && toastMsg) {
      new MutationObserver(() => {
        if (toastMsg.textContent && toastMsg.textContent.trim()) {
          replay(toast, "sr-toast-pop", 260);
        }
      }).observe(toastMsg, { childList: true, characterData: true, subtree: true });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
