# MizanHSE Quick-Start & Escalation Guide

- **System boundaries:** AI drafts triage/regulatory checks; HSE officers own approval, stop-work, and verified closure.
- **Worker flow:** Log hazard (EN/AR + photo/voice/text) -> submit -> backend triage.
- **Officer flow:** Review Needs My Decision queue -> approve/edit/reject -> verify closure.
- **Fallback & offline:** Local browser storage + built-in rule engine if connectivity drops; browser speech dictation + jargon/keyword normalization + manual review/editing remain primary, `Local audio clip (opt-in)` (off by default) stays device-local, and signed-in workspaces may enable `Server transcribe (opt-in)` (`/api/transcribe`, off by default, explicit consent, tenant-scoped, raw audio purged immediately, 24h metadata TTL + purge endpoint). **MizanHSE does not store audio** permanently on any server.
- **Not implemented (intentionally excluded):** (1) no automatic acoustic confidence or garble inbox routing (no low-confidence voice threshold or automatic officer-inbox routing); (2) no silent indefinite server-side raw audio vault; (3) no industrial noise-trained acoustic models or accent-normalized engines built into the app.
- **Escalation triggers:** Critical/High hazards, vague or out-of-scope text triage, optional local/server audio review flags, or failed API calls route to manual HSE review (`autoClosure: false`, `needs_human_approval: true`).
