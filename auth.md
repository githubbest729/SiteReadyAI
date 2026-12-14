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
- **Site Supervisor Passcode (Local):** Protects local record mutations in the browser (demo code `1234` in Demo Mode).
- **Optional Cloud Sync (Supabase Auth):** Human HSE officers may optionally sign in via email/password or Google OAuth inside the web workspace to sync records to Supabase with Row-Level Security (RLS).
- **Third-Party OAuth / Dynamic Client Registration:** Not offered. SiteReady AI does not expose a public OAuth 2.0 authorization server or dynamic client registration endpoint for external agents.

## 4. Agent Registration
- **Automated Self-Registration:** External or automated agent self-registration is **not enabled** (`registration_required: false`; there is no automated agent registration URI or dynamic client registration endpoint).
- **Read-Only Discovery & Reference Access:** Autonomous agents may read all public discovery, search, and documentation endpoints (`/llms.txt`, `/auth.md`, `/.well-known/*`, `/api/health`, `/api/ready`) without registering or obtaining credentials.
- **Human-Governed Operational & HSE Actions:** Any persistent workspace record mutation, corrective action approval, or hazard closure requires human-governed authentication (Site Supervisor local passcode unlock or an authenticated Supabase workspace session) and mandatory human-in-the-loop HSE Officer approval (`autoClosure: false`, `humanApprovalRequired: true`).

