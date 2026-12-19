## What changes

Before:

After:

## Reliability checks

Tick what applies, and say why for anything left unticked. The skills are on the Notion QA skill page under Reliability skills; `docs/reliability.md` says what CI already checks.

- [ ] CI is green, and `/code-review` was run on this PR.
- [ ] **R1 Money invariants** (touches money, totals, periods, dashboard, goals or imports): figures on screen still match the lists they link to.
- [ ] **R2 Auth and session** (touches auth, sessions, tokens, guards, throttling, or adds a route): checklist done and `/security-review` run. New public route added to `PUBLIC_ROUTES` on purpose, or none.
- [ ] **R3 Migration safety** (adds a migration): `npm run migrations:check` passes; rollback plan:
- [ ] **R4 Import and undo** (touches imports, delete or restore): regression test added for any fixed bug.
- [ ] **API contract** (changes an endpoint): `npm run contract:update` run and `openapi.json` reviewed.
- [ ] User-facing copy passed the tone review (Story 7.6).
