# SiteReady AI — Architecture & Engineering Boundaries

## 1. Agent Purpose, Scope & Boundaries
SiteReady AI is a construction site safety management workspace and bounded autonomous hazard-triage assistant built for UAE SME contractors (aligned with Dubai Municipality Safety Framework and Abu Dhabi ADOSH-SF workflows, with optional US OSHA 29 CFR 1926 presets).

- **In-Scope Autonomous Actions:**
  - Detect and classify site hazard descriptions submitted in English or Arabic.
  - Check regional regulation context and site permit status across a bounded ReAct loop (hard cap of 5 steps).
  - Draft prioritized corrective actions and flag overdue High/Critical items for review.
  - Scrub personal identifiers (emails, phone numbers, UAE Emirates IDs, and labeled passport, badge/employee & visa numbers) on both client and server before outbound AI calls.
- **Hard Boundaries (Human-in-the-Loop Gate):**
  - `autoClosure: false` and `humanApprovalRequired: true` are strictly enforced across client and server code.
  - A qualified human HSE Officer must explicitly Approve, Edit, or Reject every draft action and manually verify closure on site.
  - Low-confidence (<75%), vague, high-risk, or out-of-scope inputs automatically escalate to human HSE review.
  - Prompt-injection and authority-spoofing attempts are blocked before execution.
  - If site connectivity drops or live AI exceeds an 8-second timeout, built-in offline Backup Rules take over automatically.

## 2. Backend Framework Choice
SiteReady AI uses **Node.js ESM Serverless Functions** deployed on Vercel (`api/*.mjs`), sharing core triage logic with Netlify-compatible handlers (`netlify/functions/analyze.mjs`).

- **Why Node.js Serverless over a long-running Express/FastAPI/NestJS server:**
  - Zero always-on server maintenance and automatic HTTPS + strict Content Security Policy (CSP) headers via `vercel.json`.
  - Low-latency stateless execution with built-in scale-to-zero cost control suitable for pre-pilot and SME deployments.
  - Shared JavaScript/ESM validation and PII redaction rules between backend handlers and the 804-test automated suite.

## 3. Architecture Decision: Modular Serverless Monolith
We intentionally chose a **Modular Serverless Monolith** (single repository, isolated stateless endpoints) rather than distributed microservices.

- **Stateless Endpoints:**
  - `/api/analyze` — Live hazard triage (Anthropic Claude Haiku 4.5 primary, automatic Google Gemini 3.5 Flash-Lite fallback) + zero-cost readiness probe.
  - `/api/agent` — Bounded 5-step safety reasoning check with permit/regulation lookups and mandatory human approval output.
  - `/api/monitor` — Read-only health check and scheduled Vercel Cron overdue escalation check (notify-only, never mutates or auto-closes records).
  - `/api/tts` — Optional text-to-speech endpoint with graceful browser `speechSynthesis` fallback.
  - `/api/log-error` — Lightweight, PII-scrubbed client error telemetry endpoint.
- **Trade-off:** Avoids network hops, service-discovery complexity, and multi-repo drift while keeping each endpoint cleanly isolated and independently testable.

## 4. Folder & Layer Map
| Path | Architectural Layer | Responsibility |
| :--- | :--- | :--- |
| `api/*.mjs` | Routes, Agent Loop & Serverless Controllers | HTTP validation, CORS allowlists, rate limiting, AI/agent orchestration, health checks |
| `netlify/functions/analyze.mjs` | Core Triage Service | Single source of truth for prompt delimiting, PII scrubbing, high-risk escalation, and model fallback |
| `region-presets.js` | Domain Models & Rule Config | Jurisdiction presets (Dubai Municipality, ADOSH-SF, US OSHA) and localized terminology |
| `index.html`, `app.js`, `styles.css`, `sw.js` | Offline-First Client Shell (<= 750 KB) | Bilingual EN/AR UI, local-first storage, deterministic offline Backup Rules, optional Supabase RLS sync |
| `terms.html`, `privacy.html`, `status.html`, `status.js` | Standalone Governance & Status Pages | Zero-bloat legal notices and real-time endpoint probes outside the core shell budget |
| `gate_test.js`, `logic_test.mjs` | Automated Verification Suite | 642 safety gate tests + 98 logic/security/accessibility/landing tests |
| `docs/` | Specifications & Evidence | Architecture decisions, submission evidence pack, and visual assets |

