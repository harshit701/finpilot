# Tone review for v1 (Story 7.6)

Review of every piece of user-facing copy against the Story 7.6 checklist,
done on 19 Dec 2026 before v1. It is not final until the owner signs off the
lines listed under "Owner's call".

## The checklist

1. Does it state a fact, or pass a judgement on the person?
2. Would someone in a bad financial position feel informed by this, or ashamed?
3. Does it tell the person what to do? If so, rewrite (principle 1).
4. Does it name a product? If so, remove (principle 5).
5. Does it assert something the data does not support? If so, qualify or cut (principle 4).
6. Does it imply the person is behind, late or failing? If so, rewrite (principle 3).
7. Would it still read well on a bad month?

## What was covered

Every string literal, template and JSX text in `apps/frontend/src` and
`apps/backend/src` (about 1,500 candidates, test files excluded), read by a
person and run through the tone lint. That includes:

- Education content in `catalog.ts`: essentials, concepts, observations and
  comparison sentences
- Home, History, entry sheet, edit and delete dialogs, Learn, Goals, Import,
  Categories, Settings, Your situation, sign-in flows and the privacy pages
- Backend error messages that reach the screen, completeness notes and the
  three transactional emails
- The consent wording

Buttons and form labels ("Save", "Try again", "Start") match the imperative
lint rule but are interface controls, not advice, so they pass question 3.
Validation messages that name API fields (for example `amountMinor must be…`)
are only reachable if the browser's own checks are bypassed; they are left as
developer-facing text.

## Changes made

Most lines passed. The fixes fall into three groups:

- **Accuracy after investing and transfers (question 5).** In, Out, the
  breakdown, History's filters and row labels, and the edit and delete dialogs
  still described every money-out entry as spending. They now say what each
  figure counts.
- **Labels the decision log had already settled.** The dashboard figure is
  Difference, not "Money left over", and "surplus" is no longer on any screen.
- **Placeholders the decision log marked as stand-ins:** the investing lines on
  Home, the consent wording, and the health, term and emergency savings
  explanations.

The pull request description lists every changed line, before and after.

## Owner's call

These pass the checklist but are choices only the owner can make:

- Consent wording (`consent.content.ts`), including whether to add a contact
  for privacy questions. Bumping the version asks everyone to accept again.
- Investing lines on Home: "Went into investing", "Came out of investing",
  "Kept as cash".
- Health, term and emergency savings explanations. They were drafted without
  expert review.
- The sign-in tagline "See it. Decide for yourself.", still listed as a
  placeholder in the decision log.

## Content versions

Every catalog entry that changed moved to version 2. The seeder only updates a
stored row when the catalog version is higher, so without the bump an existing
database would keep the old wording. With no real users yet, the cost is one
"Updated" tag for anyone who had read those pages.
