# SiteReady AI — Auth.md (Agent Access & Authentication)

SiteReady AI (`https://sitereadyai.vercel.app/`) is a **Governed Business AI Agent** for construction HSE safety operations with mandatory human-in-the-loop (HITL) approval (`autoClosure: false`, `humanApprovalRequired: true`).

## 1. Public Access (No Registration Required)
- **Interactive Web Workspace & Live Demo:** Accessible immediately at `https://sitereadyai.vercel.app/` with zero sign-up required.
- **Discovery & Health Endpoints (Read-Only):**
  - `GET /llms.txt` — LLM-readable product summary
  - `GET /.well-known/api-catalog` — RFC 9727 API catalog (`application/linkset+json`)
  - `GET /.well-known/mcp/server-card.json` — SEP-1649 MCP server card
  - `GET /.well-known/agent-skills/index.json` — Agent skills index with SHA-256 digests
  - `GET /.well-known/ai-catalog.json` — AI resource catalog
  - `GET /.well-known/poppy.json` — Agent governance & site declaration
  - `GET /api/health` and `GET /api/ready` — Service health & readiness checks

## 2. Agent API Endpoints & Guardrails
- `POST /api/analyze` — Structured construction hazard triage with outbound PII redaction, prompt-injection screening, and deterministic safety fallback.
- `POST /api/agent` — Bounded multi-step HSE operations agent (max 5 steps) with regulation lookup, permit status check, corrective action drafting, and mandatory human approval gate.
- **Rate Limiting:** Enforces burst (per-IP/minute) and daily tenant caps via Upstash Redis with automatic fail-open in-memory fallback. Exceeded limits return HTTP `429` with `Retry-After`.
- **Governance Rule:** Neither endpoint can auto-approve or auto-close corrective actions (`autoClosure: false`, `humanApprovalRequired: true`).

## 3. Optional Workspace Sign-In (Human Users)
- **Local-First Mode:** Hazards, corrective actions, and audit logs persist in browser `localStorage` without an account.
- **Site Supervisor Passcode (Local):** Protects local approval/settings mutations in the browser (`1234` in Demo Mode sandbox only — disabled in Clean Pilot, which requires a custom 6+ character code).
- **Optional Cloud Sync (Supabase Auth):** Human HSE officers may optionally sign in via email/password or Google OAuth inside the web workspace to sync records to Supabase with Row-Level Security (RLS).
- **Third-Party OAuth / Dynamic Client Registration:** Not offered. SiteReady AI does not expose a public OAuth 2.0 authorization server or dynamic client registration endpoint for external agents.

## 4. Agent Registration
- **Agent Registration Flow & Policy:** Agent registration for external automated self-service is **not enabled** (`registration_required: false`; no `/agent/identity` or token-minting endpoints exist). Agents inspect this policy at `register_uri` (`https://sitereadyai.vercel.app/auth.md`), access public discovery and reference endpoints read-only via the `anonymous` flow, and route any operational HSE hazard or corrective action request through human-governed authentication with mandatory human approval and no unauthenticated auto-closure (`autoClosure: false`, `humanApprovalRequired: true`).
- **`skill`:** `https://sitereadyai.vercel.app/.well-known/agent-skills/index.json`
- **`register_uri`:** `https://sitereadyai.vercel.app/auth.md` (canonical human-reviewed agent registration and access policy URL; automated dynamic client registration is disabled).
- **`identity_types_supported`:** `["anonymous-readonly", "human-site-supervisor", "human-hse-officer"]` (open read-only access to public discovery and documentation endpoints; workspace/HSE mutations require human identity).
- **`credential_types_supported`:** `["none", "local-passcode", "supabase-session"]` (no API keys or agent tokens are issued; supervisor access codes are stored as browser-local salted hashes, and optional cloud sync uses authenticated human Supabase sessions).
- **`identity_assertion`:** `assertion_types_supported: []`, `credential_types_supported: ["local-passcode", "supabase-session"]` (no external automated agent assertion tokens are accepted; human operators authenticate via local passcode unlock or Supabase workspace session).
- **`service_auth`:** `supported: false`, `credential_types_supported: []` (no machine-to-machine API keys, `/agent/identity`, or token-minting endpoints are exposed).
- **`anonymous`:** `credential_types_supported: ["none"]` (read-only access to public discovery, search, and documentation endpoints without credentials).
- **`claim_uri` & `revocation_uri` (`revocation_url`):** `claim_uri: null`, `revocation_uri: null`, `revocation_url: null`. Because no external agent credentials or tokens are minted, no claim flow exists; locking the session (**Lock Session**), signing out (**Sign Out**), or clearing workspace data (**Settings → Delete All My Data & Account**) immediately revokes active human local/session access.
- **Read-Only Discovery & Reference Access:** Autonomous agents may read all public discovery, search, and documentation endpoints (`/llms.txt`, `/auth.md`, `/.well-known/*`, `/api/health`, `/api/ready`) without registering.
- **Human-in-the-Loop (HITL) Governance:** Workspace and HSE mutations require supervisor access codes or authenticated human sessions, with mandatory human-in-the-loop HSE Officer approval before any action is created or closed (`autoClosure: false`, `humanApprovalRequired: true`).

