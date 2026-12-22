# MizanHSE Quick-Start & Escalation Guide

- **System boundaries:** AI drafts triage/regulatory checks; HSE officers own approval, stop-work, and verified closure.
- **Worker flow:** Log hazard (EN/AR + photo/voice/text) -> submit -> backend triage.
- **Officer flow:** Review Needs My Decision queue -> approve/edit/reject -> verify closure.
- **Fallback & offline:** Local browser storage + built-in rule engine if connectivity drops; browser voice dictation stays beta with manual review/editing, and optional beta audio clips (off by default) stay local on device with a manual HSE review flag — no automatic server-side raw audio storage or acoustic confidence routing.
- **Escalation triggers:** Critical/High hazards, vague or out-of-scope text triage, optional beta audio review flags, or failed API calls route to manual HSE review (`autoClosure: false`, `needs_human_approval: true`).
