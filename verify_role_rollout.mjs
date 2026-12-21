import fs from "node:fs";
import assert from "node:assert/strict";

const appJs = fs.readFileSync("app.js", "utf8");
const stylesCss = fs.readFileSync("styles.css", "utf8");
const demoHtml = fs.readFileSync("demo.html", "utf8");
const sqlFile = fs.readFileSync("supabase-jwt-rls-scale.sql", "utf8");
const runbook = fs.readFileSync("TWO_PHONE_VERIFICATION.md", "utf8");

assert.match(appJs, /AUTO_AUTH_ROUTING_WIRED/, "Missing auth routing hook marker in app.js");
assert.match(appJs, /enforceRoleSwitcherVisibility/, "Missing role switcher guard in app.js");
assert.match(demoHtml, /role-routing\.js/, "Missing role-routing.js script tag in demo.html");
assert.match(stylesCss, /body\[data-ui-mode="worker"\]\s+#exportAuditPackPdfBtn/, "Missing worker export CSS rule");
assert.match(sqlFile, /custom_access_token_hook/, "Missing JWT hook in SQL draft");
assert.match(sqlFile, /select auth\.jwt\(\)/, "Missing scalar-wrapped auth.jwt() pattern");
assert.match(runbook, /bob@siteready\.local/, "Missing worker test account in runbook");
assert.match(runbook, /xtn2k21@gmail\.com/, "Missing manager test account in runbook");

console.log("OK: auth routing, demo script tag, worker CSS, JWT RLS SQL, and two-phone runbook contracts verified.");