// Vercel Routing Middleware (zero dependencies, scoped strictly to `/` and `/.well-known/search`).
// 1. Serves Markdown on `/` when a client negotiates `Accept: text/markdown`, while passing
//    all normal browser (`Accept: text/html`) requests straight through to static index.html.
// 2. Serves Search for Agents on `GET /.well-known/search?q={query}` before static 404 fallback,
//    keeping total Vercel Hobby deployment functions within the 12-function limit.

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

const SEARCH_INDEX = [
  {
    title: "SiteReady AI — Live Autonomous HSE Safety Operations Agent",
    url: "https://sitereadyai.vercel.app/",
    summary: "Bilingual (EN/AR) construction HSE workspace with bounded autonomous hazard triage, permit & regulation tool checks, continuous monitoring, and mandatory human HSE Officer sign-off (autoClosure: false).",
    keywords: "hse safety hazard triage construction dubai uae adosh osha autonomous agent demo workspace rtl arabic english hitl approval closure",
  },
  {
    title: "LLM Product Summary (llms.txt)",
    url: "https://sitereadyai.vercel.app/llms.txt",
    summary: "Concise overview of SiteReady AI core capabilities, PII redaction, prompt-injection screening, deterministic offline fallback, and mandatory human-in-the-loop HSE approval gates.",
    keywords: "llms docs overview summary capabilities pii redaction offline fallback rules",
  },
  {
    title: "Bounded Autonomous Agent Architecture",
    url: "https://sitereadyai.vercel.app/docs/ARCHITECTURE.md",
    summary: "Technical architecture covering bounded multi-step agent execution (max 5 steps), outbound PII scrubbing, Upstash Redis / in-memory fail-open rate limiting, and localStorage persistence.",
    keywords: "architecture backend serverless upstash redis rate limit fail-open localstorage supabase rls security csp",
  },
  {
    title: "Agent Access & Authentication Policy (auth.md)",
    url: "https://sitereadyai.vercel.app/auth.md",
    summary: "Public no-signup access rules for discovery/health endpoints, rate-limit behavior (429 + Retry-After), local-first browser storage, and optional human Supabase sign-in.",
    keywords: "auth authentication access registration oauth login supabase passcode rate limit 429",
  },
  {
    title: "API Catalog (RFC 9727)",
    url: "https://sitereadyai.vercel.app/.well-known/api-catalog",
    summary: "Machine-readable linkset catalog for POST /api/analyze and POST /api/agent with service descriptions, documentation, and health/status links.",
    keywords: "api catalog linkset analyze agent endpoints rfc 9727 rest json",
  },
  {
    title: "MCP Server Card (SEP-1649)",
    url: "https://sitereadyai.vercel.app/.well-known/mcp/server-card.json",
    summary: "SEP-1649 manifest exposing HTTP transport (https://sitereadyai.vercel.app/api/agent) and bounded HSE tools: search_regulations, check_permit_status, draft_corrective_action, request_human_approval.",
    keywords: "mcp server card sep-1649 tools search_regulations check_permit_status draft_corrective_action request_human_approval",
  },
  {
    title: "Agent Skills Index",
    url: "https://sitereadyai.vercel.app/.well-known/agent-skills/index.json",
    summary: "Verified skill entries (hse-hazard-triage, bounded-agent-architecture, agent-auth-and-access) with SHA-256 content digests.",
    keywords: "skills index sha256 digest hse-hazard-triage bounded-agent-architecture",
  },
  {
    title: "AI Catalog (ARD Manifest)",
    url: "https://sitereadyai.vercel.app/.well-known/ai-catalog.json",
    summary: "Agentic Resource Discovery (ARD) catalog with urn:air identifiers, IANA types, and representative queries for SiteReady AI resources.",
    keywords: "ard ai-catalog urn air discovery resources",
  },
  {
    title: "Service Status & Health",
    url: "https://sitereadyai.vercel.app/status.html",
    summary: "Public operational status page alongside GET /api/health and GET /api/ready JSON checks.",
    keywords: "status health ready uptime monitoring probe",
  },
  {
    title: "Privacy Policy & Terms of Service",
    url: "https://sitereadyai.vercel.app/privacy.html",
    summary: "Privacy safeguards (PII scrubbing, AI training opt-out, local data deletion) and Terms of Service (https://sitereadyai.vercel.app/terms.html).",
    keywords: "privacy terms legal pii opt-out delete data gdpr compliance",
  },
];

function sanitizeQuery(raw) {
  return String(raw || "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

function searchEntries(query) {
  if (!query) return SEARCH_INDEX.slice(0, 6);
  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9\u0600-\u06ff_-]+/i)
    .filter((t) => t.length >= 2);
  if (terms.length === 0) return SEARCH_INDEX.slice(0, 6);

  const scored = SEARCH_INDEX.map((entry) => {
    const haystack = `${entry.title} ${entry.summary} ${entry.keywords} ${entry.url}`.toLowerCase();
    let score = 0;
    for (const term of terms) {
      if (entry.title.toLowerCase().includes(term)) score += 3;
      else if (entry.keywords.includes(term)) score += 2;
      else if (haystack.includes(term)) score += 1;
    }
    return { entry, score };
  })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.entry);

  return scored.length > 0 ? scored : SEARCH_INDEX.slice(0, 5);
}

function handleAgentSearch(request, url) {
  const method = (request.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET, HEAD" },
    });
  }
  const query = sanitizeQuery(url.searchParams.get("q") || "");
  const label = query || "all SiteReady AI resources";
  const matches = searchEntries(query);
  const lines = [
    `# Search results for: ${label}`,
    "",
    `Showing ${matches.length} matching SiteReady AI resource(s). All hazard triage and corrective actions enforce mandatory human HSE Officer sign-off (\`autoClosure: false\`, \`humanApprovalRequired: true\`).`,
    "",
  ];
  for (const item of matches) {
    lines.push(`- **[${item.title}](${item.url})** — ${item.summary}`);
  }
  lines.push("");
  const body = lines.join("\n");
  return new Response(method === "HEAD" ? null : body, {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Accept-Query": "q",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=300",
    },
  });
}

export const config = {
  matcher: ["/", "/.well-known/search"],
};

export default function middleware(request) {
  const url = new URL(request.url);
  if (url.pathname === "/.well-known/search") {
    return handleAgentSearch(request, url);
  }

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
