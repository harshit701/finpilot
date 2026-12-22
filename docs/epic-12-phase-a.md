# Epic 12 Phase A: foundations, no model

From the Notion page "11 — AI and Learning Plan (draft for review)". Phase A
needs no model and no new consent. Every story is behind its own switch, off
by default (rule R10). Nothing here reaches real users until the hub's launch
items are closed.

## Switches

Set in `apps/backend/.env`. Only the literal `true` turns one on. The
frontend reads them from `GET /api/v1/features` and hides what is off; a
route behind a switch that is off answers 404.

| Switch | Story | Where it shows |
|---|---|---|
| `FEATURE_MERCHANT_MEMORY` | 12.1 Merchant keys and merchant memory | Add-entry sheet (note field), edit dialog, import review groups |
| `FEATURE_STATEMENT_DECODER` | 12.3 Statement decoder | Edit dialog: "What does this mean?" under the note |
| `FEATURE_MONEY_LEAKS` | 12.4 Money leaks (charges, possible double charges) | Home: "Charges and possible repeats" |
| `FEATURE_WHAT_IF` | 12.5 What-if explorer | Goals: "What if…" panel |
| `FEATURE_GOAL_RANGE` | 12.6 Goal dates as a range | Goals: a range line on each active goal |
| `FEATURE_TIMELY_LESSONS` | 12.7 Right lesson at the right moment | Home: one lesson per visit |
| `FEATURE_LESSON_CHECKS` | 12.8 Two-question checks | After a lesson (Learn, Home card); due questions on Home |

## Not built, and why

- **12.2 Repeating payments beyond monthly, and price changes.** Extends
  Stories 11.2 and 11.3, which are proposed and not approved or built.
- **12.4, the rest.** Price rises and yearly payments due come from 12.2's
  series.
- **12.6 goal reminders.** Need working SMTP (KI-1) and a scheduled job; the
  range is built.
- **12.7 "first EMI-like series" trigger.** Needs 12.2's series.

## Notes for review

- 12.6: the acceptance criteria say no range with *fewer than three* months;
  test case 2 says *three or fewer*. Built to the acceptance criteria.
- 12.4: hiding a line reuses `observation_dismissals` with a `leak.` key, so
  export and deletion already cover it. A new charge gives the line a new key,
  so it comes back.
- 12.8: question wording is content-store rows (group `check`); options and
  the right answer are in code (`understanding/checks/checks-catalog.ts`).
- Decoder entries (group `decoder`) and check questions are seeded and
  tone-gated at start-up like other content.

## Migrations

- `20261222100000_merchant_memory`: `merchant_memories`, two nullable columns
  on `transactions`, enum `CategorySource`
- `20261222100100_transactions_merchant_key_index`: index built `CONCURRENTLY`
- `20261222110000_lesson_moments`: `lesson_moments`, `lesson_feedback`
- `20261222120000_decoder_unknown_codes`: codes only, no personal data
- `20261222130000_check_answers`

Every new per-person table is in export and account deletion.
