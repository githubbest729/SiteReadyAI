import fs from "node:fs";

const htmlPath = "index.html";
let html = fs.readFileSync(htmlPath, "utf8");

const methodologyBlock = `
<section id="methodologyReviewSection" class="landing-container" aria-label="How This Was Built, Tested, and Reviewed" style="margin-top:16px;">
  <p><strong>How This Was Built, Tested &amp; Reviewed:</strong> SiteReady AI is developed and maintained by Christian Tosita Espinosa with human-authored HSE workflow logic, AI-assisted drafting, automated test suites (<code>gate_test.js</code> and <code>logic_test.mjs</code>), reference-only UAE regulatory guidance, and mandatory human HSE sign-off before action creation or closure.</p>
</section>`;

if (!html.includes('id="methodologyReviewSection"') && html.includes('</section>\n<div id="landingVideoModal"')) {
  html = html.replace('</section>\n<div id="landingVideoModal"', `</section>${methodologyBlock}\n<div id="landingVideoModal"`);
} else if (!html.includes('id="methodologyReviewSection"') && html.includes('id="landingVideoModal"')) {
  html = html.replace('<div id="landingVideoModal"', `${methodologyBlock}\n<div id="landingVideoModal"`);
}

const capsules = [
  {
    heading: '<h2 class="landing-h2" data-l-i18n="rolesTitle">How Each Team Role Uses SiteReady AI</h2>',
    capsule: '\n<p class="landing-capsule">Workers report hazards, Site Supervisors coordinate site fixes, and HSE Officers review, approve, or close actions under separation-of-duties rules.</p>'
  },
  {
    heading: '<h2 class="landing-h2">What It Can and Cannot Do</h2>',
    capsule: '\n<p class="landing-capsule">SiteReady AI triages hazards and checks permits or rules for reference, while never auto-closing high-risk items without human HSE approval.</p>'
  },
  {
    heading: '<h2 class="landing-h2">Tools &amp; Privacy Protection</h2>',
    capsule: '\n<p class="landing-capsule">Workspace records default to local browser storage with optional cloud sync, PII redaction, and human-gated exports or CMMS actions.</p>'
  }
];

for (const item of capsules) {
  if (html.includes(item.heading) && !html.includes(item.capsule.trim())) {
    html = html.replace(item.heading, `${item.heading}${item.capsule}`);
  }
}

fs.writeFileSync(htmlPath, html, "utf8");
console.log("Patched index.html cleanly.");