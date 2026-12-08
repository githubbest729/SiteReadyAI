# SiteReady AI — Project-Scoped Instincts & Invariants

Captured from production hardening, Lighthouse 100/100 optimization, Arabic RTL, Voice Engine v2, and UAE 2026 HSE roadmap sessions.

## Core Invariants (Never Break)
1. **Human-in-the-Loop HSE Gate:** AI only drafts hazard classifications, 2026 CoP citations, and suggested actions (`autoClosure: false`, `requiresHseApproval: true`). Creating or marking any action `Verified Closed` always requires explicit authorized human HSE sign-off + After-Fix photo + UTC/UAE GST timestamp + GPS/site location.
2. **CLS: 0 Above the Fold:**
   - Never unhide normal-flow banners above `#summaryGrid` on startup (`#fallbackNotice` stays `display: none !important;` because `.status-strip--4col` `#aiModeBadge` is the single authoritative AI status).
   - Reserve explicit `min-height` on `.page-header`, `.page-subtitle`, `.demo-banner`, `.status-strip--4col`, `.readonly-guidance-banner`, and `.summary-grid--4col .stat-card`.
   - Load Google Fonts (`Plus Jakarta Sans`) non-blocking via `rel="preload" as="style" onload="..."` with `<noscript>` fallback.
3. **Version & Service Worker Sync:**
   - Always bump `styles.css?v=N`, `app.js?v=N`, and `SHELL_CACHE` (`siteready-shell-vM`) together across `index.html`, `sw.js`, and `gate_test.js` (currently `styles.css?v=83`, `app.js?v=83`, `siteready-shell-v81`).
4. **Line Endings:** Keep **CRLF** in `gate_test.js` and **LF** in all other files (`index.html`, `styles.css`, `app.js`, `sw.js`, `api/*`).
5. **Gate Test Suite:** Always run `node gate_test.js` before committing — currently **642 / 642 passed** (0 failed).

## Key Gotchas & Proven Fixes
- **`.modal-overlay` Visibility:** `.modal-overlay` requires BOTH removing `.hidden` AND adding `.open` to become visible. Always enforce `.modal-overlay:not(.open):not(.is-open):not([data-open="true"]) { display: none !important; pointer-events: none !important; }` so closed modal buttons (e.g., `#accessCodeCancelBtn2`) can never ghost-overlay page buttons on `320px` screens.
- **`overflow-x: hidden` on Flex Action Footers:** Setting `overflow-x: hidden` on `.modal-actions` implicitly turns `overflow-y` into a scroll box and clips stacked buttons on `320px` phones. Keep `.modal-actions` `overflow: visible; height: auto;` on `<= 480px`.
- **Safe Proof-Photo Preview DOM:** Never interpolate `FileReader` data URLs into `innerHTML`. Validate `/^data:image\/(png|jpe?g|webp|gif);base64,/i` (blocking `image/svg+xml`) and build `<img>` via `document.createElement("img")`.
- **PII Scrubbing (Defense-in-Depth):** Both `app.js` and `api/analyze.mjs` run `redactPiiForAi()` stripping emails, UAE Emirates IDs (`784-...`), passport/badge/visa IDs, and phone numbers before any AI payload leaves the server.
- **GitHub Pages Duplicate Artifact Error:** Keep `.github/workflows/pages.yml` split into separate `build` and `deploy` (`needs: build`) jobs with `cancel-in-progress: false` so re-runs never upload duplicate `github-pages` artifacts.
- **Desktop Sidebar vs. Footer Offset:** Because `body > footer` sits outside `.main-wrapper`, offset it by `margin-left: 260px` in LTR and `margin-right: 260px` in `[dir="rtl"]` on `>= 769px`.
