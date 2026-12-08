---
name: code-review
description: Review SiteReady AI diffs for bugs, CLS regressions, PII leaks, and gate_test.js compliance before committing.
---
# SiteReady AI Code Review Workflow
1. Inspect `git diff` across all modified files (`index.html`, `app.js`, `styles.css`, `sw.js`, `gate_test.js`, `api/analyze.mjs`).
2. Verify all existing HTML IDs, `CLS: 0` layout constraints, PII redaction (`redactPiiForAi`), and human-in-the-loop HSE approval gates remain intact.
3. Confirm `styles.css?v=...`, `app.js?v=...`, and `SHELL_CACHE` in `sw.js` are bumped together and matched in `gate_test.js`.
4. Run `node gate_test.js` and confirm all 639 tests pass (`0` failed) before recommending a commit/push.
