# MizanHSE Quick-Start & Escalation Guide

- **System boundaries:** AI drafts triage/regulatory checks; HSE officers own approval, stop-work, and verified closure.
- **Worker flow:** Log hazard (EN/AR + photo/voice/text) -> submit -> backend triage.
- **Officer flow:** Review Needs My Decision queue -> approve/edit/reject -> verify closure.
- **Fallback & offline:** Local storage + built-in rule engine if connectivity drops; preserve raw audio/text if confidence is low.
- **Escalation triggers:** Critical hazards, sensor/report mismatches, or failed API calls route to manual HSE review.
