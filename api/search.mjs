// Lightweight static-index search endpoint for AI agents (`GET /.well-known/search?q={query}`).
// Searches real public SiteReady AI docs, manifests, skills, and HSE capability descriptions.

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

export default function handler(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return res.status(405).end("Method Not Allowed");
  }

  let rawQ = "";
  if (req.query && typeof req.query.q === "string") {
    rawQ = req.query.q;
  } else if (req.url) {
    try {
      rawQ = new URL(req.url, "https://sitereadyai.vercel.app").searchParams.get("q") || "";
    } catch (_e) {
      rawQ = "";
    }
  }

  const query = sanitizeQuery(rawQ);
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
  res.setHeader("Content-Type", "text/markdown; charset=utf-8");
  res.setHeader("Accept-Query", "q");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "public, max-age=300");

  if (req.method === "HEAD") {
    return res.status(200).end();
  }
  return res.status(200).send(body);
}
