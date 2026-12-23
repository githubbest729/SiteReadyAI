/**
 * SiteReady AI / MizanHSE — TTL-Bounded Idempotency Store
 *
 * Prevents duplicate tool side effects on retries by caching results keyed by
 * `${toolName}:${siteId}:${idempotencyKey}` with bounded TTL and LRU eviction.
 */

export const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_ENTRIES = 1000;

function cloneValue(val) {
  if (val === null || val === undefined) return val;
  try {
    return structuredClone(val);
  } catch (_err) {
    return JSON.parse(JSON.stringify(val));
  }
}

export function buildScopeKey(toolName, siteId, idempotencyKey) {
  const tool = String(toolName || "").trim();
  const site = String(siteId || "default").trim() || "default";
  const key = String(idempotencyKey || "").trim();
  if (!tool) {
    const err = new Error("toolName is required for idempotency scoping.");
    err.code = "INVALID_IDEMPOTENCY_KEY";
    throw err;
  }
  if (key.length < 8 || key.length > 128) {
    const err = new Error("idempotencyKey must be between 8 and 128 characters.");
    err.code = "INVALID_IDEMPOTENCY_KEY";
    throw err;
  }
  return `${tool}:${site}:${key}`;
}

export function createIdempotencyStore({ ttlMs = DEFAULT_TTL_MS, maxEntries = MAX_ENTRIES } = {}) {
  const resolvedTtlMs = Math.max(1, Number(ttlMs) || DEFAULT_TTL_MS);
  const resolvedMaxEntries = Math.max(1, Math.floor(Number(maxEntries) || MAX_ENTRIES));
  const entries = new Map();

  function purgeExpired(nowMs = Date.now()) {
    let removed = 0;
    for (const [k, rec] of entries.entries()) {
      if (!rec || rec.expiresAt <= nowMs) {
        entries.delete(k);
        removed += 1;
      }
    }
    return removed;
  }

  function get(toolName, siteId, idempotencyKey, nowMs = Date.now()) {
    const scopeKey = buildScopeKey(toolName, siteId, idempotencyKey);
    const rec = entries.get(scopeKey);
    if (!rec) return null;
    if (rec.expiresAt <= nowMs) {
      entries.delete(scopeKey);
      return null;
    }
    // Refresh insertion order for LRU eviction
    entries.delete(scopeKey);
    entries.set(scopeKey, rec);
    const cloned = cloneValue(rec.value);
    if (cloned && typeof cloned === "object" && !Array.isArray(cloned)) {
      return { ...cloned, replay: true };
    }
    return { value: cloned, replay: true };
  }

  function set(toolName, siteId, idempotencyKey, value, nowMs = Date.now()) {
    const scopeKey = buildScopeKey(toolName, siteId, idempotencyKey);
    purgeExpired(nowMs);
    if (entries.has(scopeKey)) {
      entries.delete(scopeKey);
    }
    while (entries.size >= resolvedMaxEntries) {
      const oldestKey = entries.keys().next().value;
      if (oldestKey === undefined) break;
      entries.delete(oldestKey);
    }
    entries.set(scopeKey, {
      value: cloneValue(value),
      storedAt: nowMs,
      expiresAt: nowMs + resolvedTtlMs,
    });
  }

  async function executeIdempotent({ toolName, siteId, idempotencyKey, nowMs = Date.now() }, fn) {
    if (typeof fn !== "function") {
      throw new TypeError("executeIdempotent requires a callback function.");
    }
    const cached = get(toolName, siteId, idempotencyKey, nowMs);
    if (cached !== null) {
      return cached;
    }
    const fresh = await fn();
    set(toolName, siteId, idempotencyKey, fresh, nowMs);
    if (fresh && typeof fresh === "object" && !Array.isArray(fresh)) {
      return { ...cloneValue(fresh), replay: false };
    }
    return { value: cloneValue(fresh), replay: false };
  }

  function size() {
    return entries.size;
  }

  return { get, set, executeIdempotent, purgeExpired, size };
}
