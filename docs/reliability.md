# Reliability skills: what is automated

The five reliability skills are written up in Notion, on the
"09 — Senior QA Engineer (skill)" page under **Reliability skills**. This file
maps each skill to the checks that run in CI, so the two can be compared.
Everything listed under "Runs in CI" runs on every pull request and on every
push to `main`.

| Skill | Runs in CI | Still needs a person or an agent |
|---|---|---|
| R1. Money invariants | `src/common/money.property.spec.ts`, `src/common/calendar.property.spec.ts`, `src/transactions/totals.property.spec.ts` (fast-check property tests); `src/reliability/money-rules.spec.ts` (integer money columns, no float conversions); `test/reliability-money.e2e-spec.ts` (random data: Home totals equal their History lists and an independent sum, one bucket per entry, shares sum to 100) | Screens that show a number not covered by the e2e check, such as Goals and Learn |
| R2. Auth and session | `test/reliability-auth.e2e-spec.ts` (every route outside the public list answers 401 with no token, a forged token, an expired token or an unsigned token; access ends on account deletion; identity fields refused; no hashes or passwords in responses), plus the existing auth suites | Two-tab refresh behaviour, rate limits behind a real proxy (`TRUST_PROXY`), `/security-review` on the PR |
| R3. Migration safety | `npm run migrations:check` in CI (`scripts/check-migrations.ts`): merged migrations are append-only; new ones are checked for dropped tables or columns, type changes, renames, deletes, NOT NULL without a default, blocking indexes on large tables, unbounded updates, and non-integer money columns. `src/reliability/migration-lint.spec.ts` tests the rules | Writing the rollback plan, and judging an acknowledged risk |
| R4. Import and undo | `test/reliability-import.e2e-spec.ts` (random sequences of imports, double commits, undos, deletes, restores and edits; after every step a reversed import has no live rows, Home equals the live rows, History lists them; reversed rows cannot be edited or restored; a statement can be imported again after its undo), plus the existing import suites | New bank formats, real statements |
| R5. Release checklist | [`docs/release-checklist.md`](release-checklist.md) and the pull request template | All of it: it is a human gate |
| Testing practices | API contract: `src/reliability/api-contract.spec.ts` compares the app with `apps/backend/openapi.json`. Mutation testing: `npm run test:mutation` and the "Mutation testing" workflow (on demand) | Reading the mutation report and adding tests for surviving mutants |

## Acknowledging a risky migration

When a migration needs a statement the check flags, add this line to the
migration, with the real reason and the way back:

```sql
-- migration-safety: column unused since v0.3 and copied to goals_archive; roll back by re-adding it from goals_archive
```

Non-integer money columns are never accepted, acknowledged or not.

## Updating the API contract

After an intended API change, run this in `apps/backend` and commit the new
`openapi.json` with the change:

```
npm run contract:update
```

## Public routes

`PUBLIC_ROUTES` at the top of `test/reliability-auth.e2e-spec.ts` is the only
list of routes reachable without a session. Adding one is a decision that
goes through the R2 checklist.
