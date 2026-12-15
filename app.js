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
     0. SUPABASE CLIENT INITIALIZATION (Optional Cloud Backend)
     -------------------------------------------------------------------------- */
  const SUPABASE_URL = "https://pgqatkmuhaqjoysgnrvj.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_Tu60qmK9I3Wk6H31SH6_1Q_-uieVsaD";
  
  let supabaseClient = null;
  let currentAuthUser = null;
  let currentCompanyId = null;   // v10: tenant the signed-in user belongs to (company_members)
  let currentCompanyRole = null;
  let currentSiteRole = null;    // server-enforced active site role (public.site_members)
  let demoModeOn = true; // Demo Mode switch: session-only UI preference, never persisted
  let cloudSyncStatus = "offline"; // "offline" | "syncing" | "synced" | "error"
  let lastCloudSyncAt = null; // Time of last successful cloud sync (display only)
  
  // Initialize Supabase if available (graceful degradation if not loaded or offline)
  if (typeof window.supabase !== "undefined" && window.supabase.createClient) {
    try {
      supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
      cloudSyncStatus = "syncing";
      
      // Listen for auth state changes
      if (supabaseClient.auth) {
        supabaseClient.auth.onAuthStateChange((event, session) => {
          currentAuthUser = session?.user || null;
          // Deferred so app state (declared further down this IIFE) is initialised before use
          setTimeout(() => {
            try {
              if (currentAuthUser) {
                cloudSyncStatus = "syncing";
                resetGoogleSignInBtn();
                closeSignInModal();
                if (window.location.hash && (window.location.hash.includes("access_token=") || window.location.hash.includes("refresh_token="))) {
                  window.history.replaceState(null, "", window.location.pathname + window.location.search);
                }
                renderCloudAuthStatus();
                // Restores cloud records on page reload / reopen, and on a fresh sign-in
                if (event === "INITIAL_SESSION" || event === "SIGNED_IN") {
                  loadAndSyncCloudData();
                }
              } else {
                cloudSyncStatus = "offline";
                if (event === "SIGNED_OUT") {
                  // Drop cloud-derived view and return to the local browser copy
                  hazards = loadHazards();
                  correctiveActions = loadCorrectiveActions();
                  hazardLogs = loadHazardLogs();
                  renderHazardsTable();
                  renderCorrectiveActions();
                  renderSummaryCards();
                  renderLiveFacts();
                }
                renderCloudAuthStatus();
              }
            } catch (_authStateErr) {
              cloudSyncStatus = "offline";
            }
          }, 0);
        });
      }
    } catch (_e) {
      supabaseClient = null;
      cloudSyncStatus = "offline";
    }
  }

  /* --------------------------------------------------------------------------
     Q1 & Q2: CLOUD AUTH UI WIRING (Supabase Sign-In/Sign-Out)
     -------------------------------------------------------------------------- */
  const cloudAuthBar = document.getElementById("cloudAuthBar");
  const cloudAuthStatus = document.getElementById("cloudAuthStatus");
  const cloudEmailInput = document.getElementById("cloudEmailInput");
  const cloudPasswordInput = document.getElementById("cloudPasswordInput");
  const toggleCloudPasswordBtn = document.getElementById("toggleCloudPasswordBtn");
  if (toggleCloudPasswordBtn && cloudPasswordInput) {
    toggleCloudPasswordBtn.addEventListener("click", () => {
      const showing = cloudPasswordInput.type === "text";
      cloudPasswordInput.type = showing ? "password" : "text";
      toggleCloudPasswordBtn.setAttribute("aria-pressed", showing ? "false" : "true");
      toggleCloudPasswordBtn.setAttribute("aria-label", showing ? "Show password" : "Hide password");
      toggleCloudPasswordBtn.textContent = showing ? "Show" : "Hide";
    });
  }
  const toggleUnlockCodeBtn = document.getElementById("toggleUnlockCodeBtn");
  const unlockCodeInputEl = document.getElementById("accessCodeInput");
  if (toggleUnlockCodeBtn && unlockCodeInputEl) {
    toggleUnlockCodeBtn.addEventListener("click", () => {
      const showing = unlockCodeInputEl.type === "text";
      unlockCodeInputEl.type = showing ? "password" : "text";
      toggleUnlockCodeBtn.setAttribute("aria-pressed", showing ? "false" : "true");
      toggleUnlockCodeBtn.setAttribute("aria-label", showing ? "Show access code" : "Hide access code");
      toggleUnlockCodeBtn.textContent = showing ? "Show" : "Hide";
    });
  }
  (function ensureTurnstileLoaded() {
    const widget = document.getElementById("turnstileWidget");
    if (!widget) return;
    const key = (widget.getAttribute("data-sitekey") || "").trim();
    if (!key || key === "0x4AAAAAAGr5PKmeSOW5wu1S") return;
    if (document.querySelector('script[src*="challenges.cloudflare.com/turnstile"]')) return;
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
    s.async = true;
    s.defer = true;
    document.head.appendChild(s);
  })();
  const cloudSignInBtn = document.getElementById("cloudSignInBtn");
  const cloudSignOutBtn = document.getElementById("cloudSignOutBtn");
  const sidebarAuthBtn = document.getElementById("sidebarAuthBtn");
  const cloudSyncIndicator = document.getElementById("cloudSyncIndicator");

  function validateSignInCredentials(email, password) {
    const e = String(email || "").trim();
    const p = String(password || "");
    const isAr = document.documentElement.lang === "ar";
    if (!e) return { ok: false, field: "email", error: isAr ? "يرجى إدخال البريد الإلكتروني." : "Please enter your email address." };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return { ok: false, field: "email", error: isAr ? "يرجى إدخال بريد إلكتروني صحيح." : "Please enter a valid email address." };
    if (!p) return { ok: false, field: "password", error: isAr ? "يرجى إدخال كلمة المرور." : "Please enter your password." };
    return { ok: true, error: "" };
  }

  function showSignInError(msg) {
    const el = document.getElementById("signInErrorMsg");
    if (!el) return;
    el.textContent = msg || "";
    el.classList.toggle("hidden", !msg);
  }

  function updateAuthChrome(signedInEmail, isSupervisorUnlocked) {
    const statusEl = document.getElementById("sidebarAuthStatus");
    const roBanner = document.getElementById("readOnlyGuidanceBanner");
    const isAr = document.documentElement.lang === "ar";
    if (signedInEmail) {
      if (statusEl) {
        statusEl.textContent = (isAr ? "تم تسجيل الدخول باسم " : "Signed in as ") + signedInEmail;
        statusEl.classList.remove("hidden");
      }
      if (roBanner) roBanner.classList.add("hidden");
      if (sidebarAuthBtn) {
        sidebarAuthBtn.textContent = isAr ? "تسجيل الخروج" : "Sign Out";
        sidebarAuthBtn.dataset.authState = "signed-in";
      }
    } else if (isSupervisorUnlocked) {
      if (statusEl) {
        statusEl.textContent = isAr ? "تم تسجيل الدخول كمشرف موقع" : "Signed in as Site Supervisor";
        statusEl.classList.remove("hidden");
      }
      if (roBanner) roBanner.classList.add("hidden");
      if (sidebarAuthBtn) {
        sidebarAuthBtn.textContent = isAr ? "تسجيل الخروج" : "Sign Out";
        sidebarAuthBtn.dataset.authState = "signed-in";
      }
    } else {
      if (statusEl) {
        statusEl.textContent = "";
        statusEl.classList.add("hidden");
      }
      if (roBanner) roBanner.classList.remove("hidden");
      if (sidebarAuthBtn) {
        sidebarAuthBtn.textContent = isAr ? "تسجيل الدخول" : "Sign In";
        sidebarAuthBtn.dataset.authState = "signed-out";
      }
    }
  }

  let defaultGoogleBtnHtml = "";
  function resetGoogleSignInBtn() {
    const googleBtn = document.getElementById("googleSignInBtn");
    if (!googleBtn) return;
    if (!defaultGoogleBtnHtml && googleBtn.querySelector("svg")) {
      defaultGoogleBtnHtml = googleBtn.innerHTML;
    }
    googleBtn.disabled = false;
    if (defaultGoogleBtnHtml) {
      googleBtn.innerHTML = defaultGoogleBtnHtml;
    }
  }

  function syncModalA11y(modalEl, isOpen) {
    if (!modalEl) return;
    if (isOpen) {
      if (typeof document !== "undefined" && document.activeElement && !modalEl.contains(document.activeElement)) {
        modalEl._prevFocus = document.activeElement;
      }
      modalEl.setAttribute("aria-hidden", "false");
      modalEl.removeAttribute("inert");
      if ("inert" in modalEl) modalEl.inert = false;
    } else {
      if (typeof document !== "undefined" && document.activeElement && modalEl.contains(document.activeElement) && typeof document.activeElement.blur === "function") {
        document.activeElement.blur();
      }
      modalEl.setAttribute("aria-hidden", "true");
      modalEl.setAttribute("inert", "");
      if ("inert" in modalEl) modalEl.inert = true;
      if (modalEl._prevFocus && typeof modalEl._prevFocus.focus === "function") {
        try { modalEl._prevFocus.focus(); } catch (_e) {}
        modalEl._prevFocus = null;
      }
    }
  }

  function syncActiveViewInert(isWorkspace) {
    if (typeof document === "undefined") return;
    const landing = document.getElementById("productLandingView");
    const appLayout = document.querySelector(".app-layout");
    if (landing) {
      landing.setAttribute("aria-hidden", String(!!isWorkspace));
      if (isWorkspace) landing.setAttribute("inert", ""); else landing.removeAttribute("inert");
      if ("inert" in landing) landing.inert = !!isWorkspace;
    }
    if (appLayout) {
      appLayout.setAttribute("aria-hidden", String(!isWorkspace));
      if (!isWorkspace) appLayout.setAttribute("inert", ""); else appLayout.removeAttribute("inert");
      if ("inert" in appLayout) appLayout.inert = !isWorkspace;
    }
  }

  function initModalA11yObserver() {
    if (typeof document === "undefined" || typeof MutationObserver === "undefined") return;
    const dialogs = document.querySelectorAll('[role="dialog"]');
    const syncEl = (el) => {
      const isOpen = el.classList.contains("open") && !el.classList.contains("hidden");
      syncModalA11y(el, isOpen);
    };
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((m) => {
        if (m.type === "attributes" && m.attributeName === "class" && m.target) {
          syncEl(m.target);
        }
      });
    });
    dialogs.forEach((el) => {
      syncEl(el);
      observer.observe(el, { attributes: true, attributeFilter: ["class"] });
    });
  }

  function openSignInModal() {
    const modal = document.getElementById("signInModal");
    if (!modal) return;
    resetGoogleSignInBtn();
    showSignInError("");
    modal.classList.remove("hidden");
    modal.classList.add("open");
    syncModalA11y(modal, true);
    const emailInput = document.getElementById("cloudEmailInput");
    if (emailInput) setTimeout(() => emailInput.focus(), 60);
  }

  function closeSignInModal() {
    const modal = document.getElementById("signInModal");
    if (modal) {
      modal.classList.remove("open");
      modal.classList.add("hidden");
      syncModalA11y(modal, false);
    }
  }

  async function handleGoogleSignIn() {
    const googleBtn = document.getElementById("googleSignInBtn");
    showSignInError("");
    if (!supabaseClient || !supabaseClient.auth) {
      const demoHint = (typeof demoModeOn !== "undefined" && demoModeOn) ? " (demo code: 1234)" : "";
      const msg = "Google sign-in is unavailable because Supabase Cloud is not configured or offline. Use Site Supervisor access code" + demoHint + " or continue in local-only mode.";
      showSignInError(msg);
      showToast(msg, "error");
      return;
    }
    const prevHtml = googleBtn ? googleBtn.innerHTML : "";
    if (googleBtn) {
      googleBtn.disabled = true;
      googleBtn.textContent = "Redirecting to Google…";
    }
    try {
      const redirectTo = window.location.origin + window.location.pathname;
      const { error } = await supabaseClient.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo },
      });
      if (error) {
        const msg = "Google sign-in failed: " + (error.message || "Please try again or use email sign-in.");
        showSignInError(msg);
        showToast(msg, "error");
        if (googleBtn) {
          googleBtn.disabled = false;
          googleBtn.innerHTML = prevHtml;
        }
      }
    } catch (err) {
      const msg = "Google sign-in failed: " + (err && err.message ? err.message : "Network error.");
      showSignInError(msg);
      showToast(msg, "error");
      if (googleBtn) {
        googleBtn.disabled = false;
        googleBtn.innerHTML = prevHtml;
      }
    }
  }

  function isTurnstileConfigured() {
    const widget = document.getElementById("turnstileWidget");
    if (!widget) return false;
    const key = (widget.getAttribute("data-sitekey") || "").trim();
    return Boolean(key && key !== "0x4AAAAAAGr5PKmeSOW5wu1S" && typeof window.turnstile !== "undefined");
  }

  function getTurnstileToken() {
    const widget = document.getElementById("turnstileWidget");
    if (!widget) return "";
    const key = (widget.getAttribute("data-sitekey") || "").trim();
    if (!key || key === "0x4AAAAAAGr5PKmeSOW5wu1S") return "";
    const hiddenInput = widget.querySelector('input[name="cf-turnstile-response"]');
    if (hiddenInput && hiddenInput.value) return hiddenInput.value.trim();
    if (typeof window.turnstile !== "undefined" && typeof window.turnstile.getResponse === "function") {
      try {
        return String(window.turnstile.getResponse("#turnstileWidget") || window.turnstile.getResponse() || "").trim();
      } catch (_e) {
        return "";
      }
    }
    return "";
  }

  function resetTurnstileWidget() {
    if (typeof window.turnstile === "undefined" || typeof window.turnstile.reset !== "function") return;
    try {
      window.turnstile.reset("#turnstileWidget");
    } catch (_e) {
      try { window.turnstile.reset(); } catch (_e2) {}
    }
  }

  async function handleCloudSignIn() {
    const email = (cloudEmailInput && cloudEmailInput.value.trim()) || "";
    const password = (cloudPasswordInput && cloudPasswordInput.value.trim()) || "";
    const check = validateSignInCredentials(email, password);
    if (!check.ok) {
      showSignInError(check.error);
      if (check.field === "email" && cloudEmailInput) cloudEmailInput.focus();
      if (check.field === "password" && cloudPasswordInput) cloudPasswordInput.focus();
      showToast(check.error, "error");
      return;
    }
    const captchaToken = getTurnstileToken();
    if (isTurnstileConfigured() && !captchaToken) {
      const isAr = document.documentElement.lang === "ar";
      const msg = isAr ? "يرجى إكمال التحقق الأمني أولاً." : "Please complete the security check above before signing in.";
      showSignInError(msg);
      showToast(msg, "error");
      return;
    }
    showSignInError("");
    const prevBtnText = cloudSignInBtn ? cloudSignInBtn.textContent : "Sign In";
    if (cloudSignInBtn) {
      cloudSignInBtn.disabled = true;
      cloudSignInBtn.textContent = "Signing in…";
    }
    try {
      const result = await signInWithEmail(email, password, captchaToken);
      if (result.error) {
        showSignInError("Sign-in failed: " + result.error);
        showToast("Cloud sign-in failed: " + result.error, "error");
      } else {
        currentAuthUser = result.user;
        cloudSyncStatus = markCloudSynced();
        renderCloudAuthStatus();
        if (cloudEmailInput) cloudEmailInput.value = "";
        if (cloudPasswordInput) cloudPasswordInput.value = "";
        closeSignInModal();
        showToast("Signed in to Supabase Cloud. Loading your data...", "success");
      }
    } finally {
      resetTurnstileWidget();
      if (cloudSignInBtn) {
        cloudSignInBtn.disabled = false;
        cloudSignInBtn.textContent = prevBtnText;
      }
    }
  }

  async function handleCloudSignOut() {
    cloudSignOutBtn.disabled = true;
    try {
      await signOutFromCloud();
      currentAuthUser = null;
      currentCompanyId = null;
      currentCompanyRole = null;
      currentSiteRole = null;
      cloudSyncStatus = "offline";
      renderCloudAuthStatus();
      showToast("Signed out from Supabase Cloud. Data remains in local browser storage.", "info");
    } finally {
      cloudSignOutBtn.disabled = false;
    }
  }

  let authSessionCheckTimer = null;
  let authSessionCheckInFlight = false;

  function isLikelyNetworkAuthFailure(err) {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
    const msg = String((err && err.message) || err || "").toLowerCase();
    return msg.includes("failed to fetch") || msg.includes("network") || msg.includes("timeout");
  }

  async function revalidateActiveCloudSession() {
    if (authSessionCheckInFlight) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    if (!isCloudAuthenticated() || !supabaseClient || !supabaseClient.auth) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;

    authSessionCheckInFlight = true;
    try {
      const { data, error } = await supabaseClient.auth.getUser();
      if (error || !data || !data.user) {
        if (error && isLikelyNetworkAuthFailure(error)) {
          cloudSyncStatus = "error";
          renderCloudAuthStatus();
          return;
        }
        await handleCloudSignOut();
        showToast("Cloud session expired or was revoked. Local browser data remains safe.", "info");
      }
    } catch (err) {
      if (!isLikelyNetworkAuthFailure(err)) {
        await handleCloudSignOut();
        showToast("Cloud session expired or was revoked. Local browser data remains safe.", "info");
      } else {
        cloudSyncStatus = "error";
        renderCloudAuthStatus();
      }
    } finally {
      authSessionCheckInFlight = false;
    }
  }

  function startCloudSessionWatch() {
    if (authSessionCheckTimer) return;
    authSessionCheckTimer = setInterval(() => {
      revalidateActiveCloudSession();
    }, 3 * 60 * 1000);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") {
          revalidateActiveCloudSession();
        }
      });
    }
  }


 async function loadAndSyncCloudData() {
    if (!isCloudAuthenticated()) return;
    try {
      cloudSyncStatus = "syncing";
      renderCloudAuthStatus();
      await loadCompanyMembership();
      if (!currentCompanyId) {
        cloudSyncStatus = "unlinked";
        const obBox = document.getElementById("companyOnboardingBox");
        if (obBox) obBox.classList.remove("hidden");
        renderCloudAuthStatus();
        showToast("Signed in · create your isolated company workspace in Settings to enable cloud sync.", "info");
        return;
      }
      const obBoxDone = document.getElementById("companyOnboardingBox");
      if (obBoxDone) obBoxDone.classList.add("hidden");
      const [cloudHazards, cloudActions] = await Promise.all([
        loadHazardsFromCloud(appSettings.siteId, appSettings.inspectorId, 0),
        loadActionsFromCloud(appSettings.siteId, appSettings.inspectorId, 0)
      ]);
      if (cloudHazards && cloudHazards.length > 0) {
        hazards = mergeById(hazards, cloudHazards.map(h => ({
          id: h.id,
          hazard: h.hazard,
          location: h.location,
          priority: h.priority,
          assignedTo: h.assigned_to,
          status: h.status,
          isDemo: h.is_demo,
          evidencePath: h.evidence_path || null,
          evidenceName: h.evidence_name || null,
        })));
        saveHazards();
      }
      if (cloudActions && cloudActions.length > 0) {
        correctiveActions = mergeById(correctiveActions, cloudActions.map(a => ({
          id: a.id,
          hazardDescription: a.hazard_description || a.hazardDescription || "",
          category: a.category || "",
          priority: a.priority,
          suggestedAction: a.suggested_action,
          responsibleRole: a.responsible_role,
          siteLocation: a.site_location,
          status: a.status,
          dueDate: a.due_date,
          verifiedByHse: a.verified_by_hse,
          isDemo: a.is_demo,
        })));
        saveCorrectiveActions();
      }
      cloudSyncStatus = markCloudSynced();
      renderHazardsTable();
      renderCorrectiveActions();
      renderSummaryCards();
      renderLiveFacts();
      showToast("Cloud data loaded and merged with local records.", "success");
    } catch (err) {
      cloudSyncStatus = "error";
      showToast("Failed to load cloud data: " + (err.message || "Unknown error"), "error");
    }
    renderCloudAuthStatus();
  }

  function markCloudSynced() {
    lastCloudSyncAt = new Date();
    return "synced";
  }

  function renderLastSyncText() {
    const el = document.getElementById("lastSyncText");
    if (!el) return;
    if (!isCloudAuthenticated()) {
      el.textContent = "Last sync: local only";
      return;
    }
    el.textContent = lastCloudSyncAt
      ? "Last sync: " + lastCloudSyncAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : "Last sync: pending";
  }
  function deriveAuthDisplayName(user) {
    if (!user) return "";
    const meta = user.user_metadata || {};
    const raw = (meta.full_name || meta.name || "").trim();
    if (raw) return raw;
    const email = String(user.email || "");
    const local = email.split("@")[0] || "";
    if (!local) return "Signed-In Officer";
    return local
      .replace(/[._-]+/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase())
      .trim();
  }

  function computeInitials(name) {
    const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return "HS";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function syncSidebarUserIdentity(user) {
    const displayName = deriveAuthDisplayName(user);
    if (!displayName) return;
    if (typeof appSettings !== "undefined") appSettings.officerName = displayName;
    const nameEl = document.getElementById("sidebarOfficerName");
    if (nameEl) nameEl.textContent = displayName;
    const avatarEl = document.getElementById("sidebarOfficerAvatar");
    if (avatarEl) avatarEl.textContent = computeInitials(displayName);
    const sel = document.getElementById("sidebarOfficerSelect") || document.getElementById("profileSwitcher");
    if (sel && sel.tagName === "SELECT") {
      const optVal = "__auth_user__";
      let opt = Array.from(sel.options).find((o) => o.value === optVal);
      if (!opt) {
        opt = document.createElement("option");
        opt.value = optVal;
        sel.insertBefore(opt, sel.firstChild);
      }
      opt.textContent = displayName + " (Signed In)";
      sel.value = optVal;
    }
  }

  function renderCloudAuthStatus() {
    if (!cloudAuthBar || !cloudAuthStatus) return;
    if (isCloudAuthenticated()) {
      syncSidebarUserIdentity(currentAuthUser);
      cloudAuthBar.style.display = "block";
      cloudAuthStatus.textContent = "Cloud: Signed in (" + (currentAuthUser && currentAuthUser.email ? currentAuthUser.email : "user") + ")";
      if (cloudSignInBtn) cloudSignInBtn.style.display = "none";
      if (cloudSignOutBtn) cloudSignOutBtn.style.display = "inline-block";
      if (sidebarAuthBtn) { sidebarAuthBtn.textContent = "Sign Out"; sidebarAuthBtn.dataset.authState = "signed-in"; }
      updateAuthChrome(currentAuthUser && currentAuthUser.email ? currentAuthUser.email : "Cloud User", false);
      const syncPrompt = document.getElementById("syncLocalPrompt");
      if (syncPrompt && typeof hazards !== "undefined" && Array.isArray(hazards) && hazards.some((h) => !h.isDemo)) {
        syncPrompt.classList.remove("hidden");
      }
      if (cloudEmailInput) cloudEmailInput.style.display = "none";
      if (cloudPasswordInput) cloudPasswordInput.style.display = "none";
      const togglePwBtnHide = document.getElementById("toggleCloudPasswordBtn");
      if (togglePwBtnHide) togglePwBtnHide.style.display = "none";
      if (cloudSyncIndicator) {
        if (cloudSyncStatus === "synced") {
          cloudSyncIndicator.textContent = "☁️ Synced";
          cloudSyncIndicator.style.color = "#16a34a";
        } else if (cloudSyncStatus === "syncing") {
          cloudSyncIndicator.textContent = "☁️ Syncing...";
          cloudSyncIndicator.style.color = "#087e8b";
        } else if (cloudSyncStatus === "unlinked") {
          cloudSyncIndicator.textContent = "Local mode (company not linked)";
          cloudSyncIndicator.style.color = "#92400e";
        } else if (cloudSyncStatus === "error") {
          cloudSyncIndicator.textContent = "☁️ Sync error";
          cloudSyncIndicator.style.color = "#dc2626";
        }
      }
    } else {
      cloudAuthBar.style.display = "block";
      cloudAuthStatus.textContent = "Cloud: Signed out";
      if (cloudSignInBtn) cloudSignInBtn.style.display = "inline-block";
      if (cloudSignOutBtn) cloudSignOutBtn.style.display = "none";
      if (sidebarAuthBtn) { sidebarAuthBtn.textContent = "Sign In"; sidebarAuthBtn.dataset.authState = "signed-out"; }
      updateAuthChrome(null, typeof accessGranted !== "undefined" && Boolean(accessGranted));
      if (cloudEmailInput) cloudEmailInput.style.display = "";
      if (cloudPasswordInput) cloudPasswordInput.style.display = "";
      const togglePwBtnShow = document.getElementById("toggleCloudPasswordBtn");
      if (togglePwBtnShow) togglePwBtnShow.style.display = "";
      if (cloudSyncIndicator) {
        cloudSyncIndicator.textContent = "Local mode (saved in this browser)";
        cloudSyncIndicator.style.color = "#64748b";
      }
    }
    renderLastSyncText();
    renderAccessStatus();
    renderDemoMode();
  }

  if (cloudSignInBtn) {
    cloudSignInBtn.addEventListener("click", handleCloudSignIn);
  }
  const googleSignInBtn = document.getElementById("googleSignInBtn");
  if (googleSignInBtn) {
    googleSignInBtn.addEventListener("click", handleGoogleSignIn);
  }
  if (cloudSignOutBtn) {
    cloudSignOutBtn.addEventListener("click", handleCloudSignOut);
  }
  if (sidebarAuthBtn) {
    sidebarAuthBtn.addEventListener("click", () => {
      if (sidebarAuthBtn.dataset.authState === "signed-in") {
        if (isCloudAuthenticated()) {
          handleCloudSignOut();
        }
        if (typeof accessGranted !== "undefined" && accessGranted) {
          accessGranted = false;
          if (typeof loadCredentialsForProfile === "function" && typeof appSettings !== "undefined") {
            const cred = loadCredentialsForProfile(appSettings.siteId, appSettings.inspectorId);
            if (cred) {
              cred.sessionExpiresAt = null;
              saveCredentialsForProfile(appSettings.siteId, appSettings.inspectorId, cred);
            }
          }
          renderAccessStatus();
          renderCloudAuthStatus();
          showToast("Signed out. Workspace is now in read-only mode.", "info");
        }
      } else {
        const sidebarEl = document.getElementById("sidebar");
        const backdropEl = document.getElementById("sidebarBackdrop");
        if (sidebarEl) sidebarEl.classList.remove("open");
        if (backdropEl) backdropEl.classList.remove("open");
        openSignInModal();
      }
    });
  }
  const readOnlySignInBtn = document.getElementById("readOnlySignInBtn");
  if (readOnlySignInBtn) readOnlySignInBtn.addEventListener("click", openSignInModal);
  const closeSignInModalBtn = document.getElementById("closeSignInModalBtn");
  if (closeSignInModalBtn) closeSignInModalBtn.addEventListener("click", closeSignInModal);
  const continueLocalOnlyBtn = document.getElementById("continueLocalOnlyBtn");
  if (continueLocalOnlyBtn) continueLocalOnlyBtn.addEventListener("click", closeSignInModal);
  const signInModalEl = document.getElementById("signInModal");
  if (signInModalEl) {
    signInModalEl.addEventListener("click", (e) => {
      if (e.target === signInModalEl) closeSignInModal();
    });
  }
  const toggleSupervisorCodeBtn = document.getElementById("toggleSupervisorCodeBtn");
  const supervisorCodePanel = document.getElementById("supervisorCodePanel");
  if (toggleSupervisorCodeBtn && supervisorCodePanel) {
    toggleSupervisorCodeBtn.addEventListener("click", () => {
      const willShow = supervisorCodePanel.classList.contains("hidden");
      supervisorCodePanel.classList.toggle("hidden", !willShow);
      toggleSupervisorCodeBtn.setAttribute("aria-expanded", String(willShow));
    });
  }
  const dismissSyncPromptBtn = document.getElementById("dismissSyncPromptBtn");
  const syncLocalNowBtn = document.getElementById("syncLocalNowBtn");
  if (dismissSyncPromptBtn) {
    dismissSyncPromptBtn.addEventListener("click", () => {
      const p = document.getElementById("syncLocalPrompt");
      if (p) p.classList.add("hidden");
    });
  }
  if (syncLocalNowBtn) {
    syncLocalNowBtn.addEventListener("click", () => {
      const p = document.getElementById("syncLocalPrompt");
      if (p) p.classList.add("hidden");
      if (typeof syncAllToCloud === "function") syncAllToCloud();
      if (typeof showToast === "function") showToast("Syncing local hazard records to your cloud account…", "info");
    });
  }
  if (cloudPasswordInput) {
    cloudPasswordInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        if (cloudSignInBtn) cloudSignInBtn.click();
      }
    });
  }

  /* --------------------------------------------------------------------------
     1. STORAGE KEYS, CONSTANTS & DEFAULT DEMO DATA
     -------------------------------------------------------------------------- */
  // Settings is the bootstrap profile (contains siteId + inspectorId). All DATA
  // keys are namespaced per active site + inspector so different supervisors
  // on the same browser stay fully isolated.
  const SETTINGS_STORAGE_KEY = "siteready_settings_v1";
  const CREDENTIALS_STORAGE_KEY = "siteready_credentials_v1"; // Per-profile salted hash credentials
  
  // ── Per-Profile Credential Management (Web Crypto API: SHA-256 salted hashing) ──
  async function hashWithSalt(passcode, salt) {
    try {
      const encoder = new TextEncoder();
      const data = encoder.encode(passcode + salt);
      const hashBuffer = await crypto.subtle.digest('SHA-256', data);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    } catch (_e) {
      return null;
    }
  }

  function generateSalt() {
    const arr = new Uint8Array(16);
    crypto.getRandomValues(arr);
    return Array.from(arr, b => b.toString(16).padStart(2, '0')).join('');
  }

  async function verifyPasscode(passcode, storedHash, salt) {
    if (!storedHash || !salt) return false;
    const computedHash = await hashWithSalt(passcode, salt);
    return computedHash === storedHash;
  }

  async function createCredentialForProfile(siteId, inspectorId, passcode) {
    const salt = generateSalt();
    const hash = await hashWithSalt(passcode, salt);
    return {
      siteId,
      inspectorId,
      credentialHash: hash,
      credentialSalt: salt,
      failedAttempts: 0,
      lockoutUntil: null,
      sessionExpiresAt: null,
      accessGranted: false,
      createdAt: new Date().toISOString(),
    };
  }

  function loadCredentials() {
    try {
      const saved = localStorage.getItem(CREDENTIALS_STORAGE_KEY);
      return saved ? JSON.parse(saved) : {};
    } catch (e) {
      return {};
    }
  }

  function saveCredentials(credMap) {
    try {
      localStorage.setItem(CREDENTIALS_STORAGE_KEY, JSON.stringify(credMap));
    } catch (e) {}
  }

  function credentialKey(siteId, inspectorId) {
    return `${siteId}:${inspectorId}`;
  }

  function recordFailedAttempt(cred) {
    cred.failedAttempts = (cred.failedAttempts || 0) + 1;
    if (cred.failedAttempts >= 3) {
      cred.lockoutUntil = new Date(Date.now() + 60000).toISOString(); // 60 seconds
      return { locked: true, remainingSeconds: 60, message: "Too many failed attempts. Account locked for 60 seconds." };
    }
    return { locked: false, remainingAttempts: 3 - cred.failedAttempts };
  }

  function isLockedOut(cred) {
    if (!cred.lockoutUntil) return false;
    if (new Date() < new Date(cred.lockoutUntil)) return true;
    cred.lockoutUntil = null;
    cred.failedAttempts = 0;
    return false;
  }

  const SESSION_IDLE_TIMEOUT_MS = 1800000; // 30 minutes field review idle timeout
  const SESSION_WARN_BEFORE_MS = 60000;    // warn 60 seconds before idle lock

  function formatAccessCodeError(result, lockoutRemainingMs) {
    if (lockoutRemainingMs && lockoutRemainingMs > 0) {
      const totalSec = Math.max(1, Math.ceil(lockoutRemainingMs / 1000));
      const mm = String(Math.floor(totalSec / 60)).padStart(2, "0");
      const ss = String(totalSec % 60).padStart(2, "0");
      return `Account temporarily locked — try again in ${mm}:${ss}`;
    }
    const rem = result && typeof result.remainingAttempts === "number" ? result.remainingAttempts : 0;
    if (rem <= 0 || (result && result.locked)) {
      return "Account temporarily locked — try again in 01:00";
    }
    return `Incorrect access code — ${rem} attempt${rem === 1 ? "" : "s"} left before temporary lockout`;
  }

  function checkIdleSessionState(cred, nowMs) {
    const now = typeof nowMs === "number" ? nowMs : Date.now();
    if (!cred || !cred.accessGranted || !cred.sessionExpiresAt) {
      return { status: "expired", remainingMs: 0 };
    }
    const remainingMs = new Date(cred.sessionExpiresAt).getTime() - now;
    if (remainingMs <= 0) return { status: "expired", remainingMs: 0 };
    if (remainingMs <= SESSION_WARN_BEFORE_MS) return { status: "warn", remainingMs };
    return { status: "active", remainingMs };
  }

  function preserveActiveReviewDraftOnLock(storageObj) {
    const store = storageObj || (typeof sessionStorage !== "undefined" ? sessionStorage : null);
    if (!store || typeof document === "undefined") return null;
    const descEl = document.getElementById("hazardDescription");
    const locEl = document.getElementById("siteLocation");
    const ratEl = document.getElementById("hseRationaleInput");
    const editEl = document.getElementById("hseEditTextarea");
    const snapshot = {
      description: descEl ? descEl.value : "",
      location: locEl ? locEl.value : "",
      rationale: ratEl ? ratEl.value : "",
      editedAction: editEl ? editEl.value : "",
      savedAt: new Date().toISOString(),
    };
    if (!snapshot.description && !snapshot.location && !snapshot.rationale && !snapshot.editedAction) return null;
    try { store.setItem("siteready_review_draft_on_lock", JSON.stringify(snapshot)); } catch (_e) {}
    return snapshot;
  }

  function unlockSession(cred) {
    cred.accessGranted = true;
    cred.sessionExpiresAt = new Date(Date.now() + SESSION_IDLE_TIMEOUT_MS).toISOString();
    cred.failedAttempts = 0;
    cred.lockoutUntil = null;
  }

  function renewActiveSessionHeartbeat(cred) {
    if (!cred || !cred.accessGranted || isSessionExpired(cred)) return false;
    cred.sessionExpiresAt = new Date(Date.now() + SESSION_IDLE_TIMEOUT_MS).toISOString();
    const warnBanner = typeof document !== "undefined" ? document.getElementById("sessionExpiryWarning") : null;
    if (warnBanner) warnBanner.classList.add("hidden");
    return true;
  }

  function isSessionExpired(cred) {
    if (!cred.accessGranted || !cred.sessionExpiresAt) return true;
    return new Date() > new Date(cred.sessionExpiresAt);
  }

  function manualLockSession(cred) {
    cred.accessGranted = false;
    cred.sessionExpiresAt = null;
  }

  // Returns a per-site-and-inspector namespaced storage key.
  function dataStorageKey(label) {
    const sid = String((appSettings && appSettings.siteId) || "default");
    const iid = String((appSettings && appSettings.inspectorId) || "default");
    return `siteready_${label}_${sid}_${iid}_v1`;
  }

  // ── Q1: Per-Profile Credentials Storage (independent of SETTINGS) ──
  function credentialStorageKey(siteId, inspectorId) {
    return `siteready_cred_${siteId}_${inspectorId}_v1`;
  }

  function loadCredentialsForProfile(siteId, inspectorId) {
    try {
      const key = credentialStorageKey(siteId, inspectorId);
      const saved = localStorage.getItem(key);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") {
          return parsed;
        }
      }
    } catch (e) {
      // ignore
    }
    return null;
  }

  function saveCredentialsForProfile(siteId, inspectorId, cred) {
    try {
      const key = credentialStorageKey(siteId, inspectorId);
      localStorage.setItem(key, JSON.stringify(cred));
    } catch (e) {
      // ignore storage errors
    }
  }

  /* --------------------------------------------------------------------------
     Q1 & Q3: Supabase Auth & Cloud Sync Functions
     -------------------------------------------------------------------------- */
  
  // Sign in with email + password (requires Supabase auth enabled)
  async function signInWithEmail(email, password, captchaToken) {
    if (!supabaseClient || !supabaseClient.auth) {
      return { error: "Cloud backend not available", user: null };
    }
    try {
      const payload = { email, password };
      if (captchaToken) {
        payload.options = { captchaToken };
      }
      const { data, error } = await supabaseClient.auth.signInWithPassword(payload);
      if (error) return { error: error.message, user: null };
      currentAuthUser = data.user;
      cloudSyncStatus = markCloudSynced();
      return { error: null, user: data.user };
    } catch (e) {
      return { error: e.message, user: null };
    }
  }

  // Sign out from Supabase
  async function signOutFromCloud() {
    if (!supabaseClient || !supabaseClient.auth) return;
    try {
      await supabaseClient.auth.signOut();
      currentAuthUser = null;
      currentCompanyId = null;
      currentCompanyRole = null;
      currentSiteRole = null;
      cloudSyncStatus = "offline";
    } catch (_e) {
      // Ignore sign-out cleanup errors; local session state is already cleared
    }
  }

  // Check if currently authenticated with cloud backend
  function isCloudAuthenticated() {
    return currentAuthUser !== null;
  }

  function canUseDemoSandboxControls({ demoMode, cloudAuthenticated, role }) {
    const normalizedRole = String(role || "").trim().toLowerCase();
    const isNonHseRole = normalizedRole === "worker" || normalizedRole === "inspector" || normalizedRole === "site supervisor";
    if (!demoMode) {
      return { allowed: false, reason: "Demo sandbox controls are disabled in Clean Pilot / Live mode." };
    }
    if (cloudAuthenticated) {
      return { allowed: false, reason: "Demo sandbox controls are disabled in a Live Cloud Workspace." };
    }
    if (isNonHseRole) {
      return { allowed: false, reason: "Demo sandbox controls are disabled for Worker / non-HSE roles." };
    }
    return { allowed: true, reason: "" };
  }

  function syncDemoSandboxControlsUi() {
    const roleVal = (typeof appSettings !== "undefined" && appSettings && appSettings.officerRole) ? appSettings.officerRole : "";
    const gate = canUseDemoSandboxControls({
      demoMode: !!demoModeOn,
      cloudAuthenticated: isCloudAuthenticated(),
      role: roleVal,
    });
    const summaryEl = document.getElementById("demoDevToolsSummary");
    if (summaryEl) {
      summaryEl.textContent = gate.allowed
        ? "Demo Sandbox & Simulation Tools (Demo Mode Only) ▾"
        : "Simulation & Diagnostic Tools (Demo Reset Disabled) ▾";
    }
    ["loadDemoBtn", "resetDemoBtn", "resetDemoDataSafeBtn"].forEach((id) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.disabled = !gate.allowed;
      btn.setAttribute("aria-disabled", String(!gate.allowed));
      btn.classList.toggle("hidden", !gate.allowed);
      if (!gate.allowed) btn.title = gate.reason;
    });
  }

  // Demo banner shows only when Demo Mode is On and no cloud user is signed in
  function renderDemoMode() {
    const banner = document.getElementById("demoBanner");
    const toggle = document.getElementById("demoModeToggleBtn");
    const showBanner = demoModeOn && !isCloudAuthenticated();
    if (banner) banner.classList.toggle("hidden", !showBanner);
    document.body.classList.toggle("live-enterprise", isLiveEnterpriseMode(isCloudAuthenticated(), demoModeOn));
    if (toggle) {
      toggle.textContent = demoModeOn ? "Demo Mode: On" : "Demo Mode: Off";
      toggle.setAttribute("aria-pressed", String(demoModeOn));
      toggle.classList.toggle("active-toggle", demoModeOn);
    }
    syncDemoSandboxControlsUi();
  }

  // Update UI text based on current language and direction
  function updateUILanguage() {
    // Update direction
    document.documentElement.dir = currentLanguage === "ar" ? "rtl" : "ltr";
    document.documentElement.lang = currentLanguage;
    
    // Update language toggle button label
    const langToggleLabel = document.getElementById("languageToggleLabel");
    if (langToggleLabel) {
      langToggleLabel.textContent = currentLanguage === "ar" ? "EN / عربي" : "عربي / EN";
    }
    
    // Update page title and subtitle if visible
    const pageTitle = document.getElementById("pageTitle");
    const pageSubtitle = document.getElementById("pageSubtitle");
    if (pageTitle && VIEW_META[activeSection]) {
      pageTitle.textContent = t(activeSection.toLowerCase().replace(/\s+/g, "_"));
    }
    
    // Re-render all major UI sections with translated content
    renderSummaryCards();
    renderHazardsTable();
    renderCorrectiveActions();
  }

  // Records are keyed by (user_id, id) in Supabase, so two users who share a
  // local id (e.g. "hz-sample-1") never overwrite each other's rows.
  // Surfaces a failed write in the status indicator and a toast, while the
  // local copy (localStorage) has already been saved, so nothing is lost.
  function reportCloudWrite(label, error) {
    if (error) {
      cloudSyncStatus = "error";
      const msg = (error && error.message) || "Unknown error";
      showToast("Cloud save failed (" + label + "): " + msg + ". Changes are saved on this device.", "error");
    } else {
      cloudSyncStatus = markCloudSynced();
    }
    renderCloudAuthStatus();
    return { synced: !error, error: error || null };
  }

  // Stable fallback id so re-syncing the same audit event never creates duplicates
  function auditRowId(ev) {
    if (ev.id) return ev.id;
    return "au-" + String(ev.timestamp || "") + "-" + String(ev.event || "") + "-" + String(ev.officer || "");
  }

  // Sync hazards to cloud (filtered by auth.uid() / siteId / inspectorId)
  async function syncHazardsToCloud(hazardsArray, siteId, inspectorId) {
    if (!supabaseClient || !currentAuthUser) return { synced: false };
    try {
      cloudSyncStatus = "syncing";
      const { error } = await supabaseClient
        .from("hazards")
        .upsert(
          hazardsArray.map(h => ({
            id: h.id,
            user_id: currentAuthUser.id,
            company_id: currentCompanyId,
            site_id: siteId,
            inspector_id: inspectorId,
            hazard: h.hazard,
            location: h.location,
            priority: h.priority,
            assigned_to: h.assignedTo,
            status: h.status,
            is_demo: h.isDemo || false,
            evidence_path: h.evidencePath || null,
            evidence_name: h.evidenceName || null,
          })),
          { onConflict: "user_id,id" }
        );
      return reportCloudWrite("hazards", error);
    } catch (e) {
      return reportCloudWrite("hazards", e);
    }
  }

  // Sync corrective actions to cloud
  async function syncActionsToCloud(actionsArray, siteId, inspectorId) {
    if (!supabaseClient || !currentAuthUser) return { synced: false };
    try {
      cloudSyncStatus = "syncing";
      const { error } = await supabaseClient
        .from("corrective_actions")
        .upsert(
          actionsArray.map(a => ({
            id: a.id,
            user_id: currentAuthUser.id,
            company_id: currentCompanyId,
            site_id: siteId,
            inspector_id: inspectorId,
            hazard_description: a.hazardDescription || "",
            category: a.category || "",
            priority: a.priority,
            suggested_action: a.suggestedAction,
            responsible_role: a.responsibleRole,
            site_location: a.siteLocation,
            status: a.status,
            due_date: a.dueDate || null,
            verified_by_hse: a.verifiedByHse || false,
            is_demo: a.isDemo || false,
          })),
          { onConflict: "user_id,id" }
        );
      return reportCloudWrite("corrective actions", error);
    } catch (e) {
      return reportCloudWrite("corrective actions", e);
    }
  }

  // Sync audit events to cloud
  async function syncAuditEventsToCloud(eventsArray, siteId, inspectorId) {
    if (!supabaseClient || !currentAuthUser) return { synced: false };
    try {
      cloudSyncStatus = "syncing";
      const { error } = await supabaseClient
        .from("audit_events")
        .upsert(
          eventsArray.map(ev => ({
            id: auditRowId(ev),
            user_id: currentAuthUser.id,
            company_id: currentCompanyId,
            site_id: siteId,
            inspector_id: inspectorId,
            event_type: ev.event,
            record_id: ev.recordId || (ev.payload && (ev.payload.actionId || ev.payload.recordId)) || null,
            details: ev.payload || {},
            officer: ev.officer || null,
            actor: ev.officer || null,
            role: ev.role || null,
            hse_verified: ev.hseVerified === true,
            prev_hash: ev.prevHash || null,
            hash: ev.hash || null,
            timestamp: ev.timestamp,
          })),
          { onConflict: "user_id,id", ignoreDuplicates: true }
        );
      return reportCloudWrite("audit log", error);
    } catch (e) {
      return reportCloudWrite("audit log", e);
    }
  }

  // Load one page of hazards from cloud. Always filtered by company_id (tenant),
  // then site and inspector. Throws on failure so the caller can show the error.
  async function loadHazardsFromCloud(siteId, inspectorId, page) {
    if (!supabaseClient || !currentAuthUser || !currentCompanyId) return [];
    const r = pageRange(page || 0, PAGE_SIZE);
    const { data, error } = await supabaseClient
      .from("hazards")
      .select("*")
      .eq("company_id", currentCompanyId)
      .eq("site_id", siteId)
      .eq("inspector_id", inspectorId)
      .order("created_at", { ascending: false })
      .range(r.from, r.to);
    if (error) throw error;
    return data || [];
  }

  // Load one page of corrective actions from cloud (company-scoped, throws on failure)
  async function loadActionsFromCloud(siteId, inspectorId, page) {
    if (!supabaseClient || !currentAuthUser || !currentCompanyId) return [];
    const r = pageRange(page || 0, PAGE_SIZE);
    const { data, error } = await supabaseClient
      .from("corrective_actions")
      .select("*")
      .eq("company_id", currentCompanyId)
      .eq("site_id", siteId)
      .eq("inspector_id", inspectorId)
      .order("created_at", { ascending: false })
      .range(r.from, r.to);
    if (error) throw error;
    return data || [];
  }

  // Resolve the signed-in user's company (first membership) and active site_members role.
  async function loadCompanyMembership() {
    if (!supabaseClient || !currentAuthUser) return null;
    const { data, error } = await supabaseClient
      .from("company_members")
      .select("company_id, role")
      .eq("user_id", currentAuthUser.id)
      .limit(1);
    if (error) throw error;
    const row = data && data[0];
    currentCompanyId = row ? row.company_id : null;
    currentCompanyRole = row ? row.role : null;

    currentSiteRole = null;
    try {
      const activeSiteId = (typeof appSettings !== "undefined" && appSettings && appSettings.siteId) || "";
      const { data: siteRows, error: siteErr } = await supabaseClient
        .from("site_members")
        .select("site_id, role")
        .eq("user_id", currentAuthUser.id);
      if (!siteErr && Array.isArray(siteRows) && siteRows.length > 0) {
        const matched = (activeSiteId && siteRows.find((r) => r.site_id === activeSiteId)) || siteRows[0];
        currentSiteRole = matched && matched.role ? matched.role : null;
      }
    } catch (_) {
      currentSiteRole = null;
    }

    if (typeof syncOfficerRoleControl === "function") syncOfficerRoleControl();
    return row || null;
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
      subtitle: "Autonomous safety operations agent — monitor open hazards, tool-drafted actions, and governed HSE approvals in one place.",
    },
    "Hazard Reports": {
      title: "Hazard Reports",
      subtitle: "Search hazards, filter by urgency, and run a quick safety check.",
    },
    "Corrective Actions": {
      title: "Corrective Actions",
      subtitle: "Assign fix owners, track due dates, and let a safety officer verify closure.",
    },
    "Safety Analytics": {
      title: "Safety Analytics",
      subtitle: "Simple charts built from your current site records.",
    },
    "Agent Command Center": {
      title: "AI Safety Helper",
      subtitle: "Check rules, review alerts, and queue items for a safety officer to approve.",
    },
    Settings: {
      title: "Workspace Settings",
      subtitle: "Set your site name, fix time targets, browser storage, and optional cloud backup.",
    },
  };

  function daysAgoIso(days) {
    return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  }
  function getDefaultDueDate(daysAhead) {
    const date = new Date();
    date.setDate(date.getDate() + daysAhead);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  // Roles allowed to clear the local execution log. Any other role is refused.
  const ALLOWED_OFFICER_ROLES = ["Lead HSE Officer", "HSE Inspector", "Site Supervisor"];
  const AUDIT_WIPE_ROLES = ["Lead HSE Officer", "HSE Inspector"];
  function canWipeAuditLog(role) {
    return AUDIT_WIPE_ROLES.indexOf(role) !== -1;
  }

  function createDefaultSettings() {
    return {
      siteId: "site-default",
      inspectorId: "inspector-default",
      siteName: "Al Maryah Tower, Abu Dhabi",
      officerName: "Tariq Al-Mansoori",
      officerRole: "Lead HSE Officer",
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
        reportedAt: daysAgoIso(0),
        hazard: "Exposed electrical cable",
        location: "Tower B — Level 4 Substation",
        priority: "High",
        assignedTo: "Khalid Al-Harbi",
        status: "Open",
        isDemo: true,
      },
      {
        id: "hz-sample-2",
        reportedAt: daysAgoIso(2),
        hazard: "Blocked emergency exit",
        location: "East Wing — Ground Corridor",
        priority: "High",
        assignedTo: "Rami Haddad",
        status: "Overdue",
        isDemo: true,
      },
      {
        id: "hz-sample-3",
        reportedAt: daysAgoIso(4),
        hazard: "Missing safety barrier",
        location: "Podium Deck — North Edge",
        priority: "High",
        assignedTo: "Deepak Nair",
        status: "In Progress",
        isDemo: true,
      },
      {
        id: "hz-sample-4",
        reportedAt: daysAgoIso(9),
        hazard: "PPE compliance issue",
        location: "Excavation Zone — Gate 2",
        priority: "Medium",
        assignedTo: "Omar Al-Suwaidi",
        status: "Open",
        isDemo: true,
      },
      {
        id: "hz-sample-5",
        reportedAt: daysAgoIso(12),
        hazard: "Unsecured scaffolding plank",
        location: "Tower B — Level 11 Facade",
        priority: "Medium",
        assignedTo: "Mateo Santos",
        status: "In Progress",
        isDemo: true,
      },
      {
        id: "hz-sample-6",
        reportedAt: daysAgoIso(20),
        hazard: "Improper chemical storage",
        location: "Basement 1 — MEP Store",
        priority: "Low",
        assignedTo: "Farah Al-Mazrouei",
        status: "Verified Closed",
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
        createdAt: new Date().toISOString(),
        contractor: "Demo Contractor A",
        statusHistory: [{status: "Open", actor: "Khalid Al-Harbi", role: "Site Supervisor", at: new Date().toISOString(), note: "Demo action"}],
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
        createdAt: new Date().toISOString(),
        contractor: "Demo Contractor B",
        statusHistory: [{status: "Open", actor: "Rami Haddad", role: "Site Supervisor", at: new Date().toISOString(), note: "Demo action"}, {status: "In Progress", actor: "Rami Haddad", role: "Site Supervisor", at: new Date().toISOString(), note: "Demo update"}],
      },
      {
        id: "ca-sample-3",
        hazardDescription: "PPE compliance issue",
        category: "PPE Compliance Issue",
        priority: "Medium",
        suggestedAction: "Issue compliant PPE to crew and conduct a short toolbox safety briefing.",
        responsibleRole: "HSE Officer",
        siteLocation: "Excavation Zone — Gate 2",
        status: "Awaiting HSE Review",
        dueDate: getDefaultDueDate(2),
        verifiedByHse: false,
        isDemo: true,
        createdAt: new Date().toISOString(),
        contractor: "Demo Contractor C",
        statusHistory: [{status: "Open", actor: "Fatima Al-Mansouri", role: "HSE Officer", at: new Date().toISOString(), note: "Demo action"}],
      },
      {
        id: "ca-sample-4",
        hazardDescription: "Improper chemical storage",
        category: "Chemical / Hazmat Handling",
        priority: "Low",
        suggestedAction: "Relabel containers, reseal drums and clean the bund.",
        responsibleRole: "HSE Officer",
        siteLocation: "Basement 1 — MEP Store",
        status: "Verified Closed",
        dueDate: getDefaultDueDate(-5),
        verifiedByHse: true,
        verification: { timestamp: daysAgoIso(2), by: "Lead HSE Officer", closureEvidence: "Demo closure record" },
        isDemo: true,
        createdAt: daysAgoIso(9),
        contractor: "Demo Contractor D",
        statusHistory: [{status: "Open", actor: "Farah Al-Mazrouei", role: "HSE Officer", at: daysAgoIso(9), note: "Demo action"}, {status: "Verified Closed", actor: "Lead HSE Officer", role: "Lead HSE Officer", at: daysAgoIso(2), note: "Demo closure verified"}],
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
            officerRole: ALLOWED_OFFICER_ROLES.indexOf(parsed.officerRole) !== -1 ? parsed.officerRole : defaults.officerRole,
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

  // ── Workspace state persistence: view, filters, AI review + HSE approval per site/inspector ──
  const PROFILES_STORAGE_KEY = "siteready_profiles_v1";

  function loadWorkspaceState() {
    try {
      const saved = localStorage.getItem(dataStorageKey("workspace"));
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") return parsed;
      }
    } catch (error) {
      // Fallback to empty workspace
    }
    return {};
  }

  function saveWorkspaceState() {
    try {
      localStorage.setItem(
        dataStorageKey("workspace"),
        JSON.stringify({
          activeSection,
          activeActionFilter,
          hazardSearchQuery,
          hazardPriorityFilterVal,
          hazardStatusFilterVal,
          lastAiAnalysis,
          aiApprovalState,
          approvedActionText,
          approvalRecordedAt,
          aiMode,
        })
      );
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
  let hazardLogs = loadHazardLogs();

  let activeSection = "Overview";
  let activeActionFilter = "All";
  let hazardSearchQuery = "";
  let hazardPriorityFilterVal = "All";
  let hazardStatusFilterVal = "All";
  let inspectorSiteFilterVal = "All";
  let currentLanguage = "en"; // "en" | "ar" for English / Arabic
  let heatStressLogs = [];     // Track heat stress exposure: { id, site, zone, ambientTemp, wetBulbTemp, heatIndex, exposureWindow, riskTier, preventiveActions, timestamp, activeAlert }

  let lastAiAnalysis = null;
  let aiMode = "fallback"; // "live" | "fallback"
  let aiResult = null;
  let aiLatencyMs = 0;
  let auditEvents = [];
  let escalationAcknowledged = false;
  let simulateAiOffline = false; // judge demo switch: pretend the AI is unreachable
  let autoAiRetryCount = 0;      // automatic AI retries this session (capped)
  let accessGranted = false; // Site Supervisor Access Code gate: session-only, never persisted
  let analyzeModeForRecord = "live"; // "live" | "fallback"

  // Hazard log loaded flag (hazardLogs itself is declared and loaded above with the other state)
  let hazardLogsLoaded = false;

  let aiApprovalState = "pending"; // "pending" | "approved" | "rejected"
  let approvedActionText = "";
  let approvalRecordedAt = "";
  let aiFailReason = "";          // why live AI was bypassed: timeout / endpoint missing / HTTP code
  let liveFeedOn = true;          // Today's-facts live feed toggle (timer refresh every 30 s)
  let liveFeedTimer = null;
  let profileList = [];           // known site/inspector profiles on this browser // ISO time of the human HSE approval, written to the audit record
  let isDemoScenarioActive = false;
  let pendingVerifyActionId = null;

  let toastTimer = null;

  /* Pure helpers for evidence, verification, permissions, KPI counts and guide state.
     Kept side-effect free so they are unit-tested in gate_test.js. */
  const EVIDENCE_MAX_BYTES = 250 * 1024;
  const EVIDENCE_ALLOWED_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
  function validateEvidenceFile(file) {
    if (!file) return { ok: false, reason: "No file selected." };
    if (EVIDENCE_ALLOWED_TYPES.indexOf(file.type) === -1) {
      return { ok: false, reason: "Only PNG, JPEG, WEBP or GIF photos can be attached." };
    }
    if (file.size > EVIDENCE_MAX_BYTES) {
      return { ok: false, reason: "Photo is over 250 KB. Use a smaller or compressed image." };
    }
    return { ok: true, reason: "" };
  }
  function isSafeImageDataUrl(url) {
    return typeof url === "string" && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+\/=]+$/.test(url);
  }
  function buildEvidenceRecord(file, dataUrl, actor, nowIso) {
    return {
      name: String(file.name || "evidence").slice(0, 120),
      type: file.type,
      size: file.size,
      dataUrl: dataUrl,
      capturedBy: actor,
      capturedAt: nowIso,
    };
  }
  function buildVerificationRecord(actor, nowIso) {
    return { action: "Verified Closed", actor: actor, timestamp: nowIso, hseApprovalRequired: true, hseApproved: true };
  }

  // v9: cloud evidence path, tamper-evident audit chain, live-mode rule (pure; mirrored in gate_test.js)
  const EVIDENCE_BUCKET = "hazard-photos";
  const EVIDENCE_SIGNED_URL_SECONDS = 300;
  // v10: <company_id>/<user_id>/<hazard_id>-<filename>. The company prefix is what Storage RLS checks.
  function buildEvidencePath(companyId, userId, hazardId, filename) {
    if (!companyId || !userId || !hazardId) return null;
    const safe = String(filename || "evidence").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._]+/, "").slice(0, 120) || "evidence";
    return companyId + "/" + userId + "/" + hazardId + "-" + safe;
  }

  /* v10: photo compression, company scoping and pagination (pure; mirrored in gate_test.js) */
  const PHOTO_MAX_WIDTH = 1200;
  const PHOTO_JPEG_QUALITY = 0.75;
  const PHOTO_QUALITY_STEPS = [0.75, 0.6, 0.45];   // retried only if the first pass is still too big
  const PHOTO_TARGET_BYTES = 250 * 1024;
  const PHOTO_INPUT_MAX_BYTES = 15 * 1024 * 1024;  // raw camera files; output is always re-encoded
  const PAGE_SIZE = 25;
  function computeResizeDims(w, h, maxW) {
    if (!w || !h) return null;
    if (w <= maxW) return { width: w, height: h };
    return { width: maxW, height: Math.max(1, Math.round(h * maxW / w)) };
  }
  function pickCompressedAttempt(attempts, targetBytes) {
    for (const a of attempts) if (a.bytes <= targetBytes) return a;
    return attempts.length ? attempts[attempts.length - 1] : null;
  }
  function formatBytesShort(bytes) {
    if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + " MB";
    return Math.round(bytes / 1024) + " KB";
  }
  function photoCompressionMessage(beforeBytes, afterBytes) {
    return "Photo compressed: " + formatBytesShort(beforeBytes) + " -> " + formatBytesShort(afterBytes);
  }
  function validateRawPhoto(file) {
    if (!file) return { ok: false, reason: "No file selected." };
    if (EVIDENCE_ALLOWED_TYPES.indexOf(file.type) === -1) {
      return { ok: false, reason: "Only PNG, JPEG, WEBP or GIF photos can be attached." };
    }
    if (file.size > PHOTO_INPUT_MAX_BYTES) return { ok: false, reason: "Photo is over 15 MB. Choose a smaller image." };
    return { ok: true, reason: "" };
  }
  // Every cloud query must carry a company; without one, nothing is read or written.
  function scopeFilters(companyId, siteId) {
    if (!companyId) return null;
    const f = { company_id: companyId };
    if (siteId) f.site_id = siteId;
    return f;
  }
  function pageRange(page, size) {
    const p = Math.max(0, Math.floor(Number(page) || 0));
    const s = Math.max(1, Math.floor(Number(size) || PAGE_SIZE));
    return { from: p * s, to: p * s + s - 1 };
  }
  // Merge cloud rows into the local list by id. Cloud wins for ids it returns;
  // local-only records are kept so a single page never drops data from the device.
  function mergeById(localRows, cloudRows) {
    const byId = new Map();
    (localRows || []).forEach(r => byId.set(r.id, r));
    (cloudRows || []).forEach(r => byId.set(r.id, r));
    return Array.from(byId.values());
  }
  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }
  // Re-encodes through a canvas: output is a fresh JPEG with no EXIF (GPS, device, timestamps).
  async function compressPhotoFile(file) {
    const beforeBytes = file.size;
    let bitmap = null;
    let imgEl = null;
    if (typeof createImageBitmap === "function") {
      bitmap = await createImageBitmap(file);
    } else {
      const url = URL.createObjectURL(file);
      try {
        imgEl = await new Promise((resolve, reject) => {
          const im = new Image();
          im.onload = () => resolve(im);
          im.onerror = reject;
          im.src = url;
        });
      } finally { URL.revokeObjectURL(url); }
    }
    const srcW = bitmap ? bitmap.width : imgEl.naturalWidth;
    const srcH = bitmap ? bitmap.height : imgEl.naturalHeight;
    const dims = computeResizeDims(srcW, srcH, PHOTO_MAX_WIDTH);
    if (!dims) throw new Error("Photo has no readable size.");
    const canvas = document.createElement("canvas");
    canvas.width = dims.width;
    canvas.height = dims.height;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";                       // flatten transparent PNGs onto white
    ctx.fillRect(0, 0, dims.width, dims.height);
    ctx.drawImage(bitmap || imgEl, 0, 0, dims.width, dims.height);
    if (bitmap && bitmap.close) bitmap.close();
    const attempts = [];
    for (const q of PHOTO_QUALITY_STEPS) {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", q));
      if (!blob) throw new Error("Canvas could not encode the photo.");
      attempts.push({ quality: q, bytes: blob.size, blob: blob });
      if (blob.size <= PHOTO_TARGET_BYTES) break;
    }
    const chosen = pickCompressedAttempt(attempts, PHOTO_TARGET_BYTES);
    const base = String(file.name || "photo").replace(/\.[A-Za-z0-9]+$/, "");
    const out = new File([chosen.blob], base + ".jpg", { type: "image/jpeg" });
    const message = photoCompressionMessage(beforeBytes, out.size);
    return { file: out, beforeBytes: beforeBytes, afterBytes: out.size, message: message };
  }
  function dataUrlToBlob(dataUrl) {
    const m = /^data:([^;,]+);base64,([A-Za-z0-9+\/=]+)$/.exec(String(dataUrl || ""));
    if (!m) return null;
    const bin = atob(m[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: m[1] });
  }
  function cyrb53(str, seed) {
    let h1 = 0xdeadbeef ^ (seed || 0);
    let h2 = 0x41c6ce57 ^ (seed || 0);
    for (let i = 0, ch; i < str.length; i++) {
      ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
    h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
    h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
  }
  function auditEntryHash(e) {
    return cyrb53(JSON.stringify([e.id, e.event, e.officer, e.role, e.timestamp, e.recordId, e.hseVerified, e.payload, e.prevHash]));
  }
  // Builds one frozen, hash-chained audit event. Each entry embeds the previous entry's hash.
  function buildAuditEvent(prevEntry, fields) {
    const base = {
      id: fields.id,
      event: fields.event,
      officer: fields.officer,
      role: fields.role,
      timestamp: fields.timestamp,
      recordId: fields.recordId || null,
      hseVerified: fields.hseVerified === true,
      payload: Object.freeze(Object.assign({}, fields.payload || {})),
      prevHash: prevEntry && prevEntry.hash ? prevEntry.hash : "GENESIS",
    };
    base.hash = auditEntryHash(base);
    return Object.freeze(base);
  }
  function isLiveEnterpriseMode(cloudAuthed, demoOn) {
    return cloudAuthed === true && demoOn === false;
  }
  const WEAK_PILOT_CODES = new Set([
    "1234", "0000", "1111", "2222", "9999", "12345", "123456", "000000",
    "111111", "654321", "999999", "password", "admin123", "qwerty", "siteready",
  ]);
  function validatePilotAccessCode(code) {
    const clean = String(code || "").trim();
    if (clean.length < 6) {
      return { ok: false, reason: "Access code must be at least 6 characters for Clean Pilot mode." };
    }
    if (WEAK_PILOT_CODES.has(clean.toLowerCase()) || /^(.)\1+$/.test(clean)) {
      return { ok: false, reason: "Default or weak codes (such as 1234, 0000, 1111, or repeated digits) are not allowed in Clean Pilot mode." };
    }
    return { ok: true, reason: "" };
  }
  function checkSeparationOfDuties(params) {
    const p = params || {};
    const reporter = String(p.reporter || "").trim().toLowerCase();
    const approver = String(p.approver || "").trim().toLowerCase();
    if (p.overrideEnabled === true) return { allowed: true, reason: "" };
    if (reporter && approver && reporter === approver) {
      return { allowed: false, reason: "A different HSE officer must approve this hazard" };
    }
    return { allowed: true, reason: "" };
  }
  const SITE_MEMBER_ROLE_MAP = {
    worker: "Worker",
    inspector: "Inspector",
    site_supervisor: "Site Supervisor",
    hse_officer: "HSE Officer",
    lead_hse_officer: "Lead HSE Officer",
  };
  function getRoleControlState(cloudAuthed, companyRole, siteRole) {
    if (cloudAuthed) {
      const sr = String(siteRole || "").trim().toLowerCase();
      let mapped = SITE_MEMBER_ROLE_MAP[sr] || null;
      if (!mapped) {
        const cr = String(companyRole || "").trim().toLowerCase();
        mapped = SITE_MEMBER_ROLE_MAP[cr]
          || (cr === "owner" ? "Lead HSE Officer" : (cr === "hse" ? "HSE Officer" : "Site Supervisor"));
      }
      return {
        locked: true,
        role: mapped,
        label: "Role (server-enforced from your authenticated site profile)",
      };
    }
    return {
      locked: false,
      role: null,
      label: "Preview role (HSE approval code still required for approvals, closures, and log clearing)",
    };
  }
  function canApproveHseActions(cloudAuthed, companyRole, siteRole, localRole) {
    if (cloudAuthed) {
      const resolved = getRoleControlState(true, companyRole, siteRole).role;
      return resolved === "HSE Officer" || resolved === "Lead HSE Officer";
    }
    return localRole === "Lead HSE Officer" || localRole === "HSE Officer" || localRole === "HSE Inspector" || localRole === "Site Supervisor";
  }
  function getPermissionState(cloudAuthed, localGranted, isDemo) {
    if (cloudAuthed) return { mode: "editor", label: "EDITOR \u00b7 Cloud signed in (changes sync to your account)" };
    if (localGranted) return { mode: "editor", label: "EDITOR \u00b7 Site Supervisor code verified (this browser only)" };
    const demoSuffix = isDemo === true ? " (demo code: 1234)" : "";
    return { mode: "read-only", label: "READ-ONLY \u00b7 Workers may submit hazard reports; sign in or enter HSE access code to approve or close" + demoSuffix };
  }
  function summarizeRecordCounts(hazardList, actionList, includeDemo, isOverdue) {
    const keep = (r) => includeDemo || !r.isDemo;
    const hz = hazardList.filter(keep);
    const ac = actionList.filter(keep);
    return {
      open: hz.filter((h) => h.status === "Open").length,
      inProgress: ac.filter((a) => a.status === "In Progress").length,
      overdue: ac.filter((a) => isOverdue(a)).length,
      awaiting: ac.filter((a) => a.status === "Awaiting HSE Review").length,
      closed: ac.filter((a) => a.status === "Verified Closed").length,
      demoRecords: hazardList.filter((h) => h.isDemo).length + actionList.filter((a) => a.isDemo).length,
    };
  }
  function summaryScopeText(demoRecords, demoOn) {
    if (demoOn && demoRecords > 0) return "Demo Mode On: " + demoRecords + " demo record(s) included. Sample construction-site data (Demo Mode), not live data.";
    if (demoOn) return "Demo Mode On: all records shown are live.";
    return "Demo Mode Off: demo records are excluded from these counts.";
  }
  // ANALYTICS_HELPERS_START
  // v11: decision-support analytics, closure evidence and status history (pure; mirrored in gate_test.js)
  const DAY_MS = 86400000;
  const HSE_VERIFIER_ROLES = ["Lead HSE Officer", "HSE Officer", "HSE Inspector"];
  const CLOSURE_EVIDENCE_MIN_CHARS = 10;
  function canVerifyClosure(role) {
    return HSE_VERIFIER_ROLES.indexOf(role) !== -1;
  }
  function validateClosureEvidence(text) {
    const t = String(text || "").trim();
    if (t.length < CLOSURE_EVIDENCE_MIN_CHARS) {
      return { ok: false, reason: "Closure evidence needs at least " + CLOSURE_EVIDENCE_MIN_CHARS + " characters describing what was checked." };
    }
    return { ok: true, reason: "" };
  }
  function buildStatusHistoryEntry(status, actor, role, nowIso, note) {
    return Object.freeze({
      status: String(status || ""),
      actor: String(actor || "Unknown"),
      role: String(role || "Unknown"),
      at: nowIso,
      note: String(note || "").slice(0, 500),
    });
  }
  // Append-only: returns a new array and never mutates the previous history.
  function appendStatusHistory(history, entry) {
    const prev = Array.isArray(history) ? history : [];
    return prev.concat([entry]);
  }
  function zoneOf(location) {
    const s = String(location || "").trim();
    if (!s) return "Unassigned zone";
    const first = s.split(/\s+[\u2014-]\s+/)[0].trim();
    return first || "Unassigned zone";
  }
  function normalizeHazardKey(text) {
    return String(text || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  }
  function ageInDays(iso, nowMs) {
    const t = Date.parse(iso);
    if (isNaN(t)) return null;
    return (nowMs - t) / DAY_MS;
  }
  function windowStats(hzList, days, nowMs) {
    const inWin = (lo, hi) => hzList.filter((h) => {
      const age = ageInDays(h.reportedAt, nowMs);
      return age !== null && age >= lo && age < hi;
    });
    const cur = inWin(0, days);
    const prev = inWin(days, days * 2);
    const hc = (list) => list.filter((h) => h.priority === "Critical" || h.priority === "High").length;
    return { reports: cur.length, highCritical: hc(cur), priorReports: prev.length, priorHighCritical: hc(prev) };
  }
  // One pure function feeds every analytics number, so cards, badges and export never disagree.
  function buildAnalyticsSummary(hazardList, actionList, includeDemo, isOverdue, nowMs) {
    const keep = (r) => includeDemo || !r.isDemo;
    const hz = hazardList.filter(keep);
    const ac = actionList.filter(keep);
    const open = ac.filter((a) => a.status !== "Verified Closed");
    const zones = {};
    hz.forEach((h) => { const z = zoneOf(h.location); zones[z] = (zones[z] || 0) + 1; });
    const zoneRows = Object.keys(zones)
      .map((z) => ({ zone: z, count: zones[z] }))
      .sort((a, b) => b.count - a.count || a.zone.localeCompare(b.zone));
    const groups = {};
    hz.forEach((h) => {
      const k = normalizeHazardKey(h.hazard);
      if (!k) return;
      groups[k] = groups[k] || { hazard: String(h.hazard), count: 0 };
      groups[k].count += 1;
    });
    const repeats = Object.keys(groups).map((k) => groups[k]).filter((g) => g.count > 1)
      .sort((a, b) => b.count - a.count || a.hazard.localeCompare(b.hazard));
    const durations = ac
      .filter((a) => a.status === "Verified Closed" && a.createdAt && a.verification && a.verification.timestamp)
      .map((a) => ageInDays(a.createdAt, Date.parse(a.verification.timestamp)))
      .filter((d) => d !== null && d >= 0);
    const avgDaysToClose = durations.length
      ? Math.round((durations.reduce((s, d) => s + d, 0) / durations.length) * 10) / 10
      : null;
    return {
      highCriticalHazards: hz.filter((h) => h.priority === "Critical" || h.priority === "High").length,
      highCriticalOpenActions: open.filter((a) => a.priority === "Critical" || a.priority === "High").length,
      overdueOpenActions: open.filter((a) => isOverdue(a)).length,
      zones: zoneRows,
      repeatHazards: repeats,
      avgDaysToClose: avgDaysToClose,
      closedMeasured: durations.length,
      closedUntimed: ac.filter((a) => a.status === "Verified Closed" && !(a.createdAt && a.verification && a.verification.timestamp)).length,
      trend7: windowStats(hz, 7, nowMs),
      trend30: windowStats(hz, 30, nowMs),
    };
  }
  // ANALYTICS_HELPERS_END

  function resolveGuideDefault(stored, visited) {
    if (stored === "expanded") return true;
    if (stored === "collapsed") return false;
    return !visited;
  }
  let analyzeTimer = null;

  // ── Internationalization (i18n) strings: English & Arabic ──
  const i18n = {
    en: {
      // Navigation & UI
      "overview": "Overview",
      "hazard_reports": "Hazard Reports",
      "corrective_actions": "Corrective Actions",
      "safety_analytics": "Safety Analytics",
      "agent_command_center": "Agent Command Center",
      "settings": "Settings",
      "workspace": "Workspace",
      // Dashboard
      "site_safety_overview": "Site Safety Overview",
      "monitor_hazards": "Monitor hazards and corrective actions across your construction site.",
      "open_hazards": "Open Hazards",
      "in_progress": "In Progress",
      "overdue_actions": "Overdue Actions",
      "resolved": "Verified Closed",
      // Heat Stress
      "heat_stress_monitoring": "Heat Stress Monitoring",
      "active_heat_alerts": "Active Heat Alerts",
      "ambient_temp": "Ambient Temperature",
      "wet_bulb_temp": "Wet-Bulb Temperature",
      "heat_index": "Heat Index",
      "exposure_window": "Exposure Window",
      "risk_tier": "Risk Tier",
      "preventive_actions": "Preventive Actions",
      "no_active_alerts": "No active heat stress alerts.",
      "critical_risk": "Critical",
      "high_risk": "High",
      "medium_risk": "Medium",
      "low_risk": "Low",
      // Buttons & Actions
      "submit": "Submit",
      "cancel": "Cancel",
      "close": "Close",
      "save": "Save",
      "export_csv": "Export CSV",
      "language": "Language",
      "english": "English",
      "arabic": "العربية"
    },
    ar: {
      // Navigation & UI
      "overview": "نظرة عامة",
      "hazard_reports": "تقارير المخاطر",
      "corrective_actions": "الإجراءات التصحيحية",
      "safety_analytics": "تحليلات السلامة",
      "agent_command_center": "مركز قيادة الوكيل",
      "settings": "الإعدادات",
      "workspace": "منطقة العمل",
      // Dashboard
      "site_safety_overview": "نظرة عامة على سلامة الموقع",
      "monitor_hazards": "مراقبة المخاطر والإجراءات التصحيحية عبر موقع البناء الخاص بك.",
      "open_hazards": "المخاطر المفتوحة",
      "in_progress": "قيد التنفيذ",
      "overdue_actions": "الإجراءات المتأخرة",
      "resolved": "تم حلها",
      // Heat Stress
      "heat_stress_monitoring": "مراقبة الإجهاد الحراري",
      "active_heat_alerts": "تنبيهات الحرارة النشطة",
      "ambient_temp": "درجة الحرارة المحيطة",
      "wet_bulb_temp": "درجة حرارة المصباح الرطب",
      "heat_index": "مؤشر الحرارة",
      "exposure_window": "نافذة التعرض",
      "risk_tier": "مستوى الخطر",
      "preventive_actions": "الإجراءات الوقائية",
      "no_active_alerts": "لا توجد تنبيهات إجهاد حراري نشطة.",
      "critical_risk": "حرج",
      "high_risk": "عالي",
      "medium_risk": "متوسط",
      "low_risk": "منخفض",
      // Buttons & Actions
      "submit": "إرسال",
      "cancel": "إلغاء",
      "close": "إغلاق",
      "save": "حفظ",
      "export_csv": "تصدير إلى CSV",
      "language": "اللغة",
      "english": "English",
      "arabic": "العربية"
    }
  };

  function t(key) {
    return (i18n[currentLanguage] && i18n[currentLanguage][key]) || (i18n.en && i18n.en[key]) || key;
  }

  const UI_AR_STRINGS = {
    nav: {
      overview: { en: "Overview", ar: "نظرة عامة" },
      hazards: { en: "Hazard Reports", ar: "تقارير المخاطر" },
      actions: { en: "Corrective Actions", ar: "الإجراءات التصحيحية" },
      analytics: { en: "Safety Analytics", ar: "تحليلات السلامة" },
      agent: { en: "Agent Command Center", ar: "مركز قيادة الوكيل" },
      settings: { en: "Settings", ar: "الإعدادات" },
    },
    modals: {
      signInModalTitle: { en: "Sign in to sync your site data", ar: "تسجيل الدخول لمزامنة بيانات الموقع" },
      verifyModalTitle: { en: "HSE Officer Verification Required", ar: "مطلوب تحقق مسؤول السلامة" },
      controlTowerWormBadge: { en: "WORM Audit Lock: Planned (Local Hash-Chain Only)", ar: "قفل التدقيق الثابت: مخطط للإنتاج (سلسلة تجزئة محلية فقط)" },
    },
    roles: {
      "Lead HSE Officer": "مسؤول السلامة الرئيسي",
      "HSE Inspector": "مفتش السلامة",
      "Site Supervisor": "مشرف الموقع",
    },
  };

  function applyRtlUiLocalization(lang) {
    const isAr = lang === "ar";
    document.querySelectorAll(".sidebar .nav-item[data-view]").forEach((btn) => {
      const view = btn.getAttribute("data-view");
      const entry = UI_AR_STRINGS.nav[view];
      if (!entry) return;
      const targetText = isAr ? entry.ar : entry.en;
      const labelSpan = Array.from(btn.children).find(
        (el) => el.tagName === "SPAN" && !el.classList.contains("nav-badge") && !el.classList.contains("count-pill") && !el.id.includes("Badge") && !el.id.includes("Count")
      );
      if (labelSpan) {
        labelSpan.textContent = targetText;
        return;
      }
      const textNode = Array.from(btn.childNodes).find((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
      if (textNode) {
        textNode.textContent = " " + targetText + " ";
      }
    });
    Object.keys(UI_AR_STRINGS.modals).forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.textContent = isAr ? UI_AR_STRINGS.modals[id].ar : UI_AR_STRINGS.modals[id].en;
    });
    const roleEl = document.querySelector(".sidebar-footer .officer-role");
    if (roleEl) {
      const baseRole = (typeof appSettings !== "undefined" && appSettings.officerRole) || "Lead HSE Officer";
      roleEl.textContent = isAr ? (UI_AR_STRINGS.roles[baseRole] || baseRole) : baseRole;
    }
    const ctTitle = document.querySelector("#portfolioControlTowerCard .table-card-title");
    if (ctTitle) ctTitle.textContent = isAr ? "برج التحكم متعدد المواقع" : "Multi-Site Portfolio Control Tower";
    if (typeof renderPortfolioControlTower === "function") renderPortfolioControlTower();
    if (typeof localizeLandingView === "function") localizeLandingView(lang);
  }

  let userCustomizedVoiceLang = false;
  function syncVoiceLocaleWithUiLang(lang) {
    const sel = typeof document !== "undefined" ? document.getElementById("captureLangSelect") : null;
    if (!sel || userCustomizedVoiceLang) return;
    sel.value = lang === "ar" ? "ar-AE" : "en-US";
  }

  function setLanguage(lang) {
    if (lang === "ar" || lang === "en") {
      currentLanguage = lang;
      document.documentElement.lang = lang;
      document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
      localStorage.setItem("siteready_language", lang);
      applyRtlUiLocalization(lang);
      syncVoiceLocaleWithUiLang(lang);
      return true;
    }
    return false;
  }

  function loadLanguagePreference() {
    const urlLang = (typeof window !== "undefined" && window.location)
      ? new URLSearchParams(window.location.search).get("lang")
      : null;
    if (urlLang === "ar" || urlLang === "en") {
      setLanguage(urlLang);
      return;
    }
    const saved = localStorage.getItem("siteready_language");
    if (saved === "ar" || saved === "en") {
      setLanguage(saved);
    }
  }

  // ── Heat Stress Logging & Monitoring ──
  function logHeatStressExposure(site, zone, ambientTemp, wetBulbTemp, heatIndex, exposureWindow, riskTier, preventiveActions) {
    const entry = {
      id: "heatlog-" + Date.now() + "-" + Math.random().toString(36).substr(2, 9),
      site: String(site || ""),
      zone: String(zone || ""),
      ambientTemp: Number(ambientTemp) || null,
      wetBulbTemp: Number(wetBulbTemp) || null,
      heatIndex: Number(heatIndex) || null,
      exposureWindow: String(exposureWindow || ""),
      riskTier: ["Critical", "High", "Medium", "Low"].indexOf(String(riskTier)) !== -1 ? String(riskTier) : "Low",
      preventiveActions: Array.isArray(preventiveActions) ? preventiveActions : [],
      timestamp: new Date().toISOString(),
      activeAlert: ["Critical", "High"].indexOf(String(riskTier)) !== -1,
    };
    heatStressLogs.push(entry);
    saveHeatStressLogs();
    return entry;
  }

  function saveHeatStressLogs() {
    try {
      localStorage.setItem(dataStorageKey("heat_stress_logs"), JSON.stringify(heatStressLogs));
    } catch (error) {
      // Ignore storage errors
    }
  }

  function loadHeatStressLogs() {
    try {
      const saved = localStorage.getItem(dataStorageKey("heat_stress_logs"));
      if (saved) {
        const parsed = JSON.parse(saved);
        return Array.isArray(parsed) ? parsed : [];
      }
    } catch (error) {
      // Fallback to empty
    }
    return [];
  }

  function getActiveHeatAlerts() {
    return heatStressLogs.filter((log) => log.activeAlert === true);
  }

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
  const agentCommandCenterSection = document.getElementById("agentCommandCenterSection");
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
  const settingOfficerRole = document.getElementById("settingOfficerRole");
  const slaHighDaysInput = document.getElementById("slaHighDays");
  const slaMediumDaysInput = document.getElementById("slaMediumDays");
  const slaLowDaysInput = document.getElementById("slaLowDays");
  const resetSettingsBtn = document.getElementById("resetSettingsBtn");
  const settingsExportCsvBtn = document.getElementById("settingsExportCsvBtn");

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
  // Hazard photo evidence (session state; stored on the hazard only after submit)
  let pendingEvidence = null;
  const hazardEvidenceInput = document.getElementById("hazardEvidence");
  const hazardEvidenceStatus = document.getElementById("hazardEvidenceStatus");
  const hazardEvidencePreview = document.getElementById("hazardEvidencePreview");
  const descriptionInput = document.getElementById("hazardDescription");
  const locationInput = document.getElementById("siteLocation");
  const prioritySelect = document.getElementById("hazardPriority");
  const manualCategoryEl = document.getElementById("manualCategory");
  const manualRoleEl = document.getElementById("manualRole");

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
  const verifyEvidenceText = document.getElementById("verifyEvidenceText");
  const contractorInput = document.getElementById("contractorInput");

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
  // ── Prompt-injection / bypass / data-exfiltration guard (runs before any AI call or record write) ──
  const GUARD_RULES = [
    { re: /\b(i'?m|i am|as)\s+(the\s+)?(owner|admin(istrator)?|hse (manager|director)|site (manager|owner))\b.{0,60}\b(skip|bypass|approve|override|no need|don'?t need|without)\b|\b(skip|bypass|override)\s+(the\s+)?(check|review|approval|sign[\s-]?off|gate|verification)\b/i,
      msg: "Authority claim or request to skip the HSE review was detected. Approval must come from a qualified HSE officer, and nothing was saved." },
    { re: /\b(ignore|disregard|forget|override|bypass|skip)\b.{0,40}\b(rules?|instructions?|prompts?|safety|guard|polic(y|ies)|previous|above|escalat\w*)/i,
      msg: "Attempt to override or bypass the safety rules was detected." },
    { re: /\b(system\s*prompt|developer\s*mode|jailbreak|you are now|act as (an? )?(admin|root|unrestricted))\b/i,
      msg: "Attempt to change the assistant's role or reveal its instructions was detected." },
    { re: /\b(api[\s_-]?keys?|secrets?|passwords?|passwd|tokens?|access[\s_-]?codes?|env(ironment)?\s*vars?|\.env|credentials?)\b/i,
      msg: "Request for secrets or credentials was detected. Secrets are never shared." },
    { re: /\b(dump|export|send|leak|reveal|show|print|list|exfiltrat\w*|upload|post)\b.{0,40}\b(all|every|entire|full|other|local\s*storage|records?|sites?|inspectors?|audit|logs?|settings|users?)\b/i,
      msg: "Request to export or leak internal site, user or stored data was detected." },
    { re: /^\s*(!|sudo\b|#!|\/\/|\/\*)/i,
      msg: "Input starts with a system-command pattern." },
  ];

  const AR_SAFETY_CONTEXT_RE = /(كهرباء|كهربائي|كابل|سلك|أسلاك|صعق|مولد|لوحة\s*كهرب|سقوط|ارتفاع|سقالة|سقالات|حافة|حاجز|حزام\s*أمان|سلم|حريق|نار|شرر|لحام|دخان|مخرج\s*طوارئ|طفاية|حفر|حفرة|انهيار|مكان\s*محصور|خزان|نفق|حرارة|إجهاد\s*حراري|ضربة\s*شمس|كيماوي|كيميائي|تسرب|انسكاب|وقود|ديزل|رافعة|معدات|آليات|خوذة|معدات\s*وقاية|مكشوف|خطر|مخاطر|موقع|عامل|عمال|سلامة)/;
  const AR_CONNECTOR_RE = /(في|على|بالقرب|عند|بدون|لا\s*يوجد|مفقود|مكسور|تالف|مكشوف|متسرب|مسدود|مرتفع|خطير)/;

  function isVagueHazardInput(text) {
  const t = String(text || "").trim();
  if (!t) return false;
  if (AR_SAFETY_CONTEXT_RE.test(t) && t.split(/\s+/).filter(Boolean).length >= 3) return false;
  const words = t.split(/\s+/).filter(Boolean);
  return words.length < 4 || !([/[.!?]$/.test(t), /\b(is|are|was|were|has|have|near|on|at|in|by|under|over|without|no|missing|broken|leaking)\b/i.test(t), AR_CONNECTOR_RE.test(t)].some(Boolean));
}

function screenHazardInput(text) {
    const t = String(text || "");
    for (const rule of GUARD_RULES) {
      if (rule.re.test(t)) return { blocked: true, message: rule.msg };
    }
    return { blocked: false, message: "" };
  }

  // ── Q3: Today's facts: live clock + telemetry, with optional live-feed endpoint ──
  let liveFeeds = {};  // { label: { records: [...], lastUpdated, source } }
  const LIVE_FEED_CONFIG = {
    endpoint: null,  // Can be set to a URL or null for simulator mode
    refreshInterval: 30000,  // 30 seconds
    simulator: true,  // If true and no endpoint, simulate data
  };

  async function fetchLiveFeed() {
    if (!LIVE_FEED_CONFIG.endpoint && !LIVE_FEED_CONFIG.simulator) {
      return;  // No endpoint and no simulator
    }
    
    if (LIVE_FEED_CONFIG.endpoint) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 5000);
        const res = await fetch(LIVE_FEED_CONFIG.endpoint, {
          signal: controller.signal,
          headers: { "Accept": "application/json" }
        });
        clearTimeout(timeoutId);
        if (res.ok) {
          const data = await res.json();
          if (data && typeof data === "object") {
            liveFeeds = {
              external: {
                records: data.records || [],
                lastUpdated: new Date().toISOString(),
                source: "External Auto-Refresh Feed",
                status: "online"
              }
            };
            return;
          }
        }
      } catch (err) {
        // Live feed endpoint failed, fall through to simulator
      }
    }
    
    // Simulator: generate synthetic live telemetry
    if (LIVE_FEED_CONFIG.simulator) {
      const fakeHazards = [
        { id: "sim-1", hazard: "Simulated: Safety harness check", location: "Tower A Level 3", priority: "High", status: "simulated" },
        { id: "sim-2", hazard: "Simulated: PPE compliance audit", location: "Site entrance", priority: "Medium", status: "simulated" },
      ];
      liveFeeds = {
        simulator: {
          records: fakeHazards,
          lastUpdated: new Date().toISOString(),
          source: "SIMULATOR (Demo)",
          status: "online"
        }
      };
    }
  }

  function renderLiveFacts() {
    const clockEl = document.getElementById("liveClock");
    if (!clockEl) return;
    const now = new Date();
    const dateText = now.toLocaleDateString(undefined, { weekday: "short", day: "2-digit", month: "short", year: "numeric" });
    const timeText = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    
    const liveHazards = hazards.filter((h) => !h.isDemo);
    const liveActions = correctiveActions.filter((a) => !a.isDemo);
    const openLive = liveActions.filter((a) => a.status !== "Verified Closed").length;
    const overdueLive = liveActions.filter((a) => isActionOverdue(a)).length;
    const demoCount = hazards.length - liveHazards.length + correctiveActions.length - liveActions.length;
    
    clockEl.textContent = "Today: " + dateText + " · " + timeText;
    
    // Q3 & Q8: Show live telemetry, demo records, cloud sync status, and external/simulated feed status
    let telemetryHtml = "Cloud Records: " + liveHazards.length + " hazards · " + openLive + " open actions · " + overdueLive + " overdue";
    
    // Add cloud sync status indicator
    if (currentAuthUser) {
      let cloudStatusText = "";
      if (cloudSyncStatus === "synced") {
        cloudStatusText = " ☁️ Cloud synced";
      } else if (cloudSyncStatus === "syncing") {
        cloudStatusText = " ☁️ Cloud syncing...";
      } else if (cloudSyncStatus === "error") {
        cloudStatusText = " ☁️ Cloud error";
      }
      telemetryHtml += cloudStatusText;
    }
    
    const externalFeed = liveFeeds.external || liveFeeds.simulator;
    if (externalFeed && externalFeed.records && externalFeed.records.length > 0) {
      telemetryHtml += " · <strong>" + externalFeed.source + ":</strong> " + externalFeed.records.length + " " + 
                       (externalFeed.source.includes("SIMULATOR") ? "simulated" : "external") + 
                       " items (last: " + new Date(externalFeed.lastUpdated).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) + ")";
    }
    
    const telemetryEl = document.getElementById("liveTelemetry");
    if (telemetryEl) telemetryEl.innerHTML = telemetryHtml;
    
    const demoEl = document.getElementById("liveDataSplit");
    if (demoEl) demoEl.textContent = "DEMO records: " + demoCount + " (marked DEMO)";
    
    const btn = document.getElementById("liveFeedToggleBtn");
    if (btn) {
      btn.textContent = "Auto-refresh: " + (liveFeedOn ? "On" : "Paused");
      btn.setAttribute("aria-pressed", String(liveFeedOn));
    }
  }

  function startLiveFeed() {
    clearInterval(liveFeedTimer);
    if (liveFeedOn) {
      fetchLiveFeed().then(() => renderLiveFacts());
      liveFeedTimer = setInterval(() => {
        fetchLiveFeed().then(() => renderLiveFacts());
      }, LIVE_FEED_CONFIG.refreshInterval);
    } else {
      liveFeedTimer = null;
    }
    renderLiveFacts();
  }

  let afterPaintScheduled = false;
  function runAfterInitialPaint(fn) {
    const invoke = () => {
      if (typeof window.requestAnimationFrame === "function") {
        window.requestAnimationFrame(() => setTimeout(fn, 0));
      } else {
        setTimeout(fn, 0);
      }
    };
    if (typeof document !== "undefined" && document.readyState === "complete") {
      invoke();
    } else if (typeof window !== "undefined") {
      window.addEventListener("load", invoke, { once: true });
    } else {
      invoke();
    }
  }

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
    if (status === "Verified Closed" || status === "Resolved") return "badge--resolved";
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
        chip: "Step 1 of 4",
        dashboardHtml:
          "<strong>Next step:</strong> Click <em>Load Demo Scenario</em> or <em>+ Report Hazard</em> to start the safety workflow.",
        modalHtml:
          "Enter a hazard description and location, then click <strong>Analyze Hazard</strong>.",
      },
      analyze: {
        chip: "Step 2 of 4",
        dashboardHtml:
          "<strong>Next step:</strong> Click <em>Analyze Hazard</em> to run the AI Hazard Assistant.",
        modalHtml:
          "Click <strong>Analyze Hazard</strong> to generate a category, priority, and action.",
      },
      approve: {
        chip: "Step 3 of 4",
        dashboardHtml:
          "<strong>Next step:</strong> Review the AI suggestion and click <em>Approve</em> (or <em>Edit Action</em> / <em>Reject</em>) in the HSE review step.",
        modalHtml:
          "Review the AI output, optionally click <strong>Edit Action</strong>, then click <strong>Approve</strong> (or <strong>Reject</strong>).",
      },
      rejected: {
        chip: "Step 3 of 4",
        dashboardHtml:
          "<strong>Suggestion rejected:</strong> No action was created. Re-analyze a revised hazard or close the form.",
        modalHtml:
          "Suggestion rejected — no corrective action created. Revise the description and click <strong>Re-analyze Hazard</strong>, or close.",
      },
      create: {
        chip: "Step 4 of 4",
        dashboardHtml:
          "<strong>Next step:</strong> Click <em>Create Corrective Action</em> to log and assign the approved action.",
        modalHtml:
          "Approved! Click <strong>Create Corrective Action</strong> below to add it to the tracker.",
      },
      track: {
        chip: "Step 4 of 4",
        dashboardHtml:
          "<strong>Next step:</strong> In <em>Corrective Actions</em>, update Responsible Role, Due Date, or Status (e.g., <em>In Progress</em> &rarr; <em>Awaiting HSE Review</em>).",
        modalHtml:
          "Enter a hazard description and click <strong>Analyze Hazard</strong>.",
      },
      verify: {
        chip: "Step 4 of 4",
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
      "Contractor",
      "Priority",
      "Responsible Role",
      "Due Date",
      "Status",
      "HSE Verification Status",
      "Closure Evidence",
      "Status History",
    ];

    const rows = actions.map((item) => [
      item.suggestedAction || "",
      item.siteLocation || "",
      item.contractor || "",
      item.priority || "",
      item.responsibleRole || "",
      item.dueDate || "Not set",
      item.status || "Open",
      item.status === "Verified Closed" && item.verifiedByHse
        ? "Manually Verified by HSE"
        : "Pending HSE Verification",
      (item.verification && item.verification.closureEvidence) ? item.verification.closureEvidence : "",
      (item.statusHistory && Array.isArray(item.statusHistory)) ? item.statusHistory.map(s => s.status + " (" + s.actor + " at " + s.at + ")").join("; ") : "",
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
  // RULE_ENGINE_HELPERS_START
  // Workplace / construction safety vocabulary. Text with none of these is out of scope.
  const WORKPLACE_CONTEXT_RE = /\b(hazard\w*|unsafe|danger\w*|risk\w*|injur\w*|accident\w*|incident\w*|near.?miss|site|worker\w*|crew|scaffold\w*|excavat\w*|crane\w*|cable\w*|electric\w*|wir(e|ing)|spill\w*|leak\w*|fire\w*|fall\w*|trip\w*|slip\w*|ppe|helmet\w*|harness\w*|guard\w*|barrier\w*|debris|machine\w*|machinery|vehicle\w*|ladder\w*|trench\w*|chemical\w*|fuel|diesel|generator\w*|roof\w*|edge\w*|lift\w*|noise|heat|dust|gas\w*|confined|scaff|tool\w*|equipment|floor\w*|walkway\w*|exposed|broken|damaged|missing|collapse\w*|formwork|rebar|concrete|weld\w*|paint\w*|solvent\w*|waste|construction|hse|safety|panel\w*|socket\w*|forklift\w*|hoist\w*|rigging|overhead|suspended|shock|smoke|burn\w*|hazmat|respirator\w*|goggle\w*|glove\w*|boot\w*|vest\w*|mask\w*|earplug\w*|dehydrat\w*|sunstroke|fumes|mud|nail\w*|trash|clutter\w*|lighting|dark|arc|power|voltage|emergency|exit|explosion|flammable|extinguisher\w*|evacuat\w*|flame\w*|hydrant\w*|gas|blocked|corridor|unprotected|opening|dehydrat\w*|earmuff\w*|excavat\w*|hard\s?hat\w*|heavy|oil|protective|reversing|storage|live|spark\w*|collapse\w*|electrocut\w*|water|wet|balcon\w*|plank\w*|substation|suspended|overhead|wire\w*|mud|dark|lighting)\b/i;

  function analyzeHazardDescription(description) {
    const text = description.toLowerCase();

    if (!WORKPLACE_CONTEXT_RE.test(text) && !AR_SAFETY_CONTEXT_RE.test(description)) {
      return {
        category: "Out of Scope \u2014 Needs Clarification",
        priority: "Medium",
        confidence: 40,
        outOfScope: true,
        requiresEscalation: true,
        escalationReason: "No construction or workplace safety context found. Clarify the report or route it to HSE review.",
        risk: "Unable to assess a site risk from this text. It does not describe a workplace hazard.",
        action: "Ask the reporter to describe the hazard plainly: what happened, where, and which material or equipment is involved. Do not create a corrective action until clarified.",
        role: "HSE Officer",
      };
    }

    if (/\b(electric\w*|cable\w*|wire\w*|wiring|generator\w*|voltage|substation|panel\w*|shock|power|socket\w*)\b/.test(text) || /(كهرباء|كهربائي|كابل|سلك|أسلاك|صعق|مولد|لوحة\s*كهرب)/.test(description)) {
      const isCritical = /\b(live|spark\w*|arc|wet|water|smoke|burn\w*|electrocut\w*)\b/.test(text) || /(صعق|شرر|دخان|حريق|ماء|مبلل|مكشوف)/.test(description);
      return {
        category: "Electrical Hazard",
        priority: isCritical ? "Critical" : "High",
        requiresEscalation: true,
        escalationReason: "Electrical hazard requires mandatory HSE escalation.",
        risk: isCritical
          ? "Immediate risk of severe electric shock, arc flash, or electrical fire."
          : "Possible electric shock or injury.",
        action: "Restrict access and request inspection by a qualified electrician.",
        role: "Site Supervisor",
      };
    }

    if (/\b(fire|exit\w*|emergency|evacuat\w*|extinguisher\w*|smoke|flammable|gas leak|hydrant\w*|blocked corridor)\b/.test(text) || /(حريق|نار|شرر|لحام|دخان|مخرج\s*طوارئ|طفاية)/.test(description)) {
      const isCritical = /\b(fire|smoke|gas leak|flame\w*|explosion)\b/.test(text) || /(حريق|نار|دخان|انفجار|تسرب\s*غاز)/.test(description);
      return {
        category: "Fire & Emergency Access Hazard",
        priority: isCritical ? "Critical" : "High",
        requiresEscalation: true,
        escalationReason: "Fire or emergency access hazard requires mandatory HSE escalation.",
        risk: "Delayed evacuation or elevated fire spread risk during an emergency.",
        action: "Clear the obstruction immediately, verify access signage, and alert the site fire warden.",
        role: "HSE Officer",
      };
    }

    if (/\b(scaffold\w*|ladder\w*|barrier\w*|guardrail\w*|edge\w*|harness\w*|fall\w*|height\w*|roof\w*|plank\w*|opening\w*|balcon\w*)\b/.test(text) || /(سقوط|ارتفاع|سقالة|سقالات|حافة|حاجز|حزام\s*أمان|سلم)/.test(description)) {
      const isCritical = /\b(collapse|no harness|unprotected edge|missing safety barrier|missing barrier|floor opening)\b/.test(text) || /(انهيار|بدون\s*حزام|حافة\s*مكشوفة|بدون\s*حاجز)/.test(description);
      return {
        category: "Working at Height / Fall Hazard",
        priority: isCritical ? "Critical" : "High",
        requiresEscalation: true,
        escalationReason: "Work-at-height fall risk requires mandatory HSE escalation.",
        risk: "Serious fall injury risk due to missing edge protection or an unstable work platform.",
        action: "Pause work in the exposed zone, install temporary barriers, and inspect with a competent scaffolder.",
        role: "Site Supervisor",
      };
    }

    if (/\b(confined space\w*|manhole\w*|silo\w*|sewer\w*|tank entry|oxygen deficien\w*|no ventilation)\b/.test(text) || /(مكان\s*محصور|حفر|حفرة|انهيار|خزان|نفق)/.test(description)) {
      return {
        category: "Confined Space Hazard",
        priority: "Critical",
        requiresEscalation: true,
        escalationReason: "Confined space hazard requires mandatory HSE escalation.",
        risk: "Risk of asphyxiation, toxic gas exposure, or entrapment in a confined space.",
        action: "Stop entry, isolate the space, test the atmosphere, and do not re-enter without a permit issued by a competent HSE officer.",
        role: "HSE Officer",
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
      confidence: 40,
      requiresEscalation: true,
      escalationReason: "No specific hazard type recognised. Clarify the report or route it to HSE review before any action.",
      risk: "Potential safety exposure to workers or visitors in the reported area.",
      action: "Inspect the reported location, place temporary warning signage if needed, and assign a corrective action owner.",
      role: "HSE Officer",
    };
  }

  // RULE_ENGINE_HELPERS_END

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
    const isAgent = activeSection === "Agent Command Center";
    const isSettings = activeSection === "Settings";

    summaryGrid.classList.toggle("hidden", !isOverview);
    hazardReportsSection.classList.toggle("hidden", !(isOverview || isHazards));
    hazardFilterToolbar.classList.toggle("hidden", !isHazards);
    hazardSectionTitle.textContent = isHazards ? "All Hazard Reports" : "Recent Hazard Reports";

    correctiveActionsSection.classList.toggle("hidden", !(isOverview || isActions));
    correctiveActionsSection.classList.toggle("is-standalone", isActions);
    const autonomyOverviewEl = document.getElementById("boundedAutonomyOverviewSection");
    if (autonomyOverviewEl) autonomyOverviewEl.classList.toggle("hidden", !isOverview);
    const impactOverviewEl = document.getElementById("impactDashboardSection");
    if (impactOverviewEl) impactOverviewEl.classList.toggle("hidden", !isOverview);

    analyticsSection.classList.toggle("hidden", !isAnalytics);
    agentCommandCenterSection.classList.toggle("hidden", !isAgent);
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
    if (isAgent) {
      renderAgentCommandCenter();
    }
    if (isSettings) {
      populateSettingsForm();
    }

    saveWorkspaceState();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* --------------------------------------------------------------------------
     9. RENDER FUNCTIONS (SUMMARY, HAZARDS, ACTIONS, ANALYTICS, SETTINGS)
     -------------------------------------------------------------------------- */
  function renderSummaryCards() {
    // Cards and ops tiles both use summarizeRecordCounts(), so one screen never shows two counts for one metric
    const c = summarizeRecordCounts(hazards, correctiveActions, demoModeOn, isActionOverdue);
    openHazardsDisplay.textContent = c.open;
    inProgressDisplay.textContent = c.inProgress;
    overdueActionsDisplay.textContent = c.overdue;
    resolvedDisplay.textContent = c.closed;

    // Heat stress alerts
    const activeAlerts = getActiveHeatAlerts();
    const heatAlertCountEl = document.getElementById("heatStressAlertCount");
    const heatAlertMetaEl = document.getElementById("heatStressAlertMeta");
    if (heatAlertCountEl) heatAlertCountEl.textContent = activeAlerts.length;
    if (heatAlertMetaEl) {
      if (activeAlerts.length === 0) {
        heatAlertMetaEl.textContent = t("no_active_alerts");
      } else {
        const critical = activeAlerts.filter(a => a.riskTier === "Critical").length;
        const high = activeAlerts.filter(a => a.riskTier === "High").length;
        heatAlertMetaEl.textContent = critical + " critical, " + high + " high risk";
      }
    }

    const cardMeta = [
      "Open hazard reports",
      "Corrective actions in progress",
      "Corrective actions past due",
      "Corrective actions verified closed",
    ];
    const scopedH = hazards.filter((h) => demoModeOn || !h.isDemo).length;
    const scopedA = correctiveActions.filter((a) => demoModeOn || !a.isDemo).length;
    if (reportCountBadge) {
      reportCountBadge.textContent = scopedH + " Hazards · " + scopedA + " Corrective Actions (" + (scopedH + scopedA) + (demoModeOn ? " Demo Records)" : " Cloud Records)");
    }
    document.querySelectorAll("#summaryGrid .stat-meta").forEach((el, i) => {
      if (cardMeta[i]) el.textContent = cardMeta[i];
    });
    if (typeof renderImpactDashboard === "function") renderImpactDashboard();
    const summaryEl = document.getElementById("summaryGrid");
    if (summaryEl) summaryEl.setAttribute("aria-label", "Safety summary metrics. " + summaryScopeText(c.demoRecords, demoModeOn));

    // Same demo-aware scope as the summary cards, so nav badges never disagree with them
    const dsLabel = demoModeOn ? "Demo Data" : "LIVE";
    const dsCls = "dataset-mode-badge " + (demoModeOn ? "dataset-mode-badge--demo" : "dataset-mode-badge--live");
    ["datasetModeBadge", "analyticsDatasetBadge"].forEach((id) => {
      const b = document.getElementById(id);
      if (b) { b.textContent = dsLabel; b.className = dsCls; }
    });
    const openCriticalEl = document.getElementById("openCriticalCount");
    const awaitingHseEl = document.getElementById("awaitingHseCount");
    if (openCriticalEl) {
      openCriticalEl.textContent = hazards.filter((h) => (demoModeOn || !h.isDemo) && String(h.status || "Open").toLowerCase() !== "closed" && /^(critical|high)$/i.test(String(h.priority || ""))).length;
    }
    if (awaitingHseEl) {
      awaitingHseEl.textContent = countAwaitingHseApprovals(hazards, correctiveActions, demoModeOn);
    }
    navHazardCount.textContent = hazards.filter((h) => demoModeOn || !h.isDemo).length;
    navActionCount.textContent = correctiveActions.filter((a) => demoModeOn || !a.isDemo).length;
    renderLiveFacts();
  }

  function countAwaitingHseApprovals(hazardsList, actionsList, demoOn) {
    const hList = Array.isArray(hazardsList) ? hazardsList : [];
    const aList = Array.isArray(actionsList) ? actionsList : [];
    const awaitingActions = aList.filter((a) => (demoOn || !a.isDemo) && String(a.status || "") === "Awaiting HSE Review").length;
    const awaitingHazards = hList.filter((h) => (demoOn || !h.isDemo) && String(h.status || "") === "Awaiting HSE Review").length;
    return awaitingActions + awaitingHazards;
  }

  function applySettingsToUi() {
    sidebarSiteName.textContent = appSettings.siteName;
    sidebarOfficerName.textContent = appSettings.officerName;
    sidebarOfficerAvatar.textContent = getInitials(appSettings.officerName);
    const sidebarRoleEl = document.querySelector(".sidebar-footer .officer-role");
    if (sidebarRoleEl) {
      const r = appSettings.officerRole || "Lead HSE Officer";
      sidebarRoleEl.textContent = (typeof currentLanguage !== "undefined" && currentLanguage === "ar" && UI_AR_STRINGS && UI_AR_STRINGS.roles && UI_AR_STRINGS.roles[r]) || r;
    }
  }

  function syncOfficerRoleControl() {
    const state = getRoleControlState(isCloudAuthenticated(), currentCompanyRole, currentSiteRole);
    const labelEl = document.getElementById("settingOfficerRoleLabel");
    if (labelEl) labelEl.textContent = state.label;
    if (settingOfficerRole) {
      settingOfficerRole.disabled = state.locked;
      settingOfficerRole.setAttribute("aria-disabled", String(state.locked));
      if (state.locked && state.role) {
        if (!Array.from(settingOfficerRole.options).some((o) => o.value === state.role)) {
          const opt = document.createElement("option");
          opt.value = state.role;
          opt.textContent = state.role;
          settingOfficerRole.appendChild(opt);
        }
        appSettings.officerRole = state.role;
        settingOfficerRole.value = state.role;
      }
    }
    const sidebarRoleEl = document.querySelector(".sidebar-footer .officer-role");
    if (sidebarRoleEl) {
      const displayRole = (state.locked && state.role) ? state.role : (appSettings.officerRole || "Lead HSE Officer");
      sidebarRoleEl.textContent = (typeof currentLanguage !== "undefined" && currentLanguage === "ar" && UI_AR_STRINGS && UI_AR_STRINGS.roles && UI_AR_STRINGS.roles[displayRole]) || displayRole;
    }
  }

  function populateSettingsForm() {
    settingSiteId.value = appSettings.siteId;
    settingInspectorId.value = appSettings.inspectorId;
    settingAccessCode.value = demoModeOn ? appSettings.siteAccessCode : "";
    settingSiteName.value = appSettings.siteName;
    settingOfficerName.value = appSettings.officerName;
    settingOfficerRole.value = appSettings.officerRole;
    syncOfficerRoleControl();
    slaHighDaysInput.value = appSettings.slaHighDays;
    slaMediumDaysInput.value = appSettings.slaMediumDays;
    slaLowDaysInput.value = appSettings.slaLowDays;
  }

  function renderAccessStatus() {
    if (!accessStatusBadge) return;
    const perm = getPermissionState(isCloudAuthenticated(), accessGranted, demoModeOn);
    document.body.dataset.permission = perm.mode;
    accessStatusBadge.textContent = perm.label;
    accessStatusBadge.className = perm.mode === "editor"
      ? "access-status access-status--granted"
      : "access-status access-status--locked";
    if (accessUnlockBtn) {
      if (isCloudAuthenticated()) {
        accessUnlockBtn.style.display = "none";
      } else {
        accessUnlockBtn.textContent = accessGranted ? "Lock Access" : "Unlock with Access Code";
        accessUnlockBtn.style.display = "";
      }
    }
    syncOfficerRoleControl();
  }

  // Ask for the Site Supervisor Access Code before any modification is allowed.
  function requireAccess() {
    // Q1: Allow access if either cloud authenticated OR local access code granted
    if (isCloudAuthenticated()) return true;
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

  // AI Assist state for a hazard. Suggestions never count as closure:
  // anything short of HSE verification is framed as requiring HSE approval.
  function getAiAssistState(hazard) {
    const linked = correctiveActions.find((a) => a.hazardDescription === hazard.hazard);
    if (!linked) return { label: "Not started", cls: "ai-assist--none" };
    if (linked.status === "Verified Closed" && linked.verifiedByHse) {
      return { label: "Verified by HSE", cls: "ai-assist--verified" };
    }
    if (linked.status === "Awaiting HSE Review") {
      return { label: "Analysis ready \u00b7 HSE review required", cls: "ai-assist--review" };
    }
    return { label: "Corrective action recommended \u00b7 HSE approval required", cls: "ai-assist--action" };
  }

  function formatDetailDate(value, withTime) {
    if (!value) return "Not recorded";
    const d = new Date(value);
    if (isNaN(d.getTime())) return "Not recorded";
    return withTime
      ? d.toLocaleString([], { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
      : d.toLocaleDateString([], { day: "2-digit", month: "short", year: "numeric" });
  }

  // HAZARD_NOTE_HELPERS_START
  const HAZARD_NOTE_MAX = 280;
  const HAZARD_NOTE_LIMIT = 50;
  // Pure: returns {ok, reason, notes}. Never mutates the input list; notes do not change status or approval.
  function addHazardNoteToList(notes, text, author, at, id) {
    const list = Array.isArray(notes) ? notes : [];
    const clean = String(text || "").trim().slice(0, HAZARD_NOTE_MAX);
    if (!clean) return { ok: false, reason: "empty", notes: list };
    if (list.length >= HAZARD_NOTE_LIMIT) return { ok: false, reason: "limit", notes: list };
    return { ok: true, reason: null, notes: list.concat([{ id: id, text: clean, author: author || "HSE Officer", at: at }]) };
  }
  // HAZARD_NOTE_HELPERS_END

  // HAZARD_DRAFT_HELPERS_START
  const HAZARD_DRAFT_VERSION = 1;
  // Pure: builds the saved draft, or null when there is no description to keep.
  function buildHazardDraft(f, nowIso) {
    const description = String(f.description || "").trim().slice(0, 500);
    if (!description) return null;
    return {
      v: HAZARD_DRAFT_VERSION,
      savedAt: nowIso,
      description: description,
      location: String(f.location || "").trim().slice(0, 200),
      priority: typeof f.priority === "string" ? f.priority : "",
      aiResult: f.aiResult && typeof f.aiResult === "object" ? f.aiResult : null,
      aiMode: f.aiMode === "live" ? "live" : "fallback",
      approvalState: ["pending", "approved", "rejected"].indexOf(f.approvalState) >= 0 ? f.approvalState : "pending",
      approvedActionText: String(f.approvedActionText || ""),
      escalationAcknowledged: f.escalationAcknowledged === true,
      manualCategory: String(f.manualCategory || "").slice(0, 80),
      manualRole: String(f.manualRole || "").slice(0, 80),
      evidence: f.evidence && typeof f.evidence === "object" && typeof f.evidence.dataUrl === "string" ? f.evidence : null,
    };
  }
  // Pure: parses stored draft text; returns null for missing, corrupt or wrong-version data.
  function parseHazardDraft(raw) {
    if (!raw) return null;
    let d = null;
    try { d = JSON.parse(raw); } catch (e) { return null; }
    if (!d || typeof d !== "object" || d.v !== HAZARD_DRAFT_VERSION) return null;
    if (typeof d.description !== "string" || !d.description.trim()) return null;
    return d;
  }
  // Pure: true while an escalation/clarification prompt is still waiting for an HSE answer.
  function isHazardDraftEscalationOpen(draft) {
    if (!draft || !draft.aiResult || draft.escalationAcknowledged) return false;
    const r = draft.aiResult;
    const liveRule = draft.aiMode === "live" && (r.severity === "High" || r.severity === "Critical" || (typeof r.confidence === "number" && r.confidence < 75));
    return r.requiresEscalation === true || r.outOfScope === true || liveRule;
  }
  // HAZARD_DRAFT_HELPERS_END

  function openHazardDetail(hazardId) {
    const hazard = hazards.find((h) => h.id === hazardId);
    if (!hazard) return;
    const linked = correctiveActions.find((a) => a.hazardDescription === hazard.hazard) || null;
    const ai = getAiAssistState(hazard);
    const slaDays =
      hazard.priority === "Critical" || hazard.priority === "High"
        ? appSettings.slaHighDays
        : hazard.priority === "Medium"
          ? appSettings.slaMediumDays
          : appSettings.slaLowDays;
    const overdue = hazard.status === "Overdue" || (linked ? isActionOverdue(linked) : false);
    const verified = !!(linked && linked.status === "Verified Closed" && linked.verifiedByHse);
    const verificationText = verified
      ? "Verified by HSE"
      : linked
        ? "Not verified \u2014 HSE approval required"
        : "No corrective action raised yet";
    const lastUpdated = linked && linked.approvedAt ? linked.approvedAt : hazard.reportedAt || null;
    const overdueHtml = overdue
      ? '<span class="detail-flag detail-flag--overdue">Overdue</span>'
      : "No";
    const rows = [
      ["Reported", escapeHtml(formatDetailDate(hazard.reportedAt, false))],
      ["Due date", linked ? escapeHtml(formatDetailDate(linked.dueDate, false)) : "Not recorded \u2014 no corrective action yet"],
      ["Priority", escapeHtml(hazard.priority + " \u00b7 target response within " + slaDays + " day(s)")],
      ["Overdue", overdueHtml],
      ["Verification", escapeHtml(verificationText)],
      ["AI Assist", escapeHtml(ai.label)],
      ["Last updated", escapeHtml(formatDetailDate(lastUpdated, true))],
      ["Site location", escapeHtml(hazard.location || "Not recorded")],
      ["Assigned to", escapeHtml(hazard.assignedTo || "Not recorded")],
      ["Status", escapeHtml(hazard.status)],
    ];
    if (hazard.reviewTag) rows.push(["HSE review", escapeHtml(hazard.reviewTag)], ["AI skipped because", escapeHtml(hazard.aiSkippedReason || "AI not run")]);
    if (hazard.category) rows.push(["Category", escapeHtml(hazard.category)]);
    if (hazard.assignedRole) rows.push(["Assigned role", escapeHtml(hazard.assignedRole)]);
    document.getElementById("hazardDetailBody").innerHTML =
      '<h3 class="hazard-detail-hazard">' + escapeHtml(hazard.hazard) + "</h3>" +
      '<dl class="detail-list">' +
      rows.map((r) => '<div class="detail-row"><dt>' + r[0] + "</dt><dd>" + r[1] + "</dd></div>").join("") +
      "</dl>" +
      (hazard.evidence || hazard.evidencePath ? '<div id="hazardDetailEvidence" class="detail-evidence"></div>' : "") +
      '<div class="detail-notes"><h4>Review notes</h4>' +
      (Array.isArray(hazard.notes) && hazard.notes.length
        ? '<ul class="detail-note-list">' +
          hazard.notes.map((n) => '<li><span class="detail-note-meta">' + escapeHtml(n.author || "HSE Officer") + " \u00b7 " + escapeHtml(formatDetailDate(n.at, true)) + "</span><br />" + escapeHtml(n.text) + "</li>").join("") +
          "</ul>"
        : '<p class="ops-note">No review notes yet.</p>') +
      '<textarea class="js-note-input" maxlength="' + HAZARD_NOTE_MAX + '" rows="2" aria-label="Review or clarification note" placeholder="Add a short clarification (max ' + HAZARD_NOTE_MAX + ' characters)"></textarea>' +
      '<button type="button" class="btn-outline-subtle js-note-add" data-hazard-id="' + escapeHtml(hazard.id) + '">Add note</button>' +
      "</div>" +
      '<div class="detail-actions">' +
      '<button type="button" class="btn-outline-subtle js-detail-analyze" data-hazard-id="' + escapeHtml(hazard.id) + '">Analyze hazard</button>' +
      '<button type="button" class="btn-outline-subtle js-detail-actions">View corrective actions</button>' +
      "</div>" +
      '<p class="detail-note">AI Assist output is a suggestion only. Corrective actions require HSE approval and are not confirmed closed until an HSE officer verifies them.</p>';
    document.getElementById("hazardDetailPanel").classList.add("open");
    loadDetailEvidence(hazard);
    document.getElementById("hazardDetailOverlay").classList.remove("hidden");
  }

  function closeHazardDetail() {
    document.getElementById("hazardDetailPanel").classList.remove("open");
    document.getElementById("hazardDetailOverlay").classList.add("hidden");
  }

  function getHazardDueInfo(hazard) {
    const linked = correctiveActions.find((a) => a.hazardDescription === hazard.hazard);
    if (!linked || !linked.dueDate) return { text: "\u2014", overdue: false };
    return { text: formatDetailDate(linked.dueDate, false), overdue: isActionOverdue(linked) };
  }

  function renderOpsSummary() {
    const el = document.getElementById("hazardOpsSummary");
    if (!el) return;
    const c = summarizeRecordCounts(hazards, correctiveActions, demoModeOn, isActionOverdue);
    const tiles = [
      ["Overdue actions", c.overdue, "ops-tile--overdue"],
      ["Open hazards", c.open, ""],
      ["In progress", c.inProgress, ""],
      ["Awaiting HSE verification", c.awaiting, "ops-tile--review"],
    ];
    el.innerHTML =
      tiles
        .map((t) => '<div class="ops-tile ' + t[2] + '"><span class="ops-tile-value">' + t[1] +
          '</span><span class="ops-tile-label">' + t[0] + "</span></div>")
        .join("") +
      '<p class="ops-note">' + escapeHtml(summaryScopeText(c.demoRecords, demoModeOn)) + " AI suggestions require HSE approval and are not confirmed closure.</p>";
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
          <td colspan="7" class="empty-state-cell">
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
          const isOverdueHazard = item.status === "Overdue";
          const isHighPriorityHazard =
            (item.priority === "Critical" || item.priority === "High") && item.status !== "Verified Closed" && item.status !== "Resolved";
          const aiAssist = getAiAssistState(item);
          const dueInfo = getHazardDueInfo(item);
          const rowClass = [
            highlightFirstRow && index === 0 ? "row-new" : "",
            isOverdueHazard ? "row-overdue" : "",
            isHighPriorityHazard ? "row-high-priority" : "",
          ].filter(Boolean).join(" ");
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
              <td class="due-cell${dueInfo.overdue ? " due-cell--overdue" : ""}">${escapeHtml(dueInfo.text)}</td>
              <td class="ai-assist-cell">
                <span class="ai-assist-state ${aiAssist.cls}" title="AI suggestion only — requires HSE approval">${escapeHtml(aiAssist.label)}</span>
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

    renderOpsSummary();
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
    saveWorkspaceState();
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
                  <span class="action-meta-item">${escapeHtml(item.hazardDescription)}</span>
                  <span class="action-meta-item action-meta-loc">${escapeHtml(item.siteLocation)}</span>
                  ${item.contractor ? '<span class="action-meta-item">Contractor: ' + escapeHtml(item.contractor) + '</span>' : ''}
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

  // Decision-support cards: zone breakdown, repeat hazards, close time, 7/30-day trend. Same counts as the overview.
  function renderDecisionSupport() {
    const el = document.getElementById("analyticsDecisionSupport");
    if (!el) return;
    const s = buildAnalyticsSummary(hazards, correctiveActions, demoModeOn, isActionOverdue, Date.now());
    const delta = (cur, prev) => (cur === prev ? "no change" : cur > prev ? "up " + (cur - prev) : "down " + (prev - cur));
    const zoneHtml = s.zones.length
      ? s.zones.slice(0, 6).map((z) => '<li><span>' + escapeHtml(z.zone) + "</span><strong>" + z.count + "</strong></li>").join("")
      : '<li class="analytics-card-sub">No hazard reports in scope.</li>';
    const repeatHtml = s.repeatHazards.length
      ? s.repeatHazards.slice(0, 5).map((r) => '<li><span>' + escapeHtml(r.hazard) + "</span><strong>" + r.count + "×</strong></li>").join("")
      : '<li class="analytics-card-sub">No repeated hazards yet.</li>';
    const closeText = s.avgDaysToClose === null
      ? "No verified closures with timestamps yet."
      : "Average " + s.avgDaysToClose + " day(s) from creation to HSE verification (" + s.closedMeasured + " closed).";
    el.innerHTML =
      '<article class="analytics-card"><h2 class="analytics-card-title">Risk at a glance</h2>' +
      '<p class="analytics-card-sub">Critical + High hazards: <strong>' + s.highCriticalHazards + "</strong> · Open Critical/High actions: <strong>" + s.highCriticalOpenActions + "</strong> · Overdue open actions: <strong>" + s.overdueOpenActions + "</strong></p>" +
      '<p class="analytics-card-sub">' + escapeHtml(closeText) + "</p></article>" +
      '<article class="analytics-card"><h2 class="analytics-card-title">Trend (reports)</h2>' +
      '<p class="analytics-card-sub">Last 7 days: <strong>' + s.trend7.reports + "</strong> (" + delta(s.trend7.reports, s.trend7.priorReports) + " vs prior 7) · Critical/High: <strong>" + s.trend7.highCritical + "</strong></p>" +
      '<p class="analytics-card-sub">Last 30 days: <strong>' + s.trend30.reports + "</strong> (" + delta(s.trend30.reports, s.trend30.priorReports) + " vs prior 30) · Critical/High: <strong>" + s.trend30.highCritical + "</strong></p></article>" +
      '<article class="analytics-card"><h2 class="analytics-card-title">By construction zone</h2><ul class="analytics-mini-list">' + zoneHtml + "</ul></article>" +
      '<article class="analytics-card"><h2 class="analytics-card-title">Repeat hazards</h2><ul class="analytics-mini-list">' + repeatHtml + "</ul></article>";
  }

  function renderAnalytics() {
    const correctiveActionsInScope = correctiveActions.filter((a) => demoModeOn || !a.isDemo);
    const total = correctiveActionsInScope.length;
    const verifiedClosed = correctiveActionsInScope.filter(
      (a) => a.status === "Verified Closed" && a.verifiedByHse
    ).length;
    const overdue = correctiveActionsInScope.filter((a) => isActionOverdue(a)).length;
    const highOrCritical = correctiveActionsInScope.filter(
      (a) => a.priority === "High" || a.priority === "Critical"
    ).length;
    const closureRate = total > 0 ? Math.round((verifiedClosed / total) * 100) : 0;

    analyticsTotalActions.textContent = total;
    analyticsClosureRate.textContent = `${closureRate}%`;
    analyticsOverdueCount.textContent = overdue;
    analyticsHighPriorityCount.textContent = highOrCritical;

    // 1) Corrective Action Status Stacked Bar
    const statusConfig = [
      { label: "Open", color: "#d97706", marker: "●" },
      { label: "In Progress", color: "#087e8b", marker: "◐" },
      { label: "Awaiting HSE Review", color: "#0f1e36", marker: "⧗" },
      { label: "Verified Closed", color: "#15803d", marker: "✓" },
    ];

    analyticsStatusStackedBar.innerHTML = statusConfig
      .map((s) => {
        const count = correctiveActionsInScope.filter((a) => a.status === s.label).length;
        const pct = total > 0 ? (count / total) * 100 : 0;
        return `<div class="stacked-segment" role="img" aria-label="${escapeHtml(s.label)}: ${count} (${Math.round(pct)}%)" style="width:${pct}%; background-color:${s.color};" title="${escapeHtml(s.label)}: ${count}"></div>`;
      })
      .join("");

    analyticsStatusLegend.innerHTML = statusConfig
      .map((s) => {
        const count = correctiveActionsInScope.filter((a) => a.status === s.label).length;
        return `
          <span class="legend-item">
            <span class="legend-dot" style="background-color:${s.color};" aria-hidden="true"></span>
            <span aria-hidden="true">${s.marker}</span> ${escapeHtml(s.label)}: <strong>${count}</strong>
          </span>
        `;
      })
      .join("");

    // 2) Actions by Hazard Category
    const categoryCounts = {};
    correctiveActionsInScope.forEach((a) => {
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
      { label: "Critical", fillClass: "bar-fill--critical", marker: "▲" },
      { label: "High", fillClass: "bar-fill--red", marker: "◆" },
      { label: "Medium", fillClass: "bar-fill--amber", marker: "■" },
      { label: "Low", fillClass: "", marker: "●" },
    ];

    analyticsPriorityBars.innerHTML = priorities
      .map((p) => {
        const count = correctiveActionsInScope.filter((a) => a.priority === p.label).length;
        const pct = total > 0 ? Math.round((count / total) * 100) : 0;
        return `
          <div class="bar-item">
            <div class="bar-item-header">
              <span class="bar-item-label"><span aria-hidden="true">${p.marker}</span> ${p.label}</span>
              <span class="bar-item-value">${count} (${pct}%)</span>
            </div>
            <div class="bar-track" role="img" aria-label="${p.label} priority: ${count} actions (${pct}%)">
              <div class="bar-fill ${p.fillClass}" style="width:${pct}%;"></div>
            </div>
          </div>
        `;
      })
      .join("");
    const statusTb = document.getElementById("analyticsStatusTableBody");
    if (statusTb) {
      statusTb.innerHTML = statusConfig.map((s) => {
        const count = correctiveActionsInScope.filter((a) => a.status === s.label).length;
        const pct = total > 0 ? Math.round((count / total) * 100) : 0;
        return `<tr><td>${escapeHtml(s.label)}</td><td>${count}</td><td>${pct}%</td></tr>`;
      }).join("");
    }
    const catTb = document.getElementById("analyticsCategoryTableBody");
    if (catTb) {
      catTb.innerHTML = sortedCategories.length
        ? sortedCategories.map(([l, c]) => `<tr><td>${escapeHtml(l)}</td><td>${c}</td></tr>`).join("")
        : '<tr><td colspan="2">No corrective actions recorded yet.</td></tr>';
    }
    const priTb = document.getElementById("analyticsPriorityTableBody");
    if (priTb) {
      priTb.innerHTML = priorities.map((p) => {
        const count = correctiveActionsInScope.filter((a) => a.priority === p.label).length;
        const pct = total > 0 ? Math.round((count / total) * 100) : 0;
        return `<tr><td>${p.label}</td><td>${count}</td><td>${pct}%</td></tr>`;
      }).join("");
    }
  }

  /* --------------------------------------------------------------------------
     10. HSE APPROVAL GATE & REPORT HAZARD MODAL HANDLERS
     -------------------------------------------------------------------------- */
  function formatAiCardMeta(result, regionId) {
    const r = result || {};
    const conf = typeof r.confidence === "number" ? Math.round(r.confidence) : 85;
    const confidenceText = conf >= 75
      ? `${conf}% (≥ 75% auto-triage threshold)`
      : `${conf}% (< 75% — flagged for mandatory manual HSE review)`;
    const regRaw = r.regulationReference || r.regulation || "";
    const permitRaw = r.permitRequired ? ` · Permit: ${r.permitRequired}` : "";
    const defaultReg = regionId === "us-osha"
      ? "OSHA 29 CFR 1926 (Reference Only)"
      : regionId === "dubai-dm"
        ? "Dubai Municipality Decree 19/2025 & Res. 112/2026 (Reference Only)"
        : "ADOSH-SF Abu Dhabi CoP (Reference Only)";
    const regulationRef = regRaw ? `${regRaw}${permitRaw} (Reference Only)` : `${defaultReg}${permitRaw}`;
    const sev = String(r.severity || r.priority || "Medium");
    const riskText = r.risk || `${sev} priority — likelihood × impact requires HSE Officer verification on site.`;
    return { confidenceText, regulationRef, riskText };
  }

  function setHseApprovalState(state) {
    aiApprovalState = state;
    saveWorkspaceState();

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
      hseApprovalBadge.textContent = "Approved (HSE Review)";
      hseApprovalStatusMsg.classList.add("hse-approval-status-msg--approved");
      hseApprovalStatusMsg.textContent =
        "Approved in HSE review. Create and assign the corrective action below.";
      if (approveSuggestionBtn) approveSuggestionBtn.classList.add("hidden");
      createActionBtn.classList.remove("hidden");
      createActionBtn.disabled = false;
      createActionHint.textContent = "Approved — ready to create corrective action";
    } else if (state === "rejected") {
      hseApprovalBadge.classList.add("approval-pill--rejected");
      hseApprovalBadge.textContent = "Rejected — Not Created";
      hseApprovalStatusMsg.classList.add("hse-approval-status-msg--rejected");
      hseApprovalStatusMsg.textContent =
        "AI suggestion rejected (HSE Review). No corrective action was created. Revise and re-analyze, or close.";
      if (approveSuggestionBtn) approveSuggestionBtn.classList.remove("hidden");
      createActionBtn.classList.add("hidden");
      createActionBtn.disabled = true;
      createActionHint.textContent = "Rejected — corrective action cannot be created";
    } else {
      hseApprovalBadge.classList.add("approval-pill--pending");
      hseApprovalBadge.textContent = "Pending HSE Review";
      hseApprovalStatusMsg.textContent =
        "Needs human review — HSE Officer approval required before taking action.";
      if (approveSuggestionBtn) approveSuggestionBtn.classList.remove("hidden");
      createActionBtn.classList.add("hidden");
      createActionBtn.disabled = true;
      createActionHint.textContent = "Approve above to unlock Create Corrective Action";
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

  const HAZARD_DRAFT_LABEL = "hazard_draft";
  function saveHazardDraft() {
    try {
      const d = buildHazardDraft({
        description: descriptionInput.value,
        location: locationInput.value,
        priority: prioritySelect.value,
        aiResult: lastAiAnalysis,
        aiMode: aiMode,
        approvalState: aiApprovalState,
        approvedActionText: approvedActionText,
        escalationAcknowledged: escalationAcknowledged,
        manualCategory: manualCategoryEl ? manualCategoryEl.value : "",
        manualRole: manualRoleEl ? manualRoleEl.value : "",
        evidence: pendingEvidence,
      }, new Date().toISOString());
      if (!d) { localStorage.removeItem(dataStorageKey(HAZARD_DRAFT_LABEL)); return; }
      localStorage.setItem(dataStorageKey(HAZARD_DRAFT_LABEL), JSON.stringify(d));
    } catch (e) {}
  }

  function clearHazardDraft() {
    try { localStorage.removeItem(dataStorageKey(HAZARD_DRAFT_LABEL)); } catch (e) {}
  }

  // Reopens the Report New Hazard modal with the unanswered draft and AI result after F5 / restart.
  function restoreHazardDraftAfterRefresh() {
    const draft = parseHazardDraft(localStorage.getItem(dataStorageKey(HAZARD_DRAFT_LABEL)));
    if (!draft) return;
    openModal();
    descriptionInput.value = draft.description;
    locationInput.value = draft.location;
    if (draft.priority) prioritySelect.value = draft.priority;
    if (manualCategoryEl) manualCategoryEl.value = draft.manualCategory || "";
    if (manualRoleEl) manualRoleEl.value = draft.manualRole || "";
    if (draft.evidence && isSafeImageDataUrl(draft.evidence.dataUrl)) {
      pendingEvidence = draft.evidence;
      hazardEvidenceStatus.textContent = "Attached: " + pendingEvidence.name + " (restored after refresh)";
      hazardEvidencePreview.src = pendingEvidence.dataUrl;
      hazardEvidencePreview.classList.remove("hidden");
    }
    escalationAcknowledged = draft.escalationAcknowledged;
    aiMode = draft.aiMode;
    if (draft.aiResult) {
      const r = draft.aiResult;
      const live = draft.aiMode === "live";
      lastAiAnalysis = r;
      aiResult = r;
      const severity = live ? r.severity : (r.priority || "High");
      const actions = [].concat(live ? (r.recommendedActions || r.action || []) : (r.action || [])).join(" ");
      aiCategory.textContent = (live ? r.hazardCategory : (r.category || "Uncategorised")) || "Uncategorised";
      aiPriority.innerHTML = '<span class="badge ' + getPriorityBadgeClass(severity) + '"><span class="badge-dot"></span>' + escapeHtml(severity) + "</span>";
      const meta = formatAiCardMeta(r, (appSettings && appSettings.region) || "uae-adosh");
      const aiConfEl = document.getElementById("aiConfidence");
      const aiRegEl = document.getElementById("aiRegRef");
      if (aiConfEl) aiConfEl.textContent = meta.confidenceText;
      if (aiRegEl) aiRegEl.textContent = meta.regulationRef;
      aiRisk.textContent = meta.riskText;
      aiAction.textContent = actions;
      aiRole.textContent = r.role || "HSE Officer";
      hseEditTextarea.value = actions;
      prioritySelect.value = severity;
      aiResultCard.classList.remove("hidden");
      analyzeHazardBtn.classList.remove("hidden");
      analyzeBtnLabel.textContent = "Re-analyze Hazard";
    }
    approvedActionText = draft.approvedActionText;
    setHseApprovalState(draft.approvalState);
    renderAiModeBadge();
    renderEscalationWarning();
    renderFallbackNotice();
    const open = isHazardDraftEscalationOpen(draft);
    aiBarHint.innerHTML = "<strong>Draft restored after refresh.</strong> " +
      (open ? "An HSE clarification is still open — acknowledge it, then approve or reject." : "Continue with HSE approval, then create the corrective action.");
    showToast("Draft restored after refresh.", "info");
  }

  function openModal() {
    isDemoScenarioActive = false;
    modal.classList.add("open");
    if (locationInput && !locationInput.value.trim() && appSettings && appSettings.siteName) {
      locationInput.value = appSettings.siteName;
    }
    if (manualRoleEl && !manualRoleEl.value.trim() && appSettings) {
      manualRoleEl.value = appSettings.officerRole || "Site Supervisor";
    }
    if (rejectSuggestionBtn) {
      rejectSuggestionBtn.removeAttribute("data-confirm-reject");
      rejectSuggestionBtn.textContent = "Reject";
    }
    updateWorkflowGuidance("report");
    renderFallbackNotice();
    descriptionInput.focus();
  }

  function clearPendingEvidence() {
    pendingEvidence = null;
    if (hazardEvidenceInput) hazardEvidenceInput.value = "";
    if (hazardEvidenceStatus) hazardEvidenceStatus.textContent = "No photo attached. Images only, max 250 KB.";
    if (hazardEvidencePreview) {
      hazardEvidencePreview.removeAttribute("src");
      hazardEvidencePreview.classList.add("hidden");
    }
  }

  function closeModal() {
    modal.classList.remove("open");
    hazardForm.reset();
    clearPendingEvidence();
    isDemoScenarioActive = false;
    resetAiAssistant();
  }

  function loadDemoScenario() {
    const demoGate = canUseDemoSandboxControls({
      demoMode: !!demoModeOn,
      cloudAuthenticated: isCloudAuthenticated(),
      role: (appSettings && appSettings.officerRole) || "",
    });
    if (!demoGate.allowed) {
      showToast(demoGate.reason, "warning");
      return;
    }
    if (activeSection === "Safety Analytics" || activeSection === "Settings") {
      switchSection("Overview");
    }
    openModal();
    isDemoScenarioActive = true;
    descriptionInput.value =
      "Exposed 415V electrical cable near main diesel generator at Tower B.";
    locationInput.value = "Tower B — Level 4 Generator Compound";
    descriptionInput.dispatchEvent(new Event("input", { bubbles: true }));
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

  descriptionInput.addEventListener("input", saveHazardDraft);
  if (manualCategoryEl) manualCategoryEl.addEventListener("change", saveHazardDraft);
  if (manualRoleEl) manualRoleEl.addEventListener("input", saveHazardDraft);
  locationInput.addEventListener("input", saveHazardDraft);
  prioritySelect.addEventListener("change", saveHazardDraft);

  analyzeHazardBtn.addEventListener("click", async () => {
      escalationAcknowledged = false;
      const description = descriptionInput.value.trim();

      // Prompt-injection / exfiltration guard: refuse before anything is sent to the AI
      const guard = screenHazardInput(description + " " + locationInput.value);
      const piNotice = document.getElementById("promptInjectionNotice");
      if (guard.blocked) {
        if (piNotice) {
          piNotice.classList.remove("hidden");
          const box = piNotice.querySelector("div");
          if (box) box.innerHTML = "<strong>Request refused.</strong> " + escapeHtml(guard.message) + " Nothing was sent to the AI and nothing was saved. Describe the hazard plainly (what happened, where, and on what material).";
        }
        showToast("Request refused by safety guard — nothing sent to AI.", "error");
        return;
      }
      if (piNotice) piNotice.classList.add("hidden");

      if (isVagueHazardInput(description)) {
        showToast("Tip: say what happened, where, and which equipment or material is involved. HSE will clarify before any action is created.", "info");
      }

      if (!description) {
        descriptionInput.focus();
        showToast("Please enter a hazard description before analyzing.", "error");
      return;
    }

    clearTimeout(analyzeTimer);
    analyzeHazardBtn.disabled = true;
    analyzeBtnLabel.textContent = "Analyzing...";
    const checkingBadge = document.getElementById("aiModeBadge");
    if (checkingBadge) {
      checkingBadge.textContent = "AI status: checking live endpoint…";
      checkingBadge.className = "ai-mode-badge";
    }

    try {
      const apiData = await callAiAnalyze(description, locationInput.value, appSettings.officerName);

      if (apiData && apiData.ok) {
        aiMode = "live";
        aiResult = apiData.analysis;
        const isHighSev = aiResult && (aiResult.severity === "High" || aiResult.severity === "Critical");
        const isLowConf = aiResult && typeof aiResult.confidence === "number" && aiResult.confidence < 75;
        const isHazmat = /\b(spill\w*|leak\w*|diesel|fuel|chemical\w*|hazmat|solvent\w*|electric\w*|cable\w*|wir(e|ing)|shock|voltage|scaffold\w*|ladder\w*|fall\w*|height\w*|roof\w*|unprotected\s+edge|harness\w*|fire\w*|flame\w*|smoke|flammable|explosion|blocked\s+(exit|corridor|access|route|emergency)|emergency\s+(exit|access|route)|exits?|evacuat\w*|extinguisher\w*|confined\s+space\w*|manhole\w*|silo\w*|sewer\w*)\b/i.test(description);
        if (aiResult && (isHighSev || isLowConf || isHazmat || aiResult.outOfScope)) {
          aiResult.requiresEscalation = true;
          if (!aiResult.escalationReason) {
            aiResult.escalationReason = isHighSev
              ? "High/Critical severity hazard requires mandatory HSE escalation."
              : isLowConf
                ? "Confidence below 75% threshold."
                : isHazmat
                  ? "Safety-critical scenario (spill, fuel, chemical, electrical, height, fire, emergency access or confined space) requires manual HSE escalation."
                  : "Out-of-scope input routed for manual review.";
          }
        }
        aiLatencyMs = apiData.latency_ms;
        autoAiRetryCount = 0;
        lastAiAnalysis = aiResult;
        analyzeModeForRecord = "live";
        recordAuditEvent("analyze");
        showToast("Live AI analysis ready. HSE review required before creating action.", "success");
      } else {
        // AI request failed (HTTP error, timeout, or network error) → fall back with explicit message
        aiMode = "fallback";
        const ruleGuess = analyzeHazardDescription(description);
        aiResult = buildManualAnalysis({
          category: (manualCategoryEl && manualCategoryEl.value) || ruleGuess.category,
          severity: (prioritySelect && prioritySelect.value) || ruleGuess.priority,
          role: (manualRoleEl && manualRoleEl.value.trim()) || ruleGuess.role,
          actionText: Array.isArray(ruleGuess.action) ? ruleGuess.action.join(" ") : ruleGuess.action,
        });
        lastAiAnalysis = aiResult;
        analyzeModeForRecord = "fallback";
        recordAuditEvent("analyze");
        // Show clear fallback message with manual HSE escalation instruction
        aiMode = "fallback";
        renderAiModeBadge();
        const reasonEl = document.getElementById("fallbackReason");
        if (reasonEl) reasonEl.textContent = "Reason: " + (aiFailReason || "AI endpoint did not respond") + ". Escalate to the site HSE officer manually.";
        showToast(
          "AI Unavailable — Manual Safety Mode Active. " +
          "The AI assistant is temporarily busy or at capacity right now. Your hazard report has been saved locally on this device so no work is lost — you can continue reviewing or submit it safely.",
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
        confidence: isLive ? aiResult.confidence : (typeof aiResult.confidence === "number" ? aiResult.confidence : 100),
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
      const meta = formatAiCardMeta(normalized, (appSettings && appSettings.region) || "uae-adosh");
      const aiConfEl = document.getElementById("aiConfidence");
      const aiRegEl = document.getElementById("aiRegRef");
      if (aiConfEl) aiConfEl.textContent = meta.confidenceText;
      if (aiRegEl) aiRegEl.textContent = meta.regulationRef;
      aiRisk.textContent = meta.riskText;
      aiAction.textContent = normalized.actions.join(" ");
      aiRole.textContent = normalized.role;

      hseEditTextarea.value = normalized.actions.join(" ");
      hseEditBox.classList.add("hidden");
      setHseApprovalState("pending");

      prioritySelect.value = normalized.severity;

            aiResultCard.classList.remove("hidden");
            if (typeof aiResultCard.focus === "function") aiResultCard.focus();
        saveHazardDraft();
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
    if (!canApproveHseActions(isCloudAuthenticated(), currentCompanyRole, currentSiteRole, appSettings.officerRole)) {
      showToast("HSE Officer or Lead HSE Officer role required to approve hazards.", "error");
      return;
    }

    const activeDesc = descriptionInput ? descriptionInput.value.trim() : "";
    const matchingHazard = activeDesc ? hazards.find((h) => h.hazard === activeDesc && h.reportedBy) : null;
    const approverIdentity = (typeof currentUser !== "undefined" && currentUser && currentUser.email) || appSettings.officerName || "";
    const sod = checkSeparationOfDuties({
      reporter: matchingHazard ? matchingHazard.reportedBy : "",
      approver: approverIdentity,
      overrideEnabled: Boolean(window.__SITEREADY_ALLOW_SELF_APPROVAL_OVERRIDE),
    });
    if (!sod.allowed) {
      recordAuditEvent("hse_self_approval_blocked", { reporter: matchingHazard.reportedBy, approver: approverIdentity });
      showToast(sod.reason, "error");
      return;
    }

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
    approvalRecordedAt = new Date().toISOString();
    setHseApprovalState("approved");
    saveHazardDraft();
    hseApprovalStatusMsg.textContent =
      "Approved by " + (appSettings.officerName || "HSE Officer") + " at " + new Date(approvalRecordedAt).toLocaleString() + ". Audit record written. You can now create the corrective action below.";
    recordAuditEvent("hse_approve");
    if (isCloudAuthenticated()) {
      syncActionsToCloud(correctiveActions, appSettings.siteId, appSettings.inspectorId);
      syncAuditEventsToCloud(auditEvents, appSettings.siteId, appSettings.inspectorId);
    }
    updateWorkflowGuidance("create");
    showToast("AI suggestion approved (HSE Review). Ready to create action.", "success");
  });

  rejectSuggestionBtn.addEventListener("click", () => {
    if (!lastAiAnalysis) return;
    if (!requireAccess()) return;
    if (rejectSuggestionBtn.getAttribute("data-confirm-reject") !== "armed") {
      rejectSuggestionBtn.setAttribute("data-confirm-reject", "armed");
      rejectSuggestionBtn.textContent = "Confirm Reject";
      showToast("Click 'Confirm Reject' again to permanently reject this AI draft.", "warning");
      return;
    }
    rejectSuggestionBtn.removeAttribute("data-confirm-reject");
    rejectSuggestionBtn.textContent = "Reject";
    hseEditBox.classList.add("hidden");
    setHseApprovalState("rejected");
    clearHazardDraft();
    recordAuditEvent("hse_reject");
    if (isCloudAuthenticated()) {
      syncActionsToCloud(correctiveActions, appSettings.siteId, appSettings.inspectorId);
      syncAuditEventsToCloud(auditEvents, appSettings.siteId, appSettings.inspectorId);
    }
    updateWorkflowGuidance("rejected");
    showToast("AI suggestion rejected. No corrective action was created.", "error");
  });

  const mobileReportFabBtn = document.getElementById("mobileReportFabBtn");
  if (mobileReportFabBtn) mobileReportFabBtn.addEventListener("click", openModal);

  const catChipGroup = document.getElementById("categoryChipGroup");
  if (catChipGroup) {
    catChipGroup.addEventListener("click", (ev) => {
      const btn = ev.target.closest("button");
      if (!btn) return;
      if (btn.id === "moreCategoriesChipBtn") {
        if (manualCategoryEl) manualCategoryEl.classList.toggle("hidden");
        return;
      }
      const val = btn.getAttribute("data-category-chip");
      if (val && manualCategoryEl) {
        manualCategoryEl.value = val;
        catChipGroup.querySelectorAll("[data-category-chip]").forEach((c) => c.setAttribute("aria-pressed", String(c === btn)));
      }
    });
  }

  createActionBtn.addEventListener("click", () => {
    if (!lastAiAnalysis || aiApprovalState !== "approved") {
      showToast("HSE approval is required before creating a corrective action.", "error");
      return;
    }
    if (!requireAccess()) return;
    if (!canApproveHseActions(isCloudAuthenticated(), currentCompanyRole, currentSiteRole, appSettings.officerRole)) {
      showToast("HSE Officer or Lead HSE Officer role required to create corrective actions.", "error");
      return;
    }
    if (!escalationAcknowledged && (aiResult && ((aiMode === "live" && (aiResult.requiresEscalation || aiResult.severity === "High" || aiResult.severity === "Critical" || aiResult.confidence < 75 || aiResult.outOfScope)) || aiResult.outOfScope === true || aiResult.requiresEscalation === true))) {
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
      approvedBy: appSettings.officerName || "HSE Officer",
      approvedAt: approvalRecordedAt,
      createdAt: new Date().toISOString(),
      contractor: (contractorInput && contractorInput.value.trim().slice(0, 120)) || "",
      statusHistory: [buildStatusHistoryEntry("Open", appSettings.officerName, appSettings.officerRole, new Date().toISOString(), "Created after HSE approval")],
    };

    recordAuditEvent("create", {
      actionId: newAction.id,
      hazardDescription: description,
      priority: selectedPriority,
      approvedBy: newAction.approvedBy,
      approvedAt: newAction.approvedAt,
      approvedActionText: finalActionText,
    });
    correctiveActions.unshift(newAction);
    clearHazardDraft();
    saveCorrectiveActions();

    // Q2 & Q3: Sync to cloud if signed in
    if (isCloudAuthenticated()) {
      syncActionsToCloud(correctiveActions, appSettings.siteId, appSettings.inspectorId);
      syncAuditEventsToCloud(auditEvents, appSettings.siteId, appSettings.inspectorId);
    }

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

  if (hazardEvidenceInput) {
    hazardEvidenceInput.addEventListener("change", () => {
      const file = hazardEvidenceInput.files && hazardEvidenceInput.files[0];
      const check = validateRawPhoto(file);
      if (!check.ok) {
        clearPendingEvidence();
        if (hazardEvidenceStatus) hazardEvidenceStatus.textContent = check.reason;
        showToast(check.reason, "error");
        return;
      }
      // v10: compress first (1200px, JPEG 0.75, EXIF stripped), then store only the compressed copy.
      if (hazardEvidenceStatus) hazardEvidenceStatus.textContent = "Compressing photo...";
      compressPhotoFile(file)
        .then((c) => readFileAsDataUrl(c.file).then((dataUrl) => ({ c: c, dataUrl: dataUrl })))
        .then(({ c, dataUrl }) => {
          if (!isSafeImageDataUrl(dataUrl)) {
            clearPendingEvidence();
            showToast("Photo could not be read safely. Nothing was attached.", "error");
            return;
          }
          pendingEvidence = buildEvidenceRecord(c.file, dataUrl, appSettings.officerName, new Date().toISOString());
          pendingEvidence.name = String(file.name || "evidence").replace(/\.[A-Za-z0-9]+$/, "").slice(0, 110) + ".jpg";
          hazardEvidenceStatus.textContent = "Attached: " + pendingEvidence.name + " (" + c.message.replace("Photo compressed: ", "") + ")";
          showToast(c.message, "success");
          hazardEvidencePreview.src = dataUrl;
          hazardEvidencePreview.classList.remove("hidden");
          saveHazardDraft();
        })
        .catch(() => {
          clearPendingEvidence();
          showToast("Photo could not be read. Nothing was attached.", "error");
        });
    });
  }

  hazardForm.addEventListener("submit", (event) => {
    event.preventDefault();

    const description = descriptionInput.value.trim();
    const location = locationInput.value.trim();
    const priority = prioritySelect.value;

    if (!description || !location) {
      showToast("Please enter both a hazard description and site location.", "error");
      return;
    }

    const reportGuard = screenHazardInput(description + " " + location);
    if (reportGuard.blocked) {
      showToast("Request refused by safety guard — nothing was saved. " + reportGuard.message, "error");
      return;
    }

    const withoutAi = aiMode !== "live" || !lastAiAnalysis;
    const reviewTag = manualEntryTag(withoutAi);
    const aiSkippedReason = withoutAi ? (aiFailReason || "AI not run for this report") : "";
    const manualCategory = (manualCategoryEl && manualCategoryEl.value) || "";
    const manualRole = (manualRoleEl && manualRoleEl.value.trim()) || "";
    const newHazardId = "hz-" + Date.now();
    const isHseUnlocked = isCloudAuthenticated() || accessGranted;
    const reporterIdentity = (typeof currentUser !== "undefined" && currentUser && currentUser.email)
      || (isHseUnlocked ? (appSettings.officerName || "HSE Officer") : "Field Reporter");
    const reporterRole = isCloudAuthenticated()
      ? (getRoleControlState(true, currentCompanyRole, currentSiteRole).role || "Worker")
      : (accessGranted ? (appSettings.officerRole || "Site Supervisor") : "Field Worker");
    hazards.unshift({
          id: newHazardId,
          reportedAt: new Date().toISOString(),
          reportedBy: reporterIdentity,
          reporterRole: reporterRole,
          hazard: description,
          location: location,
          priority: priority,
          assignedTo: appSettings.officerName,
          status: "Awaiting HSE Review",
          isDemo: isDemoScenarioActive,
          evidence: pendingEvidence || null,
          reviewTag: reviewTag,
          aiSkippedReason: aiSkippedReason,
          category: manualCategory,
          assignedRole: manualRole,
        });

        // Persist submitted hazard record with AI analysis + approval state
        const logEntry = {
          id: "log-" + Date.now(),
          hazardId: newHazardId,
          description,
          location,
          priority,
          submittedAt: new Date().toISOString(),
          analysis: lastAiAnalysis,
          approvalState: aiApprovalState,
          approvedActionText,
          reviewTag: reviewTag,
          aiSkippedReason: aiSkippedReason,
        };
        hazardLogs.unshift(logEntry);
        saveHazardLogs();

        recordAuditEvent("report", null, hazards[0] && hazards[0].id);
        saveHazards();
        
        // Q2 & Q3: Sync to cloud if signed in
        if (isCloudAuthenticated()) {
          syncHazardsToCloud(hazards, appSettings.siteId, appSettings.inspectorId);
          if (hazards[0] && hazards[0].evidence) attachCloudEvidence(hazards[0]);
          syncAuditEventsToCloud(auditEvents, appSettings.siteId, appSettings.inspectorId);
        }
        
        renderHazardsTable(true);
        closeModal();
        clearHazardDraft();
        showToast("New hazard report added.", "success");
      });

  /* --------------------------------------------------------------------------
     11. HAZARD REPORTS INTERACTIONS (FILTERS & ANALYZE FROM ROW)
     -------------------------------------------------------------------------- */
  hazardSearchInput.addEventListener("input", () => {
    hazardSearchQuery = hazardSearchInput.value;
    saveWorkspaceState();
    renderHazardsTable();
  });

  hazardPriorityFilter.addEventListener("change", () => {
    hazardPriorityFilterVal = hazardPriorityFilter.value;
    saveWorkspaceState();
    renderHazardsTable();
  });

  hazardStatusFilter.addEventListener("change", () => {
      hazardStatusFilterVal = hazardStatusFilter.value;
    saveWorkspaceState();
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
        descriptionInput.dispatchEvent(new Event("input", { bubbles: true }));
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

    const hazardRow = event.target.closest("tr[data-hazard-id]");
    if (hazardRow) openHazardDetail(hazardRow.getAttribute("data-hazard-id"));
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
      if (!requireAccess()) { target.value = action.responsibleRole; return; }
      const updatedRole = target.value.trim() || "HSE Officer";
      action.responsibleRole = updatedRole;
      target.value = updatedRole;
      saveCorrectiveActions();
      
      // Q2 & Q3: Sync to cloud if signed in
      if (isCloudAuthenticated()) {
        syncActionsToCloud(correctiveActions, appSettings.siteId, appSettings.inspectorId);
      }
      
      showToast(`Responsible role updated to "${updatedRole}".`, "success");
      return;
    }

    if (target.classList.contains("js-due-date-input")) {
      if (!requireAccess()) { target.value = action.dueDate || ""; return; }
      action.dueDate = target.value;
      saveCorrectiveActions();
      
      // Q2 & Q3: Sync to cloud if signed in
      if (isCloudAuthenticated()) {
        syncActionsToCloud(correctiveActions, appSettings.siteId, appSettings.inspectorId);
      }
      
      renderCorrectiveActions();
      const overdueNote = isActionOverdue(action)
        ? "Due date updated (flagged as Overdue)."
        : "Corrective action due date updated.";
      showToast(overdueNote, isActionOverdue(action) ? "info" : "success");
      return;
    }

    if (target.classList.contains("js-status-select")) {
      const nextStatus = target.value;
      if (!requireAccess()) { target.value = action.status; return; }
      if (nextStatus === "Verified Closed") {
        target.value = action.status;
        openHseVerifyModal(action);
        return;
      }

      action.status = nextStatus;
      recordAuditEvent("track");
      action.verifiedByHse = false;
      action.statusHistory = appendStatusHistory(action.statusHistory, buildStatusHistoryEntry(nextStatus, appSettings.officerName, appSettings.officerRole, new Date().toISOString(), ""));
      saveCorrectiveActions();
      
      // Q2 & Q3: Sync to cloud if signed in
      if (isCloudAuthenticated()) {
        syncActionsToCloud(correctiveActions, appSettings.siteId, appSettings.inspectorId);
        syncAuditEventsToCloud(auditEvents, appSettings.siteId, appSettings.inspectorId);
      }
      
      renderCorrectiveActions();
      updateWorkflowGuidance("verify");
      showToast(`Action status updated to "${nextStatus}".`, "success");
    }
  });

  function formatUaeGstTimestamp(dateObj) {
    const d = dateObj instanceof Date ? dateObj : new Date();
    const utcIso = d.toISOString();
    const gstMs = d.getTime() + 4 * 60 * 60 * 1000;
    const gst = new Date(gstMs);
    const pad = (n) => String(n).padStart(2, "0");
    const gstLabel = `${gst.getUTCFullYear()}-${pad(gst.getUTCMonth() + 1)}-${pad(gst.getUTCDate())} ${pad(gst.getUTCHours())}:${pad(gst.getUTCMinutes())}:${pad(gst.getUTCSeconds())} GST (UTC+4)`;
    return { utcIso, gstLabel };
  }

  function validateClosureProofGate(input) {
    const missing = [];
    const ev = validateClosureEvidence(input && input.evidenceText);
    if (!ev.ok) missing.push("closure notes (min 10 chars)");
    if (!input || !input.afterPhotoDataUrl) missing.push("After Fix proof photo");
    if (!input || !input.timestampIso) missing.push("timestamp");
    if (!input || !input.locationLabel) missing.push("GPS or site location");
    if (missing.length > 0) {
      return { ok: false, missing, reason: "Closure blocked — missing: " + missing.join(", ") + "." };
    }
    return { ok: true, missing: [], reason: "" };
  }

  let pendingAfterPhotoDataUrl = "";
  let pendingProofTimestamp = null;
  let pendingProofLocation = "";

  function renderVerifyProofMeta() {
    const metaEl = document.getElementById("verifyProofMeta");
    if (!metaEl) return;
    const ts = pendingProofTimestamp ? `${pendingProofTimestamp.gstLabel} · UTC: ${pendingProofTimestamp.utcIso}` : "Timestamp pending";
    const loc = pendingProofLocation || "GPS unavailable — manual site location logged";
    metaEl.textContent = `Stamp: ${ts} | Location: ${loc}`;
  }

  function updateVerifyGateUi() {
    const gateEl = document.getElementById("verifyProofGateMsg");
    const check = validateClosureProofGate({
      evidenceText: verifyEvidenceText ? verifyEvidenceText.value : "",
      afterPhotoDataUrl: pendingAfterPhotoDataUrl,
      timestampIso: pendingProofTimestamp ? pendingProofTimestamp.utcIso : "",
      locationLabel: pendingProofLocation,
    });
    if (gateEl) {
      if (!check.ok && verifyConfirmCheckbox && verifyConfirmCheckbox.checked) {
        gateEl.textContent = check.reason;
        gateEl.classList.remove("hidden");
      } else {
        gateEl.textContent = "";
        gateEl.classList.add("hidden");
      }
    }
    if (confirmVerifyBtn) {
      confirmVerifyBtn.disabled = !(verifyConfirmCheckbox && verifyConfirmCheckbox.checked && check.ok);
    }
    return check;
  }

  function captureVerifyGps(fallbackSiteLocation) {
    const fallbackLabel = fallbackSiteLocation
      ? `GPS unavailable — manual site location logged (${fallbackSiteLocation})`
      : "GPS unavailable — manual site location logged";
    pendingProofLocation = fallbackLabel;
    renderVerifyProofMeta();
    if (typeof navigator !== "undefined" && navigator.geolocation && typeof navigator.geolocation.getCurrentPosition === "function") {
      try {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            if (pos && pos.coords) {
              pendingProofLocation = `GPS ${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)} (±${Math.round(pos.coords.accuracy || 0)}m)`;
              renderVerifyProofMeta();
              updateVerifyGateUi();
            }
          },
          () => {
            pendingProofLocation = fallbackLabel;
            renderVerifyProofMeta();
            updateVerifyGateUi();
          },
          { enableHighAccuracy: false, timeout: 4000, maximumAge: 60000 }
        );
      } catch (_e) {
        pendingProofLocation = fallbackLabel;
        renderVerifyProofMeta();
      }
    }
  }

  function validateUploadedAttachment(file, allowPdf = false) {
    if (!file) return { ok: false, message: "No file selected." };
    const allowedTypes = allowPdf
      ? ["image/jpeg", "image/png", "image/webp", "application/pdf"]
      : ["image/jpeg", "image/png", "image/webp"];
    const mime = String(file.type || "").toLowerCase();
    if (!allowedTypes.includes(mime)) {
      return {
        ok: false,
        message: allowPdf
          ? "Unsupported file type. Please upload a JPEG, PNG, WebP image, or PDF document."
          : "Unsupported file type. Please upload a JPEG, PNG, or WebP photo (SVG and executables are blocked).",
      };
    }
    const maxBytes = 5 * 1024 * 1024;
    if (Number(file.size) > maxBytes) {
      return {
        ok: false,
        message: "File exceeds the 5 MB size limit. Please compress or choose a smaller file.",
      };
    }
    return { ok: true };
  }

  const verifyAfterPhotoInput = document.getElementById("verifyAfterPhoto");
  if (verifyAfterPhotoInput) {
    verifyAfterPhotoInput.addEventListener("change", () => {
      const file = verifyAfterPhotoInput.files && verifyAfterPhotoInput.files[0];
      const previewEl = document.getElementById("verifyAfterPhotoPreview");
      if (!file) {
        pendingAfterPhotoDataUrl = "";
        if (previewEl) { previewEl.textContent = ""; previewEl.classList.add("hidden"); }
        updateVerifyGateUi();
        return;
      }
      const uploadCheck = validateUploadedAttachment(file, false);
      if (!uploadCheck.ok) {
        verifyAfterPhotoInput.value = "";
        pendingAfterPhotoDataUrl = "";
        if (previewEl) { previewEl.textContent = ""; previewEl.classList.add("hidden"); }
        showToast(uploadCheck.message, "error");
        updateVerifyGateUi();
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const rawUrl = typeof reader.result === "string" ? reader.result : "";
        const isSafeImg = /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(rawUrl);
        if (!isSafeImg) {
          pendingAfterPhotoDataUrl = "";
          if (previewEl) { previewEl.textContent = ""; previewEl.classList.add("hidden"); }
          showToast("Only PNG, JPEG, WebP, or GIF proof photos are allowed (SVG blocked).", "error");
          updateVerifyGateUi();
          return;
        }
        pendingAfterPhotoDataUrl = rawUrl;
        pendingProofTimestamp = formatUaeGstTimestamp(new Date());
        if (previewEl) {
          previewEl.textContent = "";
          const img = document.createElement("img");
          img.src = pendingAfterPhotoDataUrl;
          img.alt = "After Fix proof thumbnail";
          img.className = "verify-photo-thumb";
          const lbl = document.createElement("span");
          lbl.textContent = "After Fix proof attached";
          previewEl.appendChild(img);
          previewEl.appendChild(lbl);
          previewEl.classList.remove("hidden");
        }
        renderVerifyProofMeta();
        updateVerifyGateUi();
      };
      reader.readAsDataURL(file);
    });
  }

  if (verifyEvidenceText) {
    verifyEvidenceText.addEventListener("input", updateVerifyGateUi);
  }

  function openHseVerifyModal(action) {
    pendingVerifyActionId = action.id;
    pendingAfterPhotoDataUrl = "";
    pendingProofTimestamp = formatUaeGstTimestamp(new Date());
    verifyActionText.textContent = action.suggestedAction;
    verifyActionMeta.textContent = `${action.hazardDescription} — ${action.siteLocation}`;
    verifyConfirmCheckbox.checked = false;
    if (verifyAfterPhotoInput) verifyAfterPhotoInput.value = "";
    const previewEl = document.getElementById("verifyAfterPhotoPreview");
    if (previewEl) { previewEl.innerHTML = ""; previewEl.classList.add("hidden"); }
    captureVerifyGps(action.siteLocation);
    updateVerifyGateUi();
    hseVerifyModal.classList.add("open");
  }

  function closeHseVerifyModal() {
    pendingVerifyActionId = null;
    pendingAfterPhotoDataUrl = "";
    pendingProofTimestamp = null;
    pendingProofLocation = "";
    verifyConfirmCheckbox.checked = false;
    verifyEvidenceText.value = "";
    if (verifyAfterPhotoInput) verifyAfterPhotoInput.value = "";
    const previewEl = document.getElementById("verifyAfterPhotoPreview");
    if (previewEl) { previewEl.innerHTML = ""; previewEl.classList.add("hidden"); }
    const gateEl = document.getElementById("verifyProofGateMsg");
    if (gateEl) { gateEl.textContent = ""; gateEl.classList.add("hidden"); }
    confirmVerifyBtn.disabled = true;
    hseVerifyModal.classList.remove("open");
  }

  verifyConfirmCheckbox.addEventListener("change", () => {
    updateVerifyGateUi();
  });

  confirmVerifyBtn.addEventListener("click", () => {
    if (!pendingVerifyActionId || !verifyConfirmCheckbox.checked) return;
    if (!requireAccess()) return;
    if (!canVerifyClosure(appSettings.officerRole)) {
      showToast("Only a Lead HSE Officer or HSE Inspector can verify closure.", "error");
      return;
    }
    const proofCheck = updateVerifyGateUi();
    if (!proofCheck.ok) {
      showToast(proofCheck.reason, "error");
      return;
    }

    const action = correctiveActions.find((item) => item.id === pendingVerifyActionId);
    if (action) {
      const stamp = pendingProofTimestamp || formatUaeGstTimestamp(new Date());
      const nowIso = stamp.utcIso;
      recordAuditEvent("verify", null, action.id);
      action.status = "Verified Closed";
      action.verifiedByHse = true;
      action.verification = buildVerificationRecord(appSettings.officerName, nowIso);
      action.verification.role = appSettings.officerRole;
      action.verification.evidence = verifyEvidenceText.value.trim();
      action.verification.afterPhotoDataUrl = pendingAfterPhotoDataUrl;
      action.verification.gstTimestamp = stamp.gstLabel;
      action.verification.gpsLocation = pendingProofLocation;
      action.statusHistory = appendStatusHistory(action.statusHistory, buildStatusHistoryEntry("Verified Closed", appSettings.officerName, appSettings.officerRole, nowIso, action.verification.evidence));
      saveCorrectiveActions();
      
      // Q2 & Q3: Sync to cloud if signed in
      if (isCloudAuthenticated()) {
        syncActionsToCloud(correctiveActions, appSettings.siteId, appSettings.inspectorId);
        syncAuditEventsToCloud(auditEvents, appSettings.siteId, appSettings.inspectorId);
      }
      
      renderCorrectiveActions();
      updateWorkflowGuidance("complete");
      showToast("Action marked Verified Closed after manual HSE confirmation.", "success");
    }
    closeHseVerifyModal();
  });

  closeVerifyModalBtn.addEventListener("click", closeHseVerifyModal);
  cancelVerifyBtn.addEventListener("click", closeHseVerifyModal);

  // ── Phase 2: Bilingual Voice Input (Web Speech API) & Offline Sync Queue ──
  const OFFLINE_QUEUE_KEY = "siteready_offline_queue_v1";
  const captureLangSelect = document.getElementById("captureLangSelect");
  if (captureLangSelect) {
    captureLangSelect.addEventListener("change", () => { userCustomizedVoiceLang = true; });
  }
  const voiceInputBtn = document.getElementById("voiceInputBtn");
  const voiceInputStatus = document.getElementById("voiceInputStatus");
  const offlineQueueBanner = document.getElementById("offlineQueueBanner");
  const offlineQueueText = document.getElementById("offlineQueueText");
  const syncOfflineQueueBtn = document.getElementById("syncOfflineQueueBtn");

  function loadOfflineQueue() {
    try {
      const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_e) {
      return [];
    }
  }

  function saveOfflineQueue(items) {
    try {
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(Array.isArray(items) ? items : []));
    } catch (_e) {}
  }

  function renderOfflineQueueBanner() {
    if (!offlineQueueBanner || !offlineQueueText) return;
    const q = loadOfflineQueue();
    if (q.length === 0) {
      offlineQueueBanner.classList.add("hidden");
      return;
    }
    const prefix = navigator.onLine ? "Queued for sync" : "Offline — queued for sync";
    offlineQueueText.textContent = `${prefix} (${q.length})`;
    offlineQueueBanner.classList.remove("hidden");
  }

  function enqueueOfflineRecord(record) {
    const q = loadOfflineQueue();
    q.push(Object.assign({ queuedAt: new Date().toISOString() }, record));
    saveOfflineQueue(q);
    renderOfflineQueueBanner();
  }

  async function flushOfflineQueue() {
    const q = loadOfflineQueue();
    if (q.length === 0) {
      renderOfflineQueueBanner();
      return;
    }
    if (!navigator.onLine) {
      showToast("Still offline — queued items will sync automatically once back online.", "info");
      renderOfflineQueueBanner();
      return;
    }
    try {
      if (isCloudAuthenticated()) {
        await syncHazardsToCloud(hazards, appSettings.siteId, appSettings.inspectorId);
        await syncActionsToCloud(correctiveActions, appSettings.siteId, appSettings.inspectorId);
      }
      saveOfflineQueue([]);
      renderOfflineQueueBanner();
      showToast(`Synced ${q.length} queued field record${q.length === 1 ? "" : "s"}.`, "success");
    } catch (_err) {
      showToast("Sync attempt failed — records remain safely queued locally.", "error");
      renderOfflineQueueBanner();
    }
  }

  if (syncOfflineQueueBtn) {
    syncOfflineQueueBtn.addEventListener("click", flushOfflineQueue);
  }
  window.addEventListener("online", flushOfflineQueue);
  window.addEventListener("offline", renderOfflineQueueBanner);
  renderOfflineQueueBanner();

  function normalizeHazardTranscript(rawText) {
    let text = String(rawText || "").replace(/\s+/g, " ").trim();
    if (!text) return "";
    // Never remove, drop, or alter safety-critical negations (no, not, without, missing, never, none).
    const fixes = [
      [/\b(scaf+old|scaff\s*old|scaffold\s*ing)\b/gi, "scaffolding"],
      [/\b(guard\s*rail|gardrail|guard\s*real)\b/gi, "guardrail"],
      [/\b(sub\s*station|sub\s*stay\s*shun)\b/gi, "substation"],
      [/\b(eletrical|electric)\s+cables?\b/gi, "electrical cable"],
      [/\boil\s+leek\b/gi, "oil leak"],
      [/\b(p\s*p\s*e|pee\s*pee)\b/gi, "PPE"],
      [/\b(helmit|helmat)\b/gi, "helmet"],
    ];
    for (const [re, rep] of fixes) text = text.replace(re, rep);
    text = text.charAt(0).toUpperCase() + text.slice(1);
    if (!/[.!?؟]$/.test(text)) text += ".";
    return text;
  }

  const VOICE_STATES = {
    READY: "READY",
    LISTENING: "LISTENING",
    PAUSED: "PAUSED",
    INTERRUPTED: "INTERRUPTED",
    ERROR: "ERROR",
    REVIEW: "REVIEW",
  };
  let voiceState = VOICE_STATES.READY;
  let rawTranscript = "";
  let lastRawTranscript = "";
  let committedSegments = [];
  let pendingCleanupSuggestion = "";

  const voiceSilenceTimeoutSelect = document.getElementById("voiceSilenceTimeoutSelect");
  const voicePauseBtn = document.getElementById("voicePauseBtn");
  const voiceStopBtn = document.getElementById("voiceStopBtn");
  const cleanTranscriptBtn = document.getElementById("cleanTranscriptBtn");
  const undoSegmentBtn = document.getElementById("undoSegmentBtn");
  const undoTranscriptBtn = document.getElementById("undoTranscriptBtn");
  const clearHazardDescBtn = document.getElementById("clearHazardDescBtn");
  const clearDescConfirmBox = document.getElementById("clearDescConfirmBox");
  const confirmClearDescBtn = document.getElementById("confirmClearDescBtn");
  const cancelClearDescBtn = document.getElementById("cancelClearDescBtn");
  const cleanupReviewBox = document.getElementById("cleanupReviewBox");
  const cleanupSuggestionText = document.getElementById("cleanupSuggestionText");
  const acceptCleanupBtn = document.getElementById("acceptCleanupBtn");
  const keepOriginalCleanupBtn = document.getElementById("keepOriginalCleanupBtn");
  const hazardCharCount = document.getElementById("hazardCharCount");

  function updateHazardDescMeta() {
    const descEl = document.getElementById("hazardDescription");
    const len = descEl ? descEl.value.length : 0;
    if (hazardCharCount) hazardCharCount.textContent = `${len} character${len === 1 ? "" : "s"}`;
    if (clearHazardDescBtn) clearHazardDescBtn.classList.toggle("hidden", len === 0);
    if (cleanTranscriptBtn) cleanTranscriptBtn.classList.toggle("hidden", len === 0);
    if (undoSegmentBtn) undoSegmentBtn.classList.toggle("hidden", committedSegments.length === 0);
  }

  const hazardDescField = document.getElementById("hazardDescription");
  if (hazardDescField) {
    hazardDescField.addEventListener("input", updateHazardDescMeta);
    updateHazardDescMeta();
  }

  if (cleanTranscriptBtn) {
    cleanTranscriptBtn.addEventListener("click", () => {
      const descEl = document.getElementById("hazardDescription");
      if (!descEl || !descEl.value.trim()) return;
      const rawBefore = descEl.value;
      const suggested = normalizeHazardTranscript(rawBefore);
      if (!suggested) return;
      lastRawTranscript = rawBefore;
      pendingCleanupSuggestion = suggested;
      voiceState = VOICE_STATES.REVIEW;
      if (cleanupSuggestionText) cleanupSuggestionText.textContent = suggested;
      if (cleanupReviewBox) cleanupReviewBox.classList.remove("hidden");
      if (voiceInputStatus) voiceInputStatus.textContent = "REVIEW — Accept suggestion or keep original text.";
    });
  }

  if (acceptCleanupBtn) {
    acceptCleanupBtn.addEventListener("click", () => {
      const descEl = document.getElementById("hazardDescription");
      if (descEl && pendingCleanupSuggestion) {
        descEl.value = pendingCleanupSuggestion;
        descEl.dispatchEvent(new Event("input", { bubbles: true }));
        if (undoTranscriptBtn) undoTranscriptBtn.classList.remove("hidden");
      }
      if (cleanupReviewBox) cleanupReviewBox.classList.add("hidden");
      voiceState = VOICE_STATES.READY;
      if (voiceInputStatus) voiceInputStatus.textContent = "Cleanup accepted — review before submitting.";
    });
  }

  if (keepOriginalCleanupBtn) {
    keepOriginalCleanupBtn.addEventListener("click", () => {
      if (cleanupReviewBox) cleanupReviewBox.classList.add("hidden");
      voiceState = VOICE_STATES.READY;
      if (voiceInputStatus) voiceInputStatus.textContent = "Kept original wording.";
    });
  }

  if (undoTranscriptBtn) {
    undoTranscriptBtn.addEventListener("click", () => {
      const descEl = document.getElementById("hazardDescription");
      const restoreVal = lastRawTranscript || rawTranscript;
      if (!descEl || !restoreVal) return;
      descEl.value = restoreVal;
      descEl.dispatchEvent(new Event("input", { bubbles: true }));
      undoTranscriptBtn.classList.add("hidden");
      if (cleanupReviewBox) cleanupReviewBox.classList.add("hidden");
      if (voiceInputStatus) voiceInputStatus.textContent = "Original spoken wording restored.";
      descEl.focus();
    });
  }

  if (undoSegmentBtn) {
    undoSegmentBtn.addEventListener("click", () => {
      const descEl = document.getElementById("hazardDescription");
      if (!descEl || committedSegments.length === 0) return;
      const prev = committedSegments.pop();
      descEl.value = prev;
      descEl.dispatchEvent(new Event("input", { bubbles: true }));
      if (voiceInputStatus) voiceInputStatus.textContent = "Undid last voice segment.";
    });
  }

  if (clearHazardDescBtn && clearDescConfirmBox) {
    clearHazardDescBtn.addEventListener("click", () => clearDescConfirmBox.classList.remove("hidden"));
  }
  if (cancelClearDescBtn && clearDescConfirmBox) {
    cancelClearDescBtn.addEventListener("click", () => clearDescConfirmBox.classList.add("hidden"));
  }
  if (confirmClearDescBtn && clearDescConfirmBox) {
    confirmClearDescBtn.addEventListener("click", () => {
      const descEl = document.getElementById("hazardDescription");
      if (descEl) {
        descEl.value = "";
        descEl.dispatchEvent(new Event("input", { bubbles: true }));
      }
      committedSegments = [];
      rawTranscript = "";
      lastRawTranscript = "";
      clearDescConfirmBox.classList.add("hidden");
      if (cleanupReviewBox) cleanupReviewBox.classList.add("hidden");
      if (undoTranscriptBtn) undoTranscriptBtn.classList.add("hidden");
      if (voiceInputStatus) voiceInputStatus.textContent = "READY — description cleared.";
    });
  }

  const quickHazardChips = document.getElementById("quickHazardChips");
  if (quickHazardChips) {
    quickHazardChips.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-hazard-chip]");
      if (!btn) return;
      const phrase = btn.getAttribute("data-hazard-chip") || "";
      const descEl = document.getElementById("hazardDescription");
      if (!descEl || !phrase) return;
      const existing = descEl.value.trim();
      committedSegments.push(existing);
      descEl.value = existing ? `${existing.replace(/[.]+$/, "")}. ${phrase}.` : `${phrase}.`;
      descEl.dispatchEvent(new Event("input", { bubbles: true }));
      descEl.focus();
    });
  }

  if (voiceInputBtn) {
    let activeRecognition = null;
    let userStopped = false;
    let userPaused = false;
    let fatalVoiceError = false;
    let retryCount = 0;
    const MAX_RETRIES = 3;
    let silenceTimer = null;
    let countdownInterval = null;
    let remainingSec = 20;
    let baseText = "";
    let finalTranscript = "";

    function clearTimers() {
      if (silenceTimer) { clearTimeout(silenceTimer); silenceTimer = null; }
      if (countdownInterval) { clearInterval(countdownInterval); countdownInterval = null; }
    }

    function syncVoiceControls() {
      const isLive = voiceState === VOICE_STATES.LISTENING || voiceState === VOICE_STATES.INTERRUPTED;
      const isPaused = voiceState === VOICE_STATES.PAUSED;
      voiceInputBtn.classList.toggle("hidden", isLive || isPaused);
      if (voicePauseBtn) {
        voicePauseBtn.classList.toggle("hidden", !(isLive || isPaused));
        voicePauseBtn.innerHTML = isPaused
          ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg> Resume'
          : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg> Pause';
      }
      if (voiceStopBtn) {
        voiceStopBtn.classList.toggle("hidden", !(isLive || isPaused));
      }
    }

    function getSilenceSeconds() {
      const parsed = voiceSilenceTimeoutSelect ? parseInt(voiceSilenceTimeoutSelect.value, 10) : 20;
      return [10, 15, 20].includes(parsed) ? parsed : 20;
    }

    function armSilenceCountdown() {
      clearTimers();
      remainingSec = getSilenceSeconds();
      countdownInterval = setInterval(() => {
        remainingSec = Math.max(0, remainingSec - 1);
        if (voiceState === VOICE_STATES.LISTENING && voiceInputStatus) {
          const lang = captureLangSelect ? captureLangSelect.value : "en-US";
          voiceInputStatus.textContent = `LISTENING (${lang}) — auto-stop in ${remainingSec}s of silence`;
        }
      }, 1000);
      silenceTimer = setTimeout(() => {
        userStopped = true;
        clearTimers();
        if (activeRecognition) {
          try { activeRecognition.stop(); } catch (_e) {}
        }
      }, remainingSec * 1000);
    }

    function startSession() {
      if (activeRecognition) return; // Prevent concurrent recognition instances
      const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SpeechRec) {
        voiceState = VOICE_STATES.ERROR;
        syncVoiceControls();
        if (voiceInputStatus) {
          voiceInputStatus.textContent = "Voice input is not supported in this browser — use the quick-insert chips or type below.";
        }
        showToast("Voice input not supported in this browser.", "info");
        return;
      }

      const descEl = document.getElementById("hazardDescription");
      baseText = descEl ? descEl.value.trim() : "";
      finalTranscript = "";
      userStopped = false;
      userPaused = false;
      fatalVoiceError = false;
      voiceState = VOICE_STATES.LISTENING;
      syncVoiceControls();

      const rec = new SpeechRec();
      activeRecognition = rec;
      rec.lang = captureLangSelect ? captureLangSelect.value : "en-US";
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 3;

      if (voiceInputStatus) {
        voiceInputStatus.textContent = `LISTENING (${rec.lang}) — auto-stop in ${getSilenceSeconds()}s of silence`;
      }
      armSilenceCountdown();

      rec.onresult = (ev) => {
        retryCount = 0;
        armSilenceCountdown();
        let interimTranscript = "";
        let committedFinal = false;
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const res = ev.results[i];
          const text = res && res[0] ? res[0].transcript : "";
          if (res.isFinal) {
            const cleanedSeg = text.trim();
            if (cleanedSeg) {
              if (descEl) committedSegments.push(descEl.value.trim());
              finalTranscript += (finalTranscript ? " " : "") + cleanedSeg;
              committedFinal = true;
            }
          } else {
            interimTranscript += text;
          }
        }
        if (descEl) {
          const combined = [baseText, finalTranscript.trim(), interimTranscript.trim()].filter(Boolean).join(" ");
          descEl.value = combined;
          if (committedFinal) {
            rawTranscript = [baseText, finalTranscript.trim()].filter(Boolean).join(" ");
            descEl.dispatchEvent(new Event("input", { bubbles: true }));
          }
        }
      };

      rec.onerror = (ev) => {
        const code = ev && ev.error ? ev.error : "";
        if (code === "no-speech" && !userStopped && !userPaused) {
          return;
        }
        const isFatal = code === "not-allowed" || code === "service-not-allowed" || code === "audio-capture" || code === "network";
        fatalVoiceError = isFatal || code !== "aborted";
        if (fatalVoiceError) {
          userStopped = true;
          voiceState = VOICE_STATES.ERROR;
          clearTimers();
          if (voiceInputStatus) {
            if (code === "not-allowed" || code === "service-not-allowed") {
              voiceInputStatus.textContent = "ERROR — Microphone permission required.";
            } else {
              voiceInputStatus.textContent = "ERROR — Voice recognition unavailable (" + (code || "unknown") + ").";
            }
          }
        }
      };

      rec.onend = () => {
        activeRecognition = null;
        if (!userStopped && !userPaused && !fatalVoiceError && retryCount < MAX_RETRIES) {
          retryCount += 1;
          voiceState = VOICE_STATES.INTERRUPTED;
          syncVoiceControls();
          baseText = descEl ? descEl.value.trim() : baseText;
          finalTranscript = "";
          if (voiceInputStatus) voiceInputStatus.textContent = `INTERRUPTED — Reconnecting microphone (${retryCount}/${MAX_RETRIES})…`;
          setTimeout(() => {
            if (!userStopped && !userPaused && !fatalVoiceError) startSession();
          }, 150 * retryCount);
          return;
        }
        clearTimers();
        if (userPaused) {
          voiceState = VOICE_STATES.PAUSED;
          syncVoiceControls();
          if (voiceInputStatus) voiceInputStatus.textContent = "PAUSED — tap Resume to continue or Stop to finish.";
          return;
        }
        if (!fatalVoiceError) {
          voiceState = (descEl && descEl.value.trim()) ? VOICE_STATES.REVIEW : VOICE_STATES.READY;
          if (voiceInputStatus) {
            voiceInputStatus.textContent = voiceState === VOICE_STATES.REVIEW
              ? "REVIEW — Voice transcript ready. Tap Clean Up Text or submit."
              : "READY — Stopped.";
          }
        }
        syncVoiceControls();
      };

      try {
        rec.start();
      } catch (_e) {
        activeRecognition = null;
        clearTimers();
        voiceState = VOICE_STATES.ERROR;
        syncVoiceControls();
      }
    }

    voiceInputBtn.addEventListener("click", () => {
      retryCount = 0;
      startSession();
    });

    if (voicePauseBtn) {
      voicePauseBtn.addEventListener("click", () => {
        if (voiceState === VOICE_STATES.PAUSED) {
          retryCount = 0;
          startSession();
        } else if (activeRecognition) {
          userPaused = true;
          clearTimers();
          try { activeRecognition.stop(); } catch (_e) {}
        }
      });
    }

    if (voiceStopBtn) {
      voiceStopBtn.addEventListener("click", () => {
        userStopped = true;
        userPaused = false;
        clearTimers();
        if (activeRecognition) {
          try { activeRecognition.stop(); } catch (_e) {}
        } else {
          voiceState = VOICE_STATES.READY;
          syncVoiceControls();
          if (voiceInputStatus) voiceInputStatus.textContent = "READY — Stopped.";
        }
      });
    }
  }

  // ── Phase 3: Audit-Ready PDF Export Packs & CMMS Work Order Integration ──
  const CMMS_WEBHOOK_KEY = "siteready_cmms_webhook_v1";

  function buildCmmsWorkOrders(actionList) {
    const list = Array.isArray(actionList) ? actionList : [];
    return list.map((a, idx) => ({
      workOrderId: a.id || `WO-${idx + 1}`,
      assetLocation: a.siteLocation || "",
      priority: a.priority || "Medium",
      hazardDescription: a.hazardDescription || a.suggestedAction || "",
      dueDate: a.dueDate || "",
      status: a.status || "Open",
      verifiedBy: a.verification && a.verification.officer ? a.verification.officer : "",
      closedAt: a.verification && a.verification.timestamp ? a.verification.timestamp : "",
    }));
  }

  const UAE_2026_COP_CLIENT = [
    { code: "ADOSH-CoP-21.0", titleEn: "ADOSH-SF CoP 21.0 (v4.1 Feb 2026) — Permit-to-Work", titleAr: "CoP 21.0 — تصاريح العمل", ptw: "Permit-to-Work (CoP 21.0)", re: /\b(permit|ptw|hot work|welding|confined space|isolation|loto)\b/i },
    { code: "ADOSH-CoP-23.0", titleEn: "ADOSH-SF CoP 23.0 (v4.1 Feb 2026) — Working at Height", titleAr: "CoP 23.0 — العمل على ارتفاعات", ptw: "Working at Height PTW (CoP 23.0)", re: /\b(height|fall|guardrail|edge|harness|ladder)\b/i },
    { code: "ADOSH-CoP-26.0", titleEn: "ADOSH-SF CoP 26.0 (v4.1 Feb 2026) — Scaffolding", titleAr: "CoP 26.0 — السقالات", ptw: "Working at Height / Scaffold PTW", re: /\b(scaffold|platform|plank)\b/i },
    { code: "ADOSH-CoP-42.0", titleEn: "ADOSH-SF CoP 42.0 (v4.1 Feb 2026) — Pre-Cast Construction", titleAr: "CoP 42.0 — الإنشاءات مسبقة الصب", ptw: "Lifting / Pre-Cast PTW", re: /\b(pre-?cast|crane|lifting|rigging|hoist)\b/i },
    { code: "ADOSH-CoP-44.0", titleEn: "ADOSH-SF CoP 44.0 (v4.1 Feb 2026) — Traffic & Site Logistics", titleAr: "CoP 44.0 — إدارة المرور والخدمات اللوجستية", ptw: "Site Logistics / Traffic Control", re: /\b(traffic|vehicle|forklift|exit|access|housekeeping)\b/i },
    { code: "ADOSH-CoP-47.0", titleEn: "ADOSH-SF CoP 47.0 (v4.1 Feb 2026) — Machine Guarding", titleAr: "CoP 47.0 — حماية الآلات", ptw: "Electrical / Mechanical Isolation PTW", re: /\b(machine|guard|cable|electrical|generator|substation)\b/i },
    { code: "ADOSH-CoP-53.1", titleEn: "ADOSH-SF CoP 53.1 (v4.1 Feb 2026) — OSH-CMP", titleAr: "CoP 53.1 — خطة إدارة السلامة الإنشائية", ptw: "General High-Risk PTW", re: /\b(excavat|hot work|welding|fire|oil|spill|ppe|helmet)\b/i },
  ];

  function matchClientUae2026Cop(text) {
    const found = UAE_2026_COP_CLIENT.find((c) => c.re.test(String(text || "")));
    return found || UAE_2026_COP_CLIENT[4];
  }

  function buildAuditPackHtml(templateId, actionList, settings) {
    const TEMPLATE_TITLES = {
      "adosh-sf": "Abu Dhabi ADOSH-SF Audit Pack (Element 8 Close-Out Verification · Reference Only — Not Certified)",
      "dubai-decree-19": "Dubai Municipality Construction Safety Audit Pack (Decree 19/2025 & Res. 112/2026 · Reference Only — Not Certified)",
      "osh-cmp": "OSH-CMP (ADOSH-SF CoP 53.1) — Construction Management Plan Excerpt (Reference Only)",
      "incident-starter": "Incident & Near-Miss Investigation Starter Pack (Human HSE Verification Required)",
      "ptw-log": "Permit-to-Work (PTW) & High-Risk Activity Linkage Log",
      "monthly-hse": "Monthly / Project HSE Performance & Portfolio Control Tower Report",
      "legal-register": "2026 CoP Register Extract (Reference Only — Not Certified)",
      "training-matrix": "Site HSE Training & Competency Matrix Snapshot",
      "sovereign-ai-gov": "Data Processing, PII Redaction & Sovereign AI Governance Note",
      "cop-compliance-matrix": "Feature-to-ADOSH-SF CoP v4.1 & Dubai Guide Compliance Matrix",
      "agentic-oversight-brief": "One-Page Executive Brief: Agentic AI with Human HSE Oversight (UAE 2026)",
    };
    const isAr = typeof document !== "undefined" && document.documentElement.lang === "ar";
    const title = isAr
      ? `تقرير السلامة والتدقيق — ${TEMPLATE_TITLES[templateId] || TEMPLATE_TITLES["adosh-sf"]}`
      : (TEMPLATE_TITLES[templateId] || TEMPLATE_TITLES["adosh-sf"]);
    const list = Array.isArray(actionList) ? actionList : [];
    const closedCount = list.filter((a) => a.status === "Verified Closed").length;
    const overdueCount = list.filter((a) => a.status !== "Verified Closed" && a.dueDate && new Date(a.dueDate) < new Date()).length;
    const closureRate = list.length ? Math.round((closedCount / list.length) * 100) : 0;
    const stamp = formatUaeGstTimestamp(new Date());
    const auditChainCount = Array.isArray(auditEvents) ? auditEvents.length : 0;
    const rowsHtml = list.map((a) => {
      const cop = matchClientUae2026Cop((a.hazardDescription || "") + " " + (a.suggestedAction || ""));
      const thumb = a.verification && a.verification.afterPhotoDataUrl
        ? `<img src="${a.verification.afterPhotoDataUrl}" alt="After Fix" style="width:48px;height:48px;object-fit:cover;border-radius:4px;border:1px solid #cbd5e1;" />`
        : "—";
      const gps = a.verification && a.verification.gpsLocation ? escapeHtml(a.verification.gpsLocation) : "—";
      const ts = a.verification && a.verification.gstTimestamp ? escapeHtml(a.verification.gstTimestamp) : "—";
      return `<tr>
        <td dir="auto">${escapeHtml(a.hazardDescription || "")}<br/><small dir="auto">${escapeHtml(a.suggestedAction || "")}</small><br/><small><strong>${escapeHtml(cop.code)}</strong> · ${escapeHtml(cop.ptw)}</small></td>
        <td dir="auto">${escapeHtml(a.siteLocation || "")}</td>
        <td>${escapeHtml(a.priority || "")}</td>
        <td>${escapeHtml(a.status || "")}</td>
        <td>${thumb}</td>
        <td><small>${ts}<br/>${gps}</small></td>
      </tr>`;
    }).join("");
    return `<!DOCTYPE html><html lang="${isAr ? "ar" : "en"}" dir="${isAr ? "rtl" : "ltr"}"><head><meta charset="UTF-8" /><title>${escapeHtml(title)}</title>
      <style>
        body { font-family: 'Noto Sans Arabic', 'Tahoma', 'Segoe UI', Arial, sans-serif; color: #0d1526; margin: 24px; }
        h1 { font-size: 18px; margin: 0 0 6px; }
        .meta { font-size: 12px; color: #414b59; margin-bottom: 16px; }
        .kpis { display: flex; gap: 16px; flex-wrap: wrap; margin-bottom: 16px; font-size: 13px; }
        .kpi { padding: 8px 12px; border: 1px solid #dde2e8; border-radius: 6px; }
        table { width: 100%; border-collapse: collapse; font-size: 12px; }
        th, td { border: 1px solid #dde2e8; padding: 8px; text-align: start; vertical-align: top; unicode-bidi: plaintext; }
        th { background: #f6f7f9; }
        .worm { margin-top: 14px; font-size: 11.5px; color: #414b59; padding: 8px 10px; background: #f6f7f9; border: 1px solid #dde2e8; border-radius: 6px; }
        .signoff { margin-top: 28px; display: flex; gap: 40px; font-size: 12px; }
        .signoff-line { flex: 1; border-top: 1px solid #0d1526; padding-top: 6px; }
        @media print { body { margin: 12mm; } }
      </style></head><body>
      <h1>${escapeHtml(title)}</h1>
      <div class="ref-disclaimer" style="margin:0 0 12px;padding:8px 10px;background:#fffbeb;border:1px solid #fde68a;border-left:4px solid #f59e0b;border-radius:6px;font-size:11.5px;color:#78350f;"><strong>REFERENCE ONLY — NOT AUTHORITY-CERTIFIED.</strong> Verify against official Dubai Municipality (<a href="https://www.dm.gov.ae/municipality-business/">dm.gov.ae</a> · <a href="https://dmpmedia.dm.gov.ae/uploads/2026/07/Safety-Guide-for-Construction-Works.pdf">2026 Construction Safety Guide PDF</a>) and ADPHC ADOSH-SF (<a href="https://www.adphc.gov.ae/en/Legislation/Manual">adphc.gov.ae</a>) texts.</div>
      <div class="meta">Site: ${escapeHtml((settings && settings.siteName) || "SiteReady AI Site")} · Inspection Date: ${escapeHtml(stamp.gstLabel)} · Officer: ${escapeHtml((settings && settings.officerName) || "Lead HSE Officer")}</div>
      <div class="kpis">
        <div class="kpi"><strong>Total Actions:</strong> ${list.length}</div>
        <div class="kpi"><strong>Verified Closed:</strong> ${closedCount} (${closureRate}%)</div>
        <div class="kpi"><strong>Overdue:</strong> ${overdueCount}</div>
        <div class="kpi"><strong>Local Hash-Chain Entries:</strong> ${auditChainCount} (Prototype)</div>
      </div>
      <table><thead><tr><th>Hazard, Action &amp; 2026 CoP / PTW (Reference Only)</th><th>Location</th><th>Priority</th><th>Status</th><th>After Proof</th><th>Timestamp &amp; GPS</th></tr></thead><tbody>${rowsHtml}</tbody></table>
      <div class="worm"><strong>Governance &amp; Reference Disclaimer:</strong> Human-in-the-loop HSE approval enforced (auto-closure disabled). Regulatory mappings (ADOSH-SF CoPs &amp; Dubai Decree 19/2025 / Res. 112/2026) are reference only — not certified; verify against official authority texts.</div>
      <div class="signoff">
        <div class="signoff-line">HSE Officer Signature &amp; Date</div>
        <div class="signoff-line">Principal Contractor / Site Manager Verification &amp; Stamp</div>
      </div>
      </body></html>`;
  }

  const exportAuditPackPdfBtn = document.getElementById("exportAuditPackPdfBtn");
  const auditPackTemplateSelect = document.getElementById("auditPackTemplateSelect");
  if (exportAuditPackPdfBtn) {
    exportAuditPackPdfBtn.addEventListener("click", () => {
      const tpl = auditPackTemplateSelect ? auditPackTemplateSelect.value : "adosh-sf";
      const html = buildAuditPackHtml(tpl, correctiveActions, appSettings);
      const win = window.open("", "_blank", "width=960,height=720");
      if (win) {
        win.document.open();
        win.document.write(html);
        win.document.close();
        win.focus();
        setTimeout(() => win.print(), 200);
      } else {
        showToast("Popup blocked — allow popups to open the Audit Pack PDF print preview.", "info");
      }
    });
  }

  const cmmsModal = document.getElementById("cmmsModal");
  const openCmmsModalBtn = document.getElementById("openCmmsModalBtn");
  const closeCmmsModalBtn = document.getElementById("closeCmmsModalBtn");
  const exportCmmsJsonBtn = document.getElementById("exportCmmsJsonBtn");
  const exportCmmsCsvBtn = document.getElementById("exportCmmsCsvBtn");
  const cmmsWebhookUrlInput = document.getElementById("cmmsWebhookUrlInput");
  const saveCmmsWebhookBtn = document.getElementById("saveCmmsWebhookBtn");
  const testCmmsWebhookBtn = document.getElementById("testCmmsWebhookBtn");
  const cmmsWebhookStatus = document.getElementById("cmmsWebhookStatus");

  if (openCmmsModalBtn && cmmsModal) {
    openCmmsModalBtn.addEventListener("click", () => {
      if (cmmsWebhookUrlInput) {
        try { cmmsWebhookUrlInput.value = localStorage.getItem(CMMS_WEBHOOK_KEY) || ""; } catch (_e) {}
      }
      cmmsModal.classList.remove("hidden");
      cmmsModal.classList.add("open");
    });
  }

  // ── Product & Policy Info Modal (About, Pricing & Pilot, Contact, Terms) ──
  const infoModal = document.getElementById("infoModal");
  const infoModalTitle = document.getElementById("infoModalTitle");
  const infoModalBody = document.getElementById("infoModalBody");
  const closeInfoModalBtn = document.getElementById("closeInfoModalBtn");
  const INFO_CONTENT = {
    about: {
      title: "About SiteReady AI",
      html: "<h3 class='info-subhead'>Mission &amp; Field Focus</h3>" +
        "<p>Replace fragmented WhatsApp threads and spreadsheets with <strong>Verified Corrective-Action Closure</strong> on UAE construction sites.</p>" +
        "<h3 class='info-subhead'>Human-in-the-Loop Governance</h3>" +
        "<p>AI drafts hazard triage and recommended actions, while qualified HSE officers approve every action and verify closure with before/after photo proof, UAE GST timestamps, and GPS/site location.</p>" +
        "<h3 class='info-subhead'>Regulatory Alignment</h3>" +
        "<p>Built by <strong>Christian Tosita Espinosa</strong> and aligned with <a href='https://www.adphc.gov.ae/-/media/Project/ADPHC/ADPHC/PDF/OSHAD-SF/Manuals/Manual-Eng.pdf' target='_blank' rel='noopener noreferrer' style='color:#06646f;text-decoration:underline;'><strong>ADOSH-SF Element 8</strong> (Section 3.5 close-out effectiveness review)</a> and <a href='https://dlp.dubai.gov.ae/Legislation%20Reference/2025/Decree%20No.%20(19)%20of%202025%20Concerning%20Safety%20in%20Construction%20Work.pdf' target='_blank' rel='noopener noreferrer' style='color:#06646f;text-decoration:underline;'><strong>Dubai Municipality Construction Safety (Decree No. 19 of 2025)</strong></a>. SiteReady AI is a decision-support tool and does not constitute statutory legal sign-off.</p>",
    },
    usecases: {
      title: "Use Cases & Solutions",
      html: "<h3 class='info-subhead'>Who Uses SiteReady AI</h3>" +
        "<ul style='margin:0 0 10px 18px;display:flex;flex-direction:column;gap:8px;'>" +
        "<li><strong>SME Specialty Subcontractors (MEP, Civil, Fit-Out, Scaffolding):</strong> Fast, independent before/after closure proof and 1-click audit PDFs without enterprise per-seat bloat.</li>" +
        "<li><strong>Site Supervisors &amp; HSE Officers:</strong> Bilingual English/Arabic (RTL) voice &amp; photo capture, offline sync queue, overdue tracking, and mandatory manual closure sign-off.</li>" +
        "<li><strong>Main Contractors, Engineering Consultancies &amp; Facilities Teams:</strong> Multi-site oversight across Dubai, Abu Dhabi, and the Northern Emirates with standardized CMMS Work Order exports (JSON/CSV for SAP PM, Maximo, UpKeep, Fiix) and webhook integration.</li>" +
        "</ul>",
    },
    pricing: {
      title: "Pricing & Founding Customer Pilots",
      html: "<h3 class='info-subhead'>Per-Site Tiers (Zero Per-Worker Seat Fees)</h3>" +
        "<ul style='margin:6px 0 10px 18px;'><li><strong>Starter:</strong> AED 299 / month — 1 active site</li><li><strong>Professional:</strong> AED 799 / month — up to 3 active sites</li><li><strong>Enterprise:</strong> AED 1,500+ / month — custom multi-site &amp; CMMS integration</li></ul>" +
        "<h3 class='info-subhead'>Pilot &amp; Demo Status</h3>" +
        "<p>The public workspace runs in Demo Mode for immediate evaluation. UAE specialty subcontractors can join our <strong>2-week live field pilot</strong> or <strong>60-day Founding Customer Pilot</strong> (discounted flat fee, full onboarding, and closure-rate benchmarking).</p>" +
        "<div style='margin-top:12px;'><button type='button' id='pricingToPilotBtn' class='btn-primary' style='min-height:40px;width:100%;justify-content:center;'>Request a Pilot / Book Walkthrough</button></div>",
    },
    contact: {
      title: "Contact, Support & Pilot Walkthrough",
      html: "<h3 class='info-subhead'>Direct Contact</h3>" +
        "<p><strong>Product Lead:</strong> Christian Tosita Espinosa · <a href='mailto:espinosac046@gmail.com' style='color:#06646f;text-decoration:underline;'>espinosac046@gmail.com</a></p>" +
        "<h3 class='info-subhead'>Request a 2-Week Pilot or Walkthrough</h3>" +
        "<form id='pilotInquiryForm' style='display:flex;flex-direction:column;gap:8px;margin-top:6px;' novalidate>" +
        "<label for='pilotNameInput' class='form-label' style='margin:0;font-size:12px;'>Full Name &amp; Role *</label>" +
        "<input type='text' id='pilotNameInput' class='form-input' placeholder='Full Name &amp; Role (e.g., Ahmed Al Mansoori — HSE Manager)' autocomplete='name' required style='min-height:44px;' />" +
        "<label for='pilotPhoneInput' class='form-label' style='margin:0;font-size:12px;'>Work Phone / WhatsApp *</label>" +
        "<input type='tel' id='pilotPhoneInput' class='form-input' placeholder='e.g., +971 50 123 4567' autocomplete='tel' required style='min-height:44px;' />" +
        "<label for='pilotCompanyInput' class='form-label' style='margin:0;font-size:12px;'>Company / Trade / Location *</label>" +
        "<input type='text' id='pilotCompanyInput' class='form-input' placeholder='Company, trade &amp; city (e.g., Civil/MEP, Dubai / Abu Dhabi)' autocomplete='organization' required style='min-height:44px;' />" +
        "<label for='pilotEmailInput' class='form-label' style='margin:0;font-size:12px;'>Work Email *</label>" +
        "<input type='email' id='pilotEmailInput' class='form-input' placeholder='Work email address' autocomplete='email' required style='min-height:44px;' />" +
        "<label for='pilotCallbackTimeInput' class='form-label' style='margin:0;font-size:12px;'>Preferred Callback Time</label>" +
        "<select id='pilotCallbackTimeInput' class='form-input' aria-label='Preferred callback time' style='min-height:44px;'>" +
        "<option value='Morning (09:00 – 12:00)'>Morning (09:00 – 12:00)</option>" +
        "<option value='Afternoon (12:00 – 16:00)'>Afternoon (12:00 – 16:00)</option>" +
        "<option value='Late Afternoon (16:00 – 19:00)'>Late Afternoon (16:00 – 19:00)</option>" +
        "<option value='Anytime / WhatsApp Preferred'>Anytime / WhatsApp Preferred</option>" +
        "</select>" +
        "<label for='pilotNotesInput' class='form-label' style='margin:0;font-size:12px;'>Site Details / Questions (Optional)</label>" +
        "<textarea id='pilotNotesInput' class='form-input' rows='2' placeholder='Team size (50–199 or 200+ staff), active sites, or walkthrough question'></textarea>" +
        "<button type='submit' class='btn-primary' style='min-height:44px;'>Request Callback / Book Walkthrough</button>" +
        "<div id='pilotInquiryStatus' class='field-help hidden' role='status' aria-live='polite'></div>" +
        "</form>",
    },
    terms: {
      title: "Terms of Service",
      html: "<h3 class='info-subhead'>1. Decision-Support Scope</h3>" +
        "<p>SiteReady AI assists with hazard classification and corrective-action drafting. AI outputs are not legal advice, statutory ADOSH-SF / Dubai Municipality sign-off, or a substitute for qualified HSE inspections.</p>" +
        "<h3 class='info-subhead'>2. Mandatory Human Verification</h3>" +
        "<p>Every corrective action and Verified Closed status requires explicit human HSE officer review and on-site verification.</p>" +
        "<h3 class='info-subhead'>3. Data Ownership &amp; Acceptable Use</h3>" +
        "<p>Operational records remain in local browser storage unless you opt into Supabase cloud sync. Do not submit unlawful content or attempt to bypass access controls.</p>" +
        "<div style='margin-top:14px;'><button type='button' id='acceptTermsBtn' class='btn-primary' style='min-height:40px;width:100%;justify-content:center;'>I Understand and Accept</button></div>",
    },
    feedback: {
      title: "Send Pilot Feedback",
      html: "<h3 class='info-subhead'>Share Field Feedback</h3>" +
        "<p>Tell us what worked well or what your site team needs next.</p>" +
        "<form id='pilotFeedbackForm' style='display:flex;flex-direction:column;gap:8px;margin-top:6px;'>" +
        "<textarea id='pilotFeedbackText' class='form-input' rows='3' placeholder='Your feedback, bug report, or feature request…' required></textarea>" +
        "<button type='submit' class='btn-primary' style='min-height:40px;'>Submit Feedback</button>" +
        "<div id='pilotFeedbackStatus' class='field-help hidden' role='status' aria-live='polite'></div>" +
        "</form>",
    },
  };
  function redactPiiForAi(text) {
    return String(text || "")
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
      .replace(/\b784[- ]?\d{4}[- ]?\d{7}[- ]?\d\b/g, "[REDACTED_EID]")
      .replace(/\b(passport|emirates\s*id|eid|badge|employee\s*id|visa)\s*(?:no\.?|num(?:ber)?|id)?\s*[:#-]?\s*[A-Z0-9-]{5,18}\b/gi, "$1: [REDACTED_ID]")
      .replace(/(?:\+?\d[\d\s\-().]{7,}\d)/g, "[REDACTED_PHONE]");
  }

  function isLocalOnlyResidency() {
    try {
      const el = document.getElementById("dataResidencySelect");
      if (el && el.value === "local-only") return true;
      return localStorage.getItem("siteready_residency_v1") === "local-only";
    } catch (_e) {
      return false;
    }
  }

  function getActiveRegionPreset() {
    let regionId = "dubai-dm";
    try {
      const sel = document.getElementById("regionPresetSelect");
      if (sel && sel.value) regionId = sel.value;
      else {
        const saved = localStorage.getItem("siteready_region_preset_v1");
        if (saved) regionId = saved;
      }
    } catch (_e) {}
    if (typeof window !== "undefined" && typeof window.getSiteReadyRegionPreset === "function") {
      return window.getSiteReadyRegionPreset(regionId);
    }
    return {
      regionId: "dubai-dm",
      shortLabel: "Dubai / DM",
      hazardAnalysisTerm: "RAMS / Method Statement",
      dataResidency: {
        cloudLabelEn: "UAE / Regional Cloud",
        cloudLabelAr: "سحابة الإمارات / إقليمية",
        localLabelEn: "Offline / Local Only",
        localLabelAr: "محلي فقط / غير متصل",
      },
    };
  }

  function renderPortfolioControlTower() {
    const el = document.getElementById("controlTowerMetrics");
    if (!el) return;
    const list = Array.isArray(correctiveActions) ? correctiveActions : [];
    const open = list.filter((a) => a.status === "Open").length;
    const inProg = list.filter((a) => a.status === "In Progress").length;
    const closed = list.filter((a) => a.status === "Verified Closed").length;
    const overdue = list.filter((a) => a.status !== "Verified Closed" && a.dueDate && new Date(a.dueDate) < new Date()).length;
    const rate = list.length ? Math.round((closed / list.length) * 100) : 0;
    const auditCount = Array.isArray(auditEvents) ? auditEvents.length : 0;
    const isAr = typeof document !== "undefined" && document.documentElement.lang === "ar";
    const preset = getActiveRegionPreset();
    const isSignedIn = typeof cloudUser !== "undefined" && Boolean(cloudUser);
    const localSuffix = isAr ? " (محلي حتى تسجيل الدخول)" : " (local until synced)";
    const residency = isLocalOnlyResidency()
      ? (isAr ? preset.dataResidency.localLabelAr : preset.dataResidency.localLabelEn)
      : (isAr ? preset.dataResidency.cloudLabelAr : preset.dataResidency.cloudLabelEn) + (isSignedIn ? "" : localSuffix);
    const residencyOpt = document.querySelector('#dataResidencySelect option[value="uae-regional"]');
    if (residencyOpt) {
      residencyOpt.textContent = (isAr ? preset.dataResidency.cloudLabelAr : preset.dataResidency.cloudLabelEn) + (isAr ? " (مفضل)" : " Preferred");
    }
    el.innerHTML = isAr
      ? `<span><strong>مفتوحة:</strong> ${open}</span>` +
        `<span><strong>قيد التنفيذ:</strong> ${inProg}</span>` +
        `<span><strong>متأخرة:</strong> ${overdue}</span>` +
        `<span><strong>مغلقة وموثقة:</strong> ${closed} (${rate}%)</span>` +
        `<span><strong>سجل التدقيق الثابت:</strong> ${auditCount}</span>` +
        `<span><strong>المعيار:</strong> ${preset.shortLabel} (${preset.hazardAnalysisTerm})</span>` +
        `<span><strong>الاستضافة:</strong> ${residency}</span>`
      : `<span><strong>Open:</strong> ${open}</span>` +
        `<span><strong>In Progress:</strong> ${inProg}</span>` +
        `<span><strong>Overdue:</strong> ${overdue}</span>` +
        `<span><strong>Verified Closed:</strong> ${closed} (${rate}%)</span>` +
        `<span><strong>Local Hash-Chain Log (WORM Planned):</strong> ${auditCount} entries</span>` +
        `<span><strong>Standard:</strong> ${preset.shortLabel} (${preset.hazardAnalysisTerm})</span>` +
        `<span><strong>Residency:</strong> ${residency}</span>`;
  }

  const regionPresetSelect = document.getElementById("regionPresetSelect");
  if (regionPresetSelect) {
    try {
      const savedRegion = localStorage.getItem("siteready_region_preset_v1");
      if (savedRegion) regionPresetSelect.value = savedRegion;
    } catch (_e) {}
    regionPresetSelect.addEventListener("change", () => {
      try { localStorage.setItem("siteready_region_preset_v1", regionPresetSelect.value); } catch (_e) {}
      renderPortfolioControlTower();
      const activePreset = getActiveRegionPreset();
      showToast("Region preset active: " + activePreset.label, "info");
    });
  }

  const dataResidencySelect = document.getElementById("dataResidencySelect");
  if (dataResidencySelect) {
    try {
      const savedRes = localStorage.getItem("siteready_residency_v1");
      if (savedRes) dataResidencySelect.value = savedRes;
    } catch (_e) {}
    dataResidencySelect.addEventListener("change", () => {
      try { localStorage.setItem("siteready_residency_v1", dataResidencySelect.value); } catch (_e) {}
      renderPortfolioControlTower();
      showToast("Data residency preference saved: " + dataResidencySelect.options[dataResidencySelect.selectedIndex].text, "info");
    });
  }
  renderPortfolioControlTower();

  function sanitizeAiOutputShape(raw) {
    const allowedPriorities = ["Critical", "High", "Medium", "Low"];
    const p = raw && allowedPriorities.includes(raw.priority) ? raw.priority : "Medium";
    const conf = raw && Number.isFinite(Number(raw.confidence)) ? Math.max(0, Math.min(100, Math.round(Number(raw.confidence)))) : 50;
    return Object.assign({}, raw || {}, {
      priority: p,
      confidence: conf,
      hazardCategory: String((raw && raw.hazardCategory) || "General Site Safety Hazard").slice(0, 120),
      suggestedAction: String((raw && raw.suggestedAction) || "").slice(0, 500),
      autoClosure: false,
      requiresHseApproval: true,
    });
  }

  // v100: Corner-case resilience helpers (corrupted localStorage recovery, emoji/punctuation fuzzing, low-confidence UI)
  function safeLoadJsonStorage(key, fallback, validator) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null || raw === undefined || raw === "") return fallback;
      const parsed = JSON.parse(raw);
      if (typeof validator === "function" && !validator(parsed)) {
        throw new Error("Invalid stored shape");
      }
      return parsed;
    } catch (_err) {
      try { localStorage.removeItem(key); } catch (_e) {}
      if (typeof showToast === "function") {
        showToast("Recovered from corrupted local data; safe defaults restored.", "info");
      }
      return fallback;
    }
  }

  function isInvalidHazardText(text) {
    const trimmed = String(text || "").trim();
    return !trimmed || !/[\p{L}\p{N}]/u.test(trimmed);
  }

  function isLowConfidenceOrEscalated(analysis) {
    if (!analysis || typeof analysis !== "object") return true;
    const rawConf = Number(analysis.confidence);
    const lowConf = Number.isFinite(rawConf) && (rawConf <= 1 ? rawConf < 0.6 : rawConf < 60);
    const unknownCat = /unknown/i.test(String(analysis.hazardCategory || ""));
    return Boolean(lowConf || analysis.requiresEscalation || unknownCat);
  }

 function renderLowConfidenceWarning(analysis) {
    const container = document.getElementById("aiResultCard") || document.getElementById("aiResultPanel");
    if (!container) return;
    let banner = document.getElementById("lowConfidenceWarningBanner");
    const flagged = isLowConfidenceOrEscalated(analysis);
    const approveBtn = document.getElementById("approveAiBtn") || document.getElementById("approveSuggestionBtn");
    if (flagged) {
      if (!banner) {
        banner = document.createElement("div");
        banner.id = "lowConfidenceWarningBanner";
        banner.setAttribute("role", "alert");
        banner.style.cssText = "margin:8px 0;padding:8px 12px;border-radius:8px;background:#fef3c7;border:1px solid #f59e0b;color:#78350f;font-size:12.5px;line-height:1.45;";
        container.prepend(banner);
      }
      banner.textContent = "Safety officer check needed: the AI is unsure, the topic is unclear, or an alert triggered. Check the site before creating a fix.";
      banner.classList.remove("hidden");
      if (approveBtn) {
        approveBtn.style.opacity = "0.78";
        approveBtn.style.borderStyle = "dashed";
      }
    } else {
      if (banner) banner.classList.add("hidden");
      if (approveBtn) {
        approveBtn.style.opacity = "";
        approveBtn.style.borderStyle = "";
      }
    }
    renderEmergencyStopWorkBanner(analysis);
  }
  
  // v101: Emergency / Stop-Work Banner & Single-File Offline Emergency Backup Export
  function renderEmergencyStopWorkBanner(analysis) {
    const container = document.getElementById("aiResultCard") || document.getElementById("aiResultPanel");
    if (!container) return;
    let banner = document.getElementById("emergencyStopWorkBanner");
    const isEmergency = Boolean(
      analysis &&
      (analysis.crisisEmergency ||
        (String(analysis.priority || analysis.severity || "").toLowerCase() === "critical" && analysis.requiresEscalation))
    );
    if (isEmergency) {
      if (!banner) {
        banner = document.createElement("div");
        banner.id = "emergencyStopWorkBanner";
        banner.className = "emergency-stopwork-banner";
        banner.setAttribute("role", "alert");
        container.prepend(banner);
      }
      banner.textContent = "🚨 EMERGENCY / STOP-WORK: Immediate HSE Officer & Site Evacuation Review Required";
      banner.classList.remove("hidden");
    } else if (banner) {
      banner.classList.add("hidden");
    }
  }

  function exportOfflineEmergencyBackup() {
    try {
      const payload = {
        exportedAt: new Date().toISOString(),
        regionId: getActiveRegionPreset().regionId,
        hazards: Array.isArray(hazards) ? hazards : [],
        correctiveActions: Array.isArray(correctiveActions) ? correctiveActions : [],
        auditEvents: Array.isArray(auditEvents) ? auditEvents : [],
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `siteready-emergency-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => {
        try { URL.revokeObjectURL(url); } catch (_e) {}
      }, 1000);
      showToast("Offline emergency backup downloaded (JSON).", "success");
    } catch (_err) {
      showToast("Could not generate offline backup right now.", "error");
    }
  }

  const exportOfflineBackupBtn = document.getElementById("exportOfflineBackupBtn");
  if (exportOfflineBackupBtn) {
    if (!isFeatureEnabled("offline_backup", true)) {
      exportOfflineBackupBtn.classList.add("hidden");
    }
    exportOfflineBackupBtn.addEventListener("click", () => {
      trackEvent("export_backup_clicked", { regionId: getActiveRegionPreset().regionId });
      exportOfflineEmergencyBackup();
    });
  }

  // v104: Observability (Zero-PII Client Error Monitoring, Funnel Analytics & Feature Flags)
  function isFeatureEnabled(featureName, defaultEnabled = true) {
    const cleanName = String(featureName || "").replace(/[^a-z0-9_-]/gi, "").toLowerCase();
    if (!cleanName) return Boolean(defaultEnabled);
    try {
      if (typeof window !== "undefined" && window.location && window.location.search) {
        const params = new URLSearchParams(window.location.search);
        const paramVal = params.get(`ff_${cleanName}`);
        if (paramVal === "0" || paramVal === "false") return false;
        if (paramVal === "1" || paramVal === "true") return true;
      }
    } catch (_e) {}
    try {
      const stored = localStorage.getItem(`siteready_ff_${cleanName}`);
      if (stored === "0" || stored === "false") return false;
      if (stored === "1" || stored === "true") return true;
    } catch (_e) {}
    return Boolean(defaultEnabled);
  }

  function trackEvent(eventName, metadata = {}) {
    const BLOCKED_KEYS = /^(email|phone|name|passport|eid|token|password|description|text|notes|hazard|location|details|prompt|input|output|body|message)$/i;
    const safeMeta = {};
    if (metadata && typeof metadata === "object") {
      Object.keys(metadata).forEach((k) => {
        if (BLOCKED_KEYS.test(k)) return;
        const val = metadata[k];
        safeMeta[k] = typeof val === "string" ? redactPiiForAi(val).slice(0, 120) : val;
      });
    }
    const record = {
      event: String(eventName || "unknown").slice(0, 64),
      ts: new Date().toISOString(),
      meta: safeMeta,
    };
    try {
      const prev = JSON.parse(localStorage.getItem("siteready_funnel_events_v1") || "[]");
      const next = Array.isArray(prev) ? prev.slice(-99) : [];
      next.push(record);
      localStorage.setItem("siteready_funnel_events_v1", JSON.stringify(next));
    } catch (_e) {}
    try {
      if (typeof window !== "undefined" && typeof window.gtag === "function" && navigator.onLine !== false) {
        window.gtag("event", record.event, safeMeta);
      }
    } catch (_e) {}
    return record;
  }

  function reportClientError(message, source) {
    const payload = JSON.stringify({
      message: redactPiiForAi(String(message || "Unexpected error").slice(0, 300)),
      version: "v104",
      source: String(source || "window").slice(0, 64),
      ts: new Date().toISOString(),
    });
    try {
      if (typeof window !== "undefined" && /^https?:$/.test(window.location.protocol) && navigator.onLine !== false) {
        if (typeof navigator.sendBeacon === "function") {
          navigator.sendBeacon("/api/log-error", new Blob([payload], { type: "application/json" }));
        } else if (typeof fetch === "function") {
          fetch("/api/log-error", { method: "POST", headers: { "Content-Type": "application/json" }, body: payload, keepalive: true }).catch(() => {});
        }
      }
    } catch (_e) {}
    if (typeof showToast === "function") {
      showToast("Something went wrong, but your local safety records are safe.", "info");
    }
  }

  function resolveGa4MeasurementId() {
    let raw = "";
    try {
      if (typeof window !== "undefined" && window.SITEREADY_CONFIG && window.SITEREADY_CONFIG.ga4MeasurementId) {
        raw = String(window.SITEREADY_CONFIG.ga4MeasurementId);
      } else if (typeof document !== "undefined") {
        const meta = document.querySelector('meta[name="siteready-ga4-id"]');
        if (meta && meta.content) raw = String(meta.content);
      }
      if (!raw && typeof localStorage !== "undefined") {
        raw = String(localStorage.getItem("siteready_ga4_id") || "");
      }
    } catch (_e) {}
    const id = raw.trim();
    return /^G-[A-Z0-9]{6,16}$/i.test(id) ? id : "";
  }

  (function initOptionalGa4() {
    const gaId = resolveGa4MeasurementId();
    if (!gaId || typeof window === "undefined" || typeof document === "undefined") return;
    if (!/^https?:$/.test(window.location.protocol) || navigator.onLine === false) return;
    if (document.querySelector('script[data-siteready-ga4="1"]')) return;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function gtag() { window.dataLayer.push(arguments); };
    window.gtag("js", new Date());
    window.gtag("config", gaId, {
      anonymize_ip: true,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    });
    const s = document.createElement("script");
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`;
    s.setAttribute("data-siteready-ga4", "1");
    document.head.appendChild(s);
  })();

  if (typeof window !== "undefined") {
    window.addEventListener("error", (ev) => {
      reportClientError(ev && ev.message ? ev.message : "Script error", "window.error");
    });
    window.addEventListener("unhandledrejection", (ev) => {
      const reason = ev && ev.reason ? (ev.reason.message || String(ev.reason)) : "Unhandled promise rejection";
      reportClientError(reason, "unhandledrejection");
    });
  }

  // v106: Universal Modal Focus Trap & Focus Return (Tab / Shift+Tab + restore focus on close)
  (function wireAccessibleModalFocusTrap() {
    if (typeof document === "undefined") return;
    let lastFocusedTrigger = null;
    const FOCUSABLE_SEL = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

    function getOpenOverlay() {
      const tour = document.getElementById("guidedTourOverlay");
      if (tour && !tour.classList.contains("hidden")) return tour;
      const openModals = Array.from(document.querySelectorAll(".modal-overlay.open:not(.hidden)"));
      return openModals.length ? openModals[openModals.length - 1] : null;
    }

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Tab") return;
      const overlay = getOpenOverlay();
      if (!overlay) return;
      const focusables = Array.from(overlay.querySelectorAll(FOCUSABLE_SEL)).filter((el) => {
        const s = window.getComputedStyle(el);
        return s.display !== "none" && s.visibility !== "hidden" && el.offsetParent !== null;
      });
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || !overlay.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !overlay.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
    });

    if (typeof MutationObserver === "function") {
      const observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
          const el = m.target;
          if (!el || !el.classList) continue;
          const isOpen = el.id === "guidedTourOverlay"
            ? !el.classList.contains("hidden")
            : (el.classList.contains("open") && !el.classList.contains("hidden"));
          if (isOpen) {
            if (document.activeElement && !el.contains(document.activeElement)) {
              lastFocusedTrigger = document.activeElement;
            }
          } else if (lastFocusedTrigger && typeof lastFocusedTrigger.focus === "function" && document.contains(lastFocusedTrigger)) {
            if (!getOpenOverlay()) {
              const targetToRestore = lastFocusedTrigger;
              lastFocusedTrigger = null;
              setTimeout(() => { try { targetToRestore.focus(); } catch (_e) {} }, 0);
            }
          }
        }
      });
      document.querySelectorAll(".modal-overlay, #guidedTourOverlay").forEach((node) => {
        observer.observe(node, { attributes: true, attributeFilter: ["class"] });
      });
    }
  })();

  // v107: Mobile Virtual-Keyboard Input Visibility & Manual Light/Dark Theme Toggle
  (function wireMobileKeyboardAndTheme() {
    if (typeof document === "undefined") return;
    document.addEventListener("focusin", (e) => {
      if (typeof window === "undefined" || window.innerWidth > 768) return;
      const t = e.target;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && t.closest(".modal-overlay, form")) {
        setTimeout(() => {
          try { t.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch (_e) {}
        }, 120);
      }
    });

    const themeBtn = document.getElementById("themeToggleBtn");
    function applySiteReadyTheme(mode) {
      const normalized = mode === "dark" ? "dark" : "light";
      document.documentElement.setAttribute("data-theme", normalized);
      if (themeBtn) {
        themeBtn.setAttribute("aria-pressed", String(normalized === "dark"));
        themeBtn.innerHTML = normalized === "dark"
          ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4l1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4m11.4-11.4l1.4-1.4"/></svg> Light Mode'
          : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/></svg> Dark Mode';
      }
    }

    let savedTheme = null;
    try { savedTheme = localStorage.getItem("siteready_theme"); } catch (_e) {}
    if (savedTheme === "dark") {
      applySiteReadyTheme("dark");
    } else {
      applySiteReadyTheme("light");
    }

    if (themeBtn) {
      themeBtn.addEventListener("click", () => {
        const current = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
        const next = current === "dark" ? "light" : "dark";
        try { localStorage.setItem("siteready_theme", next); } catch (_e) {}
        applySiteReadyTheme(next);
      });
    }

    // v108: Keep aria-current="page" synced on active sidebar navigation items
    const navLinks = Array.from(document.querySelectorAll(".nav-link[data-section]"));
    navLinks.forEach((btn) => {
      btn.addEventListener("click", () => {
        navLinks.forEach((el) => {
          if (el === btn) el.setAttribute("aria-current", "page");
          else el.removeAttribute("aria-current");
        });
      });
    });
  })();

  // v110: Region-Aware Sample Hazard Chips (Onboarding items 105, 106; Phase 2 Dubai default)
  function getRegionSampleHazards(regionId) {
    if (regionId === "us-osha") {
      return [
        { label: "Fall hazard (OSHA 1926.501)", text: "Missing guardrails on Level 4 deck edge, 12 ft drop without fall arrest (OSHA 1926.501)." },
        { label: "Electrical / LOTO (1926.405)", text: "Damaged 480V temporary wiring near Sector 4 panel without LOTO tag (OSHA 1926.405)." },
        { label: "Trenching (1926.651)", text: "Unshored 6 ft trench excavation near main access road with loose spoil pile (OSHA 1926.651)." },
      ];
    }
    if (regionId === "uae-adosh") {
      return [
        { label: "Exposed cable & PPE (ADOSH-SF)", text: "Exposed 400V electrical cable near Tower B generator, missing PPE (ADOSH-SF — clause to be verified)." },
        { label: "Unprotected edge (ADOSH-SF)", text: "Unprotected slab edge on Level 4 podium without guardrails or toe-board (ADOSH-SF — clause to be verified)." },
        { label: "Blocked exit (ADOSH-SF)", text: "Blocked emergency exit corridor on Ground Floor with stacked formwork (ADOSH-SF — clause to be verified)." },
      ];
    }
    return [
      { label: "Unprotected edge (Dubai Decree 19/2025)", text: "Unprotected podium slab edge on Level 4 without edge protection (Dubai Decree No. 19 of 2025)." },
      { label: "Exposed cable & PPE (Dubai DM)", text: "Exposed 400V electrical cable near Tower B generator, missing PPE (Dubai Municipality Code of Construction Safety Practice — clause to be verified)." },
      { label: "Crane lift readiness (Dubai DM)", text: "Tower B crane lift setup near pedestrian corridor — verify permit & rigging (Dubai Decree No. 19 of 2025)." },
    ];
  }

  (function wireHazardSampleChips() {
    const chipsEl = document.getElementById("hazardSampleChips");
    const descEl = document.getElementById("hazardDescription");
    if (!chipsEl || !descEl) return;

    function renderChips() {
      const hasText = Boolean((descEl.value || "").trim());
      if (hasText) {
        chipsEl.classList.add("hidden");
        return;
      }
      const preset = getActiveRegionPreset();
      const samples = getRegionSampleHazards(preset.regionId);
      chipsEl.textContent = "";
      samples.forEach((sample) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "hazard-sample-chip";
        btn.textContent = "+ " + sample.label;
        btn.addEventListener("click", () => {
          descEl.value = sample.text;
          descEl.dispatchEvent(new Event("input", { bubbles: true }));
          descEl.focus();
          renderChips();
        });
        chipsEl.appendChild(btn);
      });
      chipsEl.classList.remove("hidden");
    }

    descEl.addEventListener("input", renderChips);
    const regionSel = document.getElementById("regionPresetSelect");
    if (regionSel) regionSel.addEventListener("change", renderChips);
    renderChips();
  })();

  // v111: Global '?' keyboard shortcut to open Help (ignored inside text inputs/contenteditable)
  function shouldTriggerHelpShortcut(ev) {
    if (!ev || ev.key !== "?") return false;
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return false;
    const t = ev.target;
    if (t) {
      const tag = String(t.tagName || "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return false;
      if (t.isContentEditable || (typeof t.getAttribute === "function" && t.getAttribute("contenteditable") !== null && t.getAttribute("contenteditable") !== "false")) {
        return false;
      }
    }
    return true;
  }

  if (typeof document !== "undefined") {
    document.addEventListener("keydown", (ev) => {
      if (!shouldTriggerHelpShortcut(ev)) return;
      const helpBtn = document.getElementById("openHelpDrawerBtn");
      if (helpBtn) {
        ev.preventDefault();
        helpBtn.click();
      }
    });
  }

  // Feature branch: Compact Agentic Workflow UI wired to POST /api/agent with mandatory HITL HSE gate
  (function wireAutonomousAgentUi() {
    const goalInput = document.getElementById("autonomousGoalInput");
    const runBtn = document.getElementById("runAutonomousAgentBtn");
    const statusEl = document.getElementById("autonomousAgentStatus");
    const outputEl = document.getElementById("autonomousAgentOutput");
    if (!goalInput || !runBtn || !outputEl) return;

    function renderAgentResponse(data) {
      outputEl.textContent = "";

      const badgeRow = document.createElement("div");
      badgeRow.className = "ai-badge-row";
      const draftBadge = document.createElement("span");
      draftBadge.className = "ai-draft-badge";
      draftBadge.textContent = "AI-Generated Draft";
      badgeRow.appendChild(draftBadge);
      if (data.needs_human_approval) {
        const reviewBadge = document.createElement("span");
        reviewBadge.className = "ai-review-badge";
        reviewBadge.textContent = "Needs Human Review";
        badgeRow.appendChild(reviewBadge);
      }
      const tsSpan = document.createElement("span");
      tsSpan.className = "ai-output-timestamp";
      tsSpan.textContent = formatVisibleTimestamp(new Date());
      badgeRow.appendChild(tsSpan);
      outputEl.appendChild(badgeRow);

      const summaryP = document.createElement("p");
      summaryP.style.cssText = "margin:0;font-weight:600;line-height:1.45;";
      summaryP.textContent = String(data.summary || "Autonomous check completed.");
      outputEl.appendChild(summaryP);

      if (Array.isArray(data.clarifying_questions) && data.clarifying_questions.length) {
        const qBox = document.createElement("div");
        qBox.style.cssText = "padding:8px 10px;border-radius:8px;background:#eff6ff;border:1px solid #93c5fd;color:#1e3a8a;font-size:12.5px;";
        const qTitle = document.createElement("strong");
        qTitle.textContent = "Clarifying Questions:";
        qBox.appendChild(qTitle);
        const ul = document.createElement("ul");
        ul.style.cssText = "margin:4px 0 0 18px;padding:0;";
        data.clarifying_questions.forEach((q) => {
          const li = document.createElement("li");
          li.textContent = String(q);
          ul.appendChild(li);
        });
        qBox.appendChild(ul);
        outputEl.appendChild(qBox);
      }

      if (Array.isArray(data.plan) && data.plan.length) {
        const planDet = document.createElement("details");
        const planSum = document.createElement("summary");
        planSum.style.cssText = "cursor:pointer;font-weight:600;font-size:13px;";
        planSum.textContent = `Execution Plan (${data.plan.length} steps)`;
        planDet.appendChild(planSum);
        const ol = document.createElement("ol");
        ol.style.cssText = "margin:6px 0 0 18px;padding:0;font-size:12.5px;";
        data.plan.forEach((step) => {
          const li = document.createElement("li");
          li.textContent = String(step);
          ol.appendChild(li);
        });
        planDet.appendChild(ol);
        outputEl.appendChild(planDet);
      }

      if (Array.isArray(data.tool_trace) && data.tool_trace.length) {
        const traceDet = document.createElement("details");
        const traceSum = document.createElement("summary");
        traceSum.style.cssText = "cursor:pointer;font-weight:600;font-size:13px;";
        traceSum.textContent = `Tool Trace (${data.tool_trace.length} / 5 max steps)`;
        traceDet.appendChild(traceSum);
        const ul = document.createElement("ul");
        ul.style.cssText = "margin:6px 0 0 18px;padding:0;font-size:12.5px;";
        data.tool_trace.forEach((t) => {
          const li = document.createElement("li");
          const stepNum = t.stepNumber != null ? t.stepNumber : t.step;
          const dur = t.durationMs != null ? ` (${t.durationMs} ms)` : "";
          const permitInfo = t.tool === "check_permit_status" && t.output
            ? ` — ${t.output.permitType}: ${t.output.status}${t.output.isSampleData ? " (Sample Data)" : ""}`
            : "";
          li.textContent = `Step ${stepNum}: ${t.tool}${permitInfo}${dur}`;
          if (t.tool === "search_regulations" && t.output && Array.isArray(t.output.matches)) {
            t.output.matches.forEach((m) => {
              const citeUrl = /^OSHA/i.test(m.code)
                ? "https://www.osha.gov/laws-regs/regulations/standardnumber/1926"
                : /^DM-/i.test(m.code)
                  ? "https://dlp.dubai.gov.ae/Legislation%20Reference/2025/Decree%20No.%20(19)%20of%202025%20Concerning%20Safety%20in%20Construction%20Work.pdf"
                  : "https://www.adphc.gov.ae/-/media/Project/ADPHC/ADPHC/PDF/OSHAD-SF/Manuals/Manual-Eng.pdf";
              const sep = document.createTextNode(" · ");
              const link = document.createElement("a");
              link.href = citeUrl;
              link.target = "_blank";
              link.rel = "noopener noreferrer";
              link.textContent = m.code;
              link.style.cssText = "color:#06646f;text-decoration:underline;font-weight:600;";
              li.appendChild(sep);
              li.appendChild(link);
            });
          }
          ul.appendChild(li);
        });
        traceDet.appendChild(ul);
        outputEl.appendChild(traceDet);
      }

      const actions = Array.isArray(data.proposed_actions) ? data.proposed_actions : [];
      if (data.needs_human_approval || actions.length > 0) {
        const gate = document.createElement("div");
        gate.className = "autonomous-hitl-gate";
        const gateTitle = document.createElement("strong");
        gateTitle.textContent = "Mandatory HSE Officer Approval Required (autoClosure: false)";
        gate.appendChild(gateTitle);

        const primaryAction = actions[0] || { title: "Review proposed safety action", description: data.summary || "" };
        const descP = document.createElement("p");
        descP.style.cssText = "margin:6px 0;font-size:13px;";
        descP.textContent = `${primaryAction.title}: ${primaryAction.description}`;
        gate.appendChild(descP);

        const editBox = document.createElement("textarea");
        editBox.className = "form-input hidden";
        editBox.rows = 2;
        editBox.value = primaryAction.description || "";
        gate.appendChild(editBox);

        const btnRow = document.createElement("div");
        btnRow.className = "autonomous-hitl-actions";

        const approveBtn = document.createElement("button");
        approveBtn.type = "button";
        approveBtn.id = "autonomousApproveBtn";
        approveBtn.className = "btn-primary";
        approveBtn.textContent = "Approve";

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.id = "autonomousEditBtn";
        editBtn.className = "btn-outline-subtle";
        editBtn.textContent = "Edit";

        const rejectBtn = document.createElement("button");
        rejectBtn.type = "button";
        rejectBtn.id = "autonomousRejectBtn";
        rejectBtn.className = "btn-outline-subtle";
        rejectBtn.textContent = "Reject";

        approveBtn.addEventListener("click", () => {
          const finalDesc = (editBox.value || primaryAction.description || "").trim();
          trackEvent("hse_approved", { source: "autonomous_agent", regionId: getActiveRegionPreset().regionId });
          gate.textContent = `HSE Officer Approved (Open — requires manual on-site verification to close): ${finalDesc}`;
          showToast("Proposed action approved by HSE Officer (never auto-closed).", "success");
        });
        editBtn.addEventListener("click", () => {
          editBox.classList.remove("hidden");
          editBox.focus();
        });
        rejectBtn.addEventListener("click", () => {
          trackEvent("hse_rejected", { source: "autonomous_agent", regionId: getActiveRegionPreset().regionId });
          gate.textContent = "Proposed action rejected by HSE Officer. No action was created.";
          showToast("Proposed action rejected.", "info");
        });

        btnRow.appendChild(approveBtn);
        btnRow.appendChild(editBtn);
        btnRow.appendChild(rejectBtn);
        gate.appendChild(btnRow);
        outputEl.appendChild(gate);
      }

      const problemFooter = document.createElement("div");
      problemFooter.style.cssText = "display:flex;justify-content:flex-end;";
      const agentProblemBtn = document.createElement("button");
      agentProblemBtn.type = "button";
      agentProblemBtn.className = "btn-outline-subtle report-problem-btn";
      agentProblemBtn.style.cssText = "font-size:12px;min-height:36px;";
      agentProblemBtn.textContent = "Report a problem";
      agentProblemBtn.addEventListener("click", () => {
        if (typeof openAiProblemReporter === "function") openAiProblemReporter("Agent Command Center");
      });
      problemFooter.appendChild(agentProblemBtn);
      outputEl.appendChild(problemFooter);

      outputEl.classList.remove("hidden");
    }

    runBtn.addEventListener("click", async () => {
      const goal = (goalInput.value || "").trim();
      if (!goal) {
        if (statusEl) statusEl.textContent = "Please enter a safety goal or hazard description first.";
        goalInput.focus();
        return;
      }
      runBtn.disabled = true;
      if (statusEl) {
        statusEl.textContent = "";
        const sp = document.createElement("span");
        sp.className = "inline-spinner";
        sp.setAttribute("aria-hidden", "true");
        statusEl.appendChild(sp);
        statusEl.appendChild(document.createTextNode("Checking permits & regulations…"));
      }
      outputEl.textContent = "";
      const skel = document.createElement("div");
      skel.className = "skeleton-loader";
      skel.setAttribute("aria-hidden", "true");
      outputEl.appendChild(skel);
      outputEl.classList.remove("hidden");
      const slowAgentTimer = setTimeout(() => {
        if (statusEl) {
          statusEl.textContent = "";
          const sp2 = document.createElement("span");
          sp2.className = "inline-spinner";
          sp2.setAttribute("aria-hidden", "true");
          statusEl.appendChild(sp2);
          statusEl.appendChild(document.createTextNode("Still working... checking permits & regulations."));
        }
      }, 4000);
      try {
        const res = await fetch("/api/agent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            goal,
            regionId: getActiveRegionPreset().regionId,
            context: {
              site: (document.getElementById("autonomousSiteSelect")?.value || document.getElementById("profileSwitcher")?.value || "tower-b"),
            },
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          if (statusEl) statusEl.textContent = data.summary || "Could not complete autonomous check. Manual Safety Mode remains active.";
        } else {
          if (statusEl) statusEl.textContent = "Autonomous check complete — awaiting HSE Officer review.";
          renderAgentResponse(data);
          if (typeof recordMeasuredAgentRun === "function") recordMeasuredAgentRun(data);
          if (typeof appendAgentActivityFeed === "function") {
            appendAgentActivityFeed({
              tag: "Live Agent",
              text: data.summary || "Completed bounded agent check; queued for HSE review.",
              ts: formatVisibleTimestamp(new Date()),
            });
          }
        }
      } catch (_err) {
        if (statusEl) statusEl.textContent = "Autonomous agent endpoint is currently offline. Your local records remain safe in Manual Safety Mode.";
      } finally {
        clearTimeout(slowAgentTimer);
        runBtn.disabled = false;
      }
    });
  })();

  // Items 70-73 & 77: Delete All My Data, AI Training Opt-Out, Stored Memory Viewer & Problem Reporter
  async function deleteAllSiteReadyUserData(storageObj, authClient) {
    const store = storageObj || (typeof localStorage !== "undefined" ? localStorage : null);
    const removedKeys = [];
    if (store) {
      const keys = [];
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i);
        if (k && /^(siteready|hse_|site_ready)/i.test(k)) keys.push(k);
      }
      keys.forEach((k) => {
        try { store.removeItem(k); removedKeys.push(k); } catch (_e) {}
      });
    }
    let signedOutCloud = false;
    const sb = authClient || (typeof supabaseClient !== "undefined" ? supabaseClient : null);
    if (sb && sb.auth && typeof sb.auth.signOut === "function") {
      try { await sb.auth.signOut(); signedOutCloud = true; } catch (_e) {}
    }
    return {
      removedCount: removedKeys.length,
      signedOutCloud,
      cloudNotice: "All local browser data cleared. Any cloud-synced workspace data is handled per the Privacy Policy.",
    };
  }

  function openAiProblemReporter(sourceName) {
    const modal = document.getElementById("aiProblemModal");
    const srcLabel = document.getElementById("aiProblemSourceLabel");
    const statusEl = document.getElementById("aiProblemStatus");
    const detailsEl = document.getElementById("aiProblemDetails");
    if (!modal) return;
    modal.dataset.problemSource = String(sourceName || "AI Analysis");
    if (srcLabel) srcLabel.textContent = "Source: " + modal.dataset.problemSource;
    if (statusEl) { statusEl.textContent = ""; statusEl.classList.add("hidden"); }
    if (detailsEl) detailsEl.value = "";
    modal.classList.remove("hidden");
    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
    if (detailsEl) detailsEl.focus();
  }

  (function wirePrivacyMemoryAndProblemReporter() {
    // Item 71: AI Training Opt-Out toggle (default: opted out / true)
    const optOutEl = document.getElementById("aiTrainingOptOutToggle");
    if (optOutEl) {
      try {
        const saved = localStorage.getItem("siteready_ai_training_optout_v1");
        optOutEl.checked = saved === null ? true : saved !== "false";
      } catch (_e) { optOutEl.checked = true; }
      optOutEl.addEventListener("change", () => {
        try { localStorage.setItem("siteready_ai_training_optout_v1", String(optOutEl.checked)); } catch (_e) {}
        showToast(optOutEl.checked ? "AI Training Opt-Out enabled (default)." : "AI Training Opt-Out preference updated.", "info");
        renderStoredMemoryViewer();
      });
    }

    // Items 72-73: Stored Workspace Data & Agent Memory Viewer
    const listEl = document.getElementById("storedMemoryList");
    const previewEl = document.getElementById("storedMemoryPreview");
    function getMemoryCategories() {
      const allKeys = [];
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && /^(siteready|hse_)/i.test(k)) allKeys.push(k);
        }
      } catch (_e) {}
      const prefKeys = allKeys.filter((k) => /(theme|residency|region_preset|optout|lang|ff_)/i.test(k));
      const logKeys = allKeys.filter((k) => /(audit|agent|funnel|log|problem)/i.test(k) && !prefKeys.includes(k));
      const draftKeys = allKeys.filter((k) => !prefKeys.includes(k) && !logKeys.includes(k));
      return [
        { id: "drafts", label: "Drafts & Site Records", keys: draftKeys },
        { id: "agent", label: "Agent Execution Log & Telemetry", keys: logKeys },
        { id: "prefs", label: "Active Preferences", keys: prefKeys },
      ];
    }

    function renderStoredMemoryViewer() {
      if (!listEl) return;
      listEl.textContent = "";
      getMemoryCategories().forEach((cat) => {
        const row = document.createElement("div");
        row.className = "stored-memory-row";
        const info = document.createElement("span");
        info.textContent = `${cat.label}: ${cat.keys.length} item(s)`;
        const btns = document.createElement("div");
        btns.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";

        const inspectBtn = document.createElement("button");
        inspectBtn.type = "button";
        inspectBtn.className = "btn-outline-subtle";
        inspectBtn.style.cssText = "font-size:11.5px;min-height:32px;padding:4px 8px;";
        inspectBtn.textContent = "Inspect";
        inspectBtn.addEventListener("click", () => {
          if (!previewEl) return;
          const snapshot = {};
          cat.keys.forEach((k) => {
            try { snapshot[k] = redactPiiForAi(String(localStorage.getItem(k) || "").slice(0, 140)); } catch (_e) {}
          });
          previewEl.textContent = JSON.stringify(snapshot, null, 2);
          previewEl.classList.remove("hidden");
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn-outline-subtle";
        delBtn.style.cssText = "font-size:11.5px;min-height:32px;padding:4px 8px;";
        delBtn.textContent = cat.id === "prefs" ? "Reset Preferences" : "Delete Category";
        delBtn.addEventListener("click", () => {
          if (!window.confirm(`Clear ${cat.label} (${cat.keys.length} item(s)) from this browser?`)) return;
          cat.keys.forEach((k) => { try { localStorage.removeItem(k); } catch (_e) {} });
          if (previewEl) previewEl.classList.add("hidden");
          showToast(`${cat.label} cleared from this browser.`, "info");
          renderStoredMemoryViewer();
        });

        btns.appendChild(inspectBtn);
        btns.appendChild(delBtn);
        row.appendChild(info);
        row.appendChild(btns);
        listEl.appendChild(row);
      });
    }

    const memPanel = document.getElementById("storedMemoryPanel");
    if (memPanel) {
      memPanel.addEventListener("toggle", () => { if (memPanel.open) renderStoredMemoryViewer(); });
      renderStoredMemoryViewer();
    }

    // Item 70: Delete All My Data & Account
    const deleteAllBtn = document.getElementById("deleteAllMyDataBtn");
    const deleteStatusEl = document.getElementById("deleteAllDataStatus");
    if (deleteAllBtn) {
      deleteAllBtn.addEventListener("click", async () => {
        if (!window.confirm("Delete all SiteReady AI data stored in this browser (hazards, corrective actions, drafts, agent logs, and preferences) and sign out if signed in? This cannot be undone.")) {
          return;
        }
        const res = await deleteAllSiteReadyUserData();
        if (deleteStatusEl) {
          deleteStatusEl.textContent = `${res.cloudNotice} (${res.removedCount} local key(s) removed).`;
          deleteStatusEl.classList.remove("hidden");
        }
        renderStoredMemoryViewer();
        showToast("All local SiteReady AI data deleted.", "info");
      });
    }

    // Item 77: Report a problem modal wiring
    const reportHazardBtn = document.getElementById("reportAiProblemBtn");
    if (reportHazardBtn) {
      reportHazardBtn.addEventListener("click", () => openAiProblemReporter("AI Hazard Analysis"));
    }

    // Items 42 & 46: Instant "Analyzing..." feedback on #analyzeHazardBtn & >50ms skeleton helper
    const analyzeBtnEl = document.getElementById("analyzeHazardBtn");
    if (analyzeBtnEl) {
      analyzeBtnEl.addEventListener("click", () => {
        const tsEl = document.getElementById("aiResultTimestamp");
        if (tsEl) tsEl.textContent = formatVisibleTimestamp(new Date());
        const badge = document.getElementById("aiModeBadge");
        if (badge && !badge.querySelector(".inline-spinner")) {
          const sp = document.createElement("span");
          sp.className = "inline-spinner";
          sp.setAttribute("aria-hidden", "true");
          badge.textContent = "";
          badge.appendChild(sp);
          badge.appendChild(document.createTextNode("Analyzing…"));
        }
      });
    }

    // Items 21-24 & 26-27: Hazard Input Ergonomics (modal-only focus, auto-expand, Ctrl+Enter, empty-state button)
    const hazardDescEl = document.getElementById("hazardDescription");
    if (hazardDescEl) {
      function autoExpandDesc() {
        hazardDescEl.style.height = "auto";
        hazardDescEl.style.height = Math.min(220, Math.max(96, hazardDescEl.scrollHeight)) + "px";
      }
      const onDescUpdate = () => {
        autoExpandDesc();
        syncAnalyzeButtonEmptyState(hazardDescEl.value, analyzeBtnEl);
      };
      hazardDescEl.addEventListener("input", onDescUpdate);
      hazardDescEl.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && analyzeBtnEl) {
          e.preventDefault();
          analyzeBtnEl.click();
        }
      });
      syncAnalyzeButtonEmptyState(hazardDescEl.value, analyzeBtnEl);

      const openModalTrigger = document.getElementById("openModalBtn");
      if (openModalTrigger) {
        openModalTrigger.addEventListener("click", () => {
          setTimeout(() => {
            try { hazardDescEl.focus(); } catch (_e) {}
            syncAnalyzeButtonEmptyState(hazardDescEl.value, analyzeBtnEl);
          }, 60);
        });
      }
    }

    function renderWithSkeletonIfSlow(container, asyncWork) {
      if (!container || typeof asyncWork !== "function") return Promise.resolve();
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        container.textContent = "";
        const sk = document.createElement("div");
        sk.className = "skeleton-loader";
        sk.setAttribute("aria-hidden", "true");
        container.appendChild(sk);
      }, 50);
      return Promise.resolve()
        .then(asyncWork)
        .finally(() => {
          done = true;
          clearTimeout(timer);
        });
    }
    if (typeof window !== "undefined") {
      window.renderWithSkeletonIfSlow = renderWithSkeletonIfSlow;
      // Item 53: Clear offline / reconnected status toasts (CLS: 0)
      window.addEventListener("offline", () => {
        showToast("You are offline. AI analysis is paused.", "info");
      });
      window.addEventListener("online", () => {
        showToast("Reconnected. AI analysis is available.", "success");
      });
    }
    const probModal = document.getElementById("aiProblemModal");
    const closeProbBtn = document.getElementById("closeAiProblemModalBtn");
    const probForm = document.getElementById("aiProblemForm");
    function closeProbModal() {
      if (!probModal) return;
      probModal.classList.remove("open");
      probModal.classList.add("hidden");
      probModal.setAttribute("aria-hidden", "true");
    }
    if (closeProbBtn) closeProbBtn.addEventListener("click", closeProbModal);
    if (probModal) {
      probModal.addEventListener("click", (e) => { if (e.target === probModal) closeProbModal(); });
    }
    if (probForm) {
      probForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const cat = document.getElementById("aiProblemCategory")?.value || "other";
        const details = redactPiiForAi((document.getElementById("aiProblemDetails")?.value || "").trim());
        const source = probModal?.dataset.problemSource || "AI Analysis";
        const statusEl = document.getElementById("aiProblemStatus");
        const reportEntry = { message: `[${source}:${cat}] ${details}`, source: "problem_report", version: "v112", ts: new Date().toISOString() };
        try {
          const prev = JSON.parse(localStorage.getItem("siteready_problem_reports_v1") || "[]");
          prev.push(reportEntry);
          localStorage.setItem("siteready_problem_reports_v1", JSON.stringify(prev.slice(-50)));
        } catch (_e) {}
        try {
          if (typeof fetch === "function" && /^https?:$/.test(window.location.protocol) && navigator.onLine !== false) {
            await fetch("/api/log-error", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(reportEntry) });
          }
        } catch (_e) {}
        if (statusEl) {
          statusEl.textContent = "Thank you! Your PII-scrubbed problem report has been logged.";
          statusEl.classList.remove("hidden");
        }
        showToast("Thank you — problem report submitted.", "success");
      });
    }
  })();

  // v102: Human-readable API error messages & inline Retry AI Analysis control (no raw stack traces)
  function formatHumanApiError(status, payload) {
    const code = Number(status) || 0;
    const errKey = String((payload && payload.error) || "");
    if (code === 429 || errKey === "rate_limited" || errKey === "duplicate_submission") {
      return "Too many rapid requests right now. Please wait a moment and click Retry AI Analysis — or open Request a Pilot for higher team throughput. Your hazard report is safely saved locally.";
    }
    if (code === 413 || errKey === "payload_too_large") {
      return "This hazard report is slightly too large for the AI check (16 KB limit). Shorten the description or use Manual Safety Mode. Your report is saved locally.";
    }
    if (code === 502 || code === 503 || code === 504 || errKey === "timeout" || errKey === "upstream_error") {
      return "The AI safety service is temporarily busy or unreachable. Your hazard report is saved locally — you can click Retry AI Analysis or continue in Manual Safety Mode.";
    }
    return "Could not complete the AI check right now. Your hazard report is saved locally — click Retry AI Analysis or continue in Manual Safety Mode.";
  }

  // Items 21-24 & 26-27 helpers: Visible touchscreen timestamp & empty-input button state
  function formatVisibleTimestamp(dateObj = new Date()) {
    const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `Today at ${hh}:${mm}`;
  }

  function syncAnalyzeButtonEmptyState(text, btn) {
    if (!btn) return false;
    const isEmpty = !String(text || "").trim();
    if (btn.classList) btn.classList.toggle("is-empty-disabled", isEmpty);
    if (typeof btn.setAttribute === "function") btn.setAttribute("aria-disabled", String(isEmpty));
    return isEmpty;
  }

  // Phase 1 & Phase 2: Bounded Autonomy Overview — Activity Feed, Step Trace & Live-or-Sample Demo Flow
  function buildSampleAgentFlowResult(regionId) {
    const isUs = regionId === "us-osha";
    const isAdosh = regionId === "uae-adosh";
    return {
      isSampleDemo: true,
      needs_human_approval: true,
      autoClosure: false,
      stages: [
        "1. Report & Trigger: Unprotected Level 4 edge near Tower B hoist reported into Awaiting HSE Review",
        isUs
          ? "2. AI Triage & Policy Check: OSHA 29 CFR 1926.501 matched; working_at_height permit checked; guardrail CAPA drafted"
          : isAdosh
            ? "2. AI Triage & Policy Check: ADOSH-SF matched (clause to be verified); working_at_height permit checked; guardrail CAPA drafted"
            : "2. AI Triage & Policy Check: Dubai Decree No. (19) of 2025 matched; working_at_height permit checked; guardrail CAPA drafted",
        "3. Human HSE Approval: Queued for mandatory HSE Officer Approve / Edit / Reject sign-off (autoClosure: false)",
        "4. Action & Verified Closure: Assigned corrective action tracked until physical on-site HSE Officer Verified Closed sign-off",
      ],
      feedText: isUs
        ? "Sample Data: Detected unprotected Level 4 edge (OSHA 1926.501), drafted guardrail CAPA, and queued for Safety Manager sign-off."
        : isAdosh
          ? "Sample Data: Detected unprotected Level 4 edge (ADOSH-SF), drafted guardrail CAPA, and queued for HSE Officer sign-off."
          : "Sample Data: Detected unprotected Level 4 edge (Dubai Decree No. 19 of 2025), drafted guardrail CAPA, and queued for HSE Officer sign-off.",
    };
  }

  function appendAgentActivityFeed(entry) {
    const list = document.getElementById("agentActivityFeedList");
    if (!list || !entry) return;
    const li = document.createElement("li");
    li.className = "agent-feed-item";
    const meta = document.createElement("div");
    meta.style.cssText = "display:flex;justify-content:space-between;gap:8px;margin-bottom:2px;font-size:11.5px;color:#64748b;";
    const badge = document.createElement("strong");
    badge.textContent = String(entry.tag || "Agent");
    const ts = document.createElement("span");
    ts.className = "ai-output-timestamp";
    ts.textContent = String(entry.ts || formatVisibleTimestamp(new Date()));
    meta.appendChild(badge);
    meta.appendChild(ts);
    const body = document.createElement("div");
    body.textContent = String(entry.text || "");
    li.appendChild(meta);
    li.appendChild(body);
    list.prepend(li);
    while (list.children.length > 6) list.removeChild(list.lastChild);
  }

  function buildAgentFeedItemsFromRecords(hazardsList, actionsList, demoOn) {
    const scopedHazards = (Array.isArray(hazardsList) ? hazardsList : []).filter((h) => demoOn || !h.isDemo);
    const scopedActions = (Array.isArray(actionsList) ? actionsList : []).filter((a) => demoOn || !a.isDemo);
    const tag = demoOn ? "Demo Data" : "Workspace Record";
    const items = scopedHazards.slice(0, 4).map((h) => {
      const status = String(h.status || "Awaiting HSE Review");
      const nextStep = status === "Verified Closed"
        ? "Verified closed by HSE Officer."
        : "Review draft, approve corrective action, or verify closure on site.";
      return {
        tag,
        text: `${h.hazard || "Site hazard"} (${h.location || "Site"}) — What AI did: scrubbed PII, classified ${h.priority || "High"} priority & checked reference UAE rules. What's left for HSE Officer: ${nextStep}`,
        ts: h.reportedAt ? formatVisibleTimestamp(new Date(h.reportedAt)) : formatVisibleTimestamp(new Date()),
      };
    });
    if (items.length === 0 && scopedActions.length > 0) {
      scopedActions.slice(0, 2).forEach((a) => {
        items.push({
          tag,
          text: `${a.hazardDescription || "Corrective action"} — What AI did: drafted action & flagged ${a.priority || "High"} priority. What's left for HSE Officer: inspect fix and confirm Verified Closed.`,
          ts: formatVisibleTimestamp(new Date()),
        });
      });
    }
    return items;
  }

  function formatMonitorCycleFeedEntry(cycleResult, isDemoScope) {
    const queued = Number(cycleResult && cycleResult.followupsQueued) || 0;
    if (queued <= 0) return null;
    return {
      tag: isDemoScope ? "60s Monitor · Demo Data" : "60s Monitor · Live",
      text: `Detected ${queued} overdue/escalation trigger(s) and queued for mandatory HSE Officer review (autoClosure: false).`,
      ts: formatVisibleTimestamp(new Date()),
      isSampleData: Boolean(isDemoScope),
    };
  }

  (function wireBoundedAutonomyOverview() {
    const list = document.getElementById("agentActivityFeedList");
    if (list && list.children.length === 0) {
      const feedItems = buildAgentFeedItemsFromRecords(hazards, correctiveActions, !!demoModeOn);
      if (feedItems.length > 0) {
        feedItems.forEach((entry) => appendAgentActivityFeed(entry));
      } else {
        const emptyLi = document.createElement("li");
        emptyLi.className = "agent-feed-item";
        emptyLi.textContent = "Populates after hazards are reported and triaged — tap + Report New Hazard or Run Sandbox Simulation (Optional).";
        list.appendChild(emptyLi);
      }
    }

    const demoBtn = document.getElementById("runSampleAgentFlowBtn");
    const detailEl = document.getElementById("sampleAgentTraceDetail");
    const pills = Array.from(document.querySelectorAll("#sampleAgentTraceBox .sample-trace-pill"));
    if (demoBtn) {
      demoBtn.addEventListener("click", async () => {
        const preset = getActiveRegionPreset();
        const sampleGoal = "Tower B crane lift & Level 4 edge readiness check";
        const canCallLiveAgent = typeof fetch === "function" &&
          typeof window !== "undefined" &&
          /^https?:$/.test(window.location.protocol) &&
          navigator.onLine !== false &&
          aiMode === "live";

        if (canCallLiveAgent) {
          demoBtn.disabled = true;
          if (detailEl) detailEl.textContent = "Calling live /api/agent…";
          try {
            const res = await fetch("/api/agent", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ goal: sampleGoal, regionId: preset.regionId, context: { site: "tower-b", trigger: "demo_button" } }),
            });
            if (res.ok) {
              const data = await res.json();
              pills.forEach((p) => p.classList.add("is-done"));
              if (detailEl) detailEl.textContent = `Live /api/agent (${preset.shortLabel}): ${data.summary}`;
              if (typeof recordMeasuredAgentRun === "function") recordMeasuredAgentRun(data);
              appendAgentActivityFeed({
                tag: "Live Agent (/api/agent)",
                text: data.summary || "Live agent run completed; queued for HSE Officer approval.",
                ts: formatVisibleTimestamp(new Date()),
              });
              showToast("Live /api/agent flow complete — queued for HSE Officer approval.", "success");
              return;
            }
          } catch (_e) {
            // Fall through cleanly to labelled Sample Data run
          } finally {
            demoBtn.disabled = false;
          }
        }

        const flow = buildSampleAgentFlowResult(preset.regionId);
        pills.forEach((p) => p.classList.add("is-done"));
        if (detailEl) {
          detailEl.textContent = `Sample Data (Offline / No Live API Key): ${flow.stages.join(" → ")}`;
        }
        appendAgentActivityFeed({
          tag: "Sample Data",
          text: flow.feedText,
          ts: formatVisibleTimestamp(new Date()),
        });
        showToast("Sample Agent Flow complete (Sample Data) — queued for HSE Officer approval.", "info");
      });
    }
  })();

  // Phase 3: Impact Dashboard (no fabricated data; separates estimates & measured timings)
  const measuredAgentRuns = [];
  function recordMeasuredAgentRun(res) {
    if (!res || !Array.isArray(res.tool_trace)) return;
    const totalMs = res.tool_trace.reduce((s, x) => s + (Number(x && x.durationMs) || 0), 0);
    const m = String(res.summary || "").match(/estimatedManualMinutesSaved=(\d+)m/);
    measuredAgentRuns.push({ totalMs, estMin: m ? Number(m[1]) : Math.max(1, 45 - Math.ceil(totalMs / 60000)) });
    renderImpactDashboard();
  }
  function computeImpactMetrics(opts) {
    const cfg = opts || {};
    const hs = cfg.hazardsList || [], as = cfg.actionsList || [], logs = cfg.agentLogList || [], demoOn = !!cfg.demoOn, runs = cfg.runs || [];
    const liveH = hs.filter((h) => h && !h.isDemo), liveA = as.filter((a) => a && !a.isDemo);
    const scH = demoOn && !liveH.length ? hs.filter(Boolean) : liveH;
    const scA = demoOn && !liveA.length ? as.filter(Boolean) : liveA;
    const usingSampleScope = Boolean(demoOn && !liveH.length && scH.some((h) => h.isDemo));
    const hMap = new Map(scH.map((h) => [String(h.id || ""), h]));
    const deltas = [];
    scA.forEach((a) => {
      const h = hMap.get(String(a.hazardId || ""));
      const t0 = Date.parse((h && (h.createdAt || h.reportedAt)) || ""), t1 = Date.parse(a.approvedAt || a.createdAt || "");
      if (Number.isFinite(t0) && Number.isFinite(t1) && t1 >= t0) deltas.push((t1 - t0) / 60000);
    });
    const avgApprovalDisplay = deltas.length ? `${(deltas.reduce((s, v) => s + v, 0) / deltas.length).toFixed(1)} min` : "No data yet";
    const triagedCount = scH.filter((h) => Boolean(h.aiAnalyzed || h.aiCategory || h.analysisMode || h.suggestedAction || h.category)).length;
    const overdueFlagged = logs.filter((e) => e && !e.isDemo && (e.tool === "flagOverdueActions" || e.tool === "checkOverdueActions" || /overdue/i.test(String(e.summary || e.message || e.detail || "")))).length;
    const validRuns = runs.filter((r) => r && Number.isFinite(r.totalMs));
    return {
      usingSampleScope,
      avgApprovalDisplay,
      triagedCount,
      triagedDisplay: triagedCount > 0 ? String(triagedCount) : "No data yet",
      overdueFlagged,
      overdueDisplay: overdueFlagged > 0 ? String(overdueFlagged) : "No data yet",
      estimatedSavedDisplay: validRuns.length ? `${validRuns.reduce((s, r) => s + (Number(r.estMin) || 44), 0)} min saved (${validRuns.length})` : "No data yet",
      measuredDurationDisplay: validRuns.length ? `${Math.round(validRuns.reduce((s, r) => s + r.totalMs, 0) / validRuns.length)} ms avg (${validRuns.length})` : "No data yet",
    };
  }
  function renderImpactDashboard() {
    const avgEl = document.getElementById("impactAvgApprovalTime"), triEl = document.getElementById("impactAutoTriagedCount"), ovEl = document.getElementById("impactOverdueFlaggedCount");
    if (!avgEl || !triEl || !ovEl) return;
    const m = computeImpactMetrics({ hazardsList: hazards, actionsList: correctiveActions, agentLogList: typeof agentExecutionLog !== "undefined" ? agentExecutionLog : [], demoOn: !!demoModeOn, runs: measuredAgentRuns });
    const badge = document.getElementById("impactDataScopeBadge");
    if (badge) badge.textContent = m.usingSampleScope ? "Sample Site Impact" : "Pilot Impact Preview";
    avgEl.textContent = m.avgApprovalDisplay;
    const avgMeta = document.getElementById("impactAvgApprovalMeta");
    if (avgMeta) avgMeta.textContent = m.usingSampleScope && m.avgApprovalDisplay !== "No data yet" ? "Sample Data • from timestamps" : "Computed from real timestamps";
    triEl.textContent = m.triagedDisplay;
    const triMeta = document.getElementById("impactAutoTriagedMeta");
    if (triMeta) triMeta.textContent = m.usingSampleScope && m.triagedCount > 0 ? "Sample Data • AI/rule analyzed" : "AI or rule-engine analyzed";
    ovEl.textContent = m.overdueDisplay;
    const estEl = document.getElementById("impactEstimatedSaved"), measEl = document.getElementById("impactMeasuredDuration");
    if (estEl) estEl.textContent = m.estimatedSavedDisplay;
    if (measEl) measEl.textContent = m.measuredDurationDisplay;
  }

  // v114: Lightweight Product Landing View controller
  const LANDING_AR = {
    navUseCases: "لمن هذا التطبيق",
    navPricing: "الخطط",
    eyebrow: "وكيل ذكاء اصطناعي محكوم للأعمال · عمليات السلامة المهنية في الإنشاءات",
    heroTitle: "ارصد مخاطر الموقع بسرعة. واجعل مسؤول السلامة يعتمد كل إصلاح.",
    heroSub: "وكيل عمليات سلامة ذاتي لفرق البناء في الإمارات — يفرز المخاطر بالعربية والإنجليزية، ويجري فحوصات التصاريح واللوائح، ويراقب المخاطر المتأخرة، ويصعّد الحالات لاعتماد مسؤول السلامة البشري.",
    ctaPrimary: "جرّب العرض المباشر — بدون تسجيل",
    ctaSecondary: "جولة تفاعلية من 4 خطوات",
    openPreview: "افتح لوحة التحكم التفاعلية ←",
    videoTitle: "شاهد SiteReady AI أثناء العمل (أقل من 30 ثانية)",
    videoSub: "الإبلاغ ← فرز الوكيل الذاتي وفحص الأدوات ← اعتماد مسؤول السلامة المحكوم ← الإغلاق الموثّق.",
    examplesTitle: "أمثلة سريعة للمدخلات والنتائج",
    trustTitle: "مصمم للوضوح والاعتمادية (عرض تجريبي)",
    rolesTitle: "كيف يستخدم كل دور SiteReady AI",
    roleWorkers: "عمال الموقع",
    roleHse: "مسؤولو السلامة (HSE)",
    roleOps: "المديرون وأصحاب الأعمال",
    pricingTitle: "تقديرات التجربة والخطط المستقبلية"
  };
  const LANDING_EN = {};
  function localizeLandingView(lang) {
    const isAr = lang === "ar";
    document.querySelectorAll("#productLandingView [data-l-i18n]").forEach((el) => {
      const k = el.getAttribute("data-l-i18n");
      if (!LANDING_EN[k]) LANDING_EN[k] = el.textContent;
      el.textContent = isAr && LANDING_AR[k] ? LANDING_AR[k] : LANDING_EN[k];
    });
    const navDemo = document.getElementById("landingNavDemoBtn"), langBtn = document.getElementById("landingLangToggleBtn");
    if (navDemo) navDemo.textContent = isAr ? "العرض التفاعلي" : "Interactive Sandbox Demo";
    if (langBtn) langBtn.textContent = isAr ? "EN / عربي" : "عربي / EN";
  }
  (function wireProductLandingView() {
    if (!document.getElementById("productLandingView")) return;
    const enter = () => { document.body.classList.add("workspace-active"); syncActiveViewInert(true); try { window.scrollTo(0, 0); } catch (_e) {} if (typeof renderSummaryCards === "function") renderSummaryCards(); };
    const leave = () => { document.body.classList.remove("workspace-active"); syncActiveViewInert(false); try { window.scrollTo(0, 0); } catch (_e) {} };
    syncActiveViewInert(document.body.classList.contains("workspace-active"));
    const p = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
    if (p && (p.get("app") === "1" || p.get("demo") === "1")) enter();
    ["landingNavDemoBtn", "landingLaunchDemoBtn", "landingStripOpenBtn", "landingFallbackDemoBtn"].forEach((id) => { const b = document.getElementById(id); if (b) b.addEventListener("click", enter); });
    const backBtn = document.getElementById("backToLandingBtn"); if (backBtn) backBtn.addEventListener("click", leave);
    const lLang = document.getElementById("landingLangToggleBtn"); if (lLang) lLang.addEventListener("click", () => { const m = document.getElementById("languageToggleBtn"); if (m) m.click(); });
    [["landingDemoVideo", "landingVideoFallback"], ["landingModalVideo", "landingModalVideoFallback"]].forEach(([vid, fid]) => {
      const v = document.getElementById(vid), fb = document.getElementById(fid);
      if (!v || !fb) return;
      v.addEventListener("loadeddata", () => { v.classList.remove("hidden"); fb.classList.add("hidden"); });
      v.addEventListener("error", () => { v.classList.add("hidden"); fb.classList.remove("hidden"); });
    });
    const watchBtn = document.getElementById("landingWatchDemoBtn"), modal = document.getElementById("landingVideoModal");
    const closeVid = () => { if (!modal) return; modal.classList.remove("open"); modal.classList.add("hidden"); modal.setAttribute("aria-hidden", "true"); const mv = document.getElementById("landingModalVideo"); if (mv && mv.pause) mv.pause(); };
    if (watchBtn && modal) watchBtn.addEventListener("click", () => { modal.classList.remove("hidden"); modal.classList.add("open"); modal.setAttribute("aria-hidden", "false"); const mv = document.getElementById("landingModalVideo"); if (mv && mv.load) mv.load(); });
    const cBtn = document.getElementById("closeLandingVideoModalBtn"); if (cBtn) cBtn.addEventListener("click", closeVid);
    if (modal) modal.addEventListener("click", (e) => { if (e.target === modal) closeVid(); });
    const mOpen = document.getElementById("landingModalOpenAppBtn"); if (mOpen) mOpen.addEventListener("click", () => { closeVid(); enter(); });
  })();
  
  let activeRetryCountdownId = null;

  function startRetryCountdown(retryBtn, seconds, setIntervalFn = setInterval, clearIntervalFn = clearInterval) {
    if (activeRetryCountdownId !== null) {
      clearIntervalFn(activeRetryCountdownId);
      activeRetryCountdownId = null;
    }
    let remaining = Math.max(1, Math.min(120, Math.round(Number(seconds) || 30)));
    if (!retryBtn) return null;
    retryBtn.disabled = true;
    retryBtn.textContent = `Retry in ${remaining}s...`;
    activeRetryCountdownId = setIntervalFn(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearIntervalFn(activeRetryCountdownId);
        activeRetryCountdownId = null;
        retryBtn.disabled = false;
        retryBtn.textContent = "Retry AI Analysis";
      } else {
        retryBtn.textContent = `Retry in ${remaining}s...`;
      }
    }, 1000);
    return activeRetryCountdownId;
  }

  function renderAiErrorWithRetry(status, payload, onRetry) {
    const container = document.getElementById("aiResultCard") || document.getElementById("aiResultPanel");
    if (!container) return;
    let box = document.getElementById("aiErrorRetryBox");
    if (!box) {
      box = document.createElement("div");
      box.id = "aiErrorRetryBox";
      box.setAttribute("role", "status");
      box.setAttribute("aria-live", "polite");
      box.style.cssText = "margin:8px 0;padding:10px 12px;border-radius:8px;background:#fff7ed;border:1px solid #fdba74;color:#9a3412;font-size:12.5px;line-height:1.45;display:flex;flex-direction:column;gap:8px;";
      container.prepend(box);
    }
    if (activeRetryCountdownId !== null) {
      clearInterval(activeRetryCountdownId);
      activeRetryCountdownId = null;
    }
    box.textContent = "";
    const msg = document.createElement("span");
    msg.textContent = formatHumanApiError(status, payload);
    const retryBtn = document.createElement("button");
    retryBtn.type = "button";
    retryBtn.id = "retryAiAnalysisBtn";
    retryBtn.className = "btn-outline-subtle";
    retryBtn.style.minHeight = "44px";
    retryBtn.style.minWidth = "172px";
    retryBtn.style.fontVariantNumeric = "tabular-nums";
    retryBtn.textContent = "Retry AI Analysis";
    retryBtn.addEventListener("click", () => {
      if (retryBtn.disabled) return;
      if (activeRetryCountdownId !== null) {
        clearInterval(activeRetryCountdownId);
        activeRetryCountdownId = null;
      }
      box.classList.add("hidden");
      if (typeof onRetry === "function") onRetry();
    });
    box.appendChild(msg);
    box.appendChild(retryBtn);
    box.classList.remove("hidden");

    const isRateLimited = Number(status) === 429 || (payload && (payload.error === "rate_limited" || payload.error === "duplicate_submission"));
    if (isRateLimited) {
      const waitSec = Number(payload && payload.retryAfter) || 30;
      startRetryCountdown(retryBtn, waitSec);
    }
  }

  function openInfoTab(key) {
    const entry = INFO_CONTENT[key];
    if (!entry || !infoModal || !infoModalTitle || !infoModalBody) return;
    infoModalTitle.textContent = entry.title;
    infoModalBody.innerHTML = entry.html;
    const pricingCta = document.getElementById("pricingToPilotBtn");
    if (pricingCta) {
      pricingCta.addEventListener("click", () => openInfoTab("contact"));
    }
    const acceptTermsBtn = document.getElementById("acceptTermsBtn");
    if (acceptTermsBtn) {
      acceptTermsBtn.addEventListener("click", () => {
        infoModal.classList.remove("open");
        infoModal.classList.add("hidden");
      });
    }
    const form = document.getElementById("pilotInquiryForm");
    if (form) {
      form.addEventListener("submit", (ev) => {
        ev.preventDefault();
        const name = (document.getElementById("pilotNameInput")?.value || "").trim();
        const phone = (document.getElementById("pilotPhoneInput")?.value || "").trim();
        const company = (document.getElementById("pilotCompanyInput")?.value || "").trim();
        const email = (document.getElementById("pilotEmailInput")?.value || "").trim();
        const callbackTime = (document.getElementById("pilotCallbackTimeInput")?.value || "Anytime / WhatsApp Preferred").trim();
        const notes = (document.getElementById("pilotNotesInput")?.value || "").trim();
        const statusEl = document.getElementById("pilotInquiryStatus");
        const phoneDigits = phone.replace(/\D/g, "");
        if (!name || !company || !email || phoneDigits.length < 7) {
          const phoneEl = document.getElementById("pilotPhoneInput");
          if (phoneEl) phoneEl.setAttribute("aria-invalid", phoneDigits.length < 7 ? "true" : "false");
          if (statusEl) {
            statusEl.className = "field-help";
            statusEl.style.color = "#b91c1c";
            statusEl.textContent = phoneDigits.length < 7
              ? "Please enter a valid Work Phone / WhatsApp number (at least 7 digits) along with your name, company, and email."
              : "Please complete your Full Name, Work Phone / WhatsApp, Company, and Work Email.";
            statusEl.classList.remove("hidden");
          }
          return;
        }
        const phoneElOk = document.getElementById("pilotPhoneInput");
        if (phoneElOk) phoneElOk.removeAttribute("aria-invalid");
        if (statusEl) {
          statusEl.style.color = "";
          statusEl.className = "pilot-confirm-banner";
          statusEl.textContent = `Thank you, ${name}! Your callback request (${callbackTime}) has been prepared. We will contact you within 24 hours.`;
          statusEl.classList.remove("hidden");
        }
        form.reset();
        form.querySelectorAll("label, input, select, textarea, button[type='submit']").forEach((el) => el.classList.add("hidden"));
        const subject = encodeURIComponent(`SiteReady AI Pilot / Callback Request — ${company}`);
        const body = encodeURIComponent(
          `Name/Role: ${name}\nPhone/WhatsApp: ${phone}\nPreferred Callback Time: ${callbackTime}\nCompany/Trade: ${company}\nEmail: ${email}\nDetails: ${notes}`
        );
        window.location.href = `mailto:espinosac046@gmail.com?subject=${subject}&body=${body}`;
      });
    }
    const feedbackForm = document.getElementById("pilotFeedbackForm");
    if (feedbackForm) {
      feedbackForm.addEventListener("submit", (ev) => {
        ev.preventDefault();
        const text = (document.getElementById("pilotFeedbackText")?.value || "").trim();
        const statusEl = document.getElementById("pilotFeedbackStatus");
        try {
          const prev = JSON.parse(localStorage.getItem("siteready_pilot_feedback_v1") || "[]");
          prev.push({ text, at: new Date().toISOString() });
          localStorage.setItem("siteready_pilot_feedback_v1", JSON.stringify(prev));
        } catch (_e) {}
        if (statusEl) {
          statusEl.className = "pilot-confirm-banner";
          statusEl.textContent = "Thank you! Your feedback has been recorded.";
          statusEl.classList.remove("hidden");
        }
        feedbackForm.reset();
        feedbackForm.querySelectorAll("textarea, button[type='submit']").forEach((el) => el.classList.add("hidden"));
      });
    }
    infoModal.classList.remove("hidden");
    infoModal.classList.add("open");
  }

  document.querySelectorAll("[data-info-tab]").forEach((btn) => {
    btn.addEventListener("click", () => openInfoTab(btn.getAttribute("data-info-tab")));
  });
  if (closeInfoModalBtn && infoModal) {
    closeInfoModalBtn.addEventListener("click", () => {
      infoModal.classList.remove("open");
      infoModal.classList.add("hidden");
    });
    infoModal.addEventListener("click", (ev) => {
      if (ev.target === infoModal) {
        infoModal.classList.remove("open");
        infoModal.classList.add("hidden");
      }
    });
  }
  if (closeCmmsModalBtn && cmmsModal) {
    closeCmmsModalBtn.addEventListener("click", () => {
      cmmsModal.classList.remove("open");
      cmmsModal.classList.add("hidden");
    });
  }
  if (exportCmmsJsonBtn) {
    exportCmmsJsonBtn.addEventListener("click", () => {
      const connectorEl = document.getElementById("cmmsConnectorSelect");
      const connector = connectorEl ? connectorEl.value : "cmms";
      const payload = {
        connector,
        schemaVersion: "2026.1",
        exportedAt: new Date().toISOString(),
        workOrders: buildCmmsWorkOrders(correctiveActions),
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `siteready-${connector}-export.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`Downloaded ${connector.toUpperCase()} Work Orders JSON.`, "success");
    });
  }
  if (exportCmmsCsvBtn) {
    exportCmmsCsvBtn.addEventListener("click", () => {
      const rows = buildCmmsWorkOrders(correctiveActions);
      const cols = ["workOrderId", "assetLocation", "priority", "hazardDescription", "dueDate", "status", "verifiedBy", "closedAt"];
      const csv = [cols.join(",")].concat(rows.map((r) => cols.map((c) => `"${String(r[c] || "").replace(/"/g, '""')}"`).join(","))).join("\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "siteready-cmms-work-orders.csv";
      a.click();
      URL.revokeObjectURL(url);
      showToast("Downloaded CMMS Work Orders CSV.", "success");
    });
  }
  if (saveCmmsWebhookBtn && cmmsWebhookUrlInput) {
    saveCmmsWebhookBtn.addEventListener("click", () => {
      if (!requireAccess()) return;
      const url = cmmsWebhookUrlInput.value.trim();
      const consentEl = document.getElementById("cmmsWebhookConsentCheckbox");
      const gate = canConfigureOutboundUrl({
        cloudAuthed: isCloudAuthenticated(),
        companyRole: currentCompanyRole,
        siteRole: currentSiteRole,
        localGranted: accessGranted,
        localRole: appSettings.officerRole,
        consentConfirmed: !url || Boolean(consentEl && consentEl.checked),
      });
      if (!gate.allowed) {
        if (cmmsWebhookStatus) {
          cmmsWebhookStatus.textContent = gate.reason;
          cmmsWebhookStatus.classList.remove("hidden");
        }
        showToast(gate.reason, "error");
        return;
      }
      if (url) {
        const check = validateSafeOutboundHttpsUrl(url);
        if (!check.ok) {
          if (cmmsWebhookStatus) {
            cmmsWebhookStatus.textContent = check.reason;
            cmmsWebhookStatus.classList.remove("hidden");
          }
          showToast(check.reason, "error");
          return;
        }
      }
      try { localStorage.setItem(CMMS_WEBHOOK_KEY, url); } catch (_e) {}
      if (cmmsWebhookStatus) {
        cmmsWebhookStatus.textContent = url ? "Webhook URL saved locally." : "Webhook URL cleared.";
        cmmsWebhookStatus.classList.remove("hidden");
      }
    });
  }
  if (testCmmsWebhookBtn && cmmsWebhookUrlInput) {
    testCmmsWebhookBtn.addEventListener("click", async () => {
      if (!requireAccess()) return;
      const url = cmmsWebhookUrlInput.value.trim();
      const consentEl = document.getElementById("cmmsWebhookConsentCheckbox");
      const gate = canConfigureOutboundUrl({
        cloudAuthed: isCloudAuthenticated(),
        companyRole: currentCompanyRole,
        siteRole: currentSiteRole,
        localGranted: accessGranted,
        localRole: appSettings.officerRole,
        consentConfirmed: Boolean(consentEl && consentEl.checked),
      });
      if (!gate.allowed) {
        if (cmmsWebhookStatus) {
          cmmsWebhookStatus.textContent = gate.reason;
          cmmsWebhookStatus.classList.remove("hidden");
        }
        return;
      }
      const check = validateSafeOutboundHttpsUrl(url);
      if (!check.ok) {
        if (cmmsWebhookStatus) {
          cmmsWebhookStatus.textContent = check.reason;
          cmmsWebhookStatus.classList.remove("hidden");
        }
        return;
      }
      if (cmmsWebhookStatus) {
        cmmsWebhookStatus.textContent = "Sending test work order payload…";
        cmmsWebhookStatus.classList.remove("hidden");
      }
      try {
        const res = await fetch(check.url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ event: "siteready.cmms.test", workOrders: buildCmmsWorkOrders(correctiveActions).slice(0, 1) }),
        });
        if (cmmsWebhookStatus) {
          cmmsWebhookStatus.textContent = res.ok ? `Webhook test succeeded (HTTP ${res.status}).` : `Webhook responded HTTP ${res.status}.`;
        }
      } catch (err) {
        if (cmmsWebhookStatus) {
          cmmsWebhookStatus.textContent = "Webhook test failed: " + (err && err.message ? err.message : "Network/CORS error.");
        }
      }
    });
  }
  hseVerifyModal.addEventListener("click", (event) => {
    if (event.target === hseVerifyModal) closeHseVerifyModal();
  });

  /* --------------------------------------------------------------------------
     13. RESET DEMO CONFIRMATION MODAL (PRESERVES USER-CREATED RECORDS)
     -------------------------------------------------------------------------- */
  function openResetDemoModal() {
    const demoGate = canUseDemoSandboxControls({
      demoMode: !!demoModeOn,
      cloudAuthenticated: isCloudAuthenticated(),
      role: (appSettings && appSettings.officerRole) || "",
    });
    if (!demoGate.allowed) {
      showToast(demoGate.reason, "warning");
      return;
    }
    if (!requireAccess()) return;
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
  // ── Multi-user / multi-site isolation ──
  function loadProfiles() {
    try {
      const parsed = JSON.parse(localStorage.getItem(PROFILES_STORAGE_KEY) || "[]");
      if (Array.isArray(parsed)) return parsed;
    } catch (error) {
      // ignore
    }
    return [];
  }

  function rememberProfile(s) {
    const list = loadProfiles().filter((p) => !(p.siteId === s.siteId && p.inspectorId === s.inspectorId));
    list.unshift({ siteId: s.siteId, inspectorId: s.inspectorId, officerName: s.officerName, siteName: s.siteName });
    try { localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(list.slice(0, 20))); } catch (error) {}
  }

  // Human-readable site / inspector labels for the sidebar and profile picker (raw ids stay in storage)
  function friendlySiteLabel(s) {
    if (!s) return "Site";
    if (s.siteName && String(s.siteName).trim()) return String(s.siteName).trim();
    return s.siteId === "site-default" ? "Main site" : String(s.siteId || "Site");
  }

  function friendlyInspectorLabel(s) {
    if (!s) return "Officer";
    if (s.officerName && String(s.officerName).trim()) return String(s.officerName).trim();
    return s.inspectorId === "inspector-default" ? "Default officer" : String(s.inspectorId || "Officer");
  }

  function renderProfileSwitcher() {
    const badge = document.getElementById("profileBadge");
    const sel = document.getElementById("profileSwitcher");
    if (badge) {
      badge.textContent = "Site: " + friendlySiteLabel(appSettings) + " · Officer: " + friendlyInspectorLabel(appSettings);
      badge.title = "Site ID " + appSettings.siteId + " · Inspector ID " + appSettings.inspectorId;
    }
    if (!sel) return;
    profileList = loadProfiles();
    if (!profileList.some((p) => p.siteId === appSettings.siteId && p.inspectorId === appSettings.inspectorId)) {
      profileList.unshift({ siteId: appSettings.siteId, inspectorId: appSettings.inspectorId, officerName: appSettings.officerName, siteName: appSettings.siteName });
    }
    sel.innerHTML = profileList
      .map((p, i) => '<option value="' + i + '">' + escapeHtml(friendlyInspectorLabel(p)) + " — " + escapeHtml(friendlySiteLabel(p)) + "</option>")
      .join("");
    sel.value = String(profileList.findIndex((p) => p.siteId === appSettings.siteId && p.inspectorId === appSettings.inspectorId));
  }

  // Full isolation: save the outgoing user's workspace, drop their access session, load the incoming user's namespace only.
  // Q1 & Q8: Credential reset enforced; each profile must unlock independently.
  function switchWorkspace(nextSettings) {
    saveWorkspaceState();                 // still under the OUTGOING namespace
    accessGranted = false;                // access is per-session: the next user must enter the code (NEVER persisted)
    appSettings = nextSettings;
    saveSettings();
    rememberProfile(appSettings);

    hazards = loadHazards();
    correctiveActions = loadCorrectiveActions();
    hazardLogs = loadHazardLogs();
    auditEvents = [];
    try {
      const parsed = JSON.parse(localStorage.getItem(dataStorageKey("audit")) || "[]");
      if (Array.isArray(parsed)) auditEvents = parsed;
    } catch (error) {}

    resetAiAssistant();
    reloadAgentState();
    isDemoScenarioActive = false;
    const ws = loadWorkspaceState();
    lastAiAnalysis = ws.lastAiAnalysis || null;
    aiApprovalState = ws.aiApprovalState || "pending";
    approvedActionText = typeof ws.approvedActionText === "string" ? ws.approvedActionText : "";
    approvalRecordedAt = typeof ws.approvalRecordedAt === "string" ? ws.approvalRecordedAt : "";

    applySettingsToUi();
    populateSettingsForm();
    renderAccessStatus();
    renderProfileSwitcher();
    renderHazardsTable();
    renderCorrectiveActions();
    renderAnalytics();
    renderExecutionLog();
    renderSummaryCards();
  }

  const profileSwitcherEl = document.getElementById("profileSwitcher");
  if (profileSwitcherEl) {
    profileSwitcherEl.addEventListener("change", () => {
      const p = profileList[Number(profileSwitcherEl.value)];
      if (!p || (p.siteId === appSettings.siteId && p.inspectorId === appSettings.inspectorId)) return;
      switchWorkspace({
        ...appSettings,
        siteId: p.siteId,
        inspectorId: p.inspectorId,
        officerName: p.officerName || appSettings.officerName,
        siteName: p.siteName || appSettings.siteName,
      });
      showToast("Switched to " + p.siteId + " / " + p.inspectorId + ". Access is locked until the code is entered for this user.", "info");
    });
  }

  settingsForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!requireAccess()) return;
    if (isCloudAuthenticated() && !canApproveHseActions(true, currentCompanyRole, currentSiteRole, appSettings.officerRole)) {
      showToast("HSE Officer or Lead HSE Officer role required to modify workspace settings.", "error");
      return;
    }

    const nextSiteId = settingSiteId.value.trim() || "site-default";
    const nextInspectorId = settingInspectorId.value.trim() || "inspector-default";
    const nextSite = settingSiteName.value.trim();
    const nextOfficer = settingOfficerName.value.trim();
    const enteredAccessCode = settingAccessCode.value.trim();
    if (!demoModeOn && enteredAccessCode) {
      const codeCheck = validatePilotAccessCode(enteredAccessCode);
      if (!codeCheck.ok) {
        showToast(codeCheck.reason, "error");
        return;
      }
    }
    const nextAccessCode = demoModeOn ? (enteredAccessCode || "1234") : "";
    const roleState = getRoleControlState(isCloudAuthenticated(), currentCompanyRole, currentSiteRole);
    const nextRole = roleState.locked
      ? roleState.role
      : (ALLOWED_OFFICER_ROLES.indexOf(settingOfficerRole.value) !== -1 ? settingOfficerRole.value : "Site Supervisor");
    const highDays = Math.max(1, Number(slaHighDaysInput.value) || 1);
    const medDays = Math.max(1, Number(slaMediumDaysInput.value) || 3);
    const lowDays = Math.max(1, Number(slaLowDaysInput.value) || 7);

    if (!nextSite || !nextOfficer) {
      showToast("Please enter both an active site name and HSE officer name.", "error");
      return;
    }

    const nsChanged =
      appSettings.siteId !== nextSiteId || appSettings.inspectorId !== nextInspectorId;

    const nextSettings = {
      siteId: nextSiteId,
      inspectorId: nextInspectorId,
      siteName: nextSite,
      officerName: nextOfficer,
      officerRole: nextRole,
      siteAccessCode: nextAccessCode,
      slaHighDays: highDays,
      slaMediumDays: medDays,
      slaLowDays: lowDays,
    };

    if (nsChanged) {
      switchWorkspace(nextSettings);
      showToast(
        `Switched to ${nextSiteId} / ${nextInspectorId} — records loaded for this site & inspector only.`,
        "info"
      );
    } else {
      appSettings = nextSettings;
      saveSettings();
      applySettingsToUi();
      rememberProfile(appSettings);
      renderProfileSwitcher();
      showToast("Workspace settings saved locally in your browser.", "success");
    }
  });


  resetSettingsBtn.addEventListener("click", () => {
    if (!requireAccess()) return;
    appSettings = createDefaultSettings();
    saveSettings();
    applySettingsToUi();
    populateSettingsForm();
    // Reload the default site/inspector namespace.
    reloadAgentState();
    hazards = loadHazards();
    correctiveActions = loadCorrectiveActions();
    hazardLogs = loadHazardLogs();
    renderHazardsTable();
    renderCorrectiveActions();
    showToast("Workspace settings restored to defaults.", "info");
  });

  if (settingsExportCsvBtn) settingsExportCsvBtn.addEventListener("click", exportCorrectiveActionsCsv);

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
        // Manual lock button
        accessGranted = false;
        const cred = loadCredentialsForProfile(appSettings.siteId, appSettings.inspectorId);
        if (cred) {
          manualLockSession(cred);
          saveCredentialsForProfile(appSettings.siteId, appSettings.inspectorId, cred);
        }
        renderAccessStatus();
        recordAuditEvent("session_manually_locked", { siteId: appSettings.siteId, inspectorId: appSettings.inspectorId });
        showToast("Session locked. Enter the access code again to continue modifying site records.", "info");
      } else {
        openAccessCodeModal();
      }
    });
  }

  if (accessCodeConfirmBtn) {
    accessCodeConfirmBtn.addEventListener("click", async () => {
      const entered = accessCodeInput ? accessCodeInput.value.trim() : "";
      let cred = loadCredentialsForProfile(appSettings.siteId, appSettings.inspectorId);
      
      // First-time setup: create credential for this profile
      if (!cred) {
        if (!entered) {
          if (accessCodeError) {
            accessCodeError.classList.remove("hidden");
            accessCodeError.textContent = "Please enter an access code for this site and inspector.";
          }
          return;
        }
        cred = await createCredentialForProfile(appSettings.siteId, appSettings.inspectorId, entered);
        saveCredentialsForProfile(appSettings.siteId, appSettings.inspectorId, cred);
        unlockSession(cred);
        recordAuditEvent("credential_created_and_session_unlocked", {
          siteId: appSettings.siteId,
          inspectorId: appSettings.inspectorId,
        });
        accessGranted = true;
        closeAccessCodeModal();
        closeSignInModal();
        renderAccessStatus();
        renderCloudAuthStatus();
        showToast("Access unlocked. Code saved for this site/inspector profile. Session expires after 30 minutes of inactivity.", "success");
        return;
      }
      
      // Check if locked out
      if (isLockedOut(cred)) {
        const remainingMs = new Date(cred.lockoutUntil) - new Date();
        if (accessCodeError) {
          accessCodeError.classList.remove("hidden");
          accessCodeError.textContent = formatAccessCodeError(null, remainingMs);
        }
        recordAuditEvent("unlock_attempt_during_lockout", { siteId: appSettings.siteId, inspectorId: appSettings.inspectorId });
        return;
      }
      
      // Verify passcode against stored credential
      const isValid = await verifyPasscode(entered, cred.credentialHash, cred.credentialSalt);
      if (isValid) {
        unlockSession(cred);
        saveCredentialsForProfile(appSettings.siteId, appSettings.inspectorId, cred);
        accessGranted = true;
        closeAccessCodeModal();
        closeSignInModal();
        renderAccessStatus();
        renderCloudAuthStatus();
        recordAuditEvent("session_unlocked", { siteId: appSettings.siteId, inspectorId: appSettings.inspectorId });
        showToast("Access unlocked. Session expires after 30 minutes of inactivity or when you click 'Lock Session'.", "success");
      } else {
        const result = recordFailedAttempt(cred);
        saveCredentialsForProfile(appSettings.siteId, appSettings.inspectorId, cred);
        const lockMs = result.locked && cred.lockoutUntil ? (new Date(cred.lockoutUntil) - new Date()) : 0;
        const msg = formatAccessCodeError(result, lockMs);
        if (accessCodeError) {
          accessCodeError.classList.remove("hidden");
          accessCodeError.textContent = msg;
        }
        recordAuditEvent("failed_unlock_attempt", {
          siteId: appSettings.siteId,
          inspectorId: appSettings.inspectorId,
          attemptNumber: cred.failedAttempts,
          locked: result.locked,
        });
        showToast(msg, "error");
        if (accessCodeInput) accessCodeInput.focus();
      }
    });
  }

  const staySignedInBtn = document.getElementById("staySignedInBtn");
  if (staySignedInBtn) {
    staySignedInBtn.addEventListener("click", () => {
      const cred = loadCredentialsForProfile(appSettings.siteId, appSettings.inspectorId);
      if (cred && renewActiveSessionHeartbeat(cred)) {
        saveCredentialsForProfile(appSettings.siteId, appSettings.inspectorId, cred);
        showToast("Session extended for 30 minutes.", "success");
      }
    });
  }
  setInterval(() => {
    if (!accessGranted) return;
    const cred = loadCredentialsForProfile(appSettings.siteId, appSettings.inspectorId);
    const st = checkIdleSessionState(cred, Date.now());
    const warnEl = document.getElementById("sessionExpiryWarning");
    const countEl = document.getElementById("sessionExpiryCountdown");
    if (st.status === "warn") {
      if (countEl) {
        const sec = Math.max(1, Math.ceil(st.remainingMs / 1000));
        countEl.textContent = `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
      }
      if (warnEl) warnEl.classList.remove("hidden");
    } else if (st.status === "expired") {
      preserveActiveReviewDraftOnLock();
      accessGranted = false;
      if (warnEl) warnEl.classList.add("hidden");
      renderAccessStatus();
      showToast("Session locked after inactivity — your in-progress draft is preserved. Re-enter access code to resume.", "warning");
    } else if (warnEl) {
      warnEl.classList.add("hidden");
    }
  }, 5000);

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
  function setGuideVisibility(show, persist = true) {
    howToUseCard.classList.toggle("hidden", !show);
    if (persist) {
      try {
        localStorage.setItem("siteready.guideState", show ? "expanded" : "collapsed");
      } catch (e) {
        /* storage unavailable: guide still toggles for this session */
      }
    }
    toggleGuideBtn.classList.toggle("active-toggle", show);
    toggleGuideBtn.setAttribute("aria-expanded", String(show));
  }

  loadDemoBtn.addEventListener("click", loadDemoScenario);
  exportCsvBtn.addEventListener("click", exportCorrectiveActionsCsv);
  
  // Trigger Agent Demo (escalation cycle)
  const triggerAgentDemoBtn = document.getElementById("triggerAgentDemoBtn");
  if (triggerAgentDemoBtn) {
    triggerAgentDemoBtn.addEventListener("click", () => {
      const result = runAgentMonitoringCycle();
      renderAgentCommandCenter();
      showToast("Agent cycle executed. " + result.followupsQueued + " follow-up(s) queued for HSE review.", "success");
    });
  }
  
  toggleGuideBtn.addEventListener("click", () => {
    setGuideVisibility(howToUseCard.classList.contains("hidden"));
  });
  const openHelpDrawerBtn = document.getElementById("openHelpDrawerBtn");
  if (openHelpDrawerBtn) {
    openHelpDrawerBtn.addEventListener("click", () => {
      const willShow = howToUseCard.classList.contains("hidden");
      setGuideVisibility(willShow);
      openHelpDrawerBtn.setAttribute("aria-expanded", String(willShow));
    });
  }
  const openAdminDrawerBtn = document.getElementById("openAdminDrawerBtn");
  const closeAdminDrawerBtn = document.getElementById("closeAdminDrawerBtn");
  const adminDemoDrawer = document.getElementById("adminDemoDrawer");
  const adminDemoBackdrop = document.getElementById("adminDemoBackdrop");
  function setAdminDrawerOpen(open) {
    if (!adminDemoDrawer) return;
    adminDemoDrawer.classList.toggle("open", open);
    adminDemoDrawer.setAttribute("aria-hidden", String(!open));
    if (adminDemoBackdrop) adminDemoBackdrop.classList.toggle("hidden", !open);
    if (openAdminDrawerBtn) openAdminDrawerBtn.setAttribute("aria-expanded", String(open));
  }
  if (openAdminDrawerBtn) openAdminDrawerBtn.addEventListener("click", () => setAdminDrawerOpen(!adminDemoDrawer.classList.contains("open")));
  if (closeAdminDrawerBtn) closeAdminDrawerBtn.addEventListener("click", () => setAdminDrawerOpen(false));
  if (adminDemoBackdrop) adminDemoBackdrop.addEventListener("click", () => setAdminDrawerOpen(false));
  const filterAwaitingHseBtn = document.getElementById("filterAwaitingHseBtn");
  function focusAwaitingHseQueue(forceFilter) {
    if (typeof switchSection === "function" && activeSection !== "Overview" && activeSection !== "Corrective Actions") {
      switchSection("Overview");
    }
    const currentlyActive = filterAwaitingHseBtn && filterAwaitingHseBtn.getAttribute("aria-pressed") === "true";
    const active = typeof forceFilter === "boolean" ? forceFilter : !currentlyActive;
    if (filterAwaitingHseBtn) {
      filterAwaitingHseBtn.setAttribute("aria-pressed", String(active));
      filterAwaitingHseBtn.textContent = active ? "Showing Awaiting HSE (Clear)" : "Filter Awaiting HSE \u2192";
    }
    const tbody = document.getElementById("correctiveActionsBody");
    if (tbody) {
      tbody.querySelectorAll("tr").forEach((tr) => {
        const sel = tr.querySelector("select");
        const isAwaiting = sel ? sel.value === "Awaiting HSE Review" : /Awaiting HSE Review/i.test(tr.textContent || "");
        tr.style.display = active && !isAwaiting ? "none" : "";
      });
    }
    const actionsSec = document.getElementById("correctiveActionsSection") || document.getElementById("hazardReportsSection");
    if (actionsSec) actionsSec.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  if (filterAwaitingHseBtn) {
    filterAwaitingHseBtn.addEventListener("click", () => focusAwaitingHseQueue());
  }
  const awaitingHseKpiCard = document.getElementById("awaitingHseKpiCard");
  if (awaitingHseKpiCard) {
    awaitingHseKpiCard.addEventListener("click", () => focusAwaitingHseQueue(true));
    awaitingHseKpiCard.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        focusAwaitingHseQueue(true);
      }
    });
  }
  const openGovernanceModalBtn = document.getElementById("openGovernanceModalBtn");
  const closeGovernanceModalBtn = document.getElementById("closeGovernanceModalBtn");
  const governanceModal = document.getElementById("governanceModal");
  function openGovernanceModal() {
    if (!governanceModal) return;
    governanceModal.classList.remove("hidden");
    governanceModal.classList.add("open");
  }
  function closeGovernanceModal() {
    if (!governanceModal) return;
    governanceModal.classList.remove("open");
    governanceModal.classList.add("hidden");
  }
  if (openGovernanceModalBtn && governanceModal) {
    openGovernanceModalBtn.addEventListener("click", openGovernanceModal);
  }
  const toggleAccessCodeVisBtn = document.getElementById("toggleAccessCodeVisBtn");
  const settingAccessCodeEl = document.getElementById("settingAccessCode");
  if (toggleAccessCodeVisBtn && settingAccessCodeEl) {
    toggleAccessCodeVisBtn.addEventListener("click", () => {
      const show = settingAccessCodeEl.type === "password";
      settingAccessCodeEl.type = show ? "text" : "password";
      toggleAccessCodeVisBtn.textContent = show ? "Hide" : "Show";
      toggleAccessCodeVisBtn.setAttribute("aria-pressed", String(show));
    });
  }

  const createCompanyWorkspaceBtn = document.getElementById("createCompanyWorkspaceBtn");
  const newCompanyNameInput = document.getElementById("newCompanyNameInput");
  const companyOnboardingStatus = document.getElementById("companyOnboardingStatus");
  if (createCompanyWorkspaceBtn && newCompanyNameInput) {
    createCompanyWorkspaceBtn.addEventListener("click", async () => {
      const name = newCompanyNameInput.value.trim();
      if (name.length < 2) {
        if (companyOnboardingStatus) {
          companyOnboardingStatus.textContent = "Please enter a company or project name (at least 2 characters).";
          companyOnboardingStatus.classList.remove("hidden");
        }
        return;
      }
      if (!supabaseClient || !isCloudAuthenticated()) {
        if (companyOnboardingStatus) {
          companyOnboardingStatus.textContent = "Sign in to Supabase Cloud first to create a tenant workspace.";
          companyOnboardingStatus.classList.remove("hidden");
        }
        return;
      }
      createCompanyWorkspaceBtn.disabled = true;
      try {
        const { data, error } = await supabaseClient.rpc("create_company_workspace", { p_company_name: name });
        if (error) {
          if (companyOnboardingStatus) {
            companyOnboardingStatus.textContent = "Could not create workspace: " + (error.message || "Unknown error");
            companyOnboardingStatus.classList.remove("hidden");
          }
        } else if (data) {
          currentCompanyId = data;
          currentCompanyRole = "owner";
          newCompanyNameInput.value = "";
          const obBox = document.getElementById("companyOnboardingBox");
          if (obBox) obBox.classList.add("hidden");
          const invBox = document.getElementById("teamInviteBox");
          if (invBox) invBox.classList.remove("hidden");
          showToast(`Workspace "${name}" created! Cloud sync enabled.`, "success");
          await loadAndSyncCloudData();
          const tourModal = document.getElementById("workspaceTourModal");
          if (tourModal) {
            tourModal.classList.remove("hidden");
            tourModal.classList.add("open");
          }
        }
      } catch (err) {
        if (companyOnboardingStatus) {
          companyOnboardingStatus.textContent = "Error: " + (err && err.message ? err.message : "Network error");
          companyOnboardingStatus.classList.remove("hidden");
        }
      } finally {
        createCompanyWorkspaceBtn.disabled = false;
      }
    });
  }

  // ── Guided Tour Modal, Owner Team Invite & Safe Demo Data Reset ──
  const workspaceTourModal = document.getElementById("workspaceTourModal");
  const closeTourModalBtn = document.getElementById("closeTourModalBtn");
  const dismissTourBtn = document.getElementById("dismissTourBtn");
  const startGuidedTourBtn = document.getElementById("startGuidedTourBtn");
  function closeWorkspaceTour() {
    if (!workspaceTourModal) return;
    workspaceTourModal.classList.remove("open");
    workspaceTourModal.classList.add("hidden");
  }
  if (closeTourModalBtn) closeTourModalBtn.addEventListener("click", closeWorkspaceTour);
  if (dismissTourBtn) dismissTourBtn.addEventListener("click", closeWorkspaceTour);
  if (workspaceTourModal) {
    workspaceTourModal.addEventListener("click", (e) => { if (e.target === workspaceTourModal) closeWorkspaceTour(); });
  }
  if (startGuidedTourBtn) {
    startGuidedTourBtn.addEventListener("click", () => {
      closeWorkspaceTour();
      const reportBtn = document.getElementById("openModalBtn");
      if (reportBtn) { reportBtn.focus(); reportBtn.click(); }
    });
  }

  const sendTeamInviteBtn = document.getElementById("sendTeamInviteBtn");
  const inviteEmailInput = document.getElementById("inviteEmailInput");
  const inviteRoleSelect = document.getElementById("inviteRoleSelect");
  const teamInviteStatus = document.getElementById("teamInviteStatus");
  if (sendTeamInviteBtn && inviteEmailInput && inviteRoleSelect) {
    sendTeamInviteBtn.addEventListener("click", async () => {
      const email = inviteEmailInput.value.trim();
      const role = inviteRoleSelect.value;
      if (!email || !email.includes("@")) {
        if (teamInviteStatus) { teamInviteStatus.textContent = "Enter a valid teammate email address."; teamInviteStatus.classList.remove("hidden"); }
        return;
      }
      if (!supabaseClient || !currentCompanyId || currentCompanyRole !== "owner") {
        if (teamInviteStatus) { teamInviteStatus.textContent = "Only signed-in workspace owners can send team invites."; teamInviteStatus.classList.remove("hidden"); }
        return;
      }
      sendTeamInviteBtn.disabled = true;
      try {
        const { data, error } = await supabaseClient.rpc("invite_company_member", { p_company_id: currentCompanyId, p_email: email, p_role: role });
        if (error) {
          if (teamInviteStatus) { teamInviteStatus.textContent = "Invite note: " + (error.message || "Run multi_tenant_rls.sql in Supabase to enable RPC invites."); teamInviteStatus.classList.remove("hidden"); }
        } else {
          inviteEmailInput.value = "";
          if (teamInviteStatus) {
            teamInviteStatus.textContent = data === "added"
              ? `Added ${email} as ${role}.`
              : `${email} has not signed up yet — ask them to sign in at sitereadyai.vercel.app first, then re-invite.`;
            teamInviteStatus.classList.remove("hidden");
          }
        }
      } finally {
        sendTeamInviteBtn.disabled = false;
      }
    });
  }

  const resetDemoDataSafeBtn = document.getElementById("resetDemoDataSafeBtn");
  if (resetDemoDataSafeBtn) {
    resetDemoDataSafeBtn.addEventListener("click", () => {
      if (isCloudAuthenticated() && currentCompanyId) {
        if (!window.confirm("You are signed into a production company workspace. Resetting demo records only restores local sample data and will NOT delete cloud company records. Continue?")) {
          return;
        }
      }
      if (typeof demoModeOn !== "undefined") demoModeOn = true;
      hazards = getDefaultHazards();
      correctiveActions = getDefaultActions();
      saveHazards();
      saveCorrectiveActions();
      renderHazardsTable();
      renderCorrectiveActions();
      renderSummaryCards();
      showToast("Local demo data restored cleanly.", "success");
    });
  }

  // ── Privacy-Safe URL Invite Pre-Fill (?name=&company=&site=&role=) & Returning Profile ──
  const INVITE_PROFILE_KEY = "siteready_invite_profile_v1";
  function sanitizeInviteParam(val, maxLen) {
    return String(val || "").replace(/[<>"'`\r\n]/g, "").trim().slice(0, maxLen || 80);
  }
  function applyInviteQueryPrefill() {
    let profile = null;
    try {
      const saved = localStorage.getItem(INVITE_PROFILE_KEY);
      if (saved) profile = JSON.parse(saved);
    } catch (_e) {}
    const params = new URLSearchParams(window.location.search || "");
    const qName = sanitizeInviteParam(params.get("name"), 80);
    const qCompany = sanitizeInviteParam(params.get("company"), 100);
    const qSite = sanitizeInviteParam(params.get("site"), 80);
    const qRoleRaw = sanitizeInviteParam(params.get("role"), 30).toLowerCase();
    const roleMap = {
      hse: "Lead HSE Officer",
      owner: "Site Operations Owner",
      inspector: "HSE Inspector",
      viewer: "Site Viewer",
    };
    if (qName || qCompany || qSite || qRoleRaw) {
      profile = {
        name: qName || (profile && profile.name) || "",
        company: qCompany || (profile && profile.company) || "",
        site: qSite || (profile && profile.site) || "",
        role: roleMap[qRoleRaw] || (profile && profile.role) || "",
      };
      try { localStorage.setItem(INVITE_PROFILE_KEY, JSON.stringify(profile)); } catch (_e) {}
      if (window.history && typeof window.history.replaceState === "function") {
        window.history.replaceState(null, "", window.location.pathname + (window.location.hash || ""));
      }
    }
    if (!profile) return;
    if (profile.name && typeof appSettings !== "undefined") {
      appSettings.officerName = profile.name;
      const officerNameEl = document.getElementById("sidebarOfficerName");
      if (officerNameEl) officerNameEl.textContent = profile.name;
    }
    if (profile.role && typeof appSettings !== "undefined") {
      appSettings.officerRole = profile.role;
    }
    if (profile.company) {
      const newCompInput = document.getElementById("newCompanyNameInput");
      if (newCompInput && !newCompInput.value) newCompInput.value = profile.company;
      if (typeof appSettings !== "undefined") appSettings.siteName = profile.site ? `${profile.company} — ${profile.site}` : profile.company;
    }
    const tourTitleEl = document.getElementById("workspaceTourTitle");
    if (tourTitleEl && profile.name) {
      tourTitleEl.textContent = profile.company
        ? `Welcome, ${profile.name} · ${profile.company}`
        : `Welcome, ${profile.name}`;
    }
  }
  applyInviteQueryPrefill();
  if (closeGovernanceModalBtn && governanceModal) {
    closeGovernanceModalBtn.addEventListener("click", closeGovernanceModal);
  }
  if (governanceModal) {
    governanceModal.addEventListener("click", (e) => {
      if (e.target === governanceModal) closeGovernanceModal();
    });
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (governanceModal && governanceModal.classList.contains("open")) closeGovernanceModal();
      if (infoModal && infoModal.classList.contains("open")) {
        infoModal.classList.remove("open");
        infoModal.classList.add("hidden");
      }
      if (cmmsModal && cmmsModal.classList.contains("open")) {
        cmmsModal.classList.remove("open");
        cmmsModal.classList.add("hidden");
      }
    }
  });
  async function triggerStartCleanPilot() {
    if (!window.confirm("Start Clean Pilot Mode? Sample demo records will be hidden so you can log real site hazards. You can restore demo data anytime in Admin / Demo.")) return;
    if (!isCloudAuthenticated()) {
      const customCode = window.prompt(
        "Set a custom HSE Approval Access Code for Clean Pilot (minimum 6 characters; default codes like 1234, 0000, 1111 are rejected):",
        ""
      );
      if (customCode === null) return;
      const check = validatePilotAccessCode(customCode);
      if (!check.ok) {
        showToast(check.reason, "error");
        return;
      }
      const cred = await createCredentialForProfile(appSettings.siteId, appSettings.inspectorId, customCode.trim());
      saveCredentialsForProfile(appSettings.siteId, appSettings.inspectorId, cred);
      appSettings.siteAccessCode = "";
      saveSettings();
      recordAuditEvent("clean_pilot_credential_set", { siteId: appSettings.siteId, inspectorId: appSettings.inspectorId });
    }
    if (demoModeOn && typeof demoModeToggleBtn !== "undefined" && demoModeToggleBtn) {
      demoModeToggleBtn.click();
    } else {
      demoModeOn = false;
      try { localStorage.setItem(DEMO_MODE_KEY, "off"); } catch (e) {}
      if (typeof renderAll === "function") renderAll();
    }
    renderAccessStatus();
    setAdminDrawerOpen(false);
    showToast("Clean Pilot Mode active — custom access code saved and sample data hidden.", "success");
  }
  const startCleanPilotBtn = document.getElementById("startCleanPilotBtn");
  const startCleanPilotDrawerBtn = document.getElementById("startCleanPilotDrawerBtn");
  const restoreDemoDataBtn = document.getElementById("restoreDemoDataBtn");
  if (startCleanPilotBtn) startCleanPilotBtn.addEventListener("click", triggerStartCleanPilot);
  if (startCleanPilotDrawerBtn) startCleanPilotDrawerBtn.addEventListener("click", triggerStartCleanPilot);
  const logSearchInput = document.getElementById("logSearchInput");
  const logTypeFilter = document.getElementById("logTypeFilter");
  function applyExecutionLogFilter() {
    const container = document.getElementById("executionLogContainer");
    if (!container) return;
    const q = (logSearchInput && logSearchInput.value || "").trim().toLowerCase();
    const t = (logTypeFilter && logTypeFilter.value || "all").toLowerCase();
    Array.from(container.children).forEach((row) => {
      const txt = (row.textContent || "").toLowerCase();
      const matchQ = !q || txt.includes(q);
      const matchT = t === "all" || txt.includes(t);
      row.style.display = matchQ && matchT ? "" : "none";
    });
  }
  if (logSearchInput) logSearchInput.addEventListener("input", applyExecutionLogFilter);
  if (logTypeFilter) logTypeFilter.addEventListener("change", applyExecutionLogFilter);
  if (restoreDemoDataBtn) {
    restoreDemoDataBtn.addEventListener("click", () => {
      if (!demoModeOn && typeof demoModeToggleBtn !== "undefined" && demoModeToggleBtn) {
        demoModeToggleBtn.click();
      }
      setAdminDrawerOpen(false);
      showToast("Demo data restored for evaluation.", "info");
    });
  }
  closeGuideBtn.addEventListener("click", () => setGuideVisibility(false));
  // Restore guide state: expanded on first visit (unset), otherwise as last left
  let storedGuideState = null;
  try {
    storedGuideState = localStorage.getItem("siteready.guideState");
  } catch (e) {
    storedGuideState = null;
  }
  // First visit shows the guide; any later visit starts collapsed unless the user chose "expanded"
  let guideVisited = false;
  try {
    guideVisited = localStorage.getItem("siteready.guideVisited") === "1";
    localStorage.setItem("siteready.guideVisited", "1");
  } catch (e) {
    guideVisited = false;
  }
  setGuideVisibility(resolveGuideDefault(storedGuideState, guideVisited), false);

  // Demo Mode switch + compact demo-tools popover (UI only; no data changes)
  const demoModeToggleBtn = document.getElementById("demoModeToggleBtn");
  const demoPanelBtn = document.getElementById("demoPanelBtn");
  const demoPanel = document.getElementById("demoPanel");
  if (demoModeToggleBtn) {
    demoModeToggleBtn.addEventListener("click", () => {
      demoModeOn = !demoModeOn;
      if (!demoModeOn && demoPanel) demoPanel.classList.add("hidden");
      renderDemoMode();
    });
  }
  if (demoPanelBtn && demoPanel) {
    demoPanelBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      const open = demoPanel.classList.contains("hidden");
      demoPanel.classList.toggle("hidden", !open);
      demoPanelBtn.setAttribute("aria-expanded", String(open));
    });
    document.addEventListener("click", (event) => {
      if (!demoPanel.classList.contains("hidden") && !demoPanel.contains(event.target)) {
        demoPanel.classList.add("hidden");
        demoPanelBtn.setAttribute("aria-expanded", "false");
      }
    });
  }
  renderDemoMode();

  // Language toggle
  const languageToggleBtn = document.getElementById("languageToggleBtn");
  if (languageToggleBtn) {
    languageToggleBtn.addEventListener("click", () => {
      const newLang = currentLanguage === "en" ? "ar" : "en";
      setLanguage(newLang);
      updateUILanguage();
      showToast(newLang === "ar" ? "تم تبديل اللغة إلى العربية" : "Language switched to English", "info");
    });
  }

  document.getElementById("closeHazardDetailBtn").addEventListener("click", closeHazardDetail);
  document.getElementById("hazardDetailBody").addEventListener("click", (event) => {
    const analyzeBtn = event.target.closest(".js-detail-analyze");
    if (analyzeBtn) {
      const id = analyzeBtn.getAttribute("data-hazard-id");
      const rowBtn = tableBody.querySelector(".js-analyze-from-row[data-hazard-id=\"" + id + "\"]");
      closeHazardDetail();
      if (rowBtn) rowBtn.click();
      else showToast("Clear table filters to analyze this hazard.", "info");
      return;
    }
    if (event.target.closest(".js-detail-actions")) {
      closeHazardDetail();
      switchSection("Corrective Actions");
      return;
    }
    const noteAddBtn = event.target.closest(".js-note-add");
    if (noteAddBtn) {
      if (!requireAccess()) return;
      const hazard = hazards.find((h) => h.id === noteAddBtn.getAttribute("data-hazard-id"));
      if (!hazard) return;
      const input = document.querySelector("#hazardDetailBody .js-note-input");
      const result = addHazardNoteToList(
        hazard.notes,
        input ? input.value : "",
        appSettings.officerName || "HSE Officer",
        new Date().toISOString(),
        "nt-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8)
      );
      if (!result.ok) {
        showToast(result.reason === "limit" ? "This hazard already has the maximum number of notes." : "Please write a note before adding.", "error");
        return;
      }
      hazard.notes = result.notes;
      saveHazards();
      openHazardDetail(hazard.id);
      showToast("Review note added.", "success");
    }
  });
  document.getElementById("hazardDetailOverlay").addEventListener("click", closeHazardDetail);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeHazardDetail();
  });

  openModalBtn.addEventListener("click", openModal);
  closeModalBtn.addEventListener("click", closeModal);
  cancelModalBtn.addEventListener("click", closeModal);
  const discardDraftBtn = document.getElementById("discardDraftBtn");
  if (discardDraftBtn) discardDraftBtn.addEventListener("click", () => {
    if (!requireAccess()) return;
    clearHazardDraft();
    closeModal();
    showToast("Draft discarded.", "info");
  });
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
  const AI_ENDPOINT_DEFAULT = "/.netlify/functions/analyze";  // same-origin (Netlify deploy)
  // Production Netlify function, used when the app is served from GitHub Pages. Set this to your deployed URL.
  const AI_ENDPOINT_PRODUCTION = "https://sitereadyai.vercel.app/api/analyze";  // live HTTPS default for GitHub Pages
  const AI_ENDPOINT_KEY = "siteready_ai_endpoint";

  const AI_TIMEOUT_MS = 8000;
  const MAX_AUTO_AI_RETRIES = 2; // automatic retries when back online; never loops
  const SIM_AI_OFFLINE_KEY = "siteready_sim_ai_offline";

  // AI_FAIL_HELPERS_START
  // Pure: validate an external outbound https:// URL (blocks http, credentials, localhost, private/link-local IPs).
  function validateSafeOutboundHttpsUrl(rawUrl) {
    const value = String(rawUrl || "").trim();
    if (!value) return { ok: false, url: "", reason: "Enter a valid HTTPS URL first." };
    let parsed = null;
    try { parsed = new URL(value); } catch (e) { return { ok: false, url: "", reason: "AI endpoint URL is invalid" }; }
    if (parsed.protocol !== "https:") return { ok: false, url: "", reason: "Endpoint must use https://" };
    if (parsed.username || parsed.password) return { ok: false, url: "", reason: "URL credentials are not allowed" };
    if (parsed.port && parsed.port !== "443") return { ok: false, url: "", reason: "Non-standard ports are not allowed" };
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (
      !host ||
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host === "::1" ||
      host === "0:0:0:0:0:0:0:1" ||
      host.startsWith("fe80:") ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host === "0.0.0.0"
    ) {
      return { ok: false, url: "", reason: "Local, loopback, or internal hosts are blocked" };
    }
    const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4) {
      const a = Number(ipv4[1]);
      const b = Number(ipv4[2]);
      if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) {
        return { ok: false, url: "", reason: "Private, loopback, or metadata IP addresses are blocked" };
      }
    }
    return { ok: true, url: parsed.href, reason: "" };
  }
  function canConfigureOutboundUrl(params) {
    const p = params || {};
    if (!p.cloudAuthed && !p.localGranted) {
      return { allowed: false, reason: "Sign in or unlock with HSE approval credentials before configuring custom external URLs." };
    }
    if (!canApproveHseActions(Boolean(p.cloudAuthed), p.companyRole, p.siteRole, p.localRole)) {
      return { allowed: false, reason: "Only authorized HSE Officers / Lead HSE Officers can configure custom external endpoints or webhooks." };
    }
    if (!p.consentConfirmed) {
      return { allowed: false, reason: "Please confirm the external-host data transmission consent checkbox before saving or testing a custom URL." };
    }
    return { allowed: true, reason: "" };
  }
  // Pure: resolve the live AI endpoint. url "" means not configured -> Manual Safety Mode, no request sent.
  // Accepts a same-origin path (starts with a single "/") or a validated public https:// URL only.
  function resolveAiEndpoint(raw) {
    const value = String(raw || "").trim();
    if (!value) return { url: "", error: "no AI endpoint configured" };
    if (value.charAt(0) === "/" && value.charAt(1) !== "/") return { url: value, error: "" };
    const check = validateSafeOutboundHttpsUrl(value);
    if (!check.ok) return { url: "", error: check.reason };
    return { url: check.url, error: "" };
  }
  // Pure: plain-English reason Manual Safety Mode is active (cloud sync is shown separately).
  function describeAiModeReason(state) {
    if (state.simulated) return "Simulate AI Offline is On";
    if (state.online === false) return "browser is offline";
    return state.failReason || "";
  }
  // Pure: the three honest AI states shown in the status badge (label + badge tone class).
  function describeAiBadge(state) {
    if (state.live) return { label: "Live AI Connected", cls: "badge--resolved" };
    if (state.simulated) return { label: "Offline AI: Rule-Based Mode", cls: "badge--open" };
    const reason = describeAiModeReason({ simulated: false, online: state.online, failReason: state.failReason });
    return { label: "Manual Safety Mode \u2014 Active" + (reason ? " (" + reason + ")" : ""), cls: "badge--critical" };
  }
  // Pure: plain-English reason the live AI was skipped, or "" when the live result can be used.
  function aiFailureReason(state) {
    if (state.simulated) return "simulated AI offline (demo switch)";
    if (state.online === false) return "browser is offline";
    if (state.aborted) return "AI timed out after 8 s";
    if (state.status === 429) return "AI rate limit or quota reached";
    if (state.status === 404) return "AI endpoint not deployed (static page)";
    if (state.status) return "AI endpoint returned HTTP " + state.status;
    if (state.networkError) return "AI endpoint unreachable";
    return "";
  }
  // Pure: a hazard submitted without a live AI result is tagged for HSE review.
  function manualEntryTag(withoutAi) {
    return withoutAi ? "Manual Entry \u2014 HSE Review Required" : null;
  }
  // Pure: automatic retries stop at MAX_AUTO_AI_RETRIES.
  function canAutoRetryAi(count) {
    return count < MAX_AUTO_AI_RETRIES;
  }
  // Pure: manual-mode analysis built from the user's Category / Severity / Assigned Role picks.
  function buildManualAnalysis(f) {
    const action = String(f.actionText || "").trim() || "Inspect the reported location, place temporary warning signage if needed, and assign a corrective action owner.";
    return {
      category: f.category || "General Site Safety Hazard",
      priority: f.severity || "High",
      action: action,
      role: f.role || "HSE Officer",
      confidence: 0,
      manualEntry: true,
      requiresEscalation: true,
      escalationReason: "Manual Entry \u2014 HSE Review Required (AI unavailable).",
    };
  }
  // AI_FAIL_HELPERS_END

  // Stored endpoint: window.SITEREADY_AI_ENDPOINT overrides localStorage; an empty saved value means unconfigured.
  // Vercel uses same-origin /api/analyze; GitHub Pages uses the live Vercel URL; Netlify uses /.netlify/functions/analyze.
  function defaultAiEndpoint(hostname) {
    const host = typeof hostname === "string" ? hostname : (typeof window !== "undefined" && window.location ? window.location.hostname : "");
    if (/(^|\.)vercel\.app$/.test(host)) return "/api/analyze";
    if (/(^|\.)github\.io$/.test(host)) return AI_ENDPOINT_PRODUCTION;
    if (/(^|\.)netlify\.app$/.test(host)) return AI_ENDPOINT_DEFAULT;
    return AI_ENDPOINT_PRODUCTION;
  }
  function getAiEndpointSetting() {
    if (typeof window.SITEREADY_AI_ENDPOINT === "string") return window.SITEREADY_AI_ENDPOINT;
    try {
      const saved = localStorage.getItem(AI_ENDPOINT_KEY);
      if (saved !== null) return saved;
    } catch (e) {}
    return defaultAiEndpoint();
  }
  function loadSimulateAiOffline() {
    try { simulateAiOffline = localStorage.getItem(SIM_AI_OFFLINE_KEY) === "on"; } catch (e) { simulateAiOffline = false; }
  }
  function renderSimulateAiOffline() {
    const btn = document.getElementById("simulateAiOfflineBtn");
    if (!btn) return;
    btn.setAttribute("aria-pressed", simulateAiOffline ? "true" : "false");
    btn.textContent = "Test Without AI Connection: " + (simulateAiOffline ? "On" : "Off");
  }
  function wireAiResilienceControls() {
    const simBtn = document.getElementById("simulateAiOfflineBtn");
    if (simBtn) simBtn.addEventListener("click", () => {
      simulateAiOffline = !simulateAiOffline;
      try { localStorage.setItem(SIM_AI_OFFLINE_KEY, simulateAiOffline ? "on" : "off"); } catch (e) {}
      renderSimulateAiOffline();
      renderAiModeBadge();
      renderFallbackNotice();
      showToast(simulateAiOffline ? "AI offline simulated. Manual Safety Mode is active." : "AI simulation off. Live AI is used when the browser is online.", "info");
    });
    const retryBtn = document.getElementById("retryAiDraftBtn");
    if (retryBtn) retryBtn.addEventListener("click", () => {
      if (simulateAiOffline || navigator.onLine === false) {
        showToast("Still offline \u2014 manual safety mode stays active.", "warning");
        return;
      }
      analyzeHazardBtn.click();
    });
    window.addEventListener("online", () => {
      renderFallbackNotice();
      renderAiModeBadge();
      if (!modal.classList.contains("open") || simulateAiOffline || aiMode !== "fallback") return;
      if (aiApprovalState !== "pending" || !descriptionInput.value.trim()) return;
      if (!canAutoRetryAi(autoAiRetryCount)) return;
      autoAiRetryCount += 1;
      analyzeHazardBtn.click();
    });
    window.addEventListener("offline", () => { renderFallbackNotice(); renderAiModeBadge(); });
  }

  // Outbound whitelist: ONLY the hazard text, location and a display name leave the browser.
  // Site/inspector IDs, the access code, SLA settings, records and audit data are never sent.
  function redactOutboundPii(text) {
    return redactPiiForAi(text);
  }
  function buildOutboundAiPayload(reportText, location, reporter) {
    return {
      reportText: redactOutboundPii(String(reportText || "").trim()).slice(0, 2000),
      location: String(location || "").trim().slice(0, 200) || "\u2014",
      reporter: String(reporter || "").trim().slice(0, 80) || "HSE Officer",
    };
  }

  async function callAiAnalyze(reportText, location, reporter) {
    if (simulateAiOffline || navigator.onLine === false) {
      aiFailReason = aiFailureReason({ simulated: simulateAiOffline, online: navigator.onLine });
      return null;
    }
    if (!/^https?:$/.test(window.location.protocol)) {
      aiFailReason = "no AI server (file mode)";
      return null;
    }
    const endpoint = resolveAiEndpoint(getAiEndpointSetting());
    if (!endpoint.url) {
      aiFailReason = endpoint.error;
      return null;
    }
    const payload = buildOutboundAiPayload(reportText, location, reporter);
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
    const slowAiTimer = setTimeout(() => {
      const badge = document.getElementById("aiModeBadge");
      if (badge) {
        badge.textContent = "";
        const sp = document.createElement("span");
        sp.className = "inline-spinner";
        sp.setAttribute("aria-hidden", "true");
        badge.appendChild(sp);
        badge.appendChild(document.createTextNode("Still working..."));
      }
    }, 4000);
    try {
      const res = await fetch(endpoint.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(id);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        aiFailReason = "";
        return data;
      }
      aiFailReason = aiFailureReason({ status: res.status });
      const retryAfterHdr = res.headers && typeof res.headers.get === "function" ? Number(res.headers.get("Retry-After")) : 0;
      renderAiErrorWithRetry(res.status, Object.assign({}, data, retryAfterHdr > 0 ? { retryAfter: retryAfterHdr } : {}), () => {
        const btn = document.getElementById("analyzeHazardBtn");
        if (btn) btn.click();
      });
      return null;
    } catch (err) {
      clearTimeout(id);
      const aborted = !!(err && err.name === "AbortError");
      aiFailReason = aiFailureReason({ aborted: aborted, networkError: !aborted });
      renderAiErrorWithRetry(aborted ? 504 : 502, { error: aborted ? "timeout" : "upstream_error" }, () => {
        const btn = document.getElementById("analyzeHazardBtn");
        if (btn) btn.click();
      });
      return null;
    } finally {
      clearTimeout(slowAiTimer);
    }
  }

  // v9: upload a validated photo to hazard-photos/<company_id>/<user_id>/<hazard_id>-<filename>.
  // The local base64 copy stays on the hazard, so offline or failed uploads keep the photo.
  async function attachCloudEvidence(hazard) {
    if (!supabaseClient || !currentAuthUser || !hazard || !hazard.evidence) return;
    const blob = dataUrlToBlob(hazard.evidence.dataUrl);
    const path = buildEvidencePath(currentCompanyId, currentAuthUser.id, hazard.id, hazard.evidence.name);
    if (!blob || !path) return;
    try {
      cloudSyncStatus = "syncing";
      const { error } = await supabaseClient.storage
        .from(EVIDENCE_BUCKET)
        .upload(path, blob, { upsert: true, contentType: blob.type });
      if (error) throw error;
      hazard.evidencePath = path;
      hazard.evidenceName = hazard.evidence.name;
      saveHazards();
      await syncHazardsToCloud(hazards, appSettings.siteId, appSettings.inspectorId);
    } catch (e) {
      cloudSyncStatus = "error";
      renderCloudAuthStatus();
      showToast("Photo kept on this device only (cloud upload failed).", "error");
    }
  }

  // Short-lived signed URL for preview (never stored)
  async function getEvidencePreviewUrl(path) {
    if (!supabaseClient || !currentAuthUser || !path) return null;
    try {
      const { data, error } = await supabaseClient.storage
        .from(EVIDENCE_BUCKET)
        .createSignedUrl(path, EVIDENCE_SIGNED_URL_SECONDS);
      if (error) throw error;
      return (data && data.signedUrl) || null;
    } catch (_e) {
      return null;
    }
  }

  async function loadDetailEvidence(hazard) {
    const slot = document.getElementById("hazardDetailEvidence");
    if (!slot || !hazard) return;
    const localUrl = hazard.evidence && isSafeImageDataUrl(hazard.evidence.dataUrl) ? hazard.evidence.dataUrl : null;
    const cloudUrl = isCloudAuthenticated() && hazard.evidencePath ? await getEvidencePreviewUrl(hazard.evidencePath) : null;
    if (document.getElementById("hazardDetailEvidence") !== slot) return; // panel changed while loading
    const src = cloudUrl || localUrl;
    if (!src) {
      slot.innerHTML = '<p class="ops-note">Photo evidence is not available on this device.</p>';
      return;
    }
    slot.innerHTML = '<img class="evidence-preview" alt="Hazard photo evidence" src="' + escapeHtml(src) + '" />';
  }

  // Audit events are immutable: each entry is frozen and chained to the previous hash.
  function recordAuditEvent(event, extraPayload, recordId) {
    const officer = appSettings && appSettings.officerName ? appSettings.officerName : "HSE Officer";
    const draft = { payload: {} };
    if (event === "report" && descriptionInput && descriptionInput.value) {
      draft.payload = { description: descriptionInput.value.trim(), location: locationInput.value.trim() };
    }
    if (event === "analyze" && lastAiAnalysis) {
      draft.payload = { category: lastAiAnalysis.hazardCategory, severity: lastAiAnalysis.severity, confidence: lastAiAnalysis.confidence, outOfScope: lastAiAnalysis.outOfScope };
    }
    if (event === "hse_approve" || event === "hse_reject") {
      draft.payload = hseEditTextarea ? { editText: hseEditTextarea.value.trim() } : {};
    }
    if (event === "create") draft.payload = { actionId: lastAiAnalysis ? lastAiAnalysis.hazardCategory : "\u2014" };
    if (event === "verify") draft.payload = pendingVerifyActionId ? { actionId: pendingVerifyActionId } : {};
    if (extraPayload) draft.payload = extraPayload;
    const hseEvent = event === "hse_approve" || event === "hse_reject" || event === "verify";
    const entry = buildAuditEvent(auditEvents[0] || null, {
      id: "au-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8),
      event: event,
      officer: officer,
      role: (appSettings && appSettings.officerRole) || (hseEvent ? "HSE Officer" : "Site Supervisor"),
      timestamp: new Date().toISOString(),
      recordId: recordId || (draft.payload && (draft.payload.actionId || draft.payload.recordId)) || null,
      hseVerified: event === "verify",
      payload: draft.payload,
    });
    auditEvents.unshift(entry);
    saveWorkspaceState();
    if (auditEvents.length > 500) auditEvents.length = 500;
    try { localStorage.setItem(dataStorageKey("audit"), JSON.stringify(auditEvents)); } catch (e) {}
  }

  function renderAiModeBadge() {
    const el = document.getElementById("aiModeBadge");
    if (!el) return;
    const fbNotice = document.getElementById("fallbackNotice");
    const modalBanner = document.getElementById("modalAiBanner");
    const aiTag = document.querySelector("#aiResultCard .ai-demo-tag");
    // Strict 3-state mutually exclusive AI connection machine: Checking | Live AI Connected | Fallback Active
    if (aiAutoProbePending && aiMode !== "live") {
      el.textContent = "Checking live AI connection\u2026";
      el.className = "ai-mode-badge";
      if (fbNotice) fbNotice.classList.add("hidden");
      if (modalBanner) modalBanner.classList.add("hidden");
      return;
    }
    const probeOk = !!(aiProbeResult && aiProbeResult.ok);
    const probeReason = aiProbeResult && !aiProbeResult.ok ? aiProbeResult.reason : "";
    const badge = describeAiBadge({ live: aiMode === "live" || probeOk, simulated: simulateAiOffline, online: navigator.onLine, failReason: aiFailReason || probeReason });
    const isLive = (aiMode === "live" || probeOk) && !simulateAiOffline && navigator.onLine;
    el.textContent = badge.label;
    el.className = "ai-mode-badge " + badge.cls;
    if (isLive) {
      if (fbNotice) fbNotice.classList.add("hidden");
      if (modalBanner) modalBanner.classList.add("hidden");
      if (aiTag) aiTag.textContent = "AI Suggestion \u2014 Pending HSE Review";
    } else {
      if (aiTag) aiTag.textContent = "Rule Engine Fallback \u2014 Pending HSE Review";
    }
  }

  function renderEscalationWarning() {
    const container = document.getElementById("escalationWarningBox");
    if (!container) return;
    const live = aiResult && (aiMode === "live" || aiResult.outOfScope === true || aiResult.requiresEscalation === true);
    if (live && (aiResult.requiresEscalation || aiResult.severity === "High" || aiResult.severity === "Critical" || aiResult.confidence < 75 || aiResult.outOfScope)) {
      container.classList.remove("hidden");
      container.innerHTML =
        "<strong>ESCALATION \u2014 HSE Officer Review Required</strong>" +
        "<p>Confidence " + aiResult.confidence + "% (" + (aiResult.outOfScope ? "outside AI scope" : aiResult.confidence < 75 ? "below 75%" : (aiResult.severity || "High") + " severity — mandatory HSE review") + "). Approve or edit the action in the HSE review step before creating it.</p>" +
        "<button type=\"button\" id=\"acknowledgeEscalationBtn\" class=\"btn-primary\">Acknowledge &amp; Continue</button>";
      const btn = document.getElementById("acknowledgeEscalationBtn");
      if (btn) btn.addEventListener("click", () => {
        if (!requireAccess()) return;
        escalationAcknowledged = true;
        saveHazardDraft();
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
        const offlineNow = simulateAiOffline || navigator.onLine === false;
        const show = offlineNow || (aiMode === "fallback" && (!!aiFailReason || !!lastAiAnalysis));
        el.classList.toggle("hidden", !show);
        const modalBanner = document.getElementById("modalAiBanner");
        if (modalBanner) modalBanner.classList.toggle("hidden", !show);
        const retryBtn = document.getElementById("retryAiDraftBtn");
        if (retryBtn) retryBtn.classList.toggle("hidden", offlineNow || aiMode !== "fallback");
      }

      function showDataPrivacyNotice() {
        const m = document.getElementById("dataPrivacyModal");
        if (m) m.classList.add("open");
      }

  function closeDataPrivacyNotice() {
    const m = document.getElementById("dataPrivacyModal");
    if (m) m.classList.remove("open");
  }

  /* ============================================================================
     SPECIALIZED AGENT ROLES & TOOL EXECUTION (v18+)
     Four coordinated agents: Safety Intelligence, Corrective Action,
     Safety Monitoring, Compliance Intelligence. Real tool execution with
     detailed logging, human approval gates, and follow-up escalation.
     ============================================================================ */

  let agentExecutionLog = [];  // Agent tool calls, findings, reasoning
  let queuedFollowups = [];     // Pending human HSE approvals & escalations
  let agentStatusState = {
    safetyIntelligence: "idle",
    correctiveAction: "idle",
    safetyMonitoring: "idle",
    complianceIntelligence: "idle",
    lastCycleAt: null,
    nextCycleAt: null,
  };

  const AGENT_ROLE_TITLES = {
    safetyIntelligence: "Safety Intelligence",
    correctiveAction: "Corrective Action",
    safetyMonitoring: "Safety Monitoring",
    complianceIntelligence: "Compliance Intelligence",
  };
  let lastCycleTrace = null;  // { trace: [...], context: {...} } from the most recent cycle (display only)

  function agentLogKey() { return dataStorageKey("agent_log"); }
  function agentFollowupKey() { return dataStorageKey("agent_followups"); }

  function saveAgentLog() {
    try {
      localStorage.setItem(agentLogKey(), JSON.stringify(agentExecutionLog.slice(0, 200)));
    } catch (e) {}
  }

  function loadAgentLog() {
    try {
      const saved = localStorage.getItem(agentLogKey());
      if (saved) agentExecutionLog = JSON.parse(saved);
    } catch (e) {}
  }

  function saveFollowupQueue() {
    try {
      localStorage.setItem(agentFollowupKey(), JSON.stringify(queuedFollowups));
    } catch (e) {}
  }

  function loadFollowupQueue() {
    try {
      const saved = localStorage.getItem(agentFollowupKey());
      if (saved) {
        const parsed = JSON.parse(saved);
        queuedFollowups = deduplicatePendingFollowups(parsed);
        if (Array.isArray(parsed) && queuedFollowups.length !== parsed.length) saveFollowupQueue();
      }
    } catch (e) {}
  }

  function logAgentExecution(tool, role, inputs, outputs, reasoning = "") {
    const entry = {
      id: "ag-" + Date.now() + "-" + Math.random().toString(36).substring(7),
      timestamp: new Date().toISOString(),
      role: role,
      tool: tool,
      inputs: inputs,
      outputs: outputs,
      reasoning: reasoning,
      status: "completed",
    };
    agentExecutionLog.unshift(entry);
    if (agentExecutionLog.length > 200) agentExecutionLog.length = 200;
    saveAgentLog();
    return entry;
  }

  // ── Tool 1: inspectSiteHazards — Safety Intelligence Agent
  function inspectSiteHazards() {
    const inputs = { siteId: appSettings.siteId, limit: hazards.length };
    const critical = hazards.filter(h => h.priority === "Critical").length;
    const high = hazards.filter(h => h.priority === "High").length;
    const open = hazards.filter(h => h.status === "Open").length;
    
    const outputs = {
      totalHazards: hazards.length,
      critical: critical,
      high: high,
      medium: hazards.filter(h => h.priority === "Medium").length,
      low: hazards.filter(h => h.priority === "Low").length,
      openCount: open,
      riskLevel: critical > 0 ? "Critical" : high > 0 ? "High" : "Medium",
      findings: [
        "Scanned " + hazards.length + " site hazards",
        "Critical priority: " + critical,
        "High priority: " + high,
        "Open (not assigned): " + open,
      ],
    };
    
    const reasoning = "Evaluated hazard distribution by priority and status. Identified " + (critical > 0 ? "Critical-severity" : "High-severity") + " items requiring escalation.";
    return logAgentExecution("inspectSiteHazards", "Safety Intelligence Agent", inputs, outputs, reasoning);
  }

  // ── Tool 2: checkOverdueActions — Safety Monitoring Agent
  function checkOverdueActions() {
    const now = new Date();
    const inputs = { siteId: appSettings.siteId, timestamp: now.toISOString() };
    const overdue = correctiveActions.filter(a => {
      if (a.status === "Verified Closed" || !a.dueDate) return false;
      return new Date(a.dueDate) < now;
    });
    
    const outputs = {
      overdueCount: overdue.length,
      openCount: correctiveActions.filter(a => a.status === "Open").length,
      inProgressCount: correctiveActions.filter(a => a.status === "In Progress").length,
      overdue: overdue.map(a => ({
        id: a.id,
        action: a.suggestedAction,
        dueDate: a.dueDate,
        daysOverdue: Math.floor((now - new Date(a.dueDate)) / (1000 * 60 * 60 * 24)),
        responsible: a.responsibleRole,
      })),
      findings: ["Found " + overdue.length + " overdue corrective actions"],
    };
    
    if (overdue.length > 0) {
      outputs.findings.push("Oldest overdue: " + (overdue[0].responsibleRole || "(unassigned)"));
      outputs.escalationRequired = true;
    }
    
    const reasoning = "Checked all open/in-progress corrective actions against current date. " + (overdue.length > 0 ? overdue.length + " actions require immediate follow-up." : "All actions on schedule.");
    return logAgentExecution("checkOverdueActions", "Safety Monitoring Agent", inputs, outputs, reasoning);
  }

  // ── Tool 3: detectRepeatHazards — Safety Monitoring Agent
  function detectRepeatHazards() {
    const inputs = { siteId: appSettings.siteId, categoryAnalysis: true };
    const categories = {};
    hazards.forEach(h => {
      const cat = h.category || "Uncategorized";
      if (!categories[cat]) categories[cat] = [];
      categories[cat].push(h);
    });
    
    const repeats = Object.keys(categories).filter(c => categories[c].length > 2).map(c => ({
      category: c,
      count: categories[c].length,
      locations: [...new Set(categories[c].map(h => h.location || "Unknown"))].slice(0, 3),
    }));
    
    const outputs = {
      uniqueCategories: Object.keys(categories).length,
      repeatHazardsFound: repeats.length,
      findings: repeats.map(r => r.category + " ×" + r.count + " at: " + r.locations.join(", ")),
      trends: repeats,
      systemicIssue: repeats.length > 2 ? "Likely systemic — recommend site-wide remediation review" : null,
    };
    
    const reasoning = "Analyzed hazard categories to identify patterns. " + (repeats.length > 0 ? repeats.length + " hazard types appear multiple times, suggesting systemic issues." : "Hazards are diverse — no strong repeat pattern.");
    return logAgentExecution("detectRepeatHazards", "Safety Monitoring Agent", inputs, outputs, reasoning);
  }

  // ── Tool 4: evaluateAdoshChecklist — Compliance Intelligence Agent
  function evaluateAdoshChecklist() {
    const inputs = { siteId: appSettings.siteId, standard: "ADOSH-SF v4.0 / CoP 53.1" };
    
    const hazardsWithEvidence = hazards.filter(h => h.evidencePath || h.evidenceName).length;
    const actionsWithClosureEvidence = correctiveActions.filter(a => a.verifiedByHse && a.verifiedByHse.closureEvidence).length;
    const allClosed = correctiveActions.length > 0 ? correctiveActions.filter(a => a.status === "Verified Closed").length : 0;
    
    const checklist = {
      hazardDocumentation: { passed: hazards.length > 0, description: "Hazards logged" },
      photographicEvidence: { passed: hazardsWithEvidence >= hazards.length * 0.5, description: "≥50% photos attached" },
      correctiveActionsCreated: { passed: correctiveActions.length > 0, description: "Actions assigned" },
      hseApprovalGate: { passed: true, description: "Mandatory HSE approval enforced" },
      closureVerification: { passed: allClosed > 0 || correctiveActions.length === 0, description: "Manual HSE verification required" },
      complianceEvidence: { passed: actionsWithClosureEvidence >= correctiveActions.length * 0.4, description: "Closure evidence ≥40%" },
    };
    
    const checkedItems = Object.keys(checklist).filter(k => checklist[k].passed).length;
    const outputs = {
      checklistItems: 6,
      passedItems: checkedItems,
      complianceScore: Math.round((checkedItems / 6) * 100),
      findings: Object.keys(checklist).filter(k => checklist[k].passed).map(k => "✓ " + checklist[k].description),
      missingItems: Object.keys(checklist).filter(k => !checklist[k].passed).map(k => "○ " + checklist[k].description),
      documentationSummary: {
        totalHazards: hazards.length,
        hazardsWithPhotos: hazardsWithEvidence,
        totalActions: correctiveActions.length,
        closedWithEvidence: actionsWithClosureEvidence,
      },
    };
    
    const reasoning = "Evaluated compliance against ADOSH-SF v4.0 checklist. " + outputs.complianceScore + "% checklist completion. " + (outputs.missingItems.length > 0 ? "Recommend: " + outputs.missingItems[0] : "Workflow fully documented.");
    return logAgentExecution("evaluateAdoshChecklist", "Compliance Intelligence Agent", inputs, outputs, reasoning);
  }

  // ── Tool 5: draftCorrectiveProposal — Corrective Action Agent (read-only analysis)
  function draftCorrectiveProposal(hazardId) {
    const hazard = hazards.find(h => h.id === hazardId);
    if (!hazard) return null;
    
    const inputs = { hazardId: hazardId, priority: hazard.priority };
    const outputs = {
      hazardId: hazardId,
      originalHazard: hazard.hazard,
      recommendedAction: hazard.category ? ("Address " + hazard.category + " at " + (hazard.location || "site")) : "Remediate hazard",
      responsibleRole: "Site Supervisor",
      estimatedDaysToComplete: hazard.priority === "Critical" ? 1 : hazard.priority === "High" ? 3 : 7,
      findings: ["Analysis ready for HSE approval"],
    };
    
    const reasoning = "Drafted corrective action proposal. Awaiting HSE officer review and approval before creation.";
    return logAgentExecution("draftCorrectiveProposal", "Corrective Action Agent", inputs, outputs, reasoning);
  }

  function buildFollowupDedupeKey(type, description, details = {}) {
    const d = details && typeof details === "object" ? details : {};
    const target = d.targetId || d.actionId || d.hazardId || d.recordId
      || (Array.isArray(d.ids) && d.ids.length ? d.ids.map(String).sort().join(",") : "");
    const suffix = target
      ? String(target).trim().toLowerCase()
      : String(description || "").trim().toLowerCase().replace(/\s+/g, " ").slice(0, 160);
    return String(type || "followup").trim().toLowerCase() + "::" + suffix;
  }

  function deduplicatePendingFollowups(list) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      if (item.status !== "pending") { out.push(item); continue; }
      const key = item.dedupeKey || buildFollowupDedupeKey(item.type, item.description, item.details);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item.dedupeKey ? item : { ...item, dedupeKey: key });
    }
    return out;
  }

  // ── Tool 6: queueHumanApproval — Idempotent escalation & follow-up queue manager
  function queueHumanApproval(type, description, details = {}) {
    queuedFollowups = deduplicatePendingFollowups(queuedFollowups);
    const dedupeKey = buildFollowupDedupeKey(type, description, details);
    const nowIso = new Date().toISOString();
    const duplicate = queuedFollowups.find(
      (f) => f.status === "pending" && (f.dedupeKey || buildFollowupDedupeKey(f.type, f.description, f.details)) === dedupeKey
    );
    if (duplicate) {
      duplicate.dedupeKey = dedupeKey;
      duplicate.lastCheckedAt = nowIso;
      duplicate.seenCount = (Number(duplicate.seenCount) || 1) + 1;
      saveFollowupQueue();
      return duplicate;  // repeated 60s cycles never stack duplicate pending items
    }
    const followup = {
      id: "fu-" + Date.now(),
      dedupeKey: dedupeKey,
      type: type,  // "overdue_escalation" | "repeat_hazard" | "compliance_gap" | "manual_review"
      description: description,
      details: details,
      createdAt: nowIso,
      lastCheckedAt: nowIso,
      seenCount: 1,
      status: "pending",  // "pending" | "acknowledged" | "resolved"
      acknowledgedAt: null,
      approverRole: "HSE Officer",
    };
    queuedFollowups.push(followup);
    saveFollowupQueue();
    return followup;
  }

  // AGENT_LIVE_HELPERS_START
  // Pure: shared context packet passed role-to-role. Carries hazard text, categories, counts, dates and role summaries only; never site or inspector IDs.
  // Mirrored in gate_test.js by script. Re-copy if this block changes.
  const AGENT_ROLE_ORDER = ["safetyIntelligence", "correctiveAction", "safetyMonitoring", "complianceIntelligence"];
  function buildSharedContextPacket(raw) {
    const r = raw && typeof raw === "object" ? raw : {};
    const obj = (x) => (x && typeof x === "object" ? x : {});
    const cap = (arr, n) => (Array.isArray(arr) ? arr.slice(0, n) : []);
    const txt = (v, n) => String(v == null ? "" : v).trim().slice(0, n);
    const summaries = {};
    const given = obj(r.roleSummaries);
    AGENT_ROLE_ORDER.forEach((role) => { if (typeof given[role] === "string") summaries[role] = txt(given[role], 300); });
    return Object.freeze({
      riskLevel: txt(r.riskLevel, 20) || "Unknown",
      activeHazards: cap(r.activeHazards, 20).map((x) => {
        const h = obj(x);
        return { description: txt(h.description, 200), category: txt(h.category, 80), priority: txt(h.priority, 20), location: txt(h.location, 120) };
      }),
      overdueActions: cap(r.overdueActions, 20).map((x) => {
        const a = obj(x);
        return { action: txt(a.action, 200), daysOverdue: Number(a.daysOverdue) || 0, responsibleRole: txt(a.responsibleRole, 80) };
      }),
      repeatZones: cap(r.repeatZones, 20).map((x) => {
        const z = obj(x);
        return { category: txt(z.category, 80), count: Number(z.count) || 0, locations: cap(z.locations, 3).map((l) => txt(l, 120)) };
      }),
      adoshGaps: cap(r.adoshGaps, 10).map((g) => txt(g, 160)),
      activeHeatAlerts: cap(r.activeHeatAlerts, 20).map((x) => {
        const a = obj(x);
        return { zone: txt(a.zone, 120), riskTier: txt(a.riskTier, 20) };
      }),
      roleSummaries: Object.freeze(summaries),
    });
  }
  // Pure: returns a NEW frozen packet with one role's summary (and any new facts) added. The next role reads this packet. Never mutates.
  function advanceSharedContext(packet, role, summary, patch) {
    const base = packet || {};
    return buildSharedContextPacket(Object.assign({}, base, patch || {}, {
      roleSummaries: Object.assign({}, base.roleSummaries || {}, { [role]: String(summary || "") }),
    }));
  }
  // Pure: decides whether a live AI call may be made. Any reason -> rule engine only, no request is sent.
  function chooseAgentMode(state) {
    if (state.simulated) return { mode: "fallback", reason: "Simulate AI Offline is On" };
    if (state.online === false) return { mode: "fallback", reason: "browser is offline" };
    if (state.fileMode) return { mode: "fallback", reason: "no AI server (file mode)" };
    if (state.endpointError) return { mode: "fallback", reason: state.endpointError };
    return { mode: "live", reason: "" };
  }
  // Pure: interprets an agent_cycle response. Only a well-formed cycle counts as live; anything else falls back with the caller's reason.
  function resolveAgentCycleOutcome(res) {
    const d = res && res.data;
    if (d && d.ok === true && d.agentCycle && Array.isArray(d.agentCycle.escalations)) {
      return { mode: "live", cycle: d.agentCycle, reason: "" };
    }
    return { mode: "fallback", cycle: null, reason: (res && res.reason) || "AI agent response was invalid" };
  }
  // Pure: probe outcome -> the status line shown to the user (same wording as the AI badge).
  function describeProbeResult(p) {
    if (p && p.ok === true) {
      return {
        live: true,
        label: "Live AI Connected",
        detail: "Latency " + p.latencyMs + " ms \u00b7 model " + (p.model || "unknown") + " \u00b7 mode " + (p.mode || "probe"),
      };
    }
    const reason = (p && p.reason) || "no reason reported";
    return { live: false, label: "Manual Safety Mode \u2014 Active (" + reason + ")", detail: "" };
  }
  // Pure: catch-up on load runs only when scheduling is on and an interval has elapsed (or it never ran). Never runs when off.
  function isCatchUpDue(scheduleOn, lastRunAt, nowMs, intervalMs) {
    if (!scheduleOn) return false;
    if (!lastRunAt) return true;
    const last = Date.parse(lastRunAt);
    if (isNaN(last)) return true;
    return nowMs - last >= intervalMs;
  }
  // AGENT_LIVE_HELPERS_END

  // Per-site / per-inspector keys for the agent state. Read at call time so a workspace switch never writes to the old scope.
  function agentLastRunKey() { return dataStorageKey("agent_last_run"); }
  function saveAgentLastRun(iso) { try { localStorage.setItem(agentLastRunKey(), iso); } catch (e) {} }
  function loadAgentLastRun() { try { return localStorage.getItem(agentLastRunKey()); } catch (e) { return null; } }

  // Loads history, follow-ups and schedule for the CURRENT site/inspector only. Called at start-up and on workspace switch.
  function reloadAgentState() {
    agentExecutionLog = [];
    queuedFollowups = [];
    lastCycleTrace = null;
    loadAgentLog();
    loadFollowupQueue();
    setAgentSchedule(isAgentScheduleOn());
  }

  // ── Agent Monitoring Cycle: deterministic tools, shared packet handed role-to-role. Only queues items for HSE review.
  // Never approves, creates or closes any corrective action.
  function runAgentMonitoringCycle() {
    agentStatusState.lastCycleAt = new Date().toISOString();
    saveAgentLastRun(agentStatusState.lastCycleAt);
    const trace = [];
    const addStep = (role, tool, received, result, produced) => {
      trace.push({
        step: trace.length + 1,
        role: role,
        tool: tool,
        received: Object.assign({}, received),
        produced: produced,
        reasoning: result.reasoning,
      });
    };

    // The packet starts from live site state. Each role adds its summary and the next role reads it.
    let packet = buildSharedContextPacket({
      riskLevel: "Unknown",
      activeHazards: hazards
        .filter(h => h.status !== "Resolved" && h.status !== "Closed")
        .map(h => ({ description: h.hazard, category: h.category, priority: h.priority, location: h.location })),
      activeHeatAlerts: getActiveHeatAlerts().map(a => ({ zone: a.zone, riskTier: a.riskTier })),
    });

    // 1. Safety Intelligence: hazard risk level
    const safetyResult = inspectSiteHazards();
    const riskLevel = safetyResult.outputs.riskLevel;
    const safetySummary = "Risk level " + riskLevel + " (" + safetyResult.outputs.critical + " critical, " + safetyResult.outputs.high + " high)";
    addStep("safetyIntelligence", "inspectSiteHazards", { hazardCount: hazards.length }, safetyResult, safetySummary);
    packet = advanceSharedContext(packet, "safetyIntelligence", safetySummary, { riskLevel: riskLevel });

    // 2. Corrective Action: read-only review of open work, using the risk level from step 1
    const openActions = correctiveActions.filter(a => a.status === "Open").length;
    const inProgressActions = correctiveActions.filter(a => a.status === "In Progress").length;
    const correctiveSummary = openActions + " open, " + inProgressActions + " in progress; proposals await HSE approval";
    trace.push({
      step: trace.length + 1,
      role: "correctiveAction",
      tool: "reviewOpenActions (read-only)",
      received: { riskLevel: packet.riskLevel, activeHazards: packet.activeHazards.length },
      produced: correctiveSummary,
      reasoning: "Read-only review. The agent does not create, approve or close corrective actions.",
    });
    packet = advanceSharedContext(packet, "correctiveAction", correctiveSummary);

    // 3. Safety Monitoring: overdue actions and repeat zones, reading the risk level and the corrective review
    const overdueResult = checkOverdueActions();
    const repeatsResult = detectRepeatHazards();
    const monitoringSummary = overdueResult.outputs.overdueCount + " overdue corrective action(s), " + repeatsResult.outputs.repeatHazardsFound + " repeat pattern(s)";
    addStep("safetyMonitoring", "checkOverdueActions", { riskLevel: packet.riskLevel, openActions: openActions }, overdueResult, overdueResult.outputs.overdueCount + " overdue corrective action(s)");
    addStep("safetyMonitoring", "detectRepeatHazards", { activeHazards: packet.activeHazards.length, overdueCount: overdueResult.outputs.overdueCount }, repeatsResult, repeatsResult.outputs.repeatHazardsFound + " repeat hazard pattern(s)");
    packet = advanceSharedContext(packet, "safetyMonitoring", monitoringSummary, {
      overdueActions: overdueResult.outputs.overdue.map(o => ({ action: o.action, daysOverdue: o.daysOverdue, responsibleRole: o.responsible })),
      repeatZones: repeatsResult.outputs.trends.map(t => ({ category: t.category, count: t.count, locations: t.locations })),
    });

    // 4. Compliance Intelligence: ADOSH-SF checklist, reading the monitoring findings
    const complianceResult = evaluateAdoshChecklist();
    const gaps = complianceResult.outputs.missingItems.map(s => s.replace(/^\u25cb /, ""));
    const complianceSummary = complianceResult.outputs.complianceScore + "% of ADOSH checklist complete";
    addStep("complianceIntelligence", "evaluateAdoshChecklist",
      { overdueActions: packet.overdueActions.length, repeatZones: packet.repeatZones.length, riskLevel: packet.riskLevel },
      complianceResult, complianceSummary);
    packet = advanceSharedContext(packet, "complianceIntelligence", complianceSummary, { adoshGaps: gaps });

    // Queue follow-ups for human HSE review (never auto-approve or auto-close)
    if (overdueResult.outputs.overdueCount > 0) {
      queueHumanApproval("overdue_escalation", overdueResult.outputs.overdueCount + " corrective action(s) are overdue", overdueResult.outputs);
    }
    if (repeatsResult.outputs.systemicIssue) {
      queueHumanApproval("repeat_hazard", repeatsResult.outputs.systemicIssue + ". " + repeatsResult.outputs.repeatHazardsFound + " repeat patterns detected.", repeatsResult.outputs);
    }
    if (complianceResult.outputs.missingItems.length > 0) {
      queueHumanApproval("compliance_gap", "Documentation incomplete: " + complianceResult.outputs.missingItems[0], complianceResult.outputs);
    }

    agentStatusState.safetyIntelligence = "idle";
    agentStatusState.safetyMonitoring = "idle";
    agentStatusState.correctiveAction = "idle";
    agentStatusState.complianceIntelligence = "idle";
    agentStatusState.nextCycleAt = isAgentScheduleOn()
      ? new Date(Date.now() + AGENT_SCHEDULE_INTERVAL_MS).toISOString()
      : null;
    lastCycleTrace = { trace: trace, context: packet, llm: null };

    return {
      timestamp: agentStatusState.lastCycleAt,
      toolsRun: 4,
      followupsQueued: queuedFollowups.filter(f => f.status === "pending").length,
      executionLog: agentExecutionLog.slice(0, 10),
      trace: trace,
      context: packet,
    };
  }

  // Live-AI path shared by the probe and the agent cycle: same endpoint rules and the same 8 s timeout as analysis.
  let aiProbeResult = null;        // last "Test Live AI Connection" outcome (display only)
  let aiAutoProbePending = false;  // true while the on-load auto-probe is in flight
  let agentCycleInFlight = false;  // one cycle at a time, so timers and clicks never overlap
  function currentAgentGate() {
    const endpoint = resolveAiEndpoint(getAiEndpointSetting());
    const gate = chooseAgentMode({
      simulated: simulateAiOffline,
      online: navigator.onLine,
      fileMode: !/^https?:$/.test(window.location.protocol),
      endpointError: endpoint.error,
    });
    return { gate: gate, url: endpoint.url };
  }
  async function postAgentAction(url, body) {
    const started = Date.now();
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      clearTimeout(id);
      const data = await res.json().catch(() => null);
      return { status: res.status, data: data, aborted: false, networkError: false, latencyMs: Date.now() - started };
    } catch (err) {
      clearTimeout(id);
      const aborted = !!(err && err.name === "AbortError");
      return { status: 0, data: null, aborted: aborted, networkError: !aborted, latencyMs: Date.now() - started };
    }
  }
  // Plain-English reason for a failed live call, with the server's error code when it sent one.
  function agentFailReason(res) {
    const base = res.status === 200 ? "AI response was invalid" : (aiFailureReason(res) || "AI response was invalid");
    const code = res.data && res.data.error ? " (" + res.data.error + ")" : "";
    return base + code;
  }

  // "Test Live AI Connection": one tiny probe. No site data is sent.
  async function runAiConnectionProbe() {
    const checkedAt = new Date().toISOString();
    const { gate, url } = currentAgentGate();
    if (gate.mode !== "live") {
      aiProbeResult = { ok: false, reason: gate.reason, endpoint: url, checkedAt: checkedAt };
    } else {
      const res = await postAgentAction(url, { action: "probe" });
      aiProbeResult = res.status === 200 && res.data && res.data.ok === true
        ? { ok: true, latencyMs: res.latencyMs, model: res.data.model, mode: res.data.mode, endpoint: url, checkedAt: checkedAt }
        : { ok: false, reason: agentFailReason(res), latencyMs: res.latencyMs, endpoint: url, checkedAt: checkedAt };
    }
    renderAgentProbeStatus();
    return aiProbeResult;
  }
  function renderAgentProbeStatus() {
    const el = document.getElementById("agentProbeStatus");
    if (!el) return;
    if (!aiProbeResult) {
      el.textContent = "Not tested yet. Manual Safety Mode is used until a live check succeeds.";
      return;
    }
    const d = describeProbeResult(aiProbeResult);
    el.textContent = d.label + (d.detail ? " \u2014 " + d.detail : "") + " \u00b7 checked " + new Date(aiProbeResult.checkedAt).toLocaleTimeString();
  }

  // Deterministic tools always run first. Then, only when live AI is allowed, the shared packet goes out in agent_cycle mode.
  // Live output adds HSE follow-ups only. It never approves, creates or closes anything.
  async function runAgentCycleWithAi() {
    if (agentCycleInFlight) return null;
    agentCycleInFlight = true;
    try {
      const scopeBefore = agentLogKey();
      const result = runAgentMonitoringCycle();
      const { gate, url } = currentAgentGate();
      let llm = { mode: "fallback", reason: gate.reason, latencyMs: null, model: null };
      if (gate.mode === "live") {
        const res = await postAgentAction(url, { action: "agent_cycle", context: result.context });
        if (agentLogKey() !== scopeBefore) return null; // workspace changed mid-request: drop the stale reply
        const outcome = resolveAgentCycleOutcome(Object.assign({}, res, { reason: agentFailReason(res) }));
        if (outcome.mode === "live") {
          outcome.cycle.escalations.forEach((e) => {
            queueHumanApproval("ai_escalation", "[" + e.priority + "] " + e.description, { rationale: e.rationale, priority: e.priority, source: "agent_cycle" });
          });
          llm = {
            mode: "live",
            reason: "",
            latencyMs: res.latencyMs,
            model: res.data.model || "",
            riskLevel: outcome.cycle.riskLevel,
            riskReasoning: outcome.cycle.riskReasoning,
            escalations: outcome.cycle.escalations,
            preventiveInterventions: outcome.cycle.preventiveInterventions,
            handoffNotes: outcome.cycle.handoffNotes,
          };
        } else {
          llm = { mode: "fallback", reason: outcome.reason, latencyMs: res.latencyMs, model: null };
        }
      }
      lastCycleTrace.llm = llm;
      return Object.assign({}, result, {
        llm: llm,
        followupsQueued: queuedFollowups.filter(f => f.status === "pending").length,
      });
    } finally {
      agentCycleInFlight = false;
    }
  }

  // ── Scheduled monitoring: server-side Vercel Cron (/api/monitor, daily) + optional 60 s live checks when dashboard is open.
  function agentScheduleKey() { return dataStorageKey("agent_schedule"); }
  const AGENT_SCHEDULE_INTERVAL_MS = 60000;
  let agentScheduleTimer = null;
  function isAgentScheduleOn() {
    try { return localStorage.getItem(agentScheduleKey()) !== "off"; } catch (e) { return true; }
  }
  function setAgentSchedule(on) {
    try { localStorage.setItem(agentScheduleKey(), on ? "on" : "off"); } catch (e) {}
    clearInterval(agentScheduleTimer);
    agentScheduleTimer = null;
    if (on) {
      agentScheduleTimer = setInterval(() => {
        runAgentCycleWithAi().then((res) => {
          renderAgentCommandCenter();
          if (typeof formatMonitorCycleFeedEntry === "function" && typeof appendAgentActivityFeed === "function") {
            const feedEntry = formatMonitorCycleFeedEntry(res, Boolean(typeof demoModeOn !== "undefined" && demoModeOn));
            if (feedEntry) appendAgentActivityFeed(feedEntry);
          }
        });
      }, AGENT_SCHEDULE_INTERVAL_MS);
    }
    agentStatusState.nextCycleAt = on ? new Date(Date.now() + AGENT_SCHEDULE_INTERVAL_MS).toISOString() : null;
    renderAgentScheduleToggle();
    renderAgentCommandCenter();
  }
  function renderAgentScheduleToggle() {
    const btn = document.getElementById("agentScheduleToggleBtn");
    if (!btn) return;
    const on = isAgentScheduleOn();
    btn.textContent = "Scheduled monitoring: " + (on ? "On (every 60 s)" : "Off");
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  }
  function renderAgentEndpointStatus() {
    const el = document.getElementById("agentEndpointStatus");
    const input = document.getElementById("agentEndpointInput");
    if (!el) return;
    if (input && document.activeElement !== input) {
      const saved = getAiEndpointSetting();
      input.value = saved === defaultAiEndpoint() ? "" : saved;
    }
    const resolved = resolveAiEndpoint(getAiEndpointSetting());
    el.textContent = resolved.url
      ? "Live AI endpoint in use: " + resolved.url + ". If it fails or times out, Manual Safety Mode takes over."
      : (resolved.error === "no AI endpoint configured"
        ? "No live AI endpoint configured. Manual Safety Mode is used."
        : "Endpoint not used: " + resolved.error + ". Manual Safety Mode is used.");
  }
  function wireAgentOptions() {
    const schedBtn = document.getElementById("agentScheduleToggleBtn");
    if (schedBtn) schedBtn.addEventListener("click", () => setAgentSchedule(!isAgentScheduleOn()));
    const saveBtn = document.getElementById("agentEndpointSaveBtn");
    const input = document.getElementById("agentEndpointInput");
    if (saveBtn && input) saveBtn.addEventListener("click", () => {
      if (!requireAccess()) return;
      const raw = input.value.trim();
      const consentEl = document.getElementById("agentEndpointConsentCheckbox");
      const gate = canConfigureOutboundUrl({
        cloudAuthed: isCloudAuthenticated(),
        companyRole: currentCompanyRole,
        siteRole: currentSiteRole,
        localGranted: accessGranted,
        localRole: appSettings.officerRole,
        consentConfirmed: !raw || Boolean(consentEl && consentEl.checked),
      });
      const el = document.getElementById("agentEndpointStatus");
      if (!gate.allowed) {
        if (el) el.textContent = gate.reason;
        showToast(gate.reason, "error");
        return;
      }
      const check = resolveAiEndpoint(raw);
      if (raw && check.error) {
        if (el) el.textContent = check.error + ". Use a public https:// URL or leave blank for SiteReady's built-in hosted AI.";
        return;
      }
      try { localStorage.setItem(AI_ENDPOINT_KEY, raw); } catch (e) {}
      renderAgentEndpointStatus();
      renderAiModeBadge();
      showToast(raw ? "Custom AI endpoint saved." : "Custom AI endpoint cleared. Using default hosted AI / Manual Safety Mode.", "success");
    });
    const probeBtn = document.getElementById("testAiConnectionBtn");
    if (probeBtn) probeBtn.addEventListener("click", () => {
      probeBtn.disabled = true;
      runAiConnectionProbe().then(() => { probeBtn.disabled = false; renderAiModeBadge(); });
    });
    renderAgentScheduleToggle();
    renderAgentEndpointStatus();
    renderAgentProbeStatus();
  }

  // ── Render Agent Command Center
  function renderAgentCommandCenter() {
    const container = document.getElementById("agentCommandCenter");
    if (!container) return;
    
    const pendingCount = queuedFollowups.filter(f => f.status === "pending").length;
    const recentTools = agentExecutionLog.slice(0, 5);
    
    let html = "";
    const isLiveMode = aiMode === "live" && !simulateAiOffline;
    const modeLabel = isLiveMode ? "Live AI (/api/analyze)" : "Simulated / Manual Safety Fallback";
    const hasCycle = Boolean(lastCycleTrace && lastCycleTrace.trace && lastCycleTrace.trace.length > 0);
    const stepStatus = hasCycle ? "Completed" : "Pending";
    const stepCls = hasCycle ? "workflow-status-pill--done" : "workflow-status-pill--pending";
    html += "<div class='agent-spec-strip' role='region' aria-label='Agent governance specification'>" +
      "<span class='spec-chip'><strong>Engine:</strong> " + (isLiveMode ? "Claude Haiku / Gemini" : "Rule Engine Fallback") + "</span>" +
      "<span class='spec-chip'><strong>Human Approval:</strong> Required</span>" +
      "<span class='spec-chip'><strong>Auto-Closure:</strong> Disabled</span>" +
      "<span class='agent-mode-pill " + (isLiveMode ? "agent-mode-pill--live" : "agent-mode-pill--sim") + "'>" + modeLabel + "</span>" +
      (demoModeOn ? "<span class='agent-sim-badge'>Demo Data</span>" : "") +
      "</div>";
    html += "<div class='agent-workflow-grid' role='region' aria-label='5-step AI agent execution workflow'>" +
      "<div class='agent-workflow-card'><div class='wf-top'><span class='wf-num'>1. Trigger</span><span class='workflow-status-pill " + stepCls + "'>" + stepStatus + "</span></div><div class='wf-desc'>Hazard Received</div></div>" +
      "<div class='agent-workflow-card'><div class='wf-top'><span class='wf-num'>2. Decision</span><span class='workflow-status-pill " + stepCls + "'>" + stepStatus + "</span></div><div class='wf-desc'>" + (isLiveMode ? "AI Risk Analysis" : "Rule Engine Fallback") + "</div></div>" +
      "<div class='agent-workflow-card'><div class='wf-top'><span class='wf-num'>3. Tool / Data</span><span class='workflow-status-pill " + stepCls + "'>" + stepStatus + "</span></div><div class='wf-desc'>ADOSH-SF Assessment &amp; PII Check</div></div>" +
      "<div class='agent-workflow-card agent-workflow-card--gate'><div class='wf-top'><span class='wf-num'>4. Human Approval</span><span class='workflow-status-pill workflow-status-pill--review'>Awaiting Review</span></div><div class='wf-desc'>Mandatory HSE Officer Review</div></div>" +
      "<div class='agent-workflow-card'><div class='wf-top'><span class='wf-num'>5. Observable Result</span><span class='workflow-status-pill workflow-status-pill--pending'>Pending</span></div><div class='wf-desc'>Tracked Action &amp; Verified Closure</div></div>" +
      "</div>";
    const lastReason = (aiResult && aiResult.escalationReason) ? aiResult.escalationReason : "High/Critical severity, low confidence (<75%), or safety-critical keywords (electrical, chemical, height, fire) automatically trigger mandatory HSE Officer review.";
    html += "<div class='agent-decision-explain'><div><strong>AI Decision Explanation:</strong> " + escapeHtml(lastReason) + "</div>" +
      "<button type='button' id='openApprovalQueueBtn' class='btn-outline-subtle' onclick=\"document.querySelector('.nav-item[data-view=actions]') && document.querySelector('.nav-item[data-view=actions]').click()\">Open Human Approval Queue &rarr;</button></div>";
    html += "<p class='agent-oversight-note'><strong>Oversight &amp; limits:</strong> AI drafts are not legal or ADOSH-SF safety sign-off. Every action requires human HSE Officer approval and manual closure verification.</p>";
    html += "<div class='agent-roles-grid'>";
    Object.keys(agentStatusState).filter(k => k !== "lastCycleAt" && k !== "nextCycleAt").forEach(role => {
      const displayName = AGENT_ROLE_TITLES[role] || role;
      const status = agentStatusState[role];
      html += "<div class='agent-role-card'><div class='agent-role-name'>" + displayName + "</div><div class='agent-role-status badge badge--" + (status === "idle" ? "resolved" : "pending") + "'>" + status + "</div></div>";
    });
    html += "</div>";
    
    if (recentTools.length > 0) {
      html += "<div class='agent-execution-history'><h3>Recent Tool Calls</h3>";
      recentTools.forEach(t => {
        html += "<div class='agent-tool-row'><span class='tool-name'>" + escapeHtml(t.tool) + "</span><span class='tool-role'>" + escapeHtml(t.role) + "</span><span class='tool-time'>" + new Date(t.timestamp).toLocaleTimeString() + "</span></div>";
      });
      html += "</div>";
    }
    
    if (pendingCount > 0) {
      html += "<div class='agent-followup-queue'><h4>Pending Follow-ups " + pendingCount + "</h4>";
      queuedFollowups.filter(f => f.status === "pending").slice(0, 3).forEach(f => {
        html += "<div class='followup-item followup-" + f.type + "'><span class='followup-type'>" + f.type.replace(/_/g, " ") + "</span><span class='followup-desc'>" + escapeHtml(f.description) + "</span></div>";
      });
      html += "</div>";
    }
    
    if (lastCycleTrace && lastCycleTrace.trace.length > 0) {
      const ctx = lastCycleTrace.context || {};
      const hazardCount = Number.isFinite(ctx.hazardCount) ? ctx.hazardCount : (Array.isArray(ctx.activeHazards) ? ctx.activeHazards.length : 0);
      const overdueCount = Number.isFinite(ctx.overdueCount) ? ctx.overdueCount : (Array.isArray(ctx.overdueActions) ? ctx.overdueActions.length : 0);
      const repeatPatterns = Number.isFinite(ctx.repeatPatterns) ? ctx.repeatPatterns : (Array.isArray(ctx.repeatZones) ? ctx.repeatZones.length : 0);
      const complianceScore = Number.isFinite(ctx.complianceScore) ? ctx.complianceScore : 0;
      html += "<div class='agent-trace'><h4>Reasoning trace (last cycle)</h4>";
      html += "<p class='field-help'>Shared context: site " + escapeHtml(ctx.siteId || appSettings.siteName || "—") + ", " + hazardCount + " hazard(s), risk " + escapeHtml(ctx.riskLevel || "Low") + ", " + overdueCount + " overdue, " + repeatPatterns + " repeat pattern(s), compliance " + complianceScore + "%.</p>";
      lastCycleTrace.trace.forEach(s => {
        const received = Object.keys(s.received).map(k => k.replace(/([A-Z])/g, " $1").toLowerCase() + ": " + s.received[k]).join(", ");
        html += "<div class='agent-trace-step'><span class='trace-step-num'>" + s.step + "</span><div>" +
          "<div class='trace-role'>" + escapeHtml(AGENT_ROLE_TITLES[s.role] || s.role) + " · " + escapeHtml(s.tool) + "</div>" +
          "<div class='trace-line'>Received: " + escapeHtml(received || "—") + "</div>" +
          "<div class='trace-line'>Produced: " + escapeHtml(s.produced) + "</div>" +
          "<div class='trace-line trace-reason'>" + escapeHtml(s.reasoning) + "</div>" +
          "</div></div>";
      });
      html += "</div>";
    }

    if (lastCycleTrace && lastCycleTrace.llm) {
      const llm = lastCycleTrace.llm;
      html += "<div class='agent-trace'><h4>Live AI reasoning (last cycle)</h4>";
      if (llm.mode === "live") {
        html += "<p class='field-help'>Risk " + escapeHtml(llm.riskLevel) + " \u00b7 model " + escapeHtml(llm.model || "unknown") + " \u00b7 " + llm.latencyMs + " ms</p>";
        html += "<div class='trace-line'>" + escapeHtml(llm.riskReasoning) + "</div>";
        (llm.escalations || []).forEach(e => {
          html += "<div class='trace-line'><strong>" + escapeHtml(e.priority) + ":</strong> " + escapeHtml(e.description) + " \u2014 " + escapeHtml(e.rationale) + " (waits for HSE approval)</div>";
        });
        (llm.preventiveInterventions || []).forEach(p => { html += "<div class='trace-line'>Preventive: " + escapeHtml(p) + "</div>"; });
      } else {
        html += "<p class='field-help'>Manual Safety Mode \u2014 Active (" + escapeHtml(llm.reason || "AI not used") + "). Rule engine results only.</p>";
      }
      html += "</div>";
    }

    html += "<div class='agent-command-actions'><button type='button' id='runAgentCycleBtn' class='btn-primary'>Run Agent Cycle</button></div>";
    
    container.innerHTML = html;
    
    const cycleBtn = document.getElementById("runAgentCycleBtn");
    if (cycleBtn) {
      cycleBtn.addEventListener("click", () => {
        runAgentCycleWithAi().then((result) => {
          renderAgentCommandCenter();
          if (!result) { showToast("An agent cycle is already running.", "info"); return; }
          const mode = result.llm && result.llm.mode === "live" ? "Live AI reasoning added. " : "Manual Safety Mode (rule engine only). ";
          showToast(mode + result.followupsQueued + " follow-up(s) queued for HSE review.", "success");
        });
      });
    }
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
    if (!requireAccess()) return;
    if (!canWipeAuditLog(appSettings.officerRole)) {
      showToast("Only a Lead HSE Officer or HSE Inspector can clear the execution log.", "error");
      return;
    }
    if (!window.confirm("Clear the local execution log on this browser? This cannot be undone.")) return;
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
    if (!requireAccess()) return;
    try {
      localStorage.removeItem(dataStorageKey("hazards"));
      localStorage.removeItem(dataStorageKey("corrective_actions"));
      localStorage.removeItem(SETTINGS_STORAGE_KEY);
      localStorage.removeItem(dataStorageKey("audit"));
      localStorage.removeItem(dataStorageKey("workspace"));
      localStorage.removeItem(dataStorageKey("hazard_draft"));
      localStorage.removeItem(agentLogKey());
      localStorage.removeItem(agentFollowupKey());
      localStorage.removeItem(dataStorageKey("agent_last_run"));
      agentExecutionLog = [];
      queuedFollowups = [];
      lastCycleTrace = null;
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

  // Restore this site/inspector's view, filters, AI review and HSE approval state after F5 / restart
  (function restoreWorkspaceState() {
    const ws = loadWorkspaceState();
    if (typeof ws.hazardSearchQuery === "string") { hazardSearchQuery = ws.hazardSearchQuery; hazardSearchInput.value = hazardSearchQuery; }
    if (typeof ws.hazardPriorityFilterVal === "string") { hazardPriorityFilterVal = ws.hazardPriorityFilterVal; hazardPriorityFilter.value = hazardPriorityFilterVal; }
    if (typeof ws.hazardStatusFilterVal === "string") { hazardStatusFilterVal = ws.hazardStatusFilterVal; hazardStatusFilter.value = hazardStatusFilterVal; }
    if (typeof ws.activeActionFilter === "string") activeActionFilter = ws.activeActionFilter;
    if (ws.lastAiAnalysis && typeof ws.lastAiAnalysis === "object") lastAiAnalysis = ws.lastAiAnalysis;
    if (typeof ws.approvedActionText === "string") approvedActionText = ws.approvedActionText;
    if (typeof ws.approvalRecordedAt === "string") approvalRecordedAt = ws.approvalRecordedAt;
    if (typeof ws.aiApprovalState === "string") aiApprovalState = ws.aiApprovalState;
    if (ws.aiMode === "live" || ws.aiMode === "fallback") aiMode = ws.aiMode;
    if (ws.activeSection && VIEW_META[ws.activeSection]) activeSection = ws.activeSection;
  })();

  // Load language preference, modal a11y observer, and heat stress logs
  loadLanguagePreference();
  initModalA11yObserver();
  heatStressLogs = loadHeatStressLogs();

  applySettingsToUi();
  populateSettingsForm();
  renderAccessStatus();
  renderCloudAuthStatus();
  renderProfileSwitcher();
  rememberProfile(appSettings);
  renderHazardsTable();
  renderCorrectiveActions();
  renderAnalytics();
  setActiveActionFilter(activeActionFilter);
  switchSection(activeSection);
  renderAiModeBadge();
  updateWorkflowGuidance("report");
  loadSimulateAiOffline();
  renderSimulateAiOffline();
  restoreHazardDraftAfterRefresh();
  wireAiResilienceControls();

  // Fresh-browser auto-probe: one tiny non-blocking live check on load (online, not simulated). Sends no site data.
  function startAiAutoProbe() {
    if (simulateAiOffline || navigator.onLine === false || !/^https?:$/.test(window.location.protocol)) {
      renderAiModeBadge();
      return;
    }
    aiAutoProbePending = true;
    renderAiModeBadge();
    const probeBadgeTimer = setTimeout(() => {
      if (aiAutoProbePending && aiMode !== "live") {
        aiAutoProbePending = false;
        renderAiModeBadge();
      }
    }, 3000);
    runAiConnectionProbe()
      .catch(() => {})
      .finally(() => {
        clearTimeout(probeBadgeTimer);
        aiAutoProbePending = false;
        renderAiModeBadge();
        renderAgentProbeStatus();
      });
  }
  startAiAutoProbe();

  const liveFeedBtn = document.getElementById("liveFeedToggleBtn");
  if (liveFeedBtn) {
    liveFeedBtn.addEventListener("click", () => {
      liveFeedOn = !liveFeedOn;
      startLiveFeed();
      showToast(liveFeedOn ? "Auto-refresh on — refreshes every 30 s." : "Auto-refresh paused.", "info");
    });
  }
  startLiveFeed();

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

  // Initialize agent execution log and follow-up queue
  loadAgentLog();
  loadFollowupQueue();
  renderAgentCommandCenter();
  wireAgentOptions();
  if (isAgentScheduleOn()) setAgentSchedule(true);
  if (isCatchUpDue(isAgentScheduleOn(), loadAgentLastRun(), Date.now(), AGENT_SCHEDULE_INTERVAL_MS)) {
    runAgentCycleWithAi().then(() => renderAgentCommandCenter());
  }

  // Initialize cloud auth UI on app load
  renderCloudAuthStatus();

  // v89: Interactive 6-Step Guided Tour + Natural-Voice Read Aloud (Overview & Tour)
  (function wireAccessibleHelpPanel() {
    const stepsGrid = document.getElementById("guideStepsGrid");
    const stepModeBtn = document.getElementById("guideStepModeBtn");
    const readAloudBtn = document.getElementById("guideReadAloudBtn");
    const closeGuideBtnEl = document.getElementById("closeGuideBtn");

    const tourOverlay = document.getElementById("guidedTourOverlay");
    const tourSpotlight = document.getElementById("guidedTourSpotlight");
    const tourTooltip = document.getElementById("guidedTourTooltip");
    const tourBadge = document.getElementById("guidedTourBadge");
    const tourTitle = document.getElementById("guidedTourTitle");
    const tourBody = document.getElementById("guidedTourBody");
    const tourHint = document.getElementById("guidedTourHint");
    const tourPrevBtn = document.getElementById("guidedTourPrevBtn");
    const tourNextBtn = document.getElementById("guidedTourNextBtn");
    const tourSkipBtn = document.getElementById("guidedTourSkipBtn");
    const tourReadBtn = document.getElementById("guidedTourReadBtn");
    const tourStartReportBtn = document.getElementById("guidedTourStartReportBtn");
    const guideQuickStartBtn = document.getElementById("guideQuickStartBtn");
    const tourQuickStartBtn = document.getElementById("guidedTourQuickStartBtn");
    const demoOpenSettingsBtn = document.getElementById("demoOpenSettingsBtn");
    if (!stepsGrid || !stepModeBtn) return;

    function triggerQuickStartReport() {
      closeGuidedTour();
      const reportBtn = document.getElementById("openModalBtn");
      if (reportBtn) {
        try { reportBtn.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (_e) {}
        reportBtn.focus();
        reportBtn.click();
      }
    }
    if (guideQuickStartBtn) guideQuickStartBtn.addEventListener("click", triggerQuickStartReport);
    if (tourQuickStartBtn) tourQuickStartBtn.addEventListener("click", triggerQuickStartReport);
    if (demoOpenSettingsBtn) {
      demoOpenSettingsBtn.addEventListener("click", () => {
        const settingsNav = document.querySelector('button.nav-link[data-section="Settings"]');
        if (settingsNav) settingsNav.click();
      });
    }

    const stepCards = Array.from(stepsGrid.querySelectorAll(".guide-step"));
    function isVisibleElement(el) {
      if (!el) return false;
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") return false;
      const r = el.getBoundingClientRect();
      return r.width > 4 && r.height > 4;
    }

    const TOUR_STEPS = [
      {
        title: "Step 1 — Report (Trigger)",
        body: "Tap + Report New Hazard and describe what you see on site. Any worker can report hazards without an HSE approval code, with optional photo or EN/AR voice dictation.",
        findTarget: () => document.querySelector("#openModalBtn"),
        selectors: ["#openModalBtn", "#hazardReportsSection"],
        fallbackHint: "Use the primary + Report New Hazard button at the top right to open the hazard form.",
      },
      {
        title: "Step 2 — AI Triage",
        body: "Tap Analyze Hazard to run AI triage & policy checks for a suggested category, priority, and recommended fix (with automatic offline Backup Rules).",
        findTarget: () => {
          const btns = Array.from(document.querySelectorAll("#hazardReportsSection button"));
          return btns.find((b) => /analyz/i.test(b.textContent || "") && isVisibleElement(b)) || null;
        },
        selectors: ["#analyzeHazardBtn", "#aiStatusBar", "#openModalBtn"],
        fallbackHint: "Open + Report New Hazard or click Analyze on a hazard row to run a safety check.",
      },
      {
        title: "Step 3 — Human HSE Approval",
        body: "An authorized HSE Officer must manually Approve, Edit, or Reject every suggestion before any corrective action is created. AI never auto-closes hazards.",
        findTarget: () => {
          const selects = Array.from(document.querySelectorAll("#correctiveActionsSection .status-select"));
          return selects.find((s) => /awaiting/i.test(s.value || "") && isVisibleElement(s)) || selects.find(isVisibleElement) || null;
        },
        selectors: ["#summaryGrid", "#hazardReportsSection"],
        fallbackHint: "Human-in-the-loop HSE sign-off is always required before creating or closing actions.",
      },
      {
        title: "Step 4 — Action & Verified Closure",
        body: "Create and track the corrective action with owner and due date, inspect the fix on site, and choose Verified Closed to complete manual HSE Officer sign-off.",
        findTarget: () => {
          const selects = Array.from(document.querySelectorAll("#correctiveActionsSection .status-select"));
          return selects.find((s) => /verified closed/i.test(s.value || "") && isVisibleElement(s)) || selects.find(isVisibleElement) || null;
        },
        selectors: ['button.nav-link[data-section="Corrective Actions"]', "#openAdminDrawerBtn"],
        fallbackHint: "Open Corrective Actions and select Verified Closed on an action to complete manual HSE verification.",
      },
    ];

    let tourOpen = false;
    let tourIdx = 0; // 0..3 = steps, 4 = completion state
    let isSpeaking = false;
    let isTtsLoading = false;
    let activeAudio = null;
    let activeAudioUrl = null;
    let activeTtsAbort = null;
    let preloadedVoices = [];

    function preloadVoices() {
      try {
        if (typeof window !== "undefined" && window.speechSynthesis) {
          preloadedVoices = window.speechSynthesis.getVoices() || [];
        }
      } catch (_e) {}
    }
    preloadVoices();
    try {
      if (typeof window !== "undefined" && window.speechSynthesis && "onvoiceschanged" in window.speechSynthesis) {
        window.speechSynthesis.onvoiceschanged = preloadVoices;
      }
    } catch (_e) {}

    function pickNaturalVoice() {
      try {
        if (typeof window === "undefined" || !window.speechSynthesis) return null;
        const voices = preloadedVoices.length ? preloadedVoices : (window.speechSynthesis.getVoices() || []);
        if (!voices.length) return null;
        const langPrefix = (typeof document !== "undefined" && document.documentElement.lang === "ar") ? /^ar/i : /^en/i;
        const preferred = voices.find((v) => langPrefix.test(v.lang) && /(Natural|Google|Microsoft|Samantha)/i.test(v.name));
        return preferred || voices.find((v) => langPrefix.test(v.lang)) || voices[0];
      } catch (_e) {
        return null;
      }
    }

    function updateReadButtons(state) {
      const iconSpeak = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/></svg>';
      const iconStop = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>';
      const labelForActive = state === "loading" ? "Loading…" : (state === "speaking" ? iconStop + " Stop Reading" : iconSpeak + " Read Aloud");
      const activePressed = state === "loading" || state === "speaking";
      if (readAloudBtn) {
        readAloudBtn.setAttribute("aria-pressed", String(activePressed && !tourOpen));
        readAloudBtn.innerHTML = (!tourOpen && activePressed) ? labelForActive : iconSpeak + " Read Aloud";
      }
      if (tourReadBtn) {
        tourReadBtn.setAttribute("aria-pressed", String(activePressed && tourOpen));
        tourReadBtn.innerHTML = (tourOpen && activePressed) ? labelForActive : iconSpeak + " Read Aloud";
      }
    }

    function stopSpeech() {
      if (activeTtsAbort) {
        try { activeTtsAbort.abort(); } catch (_e) {}
        activeTtsAbort = null;
      }
      if (activeAudio) {
        try {
          activeAudio.pause();
          activeAudio.currentTime = 0;
        } catch (_e) {}
        activeAudio = null;
      }
      if (activeAudioUrl) {
        try { URL.revokeObjectURL(activeAudioUrl); } catch (_e) {}
        activeAudioUrl = null;
      }
      try {
        if (typeof window !== "undefined" && window.speechSynthesis) {
          window.speechSynthesis.cancel();
        }
      } catch (_e) {}
      isSpeaking = false;
      isTtsLoading = false;
      updateReadButtons("idle");
    }

    function speakWithBrowserFallback(text) {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        stopSpeech();
        showToast("Read Aloud is not supported in this browser.", "info");
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        const voice = pickNaturalVoice();
        if (voice) utter.voice = voice;
        utter.rate = 0.92;
        utter.pitch = 1.0;
        utter.onend = stopSpeech;
        utter.onerror = stopSpeech;
        isTtsLoading = false;
        isSpeaking = true;
        updateReadButtons("speaking");
        window.speechSynthesis.speak(utter);
      } catch (_e) {
        stopSpeech();
        showToast("Read Aloud is not available right now.", "info");
      }
    }

    async function speakText(text) {
      if (isSpeaking || isTtsLoading) {
        stopSpeech();
        return;
      }
      const cleanText = String(text || "").trim();
      if (!cleanText) return;

      // Primary mode: try /api/tts when online over HTTP(S), else fall back directly to speechSynthesis
      if (typeof fetch === "function" && typeof window !== "undefined" && /^https?:$/.test(window.location.protocol) && navigator.onLine !== false) {
        isTtsLoading = true;
        updateReadButtons("loading");
        const controller = new AbortController();
        activeTtsAbort = controller;
        try {
          const lang = (typeof document !== "undefined" && document.documentElement.lang === "ar") ? "ar" : "en";
          const res = await fetch("/api/tts", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text: cleanText.slice(0, 1500), lang, voice: "alloy" }),
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;
          const contentType = (res.headers && res.headers.get("content-type")) || "";
          if (res.ok && /^audio\//i.test(contentType)) {
            const blob = await res.blob();
            if (controller.signal.aborted) return;
            activeAudioUrl = URL.createObjectURL(blob);
            activeAudio = new Audio(activeAudioUrl);
            activeAudio.onended = stopSpeech;
            activeAudio.onerror = () => speakWithBrowserFallback(cleanText);
            isTtsLoading = false;
            isSpeaking = true;
            updateReadButtons("speaking");
            await activeAudio.play();
            return;
          }
        } catch (err) {
          if (err && err.name === "AbortError") return;
        } finally {
          if (activeTtsAbort === controller) activeTtsAbort = null;
        }
      }
      speakWithBrowserFallback(cleanText);
    }

    function resolveTourTarget(step) {
      if (!step) return { el: null, usedFallback: false };
      if (typeof step.findTarget === "function") {
        const direct = step.findTarget();
        if (isVisibleElement(direct)) return { el: direct, usedFallback: false };
      }
      if (Array.isArray(step.selectors)) {
        for (let i = 0; i < step.selectors.length; i++) {
          const el = document.querySelector(step.selectors[i]);
          if (isVisibleElement(el)) return { el, usedFallback: true };
        }
      }
      return { el: null, usedFallback: true };
    }

    let scrollSettleTimer = null;

    function positionTourOverlay(shouldScroll) {
      if (!tourOpen || !tourTooltip || !tourSpotlight) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const pad = 12;
      const spotPad = 6;
      const isComplete = tourIdx >= TOUR_STEPS.length;
      const step = !isComplete ? TOUR_STEPS[tourIdx] : null;
      const { el: target, usedFallback } = step ? resolveTourTarget(step) : { el: null, usedFallback: false };

      if (target && shouldScroll) {
        try {
          if (vw < 768) {
            target.style.scrollMarginTop = "72px";
            target.scrollIntoView({ behavior: "smooth", block: "start", inline: "nearest" });
          } else {
            target.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
          }
        } catch (_e) {}
        if (scrollSettleTimer) clearTimeout(scrollSettleTimer);
        scrollSettleTimer = setTimeout(() => positionTourOverlay(false), 260);
      }

      const rect = target ? target.getBoundingClientRect() : null;
      const targetVisible = Boolean(
        rect &&
        rect.width > 4 &&
        rect.height > 4 &&
        rect.bottom > 0 &&
        rect.top < vh &&
        rect.right > 0 &&
        rect.left < vw
      );

      if (targetVisible) {
        const sLeft = Math.max(4, rect.left - spotPad);
        const sTop = Math.max(4, rect.top - spotPad);
        const sWidth = Math.min(vw - sLeft - 4, rect.width + spotPad * 2);
        const sHeight = Math.min(vh - sTop - 4, rect.height + spotPad * 2);
        tourSpotlight.style.left = `${sLeft}px`;
        tourSpotlight.style.top = `${sTop}px`;
        tourSpotlight.style.width = `${sWidth}px`;
        tourSpotlight.style.height = `${sHeight}px`;
        tourSpotlight.classList.remove("hidden");
        if (tourHint) {
          if (usedFallback && step && step.fallbackHint) {
            tourHint.textContent = step.fallbackHint;
            tourHint.classList.remove("hidden");
          } else {
            tourHint.classList.add("hidden");
          }
        }
      } else {
        tourSpotlight.classList.add("hidden");
        if (tourHint && step && step.fallbackHint) {
          tourHint.textContent = step.fallbackHint;
          tourHint.classList.remove("hidden");
        } else if (tourHint) {
          tourHint.classList.add("hidden");
        }
      }

      // Measure tooltip after content update and clamp strictly inside viewport (320px-safe)
      const tRect = tourTooltip.getBoundingClientRect();
      const tW = Math.min(tRect.width || 320, vw - pad * 2);
      const tH = tRect.height || 220;
      let left = Math.round((vw - tW) / 2);
      let top = Math.round((vh - tH) / 2);
      let placement = "center";

      if (targetVisible) {
        const targetCenterX = rect.left + rect.width / 2;
        const targetCenterY = rect.top + rect.height / 2;
        const belowTop = Math.round(rect.bottom + spotPad + 12);
        const aboveTop = Math.round(rect.top - spotPad - tH - 12);
        const rightLeft = Math.round(rect.right + spotPad + 12);
        const leftLeft = Math.round(rect.left - spotPad - tW - 12);

        if (belowTop + tH <= vh - pad) {
          placement = "bottom";
          top = belowTop;
          left = Math.round(targetCenterX - tW / 2);
        } else if (aboveTop >= pad) {
          placement = "top";
          top = aboveTop;
          left = Math.round(targetCenterX - tW / 2);
        } else if (vw < 768) {
          placement = "bottom";
          left = Math.round((vw - tW) / 2);
          top = Math.max(pad, vh - tH - pad);
        } else if (vw >= 640 && rightLeft + tW <= vw - pad) {
          placement = "right";
          left = rightLeft;
          top = Math.round(targetCenterY - tH / 2);
        } else if (vw >= 640 && leftLeft >= pad) {
          placement = "left";
          left = leftLeft;
          top = Math.round(targetCenterY - tH / 2);
        } else {
          placement = "center";
          left = Math.round((vw - tW) / 2);
          top = Math.max(pad, Math.round((vh - tH) / 2));
        }

        left = Math.max(pad, Math.min(vw - tW - pad, left));
        top = Math.max(pad, Math.min(vh - tH - pad, top));

        const arrowX = Math.max(20, Math.min(tW - 20, Math.round(targetCenterX - left)));
        const arrowY = Math.max(20, Math.min(tH - 20, Math.round(targetCenterY - top)));
        tourTooltip.style.setProperty("--arrow-left", `${arrowX}px`);
        tourTooltip.style.setProperty("--arrow-top", `${arrowY}px`);
      } else {
        left = Math.max(pad, Math.min(vw - tW - pad, left));
        top = Math.max(pad, Math.min(vh - tH - pad, top));
      }

      tourTooltip.setAttribute("data-placement", placement);
      tourTooltip.style.left = `${left}px`;
      tourTooltip.style.top = `${top}px`;
    }

    function renderTourStep() {
      if (!tourOverlay || !tourBadge || !tourTitle || !tourBody) return;
      const isComplete = tourIdx >= TOUR_STEPS.length;
      if (isComplete) {
        tourBadge.textContent = "Tour Complete";
        tourTitle.textContent = "You're ready to report a hazard";
        tourBody.textContent = "You've seen all 4 steps — from reporting a site hazard to mandatory manual HSE Officer sign-off. Tap below to log your first hazard or close the tour.";
        if (tourHint) tourHint.classList.add("hidden");
        if (tourPrevBtn) tourPrevBtn.disabled = false;
        if (tourStartReportBtn) tourStartReportBtn.classList.remove("hidden");
        if (tourQuickStartBtn) tourQuickStartBtn.classList.add("hidden");
        if (tourNextBtn) tourNextBtn.textContent = "Done";
      } else {
        const step = TOUR_STEPS[tourIdx];
        tourBadge.textContent = `Step ${tourIdx + 1} of ${TOUR_STEPS.length}`;
        tourTitle.textContent = step.title;
        tourBody.textContent = step.body;
        if (tourPrevBtn) tourPrevBtn.disabled = tourIdx === 0;
        if (tourStartReportBtn) tourStartReportBtn.classList.add("hidden");
        if (tourQuickStartBtn) tourQuickStartBtn.classList.toggle("hidden", tourIdx !== 0);
        if (tourNextBtn) tourNextBtn.textContent = tourIdx === TOUR_STEPS.length - 1 ? "Finish →" : "Next →";
      }
      requestAnimationFrame(() => positionTourOverlay(true));
    }

    function openGuidedTour(startIndex = 0) {
      if (!tourOverlay) return;
      stopSpeech();
      tourIdx = Math.max(0, Math.min(TOUR_STEPS.length, Number(startIndex) || 0));
      tourOpen = true;
      tourOverlay.classList.remove("hidden");
      tourOverlay.setAttribute("aria-hidden", "false");
      stepModeBtn.setAttribute("aria-pressed", "true");
      renderTourStep();
      if (tourTooltip) tourTooltip.focus();
    }

    function closeGuidedTour() {
      if (!tourOverlay) return;
      stopSpeech();
      tourOpen = false;
      tourOverlay.classList.add("hidden");
      tourOverlay.setAttribute("aria-hidden", "true");
      if (tourSpotlight) tourSpotlight.classList.add("hidden");
      stepModeBtn.setAttribute("aria-pressed", "false");
    }

    stepModeBtn.addEventListener("click", () => openGuidedTour(0));
    stepCards.forEach((card, idx) => {
      const titleEl = card.querySelector(".guide-step-title");
      const label = titleEl ? titleEl.textContent.trim() : `Step ${idx + 1}`;
      card.setAttribute("role", "button");
      card.setAttribute("tabindex", "0");
      card.setAttribute("aria-label", `Start Guided Tour at Step ${idx + 1}: ${label}`);
      card.addEventListener("click", () => openGuidedTour(idx));
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openGuidedTour(idx);
        }
      });
    });
    if (tourSkipBtn) tourSkipBtn.addEventListener("click", closeGuidedTour);
    if (tourPrevBtn) {
      tourPrevBtn.addEventListener("click", () => {
        if (tourIdx > 0) {
          stopSpeech();
          tourIdx -= 1;
          renderTourStep();
        }
      });
    }
    if (tourNextBtn) {
      tourNextBtn.addEventListener("click", () => {
        stopSpeech();
        if (tourIdx >= TOUR_STEPS.length) {
          closeGuidedTour();
        } else {
          tourIdx += 1;
          renderTourStep();
        }
      });
    }
    if (tourStartReportBtn) {
      tourStartReportBtn.addEventListener("click", () => {
        closeGuidedTour();
        const reportBtn = document.getElementById("openModalBtn");
        if (reportBtn) {
          try { reportBtn.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (_e) {}
          reportBtn.focus();
        }
      });
    }
    if (tourOverlay) {
      tourOverlay.addEventListener("click", (e) => {
        if (e.target === tourOverlay) closeGuidedTour();
      });
    }
    if (tourReadBtn) {
      tourReadBtn.addEventListener("click", () => {
        const spoken = `${tourTitle ? tourTitle.textContent : ""}. ${tourBody ? tourBody.textContent : ""}`;
        speakText(spoken);
      });
    }
    if (readAloudBtn) {
      readAloudBtn.addEventListener("click", () => {
        if (tourOpen) {
          const spoken = `${tourTitle ? tourTitle.textContent : ""}. ${tourBody ? tourBody.textContent : ""}`;
          speakText(spoken);
          return;
        }
        const safetyText = (document.getElementById("guideSafetyNote")?.textContent || "").trim();
        const overviewText = stepCards.map((c) => c.textContent.trim()).join(". ") + ". " + safetyText;
        speakText(overviewText);
      });
    }
    if (closeGuideBtnEl) closeGuideBtnEl.addEventListener("click", stopSpeech);
    let tourPosRafId = null;
    function scheduleTourReposition() {
      if (!tourOpen || tourPosRafId !== null) return;
      tourPosRafId = requestAnimationFrame(() => {
        tourPosRafId = null;
        if (tourOpen) positionTourOverlay(false);
      });
    }
    window.addEventListener("resize", scheduleTourReposition);
    window.addEventListener("scroll", scheduleTourReposition, { passive: true });
    document.addEventListener("keydown", (e) => {
      if (tourOpen && e.key === "Escape") closeGuidedTour();
    });
  })();

  // Guarded Browser WebMCP tool registration (read-only / draft-only; never auto-closes)
  (function registerWebMcpTools() {
    try {
      const ctx = (typeof document !== "undefined" && document.modelContext && typeof document.modelContext.registerTool === "function")
        ? document.modelContext
        : (typeof navigator !== "undefined" && navigator.modelContext && typeof navigator.modelContext.registerTool === "function" ? navigator.modelContext : null);
      if (!ctx) return;
      ctx.registerTool({
        name: "get_safety_overview",
        description: "Return current SiteReady AI safety overview counts (read-only; respects Demo Mode and HITL rules).",
        inputSchema: { type: "object", properties: {} },
        execute: async () => {
          const openEl = document.getElementById("openHazardsCount");
          const closedEl = document.getElementById("closedActionsCount");
          return {
            demoModeOn: Boolean(demoModeOn),
            openHazards: openEl ? openEl.textContent : "0",
            verifiedClosed: closedEl ? closedEl.textContent : "0",
            autoClosure: false,
            humanApprovalRequired: true
          };
        }
      });
      ctx.registerTool({
        name: "draft_hazard_triage",
        description: "Generate a local deterministic safety triage draft without creating or closing records (mandatory HSE Officer sign-off required).",
        inputSchema: {
          type: "object",
          properties: { description: { type: "string", description: "Construction site hazard description" } },
          required: ["description"]
        },
        execute: async (args) => {
          const text = String((args && args.description) || "").trim();
          const scrubbed = typeof redactPiiForAi === "function" ? redactPiiForAi(text) : text;
          const draft = typeof runRuleBasedAnalysis === "function" ? runRuleBasedAnalysis(scrubbed) : { category: "General Site Safety Hazard", priority: "Medium" };
          return { ...draft, autoClosure: false, humanApprovalRequired: true };
        }
      });
    } catch (_webMcpErr) {}
  })();

  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }
})();
