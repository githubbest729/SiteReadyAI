# APP_FLOW — Routes, Role Buckets, Modals & Session Lifecycle

> Source baseline: commit `b227821` (`main`).

## 1. Routes (`vercel.json` & Root HTML)
| Path | File | Purpose |
|---|---|---|
| `/` or `/index.html` | `index.html` | Public landing page |
| `/demo` or `/demo.html` | `demo.html` | Main MizanHSE workspace (`/demo` rewritten via `vercel.json:106-108`) |
| `/privacy.html` | `privacy.html` | Standalone Privacy Policy |
| `/terms.html` | `terms.html` | Standalone Terms of Service |
| `/cookies.html` | `cookies.html` | Standalone Cookie / Local Storage Policy |
| `/refunds.html` | `refunds.html` | Standalone Refund / Future Pilot Billing Policy |
| `/404.html` | `404.html` | Fallback error page |
| `/favicon.ico` | `/assets/favicon.svg` | Rewrite defined in `vercel.json:102-104` |
| `/sitemap.xml`, `/robots.txt`, `/llms.txt` | root static files | SEO & AI discovery (`Link` headers on `/`, `/index.html`, `/demo`, `/demo.html`) |
| `/.well-known/ard.json`, `/.well-known/agent-card.json` | `.well-known/*` | Agent resource discovery manifests (1h cache) |

## 2. Role Buckets (`role-routing.js`)
All raw roles normalize into 3 functional buckets (`role-routing.js:2-35`):

| Bucket | Aliases Mapped | Allowed Sections | `data-ui-mode` |
|---|---|---|---|
| `worker` | `worker`, `field_worker`, `laborer`, `helper`, `rigger`, `scaffolder`, `viewer` (default) | `hazard-reports` | `worker` |
| `supervisor` | `supervisor`, `site_supervisor`, `foreman`, `area_lead`, `coordinator` | `overview`, `hazard-reports`, `corrective-actions` | `supervisor` |
| `hse_officer` | `hse_officer`, `lead_hse_officer`, `hse`, `owner`, `safety_manager`, `manager`, `admin` | `overview`, `hazard-reports`, `corrective-actions`, `safety-analytics`, `agent-command-center`, `settings` | `manager` |

### Pre-Paint Role Hydration (`demo.html:82-83`)
1. Default `<body>` attributes: `data-role-bucket="worker" data-ui-mode="worker"`.
2. Inline pre-paint script reads `localStorage["sb-pgqatkmuhaqjoysgnrvj-auth-token"]`.
3. Extracts role from JWT `app_metadata.role`, `session.user.app_metadata.role`, `session.app_metadata.role`, non-generic JWT `role` (explicitly ignoring `authenticated` and `anon`), or cached `localStorage["mizanhse.lastRoleBucket"]` (written in `app.js:983` as `"hse_officer"` or `"worker"`).
4. Sets `data-role-bucket`, `data-ui-mode`, `data-prepaint-auth="signed-in"`, and `window.__supabaseSession` before first paint to prevent CLS.

## 3. Modals, Drawers & Panels (`demo.html` + `platform-module.js`)
- **Modals:** `#hazardModal`, `#hseVerifyModal`, `#resetDemoModal`, `#accessCodeModal`, `#dataPrivacyModal`, `#cmmsModal`, `#signInModal` (contains `#supervisorCodePanel`), `#governanceModal`, `#infoModal`, `#workspaceTourModal`.
- **Drawers & Side Panels:** `#hazardDetailPanel`, `#adminDemoDrawer` (Practice Mode & Setup), `#executionLogDrawer`.
- **Inline Regions:** `#autonomousAgentPanel` (AI Helper), `#workerDecisionQueue` (`hidden` by default).
- **Platform Hub:** `#platformHubModal` (injected by `platform-module.js` via `#openPlatformHubBtn`: Safety Rules & Help, Unclear Voice Notes, Site-Wide Alerts, Upload Old Files).

## 4. Auth, Cloud Sync & Sign-Out Reset Flow (`app.js:40-83`)
1. **Sign-in:** Supports Google OAuth (`signInWithOAuth`) and email/password (`signInWithPassword`). On `INITIAL_SESSION` / `SIGNED_IN`:
   - Clears `#access_token=` / `#refresh_token=` from URL hash via `window.history.replaceState`.
   - Calls `reconcileGeolocationPermission({ clearCacheOnChange: true })` and `loadAndSyncCloudData()`.
   - Updates `localStorage["mizanhse.lastRoleBucket"]` after loading `company_members` / `profiles` (`app.js:963-984`).
   - Deletes `document.body.dataset.prepaintAuth`.
2. **Sign-out (`event === "SIGNED_OUT"`):**
   - Deletes `localStorage["mizanhse.lastRoleBucket"]`.
   - Sets `cloudSyncStatus = "offline"`.
   - Reloads local-only browser data (`loadHazards()`, `loadCorrectiveActions()`, `loadHazardLogs()`).
   - Re-renders tables, summary cards, live facts, cloud auth status, and runs `syncRoleRoutingWithSession(session, event)`.
   - Deletes `document.body.dataset.prepaintAuth`.
3. **Unverified runtime check:** Real-phone iOS Safari / Android Chrome verification of cold-load CLS and sign-out reset is pending (`NEEDS_DASHBOARD_CHECK` / manual QA).
