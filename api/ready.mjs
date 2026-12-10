export default function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Allow', 'GET, HEAD');
    res.end(JSON.stringify({ ok: false, error: 'method_not_allowed', message: 'Use GET.' }));
    return;
  }

  const hasDatabase = Boolean(
    process.env.DATABASE_URL ||
      process.env.SUPABASE_URL ||
      process.env.SUPABASE_DB_URL
  );
  const hasCache = Boolean(
    process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
  );
  const hasAnthropic = Boolean(process.env.ANTHROPIC_API_KEY);
  const hasGemini = Boolean(process.env.GEMINI_API_KEY);
  const hasLlm = hasAnthropic || hasGemini;

  const checks = {
    database: {
      configured: hasDatabase,
      status: hasDatabase ? 'configured' : 'optional_unconfigured',
    },
    cache: {
      configured: hasCache,
      status: hasCache ? 'configured' : 'memory_fallback',
    },
    llm: {
      configured: hasLlm,
      primary: hasAnthropic ? 'anthropic' : hasGemini ? 'gemini' : 'none',
      fallback: hasAnthropic && hasGemini ? 'gemini' : hasLlm ? 'offline_rules' : 'offline_rules',
      status: hasLlm ? 'ready' : 'fallback_only',
    },
  };

  // Service remains operable via deterministic offline/fallback rules even without optional DB/cache/LLM keys.
  const ready = true;
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  res.end(
    JSON.stringify({
      ok: true,
      ready,
      environment: process.env.VERCEL_ENV || process.env.NODE_ENV || 'development',
      timestamp: new Date().toISOString(),
      checks,
    })
  );
}
