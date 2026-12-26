# UI — Palette, Typography, Layout, Accessibility & Social Meta

> Source baseline: commit `b227821` (`main`). Primary stylesheet: `styles.css` (loaded as `styles.css?v=112&r=8` in `demo.html:76`).

## 1. Color Tokens (`styles.css:10-61`, `styles.css:7752-7756`)
### Light Mode (`:root`)
- **Surfaces:** `--bg-page: #f4f6f9`, `--bg-surface: #ffffff`, `--bg-subtle: #f6f7f9`, `--bg-hover: #f1f5f9`.
- **Text:** `--text-navy: #0f1e36`, `--text-secondary: #414b59`, `--text-muted: #5a6370`.
- **Primary Accent:** `--accent-green: #15803d`, `--accent-green-hover: #166534`, `--accent-green-soft: #ecfdf5`, `--accent-green-border: #bbf7d0`.
- **Borders:** `--border-color: #dde2e8`, `--border-strong: #c4cedb`.
- **Semantic Badges:** Red (`#fef2f2` / `#b91c1c` / `#dc2626`), Amber (`#fffbeb` / `#b45309` / `#d97706`), Blue (`#eff6ff` / `#1d4ed8` / `#076b77`), Green (`#ecfdf5` / `#15803d`), Slate (`#f1f5f9` / `#2d3644`).

### Dark Mode (`[data-theme="dark"]`)
- **Surfaces & Text:** `--bg-page: #0b1220`, `--bg-card: #111c30`, `--text-navy: #f8fafc`, `--text-slate: #cbd5e1`.
- **Modal voice controls (`styles.css:10503-10550`):** `#1e293b` / `#334155` surfaces; `#voiceInputBtn` teal accent (`rgba(15, 118, 110, 0.22)`, border `#2dd4bf`, text `#5eead4`).

## 2. Typography & Button Rules
- **Font stack:** `"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif` (`styles.css:70-71`).
- **Minimum readable floor (`>= 12px`):** Enforced on `.assignee-avatar`, `.count-pill`, `.brand-tagline`, `.site-badge-label`, `.nav-section-label`, `.nav-count`, `.sidebar-footer .profile-badge`, `.sidebar-footer .officer-role`, `#hazardReportsSection tbody td:nth-child(n+2)::before`, and `#syncLocalPromptText` (`styles.css:10572-10574`).
  - *Minor exception still present:* `.status-strip #liveFeedToggleBtn` etc. and `.status-strip-input` at `styles.css:2377, 2383` use `11.5px`; `.status-strip .ai-mode-badge` and `.status-strip-sync` at `styles.css:2380, 2384` use `11px`.
- **Single-line buttons & radii:** `white-space: nowrap` on `.footer-text-link`, `.btn-primary`, `.btn-secondary`, `#hazardModal .modal-actions > button` (`styles.css:10486, 10573`); `--radius-sm: 8px`, `--radius-md: 12px`, `--radius-lg: 16px`.
- **Tap targets:** `#hazardModal .modal-actions > button` `min-height: 40px` desktop / `44px` on `max-width: 768px` (`styles.css:10482, 10552-10554`).

## 3. CLS & Responsive Layout Invariants
- **`.status-strip`:** `contain: layout style` (`styles.css:10567`).
  - `min-height: 132px !important` at `481px–768px` (`styles.css:10570`).
  - `min-height: 252px !important` at `max-width: 480px` with `.status-item { min-height: 44px }` (`styles.css:10571`).
- **Section reserves:** `#hazardReportsSection .table-responsive { min-height: 460px }` (`styles.css:10569`); `#correctiveActionsSection { min-height: 360px; contain: layout style; overflow-anchor: none }` (`styles.css:10579`).
- **Floating sync toast:** `#syncLocalPrompt:not(.hidden)` is `position: fixed; right: 16px; bottom: 16px; z-index: 900` (RTL flips to `left: 16px`; mobile `<= 480px` spans `left: 16px; right: 16px`).
- **Pre-paint role visibility:** `body[data-role-bucket="worker"]` hides non-worker chrome immediately via CSS (`styles.css:10563`); `body[data-prepaint-auth="signed-in"]` hides `#demoBanner` and `#readOnlyGuidanceBanner` (`styles.css:10576`).

## 4. Accessibility & File Inputs
- **Focus rings (`:focus-visible`):** `2px solid` on interactive elements (`var(--text-navy)` / `var(--brand-teal)`), `2px solid #38bdf8` inside `.sidebar`, `3px solid #38bdf8` on `.skip-to-main`, `3px solid #0f172a` under `data-high-contrast="true"` and `prefers-contrast: more` (`styles.css:2908-2915, 4016-4025, 5057-5062, 5086-5093, 7714-7718, 8824-8844`).
- **Arabic RTL:** `dir="rtl"` layout parity and `<bdi dir="auto">` wrapping on user-supplied values.
- **Photo inputs (`demo.html:1493, 1567`):** `accept="image/jpeg,image/png,image/webp"` with `capture="environment"`.

## 5. Social / Open Graph Tags
Verified present across all 6 HTML entry/legal pages (`index.html`, `demo.html`, `privacy.html`, `terms.html`, `cookies.html`, `refunds.html`):
- `og:image`: `https://sitereadyai.vercel.app/docs/overview.png`
- `twitter:card`: `summary_large_image`