## 5. Environment-Based Configuration
Configuration adapts automatically across three environments without code edits:

- **Development (`localhost` / `127.0.0.1`):** Static preview uses local browser storage and offline Backup Rules; serverless functions can be tested locally with `.env.local` (copied from `.env.example`).
- **Staging / Preview (`VERCEL_ENV=preview`):** Vercel automatically builds isolated preview URLs for pull requests and branches using preview environment variables.
- **Production (`VERCEL_ENV=production`):** Live site served at `https://sitereadyai.vercel.app/` (with GitHub Pages mirror at `https://githubbest729.github.io/SiteReadyAI/` routing live AI calls to Vercel over an explicit HTTPS CORS allowlist).

## 6. Secrets Management
- All third-party credentials (`ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `CRON_SECRET`, webhook URLs) are stored exclusively in **Vercel Environment Variables** and **GitHub Actions Secrets**.
- Secrets are read strictly via `process.env` inside server-side functions; automated gate tests verify zero API keys exist in frontend source files.
- `.env.example` documents required keys with placeholder values only, while `.gitignore` blocks local `.env` files from being committed.

## 7. DNS-AID (Custom Domain Setup)
- **Why `sitereadyai.vercel.app` Cannot Publish DNS-AID or DNSSEC Directly:** `sitereadyai.vercel.app` sits on Vercel's shared `vercel.app` DNS zone (`ns1.vercel-dns-3.com`). Application code and Vercel project settings cannot publish authoritative `SVCB` (type 64) / `HTTPS` (type 65) records or enable DNSSEC signing (`AD: true`) on the shared `vercel.app` zone.
- **Custom Domain DNS-AID Setup (per `draft-mozleywilliams-dnsop-dnsaid` & RFC 9460):** If a custom domain (such as `sitereadyai.site` or `sitereadyai.online`) is attached and hosted on a DNS provider supporting `SVCB`/`HTTPS` records and DNSSEC (e.g., Cloudflare DNS or AWS Route 53), publish `ServiceMode` (priority `>= 1`) records under `_agents`:

```dns
; Agent discovery index (SVCB type 64 / HTTPS type 65, ServiceMode priority 1)
_index._agents.sitereadyai.site.  300 IN SVCB  1 sitereadyai.site. alpn="h2,h3" port="443" mandatory="alpn,port"

; Bounded HSE Agent (A2A / HTTP+JSON endpoint)
_a2a._agents.sitereadyai.site.    300 IN HTTPS 1 sitereadyai.site. alpn="h2,h3" port="443" mandatory="alpn,port"

; MCP Server Card & HTTP transport
_mcp._agents.sitereadyai.site.    300 IN HTTPS 1 sitereadyai.site. alpn="h2,h3" port="443" mandatory="alpn,port"
```

- **Custom SvcParamKey Guidance (`keyNNNNN`):** When advertising experimental or private-use DNS-AID SvcParamKeys (such as endpoint path or capability hints before IANA assignment), encode them using RFC 9460 numeric presentation format (`keyNNNNN="..."`, e.g., in the private-use range `65280–65534`) and only list keys in `mandatory=` that resolvers/clients are required to understand.
- **DNSSEC Activation:** Enable DNSSEC signing on the authoritative DNS zone for the custom domain and publish the generated `DS` record at the domain registrar so validating resolvers return authenticated (`AD: true`) answers.
