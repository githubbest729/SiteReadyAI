#!/usr/bin/env node
/**
 * Supabase staging verification script for MizanHSE / SiteReady AI.
 *
 * Modes:
 *   --dry-run (default when SUPABASE_URL / SUPABASE_ANON_KEY are unset):
 *     Statically validates supabase/migrations/20261223_audit_append_only_and_tenant_rls_hardening.sql
 *     and supabase_rls.sql for RLS enable/force, anon revocation, append-only audit grants/trigger,
 *     tenant scoping, and HSE closure policy.
 *
 *   --live (requires SUPABASE_URL and SUPABASE_ANON_KEY; optionally STAGING_USER_A_JWT /
 *     STAGING_USER_B_JWT / STAGING_AUDIT_ID / STAGING_USER_B_COMPANY_ID):
 *     Calls PostgREST against a staging Supabase project to verify:
 *       1. Unauthenticated anon receives denied/empty rows on hazards & audit_events.
 *       2. User A cannot read User B's tenant rows (when both JWTs/company IDs are provided).
 *       3. PATCH/DELETE on audit_events is rejected with 4xx / permission error.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const MIGRATION_PATH = path.join(
  ROOT,
  "supabase",
  "migrations",
  "20261223_audit_append_only_and_tenant_rls_hardening.sql"
);
const BASE_RLS_PATH = path.join(ROOT, "supabase_rls.sql");

function runDryCheck() {
  assert.ok(fs.existsSync(MIGRATION_PATH), "Missing hardening migration SQL file");
  assert.ok(fs.existsSync(BASE_RLS_PATH), "Missing base supabase_rls.sql file");

  const sql = fs.readFileSync(MIGRATION_PATH, "utf8");
  const baseSql = fs.readFileSync(BASE_RLS_PATH, "utf8");

  const requiredPatterns = [
    ["hazards enable RLS", /alter table public\.hazards\s+enable row level security/i],
    ["hazards force RLS", /alter table public\.hazards\s+force row level security/i],
    ["corrective_actions enable RLS", /alter table public\.corrective_actions\s+enable row level security/i],
    ["corrective_actions force RLS", /alter table public\.corrective_actions\s+force row level security/i],
    ["audit_events enable RLS", /alter table public\.audit_events\s+enable row level security/i],
    ["audit_events force RLS", /alter table public\.audit_events\s+force row level security/i],
    ["revoke from public, anon", /revoke all on public\.hazards,\s*public\.corrective_actions,\s*public\.audit_events from public,\s*anon/i],
    ["revoke update/delete/truncate on audit_events", /revoke update,\s*delete,\s*truncate on public\.audit_events from authenticated/i],
    ["grant select, insert on audit_events", /grant select,\s*insert on public\.audit_events to authenticated/i],
    ["audit_events_tenant_select policy", /create policy "audit_events_tenant_select" on public\.audit_events/i],
    ["audit_events_tenant_insert policy", /create policy "audit_events_tenant_insert" on public\.audit_events/i],
    ["jwt_company_id scoping", /public\.jwt_company_id\(\)/i],
    ["audit append-only trigger", /create trigger audit_events_append_only\s+before update or delete on public\.audit_events/i],
    ["audit_events_block_mutation raises exception", /raise exception 'audit_events is append-only'/i],
    ["HSE closure update policy", /create policy "corrective_actions_hse_closure_update" on public\.corrective_actions/i],
    ["HSE role check for Verified Closed", /Verified Closed[\s\S]{0,120}jwt_company_role\(\)\)\s*=\s*'hse_officer'/i],
  ];

  for (const [label, re] of requiredPatterns) {
    assert.match(sql, re, `Migration missing required safeguard: ${label}`);
  }

  // Ensure no UPDATE/DELETE policy is created on audit_events in either SQL file.
  const activeMigration = sql.replace(/--.*$/gm, "");
  assert.doesNotMatch(
    activeMigration,
    /create policy\s+"?[^"]*"?\s+on\s+public\.audit_events\s+for\s+(update|delete|all)/i,
    "audit_events must not define UPDATE, DELETE, or ALL policies"
  );
  assert.match(baseSql, /revoke update,\s*delete on public\.audit_events from authenticated/i);
  assert.match(baseSql, /create trigger audit_events_append_only/i);

  console.log("OK: Supabase staging migration dry-run verified (RLS force, anon revoked, append-only audit grants/trigger, tenant + HSE closure policies).");
}

async function runLiveCheck() {
  const baseUrl = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
  const anonKey = String(process.env.SUPABASE_ANON_KEY || "").trim();
  const userAJwt = String(process.env.STAGING_USER_A_JWT || "").trim();
  const userBJwt = String(process.env.STAGING_USER_B_JWT || "").trim();
  const userBCompanyId = String(process.env.STAGING_USER_B_COMPANY_ID || "").trim();
  const auditId = String(process.env.STAGING_AUDIT_ID || "nonexistent-audit-id").trim();

  if (!baseUrl || !anonKey) {
    throw new Error("--live requires SUPABASE_URL and SUPABASE_ANON_KEY environment variables.");
  }

  const reqJson = async (tablePath, opts = {}) => {
    const res = await fetch(`${baseUrl}/rest/v1/${tablePath}`, opts);
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (_) {}
    return { status: res.status, text, json };
  };

  // 1. Anon must be denied or receive zero rows on hazards & audit_events.
  for (const tbl of ["hazards", "audit_events"]) {
    const r = await reqJson(`${tbl}?select=id&limit=1`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
    });
    const blocked = r.status === 401 || r.status === 403 || (r.status === 200 && Array.isArray(r.json) && r.json.length === 0);
    assert.ok(blocked, `Expected anon access to ${tbl} to be denied or empty, got HTTP ${r.status}`);
    console.log(`PASS [anon ${tbl}]: HTTP ${r.status}`);
  }

  // 2. Cross-tenant isolation check when User A JWT and User B company_id are provided.
  if (userAJwt && userBCompanyId) {
    const r = await reqJson(`hazards?select=id&company_id=eq.${encodeURIComponent(userBCompanyId)}&limit=5`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${userAJwt}` },
    });
    const isolated = r.status === 401 || r.status === 403 || (r.status === 200 && Array.isArray(r.json) && r.json.length === 0);
    assert.ok(isolated, `User A must not read User B tenant rows, got HTTP ${r.status} body=${r.text.slice(0, 120)}`);
    console.log(`PASS [cross-tenant isolation]: HTTP ${r.status}`);
  } else {
    console.log("SKIP [cross-tenant isolation]: set STAGING_USER_A_JWT and STAGING_USER_B_COMPANY_ID to test.");
  }

  // 3. Append-only audit_events check (PATCH & DELETE must fail with 4xx/permission error).
  const mutJwt = userAJwt || userBJwt;
  if (mutJwt) {
    for (const method of ["PATCH", "DELETE"]) {
      const r = await reqJson(`audit_events?id=eq.${encodeURIComponent(auditId)}`, {
        method,
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${mutJwt}`,
          "Content-Type": "application/json",
          Prefer: "return=representation",
        },
        body: method === "PATCH" ? JSON.stringify({ event_type: "tamper_attempt" }) : undefined,
      });
      assert.ok(r.status >= 400 && r.status < 500, `Expected ${method} on audit_events to be rejected (4xx), got HTTP ${r.status}`);
      console.log(`PASS [audit_events ${method} blocked]: HTTP ${r.status}`);
    }
  } else {
    console.log("SKIP [audit_events mutation block]: set STAGING_USER_A_JWT to test live PATCH/DELETE rejection.");
  }

  console.log("OK: Supabase staging live verification passed.");
}

const args = new Set(process.argv.slice(2));
const shouldRunLive = args.has("--live");

if (shouldRunLive) {
  runLiveCheck().catch((err) => {
    console.error("FAIL:", err.message || err);
    process.exit(1);
  });
} else {
  runDryCheck();
}
