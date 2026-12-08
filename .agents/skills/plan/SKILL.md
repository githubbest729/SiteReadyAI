---
name: plan
description: Plan changes to SiteReady AI safely before editing code, preserving CLS 0, human-in-the-loop HSE sign-off, and all 642 gate tests.
---
# SiteReady AI Planning Workflow
1. Read `gate_test.js` first to identify pinned asset versions (`styles.css?v=`, `app.js?v=`, `SHELL_CACHE`), required HTML IDs, and layout assertions.
2. List the exact files to modify (`index.html`, `app.js`, `styles.css`, `sw.js`, `gate_test.js`, `api/analyze.mjs`) and confirm zero `CLS` impact and mandatory human HSE approval/closure gates.
3. Break multi-file edits into discrete steps, bump cache/version strings in sync, and specify verification commands (`node gate_test.js`).
