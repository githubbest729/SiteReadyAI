// Zero-dependency distributed rate limiter (Upstash Redis REST + in-memory fallback)
const memoryBuckets = new Map();

function getNumberEnv(name, fallback) {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function pruneMemoryBuckets(now) {
  if (memoryBuckets.size < 500) return;
  for (const [key, entry] of memoryBuckets.entries()) {
    if (entry.resetAt <= now) memoryBuckets.delete(key);
  }
}

function checkMemoryWindow(key, limit, windowSeconds, now) {
  pruneMemoryBuckets(now);
  const existing = memoryBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    const resetAt = now + windowSeconds * 1000;
    memoryBuckets.set(key, { count: 1, resetAt });
    return { allowed: true, remaining: Math.max(0, limit - 1), retryAfterSeconds: 0 };
  }
  existing.count += 1;
  const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
  return {
    allowed: existing.count <= limit,
    remaining: Math.max(0, limit - existing.count),
    retryAfterSeconds: existing.count <= limit ? 0 : retryAfterSeconds,
  };
}

async function runUpstashPipeline(url, token, commands, timeoutMs = 500, fetchImpl = globalThis.fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${url.replace(/\/+$/, "")}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(commands),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Upstash HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data)) throw new Error("Invalid Upstash pipeline response");
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export async function checkRateLimit({
  ip = "unknown",
  tenantId = "",
  scope = "analyze",
  burstLimit = getNumberEnv("RATE_LIMIT_BURST_PER_MIN", 30),
  dailyLimit = getNumberEnv("RATE_LIMIT_DAILY_PER_TENANT", 200),
  timeoutMs = 500,
  upstashUrl = process.env.UPSTASH_REDIS_REST_URL || "",
  upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN || "",
  fetchImpl = globalThis.fetch,
} = {}) {
  const safeIp = String(ip || "unknown").slice(0, 80);
  const safeTenant = String(tenantId || safeIp).slice(0, 80);
  const now = Date.now();
  const minuteSlot = Math.floor(now / 60000);
  const daySlot = new Date(now).toISOString().slice(0, 10);

  const burstKey = `sr:rl:${scope}:min:${safeIp}:${minuteSlot}`;
  const dailyKey = `sr:rl:${scope}:day:${safeTenant}:${daySlot}`;

  if (upstashUrl && upstashToken && typeof fetchImpl === "function") {
    try {
      const results = await runUpstashPipeline(
        upstashUrl,
        upstashToken,
        [
          ["INCR", burstKey],
          ["EXPIRE", burstKey, 65],
          ["INCR", dailyKey],
          ["EXPIRE", dailyKey, 86460],
        ],
        timeoutMs,
        fetchImpl
      );

      const burstCount = Number(results[0]?.result ?? 1);
      const dailyCount = Number(results[2]?.result ?? 1);

      if (burstCount > burstLimit) {
        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds: Math.max(1, 60 - Math.floor((now % 60000) / 1000)),
          reason: "burst_limit_exceeded",
          source: "upstash",
        };
      }
      if (dailyCount > dailyLimit) {
        const d = new Date(now);
        const endOfDay = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds: Math.max(1, Math.ceil((endOfDay - now) / 1000)),
          reason: "daily_limit_exceeded",
          source: "upstash",
        };
      }

      return {
        allowed: true,
        remaining: Math.min(
          Math.max(0, burstLimit - burstCount),
          Math.max(0, dailyLimit - dailyCount)
        ),
        retryAfterSeconds: 0,
        source: "upstash",
      };
    } catch (_) {
      // Fail-open to local in-memory limiter if Upstash times out or errors
    }
  }

  const burst = checkMemoryWindow(burstKey, burstLimit, 60, now);
  if (!burst.allowed) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: burst.retryAfterSeconds,
      reason: "burst_limit_exceeded",
      source: "memory",
    };
  }

  const daily = checkMemoryWindow(dailyKey, dailyLimit, 86400, now);
  if (!daily.allowed) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: daily.retryAfterSeconds,
      reason: "daily_limit_exceeded",
      source: "memory",
    };
  }

  return {
    allowed: true,
    remaining: Math.min(burst.remaining, daily.remaining),
    retryAfterSeconds: 0,
    source: "memory",
  };
}

export function _resetMemoryRateLimitForTests() {
  memoryBuckets.clear();
}