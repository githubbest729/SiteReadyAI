# Remaining Manual Rollout Checklist

- [ ] DevTools cleanup: confirm no repeating `VM` layout logs on `demo.html`.
- [ ] Two-phone / two-account check: `bob@siteready.local` (`worker`, export/CMMS hidden) vs. `xtn2k21@gmail.com` (`manager`, `Synced` closures).
- [ ] Supabase staging SQL: apply `supabase/migrations/20261221_jwt_rls_scale.sql`.
- [ ] Supabase hook: register `public.custom_access_token_hook` under **Authentication -> Hooks** after staging validation.