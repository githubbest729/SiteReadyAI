# MizanHSE Quick-Start & Escalation Guide

- **System boundaries:** AI drafts triage/regulatory checks; HSE officers own approval, stop-work, and verified closure.
- **Worker flow:** Log hazard (EN/AR + photo/voice/text) -> submit -> backend triage.
- **Officer flow:** Review Needs My Decision queue -> approve/edit/reject -> verify closure.
- **Fallback & offline:** Local browser storage + built-in rule engine if connectivity drops; voice capture stays browser speech dictation + per-site jargon/keyword normalization + manual review/editing, and optional `Local audio clip (opt-in)` (off by default) stays device-local with a manual HSE review flag (**MizanHSE does not store audio** on any server).
- **Not implemented (intentionally excluded):** (1) no automatic acoustic confidence or garble inbox routing (no low-confidence threshold or automatic officer-inbox routing); (2) no server-side raw audio vault or automatic server upload/archive; (3) no industrial noise-trained acoustic models or accent-normalized engines built into the app.
- **Escalation triggers:** Critical/High hazards, vague or out-of-scope text triage, optional local audio review flags, or failed API calls route to manual HSE review (`autoClosure: false`, `needs_human_approval: true`).
