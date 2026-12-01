# CONTRIBUTING.md — SiteReady AI

This file explains how to run this project locally, how to verify it, and the
strict scope rules for anyone working in this codebase — including AI coding
agents.

---

## 1. Local Setup

### Prerequisites
- **Node.js** ≥ 16 (recommended: v18 or v20)
- **Git** (for cloning)
- **No local dependencies required** — this is a static frontend app + Netlify
  serverless function. No `npm install` needed to run.

### Clone & run
```bash
# 1. Clone
git clone https://github.com/githubbest729/SiteReadyAI.git
cd SiteReadyAI

# 2. Open the site
# Option A: serve the folder with any static server (recommended for local dev)
npx serve .
# or
python3 -m http.server 8080
# then open http://localhost:8080

# Option B: open index.html directly in a browser
# (read-only; some features like localStorage require a local server or file://)

# 3. For live AI testing (optional)
# Netlify function requires ANTHROPIC_API_KEY + ANTHROPIC_BASE_URL env vars.
# Not required to run the frontend locally — the fallback rule engine works
# out of the box.
```

---

## 2. Verify the Code

### Syntax check (required before any commit)
```bash
# Check app.js for syntax errors (build step)
node --check app.js

# Expected output: "app.js SYNTAX OK" (exit code 0)
```

### Run the evaluation harness (optional)
```bash
# Run 25 scenario tests against /.netlify/functions/analyze
node scripts/run-evaluation.mjs

# Note: if the function is unreachable (e.g., no API key deployed), the harness
# returns 0% pass. This is expected — not a model failure. See README.md.
```

---

## 3. Cache-Busting Rules

To force browsers to fetch the latest version of `app.js`:

1. Bump the cache-busting query string in `index.html`:
   ```html
   <script src="app.js?v=2" defer></script>
   ```
2. Never change `app.js` without also bumping the version query string — otherwise
   users see a stale cached copy and the demo looks broken.

---

## 4. Strict Scope & Safety Rules for AI Coding Agents

**If you are an AI coding agent (or a human working under AI oversight), STOP
the moment you see any of the following. Do not modify, touch, or attempt to fix:

| Category | Forbidden actions |
|---|---|
| **API keys / secrets** | NEVER modify, create, or read `ANTHROPIC_API_KEY`, `ANTHROPIC_BASE_URL`, or any environment variable. These live server-side in Netlify. |
| **Core logic** | NEVER change `app.js` or `styles.css` outside your explicit task scope. These are the fallback and UI logic — leave them untouched. |
| **Evaluation** | NEVER modify `scripts/run-evaluation.mjs` or `docs/metrics.json`. These are the judge's benchmark. |
| **Deployment config** | NEVER modify `netlify.toml`, `netlify/functions/analyze.mjs`, or any file in `netlify/`. |
| **Deployed site** | NEVER push to `main` or attempt a deploy. The site is under competition review. |

### What you ARE allowed to do
- Read and edit **Markdown documentation** (`.md` files).
- Edit **README.md**, `ARCHITECTURE.md`, `CONTRIBUTING.md`, `docs/pitch-deck-script.md`.
- Create new Markdown documentation files.
- Update the **Screenshots** table if screenshot files exist.
- Write new Markdown documentation files.

### Human approval gate
If you are uncertain whether a change falls under "core logic" or "documentation,"
**ask the human reviewer first**. A documentation change that accidentally
silently alters a variable name in `app.js` breaks the whole demo. When in
doubt, publish the diff first and wait for confirmation.

---

## 5. The Human Approval Gate (AI Context)

The same rule applies to AI agents working in this repo as applies to the
product itself: **human approval is mandatory before any action is created.**

- You are the **analyst**. You classify, but you never decide.
- You detect risk (missing API key, unreachable endpoint, malformed data) and
  surface it — you never act on it.
- If you've made a change that touches `app.js`, `styles.css`, `netlify.toml`,
  or `netlify/functions/`, you have overstepped and must stop.

---

## 6. Troubleshooting

| Symptom | Fix |
|---|---|
| `node: command not found` | Install Node.js ≥ 16 |
| `node --check app.js` fails | Syntax error in `app.js` — do not commit until fixed |
| Demo shows stale UI after edits | Cache-bust: bump `?v=2` in `index.html` script tag |
| Evaluation returns 0% | Expected — endpoint unreachable. See README.md for explanation |
| `localStorage` data persists | Clear browser storage, or click "Wipe all data" in UI |
