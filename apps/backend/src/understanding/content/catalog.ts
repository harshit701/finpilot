/**
 * The starting wording for the content store (Story 7.1).
 *
 * The database table `education_content` is the live source of truth: a row
 * can be reworded there without a deployment. This catalog is what an empty
 * or older database is brought up to, on start-up (see ContentService.seed):
 * a missing key is inserted, and a key whose catalog `version` is higher than
 * the stored one is updated. A row edited in the database is never overwritten
 * by an equal or lower catalog version.
 *
 * Versioning discipline (Story 7.5): bump `version` for a substantive change
 * to what is being said. Change wording for tone alone and leave it alone, so
 * people who have already read something are not shown it again.
 *
 * Every entry here is also run through the tone lint (tone-lint.ts) in the
 * test suite, in both its general form and a personalised form.
 */

import { DECODER_CATALOG } from '../decoder/decoder-catalog';
import { CHECK_CATALOG } from '../checks/checks-catalog';

export type ContentGroup =
  'essentials' | 'concepts' | 'observations' | 'copy' | 'decoder' | 'check';

export interface CatalogEntry {
  key: string;
  version: number;
  title: string;
  summary?: string;
  group: ContentGroup;
  sortOrder: number;
  template: string;
}

export const CATALOG: CatalogEntry[] = [
  // ---------------------------------------------------------------------
  // Essentials: knowledge, always available, no order and no progress.
  // ---------------------------------------------------------------------
  {
    key: 'essential.emergency_buffer',
    version: 2,
    title: 'Emergency savings',
    summary: 'Money kept aside for surprises',
    group: 'essentials',
    sortOrder: 10,
    template: `An emergency buffer is money set aside for things that cannot be planned, such as a repair, a medical bill or a gap in income. People usually describe it as a number of months of everyday spending, because a month of spending is a different amount for every household.

{{#if usualExpense}}Your usual month of spending is about {{usualExpense:money}}. One month of that is {{usualExpense:money}}, three months is {{usualExpense3:money}} and six months is {{usualExpense6:money}}.{{else}}As an illustration, a person who spends ₹40,000 a month would describe three months as ₹1,20,000.{{/if}}

{{#if savingsMonths}}The savings you added, {{savings:money}}, would cover about {{savingsMonths}} months of that spending.{{/if}}

A person with no savings recorded and a person with a large buffer are looking at the same idea. Nothing about it depends on the amount.`,
  },
  {
    key: 'essential.health_cover',
    version: 2,
    title: 'Health insurance',
    summary: 'What it pays for',
    group: 'essentials',
    sortOrder: 20,
    template: `Health insurance pays some or all of the cost of hospital treatment, up to a limit called the sum insured. A person can buy a policy, or have one through an employer. It exists for a large, unplanned hospital bill, which can be one of the larger costs a household meets unexpectedly.

People often think about the sum insured in terms of what hospital care costs in the city they live in, who in the family the policy covers, and whether a policy from an employer carries on if the job changes.

{{#if healthYes}}You said you have health cover. This explains what it is for, and can sit beside the details of your own policy.{{/if}}{{#if healthNo}}You said you do not have health cover. This explains what it is and what it pays for.{{/if}}{{#if healthUnsure}}You said you are not sure whether you have it. A policy document, or the benefits page of an employer, shows whether there is one.{{/if}}`,
  },
  {
    key: 'essential.term_cover',
    version: 2,
    title: 'Term life insurance',
    summary: 'Who it is for',
    group: 'essentials',
    sortOrder: 30,
    template: `Term life insurance pays a fixed amount, chosen when the policy is bought, to the people a person names if that person dies within the policy's term, a set number of years. If the term ends first, it pays nothing. It is designed for situations where other people rely on someone's income.

{{#if dependantsText}}You said {{dependantsText}} on your income, which is the situation this cover is designed for.{{/if}}{{#if noDependants}}You said nobody depends on your income. Term cover exists for people whose income others rely on, so for you this is background.{{/if}}{{#if noDependantsAnswer}}Whether anyone depends on a person's income is the main thing that changes the question.{{/if}}

{{#if termYes}}You said you have term cover. This explains what kind of cover it is.{{/if}}{{#if termUnsure}}You said you are not sure whether you have it. A policy document or an employer benefits page shows whether there is one.{{/if}}`,
  },
  {
    key: 'essential.beyond_the_basics',
    version: 2,
    title: 'Beyond the basics',
    summary: 'Investing described as ideas, not products',
    group: 'essentials',
    sortOrder: 40,
    template: `Beyond cover and a buffer, people often look at putting money into things that can grow in value over time. These are usually described by type of asset: ownership of companies (equity), loans to governments or companies (debt), gold, and property.

Each type behaves differently. Some move up and down more, some move less, and they differ in how quickly money can be taken back out. People weigh these differences against how long they expect to leave the money alone.

FinPilot describes these ideas and goes no further. It does not point to specific products, and there is no set order in which people come to any of this.

If you record money going into or coming out of investing, Home shows it as a separate line. FinPilot keeps the amounts you enter and nothing more: it does not know what any investment is worth now.`,
  },

  // ---------------------------------------------------------------------
  // Concepts behind the numbers on the dashboard.
  // ---------------------------------------------------------------------
  {
    key: 'concept.money_in',
    version: 2,
    title: 'Money in',
    summary: 'Income that came to you in a period',
    group: 'concepts',
    sortOrder: 10,
    template: `Money in, shown as In on Home, is the income that came to you during the period you are looking at, such as salary, business income or other money received. It counts entries in Income categories, and money-in entries with no category.

Money taken back out of investing, and money moved in from another of your own accounts, are not counted here. That money was already yours, so counting it again would make income look larger than it was.

{{#if refIncome}}In {{refMonth}}, {{refIncome:money}} came in.{{else}}Once income has been recorded for a period, your own figure appears here.{{/if}}

The figure counts entries by the date they carry, so money that arrives in one month is counted in that month.`,
  },
  {
    key: 'concept.money_out',
    version: 2,
    title: 'Money out',
    summary: 'What you spent in a period',
    group: 'concepts',
    sortOrder: 20,
    template: `Money out, shown as Out on Home, is the money spent during the period, such as rent, bills and everyday purchases. It counts entries in Spending categories, and money-out entries with no category, so spending that has not been given a category is still included.

Money put into investing, and money moved between your own accounts such as a card bill payment, are not counted here. Each is shown on its own line instead, so the same money is never counted twice.

{{#if refExpense}}In {{refMonth}}, {{refExpense:money}} was spent.{{else}}Once spending has been recorded for a period, your own figure appears here.{{/if}}`,
  },
  {
    key: 'concept.surplus',
    version: 2,
    title: 'Difference',
    summary: 'Money in minus money spent',
    group: 'concepts',
    sortOrder: 30,
    template: `Difference is the money that came in, minus the money spent, in a period. It is plain subtraction. The goals screens call the same figure money left.

{{#if refMonth}}In {{refMonth}}, {{refIn:money}} came in and {{refOut:money}} was spent, which leaves {{refLeft:money}}.{{/if}} {{#if refLeftNegative}}That means more was spent than came in during that month. Large one-off costs, and income that arrives in a different month from the spending it covers, can both do this.{{/if}}{{#if refLeftZero}}That means the two were equal that month.{{/if}}

Money put into investing is not taken off the Difference. Home shows how much of the Difference went into investing and how much was kept as cash.

The figure moves from one period to the next. One month with a large bill can change it, so a single period on its own says little about the next.`,
  },
  {
    key: 'concept.investing',
    version: 2,
    title: 'Investing in your figures',
    summary: 'How money into and out of investing is shown',
    group: 'concepts',
    sortOrder: 35,
    template: `Money that goes into investing has left your accounts, but it has not been spent, so it is counted on its own and not as Out. The same goes the other way: money taken back out of investing is not counted as In.

Under the Difference, Home shows how that money was used. Went into investing is the money put into investing during the period, minus anything taken back out. Kept as cash is the rest of the Difference. If more came out of investing than went in, the line reads Came out of investing instead.

FinPilot counts only the amounts you enter, in your Investing categories. It does not know what anything is worth now or how it has done, and it does not suggest where money could go.`,
  },
  {
    key: 'concept.transfers',
    version: 2,
    title: 'Moved between accounts',
    summary: 'Money shifted between your own accounts, not counted',
    group: 'concepts',
    sortOrder: 36,
    template: `Moved between accounts is money you shift from one of your own accounts to another, such as paying a card bill from a bank account. The money has not been earned or spent, only moved, so it is not counted in In, Out or Difference.

If the card purchases are recorded as well, counting the bill payment too would count the same money twice. A separate line on Home shows the total moved, so the amount is still visible.`,
  },
  {
    key: 'concept.breakdown',
    version: 2,
    title: 'Where the money went',
    summary: 'What the shares and percentages mean',
    group: 'concepts',
    sortOrder: 40,
    template: `The breakdown splits the money spent into categories, which belong to you and can be renamed or added to. Each percentage is that category's share of everything spent in the period, rounded to whole numbers that add up to 100. Money in is split the same way.

{{#if topCategory}}In {{refMonth}}, {{topCategory}} was the largest share at {{topShare:pct}}, which is {{topAmount:money}}.{{/if}}

Entries without a category appear as Uncategorised, so nothing is left out of the total. Investing and money moved between your own accounts are not part of the breakdown.`,
  },
  {
    key: 'concept.comparison',
    version: 1,
    title: 'How comparisons work',
    summary: 'Why periods are compared like for like',
    group: 'concepts',
    sortOrder: 50,
    template: `A comparison sets one period beside the one before it: this week against last week, this month against last month, this year against last year.

When the current period is not over yet, it is set beside the same stretch of the earlier period, so 1 to 11 December sits beside 1 to 11 November. If the two stretches have different numbers of days, that is stated alongside the figures.

A difference between two periods describes what happened and nothing more. Festivals, annual bills and travel all move money from one month to another.`,
  },
  {
    key: 'concept.obligation',
    version: 2,
    title: 'Regular payments',
    summary: 'Rent, loan instalments and premiums',
    group: 'concepts',
    sortOrder: 60,
    template: `A regular payment, sometimes called a fixed payment or an obligation, is money that goes out on a regular schedule whatever else happens in the month, such as rent, a loan instalment or an insurance premium. Because it is committed in advance, it reduces the part of income that is free for everything else.

{{#if obligationsShare}}The regular payments you listed add up to {{obligationsTotal:money}} a month, which is {{obligationsShare:pct}} of the monthly income on your profile.{{/if}}`,
  },
  {
    key: 'concept.asset_liability',
    version: 1,
    title: 'What you own and what you owe',
    summary: 'Assets and liabilities in plain words',
    group: 'concepts',
    sortOrder: 70,
    template: `An asset is something a person owns that has value, such as savings, a home or a vehicle. A liability is money a person owes, such as a loan or an unpaid balance.

Setting one against the other is how people describe their overall position. FinPilot explains the idea and does not keep a balance of either.`,
  },

  // ---------------------------------------------------------------------
  // Observations (rendered from a person's own data; not listed in Learn).
  // ---------------------------------------------------------------------
  {
    key: 'observation.category_shift',
    version: 1,
    title: 'A category against its usual level',
    group: 'observations',
    sortOrder: 10,
    template: `{{category}} spending was {{amount:money}} {{#if inProgress}}so far this {{unit}} ({{window}}){{else}}in {{periodName}}{{/if}}. {{#if inProgress}}At this point in each of the previous three {{unit}}s{{else}}In each of the three {{unit}}s before that{{/if}} it was usually about {{baseline:money}}, so this is {{difference:money}} {{#if higher}}more{{else}}less{{/if}} than usual.`,
  },
  {
    key: 'observation.one_off',
    version: 1,
    title: 'One entry shaping a period',
    group: 'observations',
    sortOrder: 20,
    template: `{{#if label}}One entry, {{label}} on {{day:date}} ({{amount:money}}),{{else}}One entry on {{day:date}} ({{amount:money}}){{/if}} is {{share:pct}} of everything that went out {{#if inProgress}}so far this {{unit}}{{else}}in {{periodName}}{{/if}}. Without it, the total would be {{without:money}}, against {{previous:money}} {{#if inProgress}}at this point in the previous {{unit}}{{else}}in the previous {{unit}}{{/if}}.`,
  },
  {
    key: 'observation.surplus_direction',
    version: 2,
    title: 'The Difference across several periods',
    group: 'observations',
    sortOrder: 30,
    template: `The Difference, money in minus money spent, has been {{#if rising}}higher{{else}}lower{{/if}} in each of the last four {{unit}}s: {{values}}.`,
  },
  {
    key: 'observation.weekday',
    version: 1,
    title: 'Spending on particular days',
    group: 'observations',
    sortOrder: 40,
    template: `{{share:pct}} of {{category}} spending over the last 12 weeks fell on {{days}}.`,
  },
  {
    key: 'observation.logged_low',
    version: 1,
    title: 'Recorded spending and stated income',
    group: 'observations',
    sortOrder: 50,
    template: `The money out recorded for {{window}} is {{expense:money}}, while the monthly income on your profile is {{income:money}}. When the two are far apart, it can mean some entries have not been added yet. It can also just be how a person spends, so this describes the figures and nothing more.{{#if irregular}} Because your income is marked as irregular, a monthly figure is only a rough guide.{{/if}}`,
  },
  {
    key: 'observation.based_on',
    version: 1,
    title: 'What an observation is based on',
    group: 'observations',
    sortOrder: 90,
    template: `Based on {{entriesText}} in {{scope}}, {{from:date}} to {{to:date}}{{#if baseline}}, set against the {{unit}}s before{{/if}}.`,
  },
  {
    key: 'observation.data_note',
    version: 1,
    title: 'Note when data may be incomplete',
    group: 'observations',
    sortOrder: 91,
    template: `Some entries may be missing, so this may not show the full picture.`,
  },

  // ---------------------------------------------------------------------
  // Period comparison sentences (Story 6.4).
  // ---------------------------------------------------------------------
  {
    key: 'comparison.like_for_like',
    version: 1,
    title: 'Comparison of an unfinished period',
    group: 'copy',
    sortOrder: 10,
    template: `This {{unit}} is not over yet, so {{currentWindow}} is set beside {{previousWindow}}, the same stretch of the previous {{unit}}.`,
  },
  {
    key: 'comparison.length_differs',
    version: 1,
    title: 'Periods of different length',
    group: 'copy',
    sortOrder: 20,
    template: `The two stretches have a different number of days ({{currentDays}} and {{previousDays}}), so the totals are not strictly like for like.`,
  },
  {
    key: 'comparison.unavailable.no_earlier_data',
    version: 1,
    title: 'No earlier data',
    group: 'copy',
    sortOrder: 30,
    template: `There is nothing recorded before this {{unit}} yet, so there is nothing to compare with.`,
  },
  {
    key: 'comparison.unavailable.history_starts_mid_period',
    version: 1,
    title: 'History begins part-way through',
    group: 'copy',
    sortOrder: 31,
    template: `Entries begin on {{earliest:date}}, part-way through the previous {{unit}}, so a comparison with it would not be like for like.`,
  },
  {
    key: 'comparison.unavailable.previous_period_empty',
    version: 1,
    title: 'Previous period is empty',
    group: 'copy',
    sortOrder: 32,
    template: `Nothing was recorded in the previous {{unit}} ({{previousWindow}}), so there is nothing to compare with.`,
  },
  {
    key: 'comparison.unavailable.too_little_data',
    version: 1,
    title: 'Previous period has very little',
    group: 'copy',
    sortOrder: 33,
    template: `Only {{entriesText}} {{#if one}}was{{else}}were{{/if}} recorded in the previous {{unit}}, which is not enough for a useful comparison.`,
  },
  {
    key: 'comparison.unavailable.too_few_entries',
    version: 1,
    title: 'Too few entries so far',
    group: 'copy',
    sortOrder: 34,
    template: `There are only a few entries in this {{unit}} so far, so the comparison is held back until there is more to compare.`,
  },
  {
    key: 'comparison.category_new',
    version: 1,
    title: 'A category with no earlier entries',
    group: 'copy',
    sortOrder: 40,
    template: `Nothing was recorded in this category in the previous {{unit}}, so there is no earlier amount to set it against.`,
  },
  {
    key: 'comparison.category_none_now',
    version: 1,
    title: 'A category with no entries this period',
    group: 'copy',
    sortOrder: 41,
    template: `Nothing recorded in this category this {{unit}}, against {{previous:money}} in the previous one.`,
  },
  {
    key: 'comparison.previous_zero',
    version: 1,
    title: 'Zero in the previous period',
    group: 'copy',
    sortOrder: 42,
    template: `Nothing was recorded for {{what}} in the previous {{unit}}, so there is no earlier figure to set it against.`,
  },
];

// Story 12.3: statement decoder entries live in their own file and are
// seeded, versioned and reviewed like everything else here.
CATALOG.push(...DECODER_CATALOG);
// Story 12.8: question wording for the optional checks after a lesson.
CATALOG.push(...CHECK_CATALOG);

export const CATALOG_BY_KEY = new Map(CATALOG.map((e) => [e.key, e]));
