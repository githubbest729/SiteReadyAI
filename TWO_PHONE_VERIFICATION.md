# Two-Phone Auth & Role-Routing Verification

1. Phone A (Field Worker): Sign in as `bob@siteready.local` with Demo Mode OFF.
   - Verify `document.body.dataset.uiMode === "worker"`.
   - Verify `Agent Command Center`, `Export Audit Pack (PDF)`, and `CMMS Export & Webhook` are hidden.
   - Verify manual role switcher is hidden outside demo/admin override.
   - Verify `Needs My Decision` excludes `Verified Closed` items.
2. Phone B (Lead HSE Officer): Sign in as `xtn2k21@gmail.com`.
   - Verify `document.body.dataset.uiMode === "manager"`.
   - Verify `Agent Command Center` and export controls are visible.
   - Verify manual closure persists with `Verified Closed` and cloud status shows `Synced`.
3. Sign-out check: Trigger `SIGNED_OUT` on either device and confirm read-only/viewer fallback without stale elevated controls.