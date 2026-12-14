// Vercel Routing Middleware (zero dependencies, scoped strictly to `/`).
// Serves Markdown when a client negotiates `Accept: text/markdown`, and passes
// all normal browser (`Accept: text/html`) requests straight through to static index.html.

const MARKDOWN_BODY = `---
agent:
  endpoint: "https://sitereadyai.vercel.app/.well-known/search?q={query}"
  method: "GET"
  instructions: "Query construction HSE capabilities, governance rules, API endpoints, and compliance docs using GET /.well-known/search?q={query}. All hazard actions require human HSE Officer approval (autoClosure: false)."
  documentation: "https://sitereadyai.vercel.app/llms.txt"
---

# SiteReady AI — Autonomous HSE Safety Operations Agent

> Governed Business AI Agent for construction HSE operations in the UAE & beyond — autonomous hazard triage, permit & regulation tool actions, continuous monitoring, and mandatory human HSE Officer sign-off (\`autoClosure: false\`).

- **Live Workspace:** https://sitereadyai.vercel.app/
- **API Catalog (RFC 9727):** https://sitereadyai.vercel.app/.well-known/api-catalog
- **MCP Server Card (SEP-1649):** https://sitereadyai.vercel.app/.well-known/mcp/server-card.json
- **Agent Skills Index:** https://sitereadyai.vercel.app/.well-known/agent-skills/index.json
- **AI Catalog (ARD):** https://sitereadyai.vercel.app/.well-known/ai-catalog.json
- **Agent Access & Auth Policy:** https://sitereadyai.vercel.app/auth.md
- **Service Status:** https://sitereadyai.vercel.app/status.html

## Bounded Autonomy & Safety Governance
- **Autonomous Actions:** Bilingual (EN/AR) hazard intake, outbound PII redaction, prompt-injection screening, regulation & site-permit lookups, corrective action drafting, and overdue risk monitoring.
- **Mandatory Human-in-the-Loop Gate:** AI never auto-approves or auto-closes corrective actions (\`autoClosure: false\`, \`humanApprovalRequired: true\`). A qualified HSE Officer must approve, edit, or reject every drafted action and manually verify closure.
- **Offline & Local-First Resilience:** Persists hazards, corrective actions, and audit logs locally in the browser with automatic deterministic rule-engine fallback when offline, plus Upstash Redis / in-memory fail-open rate limiting on cloud endpoints.

## Public & Agent Endpoints
- \`POST /api/analyze\` — Structured hazard triage with PII redaction and deterministic fallback.
- \`POST /api/agent\` — Bounded multi-step HSE operations agent (max 5 steps, human approval gate).
- \`GET /api/health\` & \`GET /api/ready\` — Service health and readiness checks.
`;

export const config = {
  matcher: ["/"],
};

export default function middleware(request) {
  const method = (request.method || "GET").toUpperCase();
  const accept = (request.headers.get("accept") || "").toLowerCase();

  if ((method === "GET" || method === "HEAD") && accept.includes("text/markdown")) {
    const tokenEstimate = Math.max(1, Math.ceil(MARKDOWN_BODY.length / 4));
    return new Response(method === "HEAD" ? null : MARKDOWN_BODY, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Vary": "Accept",
        "X-Markdown-Tokens": String(tokenEstimate),
        "Cache-Control": "public, max-age=300",
        "Link": '<https://sitereadyai.vercel.app/>; rel="canonical", </llms.txt>; rel="describedby", </.well-known/api-catalog>; rel="api-catalog"',
      },
    });
  }

  return new Response(null, {
    headers: {
      "x-middleware-next": "1",
    },
  });
}
