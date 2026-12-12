/* SiteReady AI — Lightweight Motion Helpers */
(function () {
  function replayClass(el, className, durationMs) {
    if (!el) return;
    el.classList.remove(className);
    void el.offsetWidth; // restart CSS animation cleanly
    el.classList.add(className);
    if (durationMs) {
      setTimeout(() => el.classList.remove(className), durationMs);
    }
  }

  // Expose tiny helpers you can call anywhere in your existing JS
  window.SiteReadyMotion = {
    popNumber(el) {
      replayClass(el, 'sr-pop-in', 260);
    },
    swapText(el, newText) {
      if (!el) return;
      el.textContent = newText;
      replayClass(el, 'sr-text-swap', 220);
    },
    shakeError(el) {
      replayClass(el, 'sr-shake', 340);
    },
    dissolveClear(inputEl) {
      if (!inputEl) return;
      replayClass(inputEl, 'sr-dissolve', 240);
      setTimeout(() => { inputEl.value = ''; }, 100);
    },
    checkIconHTML() {
      return '<svg class="sr-check-svg" width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">' +
             '<path d="M4 10.5L8 14.5L16 6.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>' +
             '</svg>';
    }
  };

  // Automatically animate KPI numbers when sidebar views change
  document.addEventListener('click', (e) => {
    const navBtn = e.target.closest('nav button, aside button');
    if (!navBtn) return;
    setTimeout(() => {
      document.querySelectorAll('[data-kpi], .kpi-value').forEach((el) => {
        window.SiteReadyMotion.popNumber(el);
      });
    }, 30);
  });
})();