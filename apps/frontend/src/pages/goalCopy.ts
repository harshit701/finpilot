/**
 * Every sentence the Goals screen shows lives here, in one place, so the tone
 * review (Story 7.6) has a single file to read and the tone-lint test a single
 * surface to check. Progress and projections are plain statements of fact: no
 * verdicts, no celebration, no alarm, and nothing that tells a person what to
 * do with their money.
 */
import type {
  Basis,
  Connection,
  Exploration,
  Goal,
  IncompleteReason,
  Projection,
  TargetComparison,
} from '../api/goals';
import { formatRupees } from '../money';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "15 Mar 2028" from YYYY-MM-DD, by string maths so no timezone is involved. */
export function formatLongDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** "Mar 2028" from YYYY-MM. */
export function formatMonthYear(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

/** Rupees with a real minus sign for a negative amount. */
export function signedRupees(paise: number): string {
  return paise < 0 ? `−${formatRupees(-paise)}` : formatRupees(paise);
}

const monthsPhrase = (n: number) => `${n} ${n === 1 ? 'month' : 'months'}`;

/** Tenths of a month as "1.2 months". Integer maths only. */
export function tenthsPhrase(tenths: number): string {
  const whole = Math.trunc(tenths / 10);
  const frac = tenths % 10;
  const text = frac === 0 ? String(whole) : `${whole}.${frac}`;
  return `${text} ${text === '1' ? 'month' : 'months'}`;
}

export const STATIC = {
  title: 'Goals',
  intro: 'Something you are saving towards. FinPilot shows how long it would take at your recent pace.',
  loading: 'Loading your goals…',
  loadError: 'Your goals could not be loaded. Check your connection and try again.',
  retry: 'Try again',
  emptyTitle: 'No goals yet',
  emptyBody: 'A goal is something you are saving towards. Add one below whenever you like. It does not need a date.',
  noActive: 'No active goals.',
  pastHeading: 'Completed and set aside',
  addHeading: 'Add a goal',
  fieldName: 'What are you saving for?',
  fieldNamePlaceholder: 'e.g. House down payment',
  fieldTarget: 'How much do you need? (₹)',
  fieldSaved: 'How much have you saved so far? (₹)',
  fieldSavedHint: 'Optional. Leave it empty if you are starting from nothing.',
  fieldDate: 'Target date (optional)',
  fieldDateHint: 'A goal works fine without a date.',
  fieldNote: 'Note (optional)',
  add: 'Add goal',
  adding: 'Adding…',
  save: 'Save',
  saving: 'Saving…',
  cancel: 'Cancel',
  edit: 'Edit',
  complete: 'Mark complete',
  setAside: 'Set aside',
  restore: 'Restore',
  remove: 'Remove',
  editTitle: 'Edit goal',
  keep: 'Keep it',
  removeConfirm: 'Remove goal',
  removeBody: 'This removes the goal. Your entries are not touched.',
  statusCompleted: 'Marked complete',
  statusAbandoned: 'Set aside',
  toastAdded: 'Goal added',
  toastSaved: 'Saved',
  toastCompleted: 'Marked complete',
  toastAbandoned: 'Set aside',
  toastRestored: 'Restored',
  toastRemoved: 'Goal removed',
  nameMissing: 'Add a name for this goal.',
  dateNotAhead: 'Choose a date that is still ahead of today, or leave it empty.',
  savedInvalid: 'Enter a number such as 40,000, or leave it empty.',
  failed: 'That did not go through. Check your connection and try again.',
  gone: 'This goal is no longer there. The list has been refreshed.',
  sharedSurplus:
    'Each goal below is estimated on its own, from the same monthly amount. That money goes to one place at a time, so the dates are not all true at once.',
  basisHeading: 'What this is based on',
  howHeading: 'How the estimate works',
  howBody:
    'We take the money you had left (money in minus money spent) in each of the last three completed months and use the middle value, so one unusual month does not swing the result. Then we divide what remains of your goal by that amount. It carries the recent past forward. It is not a forecast, and it is not a target.',
  connectionHeading: 'Spending and the timeline',
  connectionNoSurplus:
    'With no money left in a typical month, the link between spending and the timeline cannot be projected.',
  exploreLabel: 'Try an amount (₹ a month)',
  exploreGroup: 'Direction of the change',
  exploreMore: 'More left each month',
  exploreLess: 'Less left each month',
  exploreFill: 'Fill in',
  exploreInvalid: 'Enter a number such as 1,000.',
  exploreRun: 'Show the timeline',
  observedHeading: 'Money left since you added this goal',
} as const;

export function progressLine(g: Goal): string {
  const p = g.progress;
  return `${formatRupees(p.savedMinor)} saved of ${formatRupees(g.targetAmountMinor)} · ${p.percentComplete}%`;
}

export function remainingLine(g: Goal): string {
  return g.progress.reached
    ? 'The target amount has been reached.'
    : `${formatRupees(g.progress.remainingMinor)} remaining.`;
}

/** Where the saved figure comes from: the starting amount plus observed money left. */
export function observedLine(g: Goal): string {
  const p = g.progress;
  const base = `${formatRupees(p.declaredMinor)} was your starting amount. Since ${formatLongDate(p.observedFrom)}, money in minus money spent comes to ${signedRupees(p.observedSurplusMinor)}.`;
  return p.observedSurplusMinor < 0 ? `${base} That is not taken off the amount you entered.` : base;
}

export function targetDateLine(g: Goal): string | null {
  if (!g.targetDate) return null;
  return g.targetDatePassed
    ? `The target date (${formatLongDate(g.targetDate)}) has passed.`
    : `Target date ${formatLongDate(g.targetDate)}`;
}

export function statusLine(g: Goal): string | null {
  if (g.status === 'COMPLETED') return STATIC.statusCompleted;
  if (g.status === 'ABANDONED') return STATIC.statusAbandoned;
  return null;
}

const COMPARISON: Record<TargetComparison, string> = {
  PROJECTED_BEFORE: 'which is before your target date',
  PROJECTED_SAME_MONTH: 'which is in the same month as your target date',
  PROJECTED_AFTER: 'which is after your target date',
};

function leftEach(basis: Basis): string {
  return basis.months.map((m) => signedRupees(m.surplusMinor)).join(', ');
}

const INCOMPLETE_REASONS: Record<IncompleteReason, string> = {
  NO_INCOME_IN_MONTH: 'At least one of these months has no income recorded.',
  NO_SPENDING_IN_MONTH: 'At least one of these months has no spending recorded.',
  HISTORY_STARTS_MID_MONTH: 'Your earliest entries start partway through the first month.',
  SPENDING_LOW_AGAINST_INCOME:
    'In at least one of these months, the spending recorded is much lower than the income you stated.',
  LOGGING_GAP: 'In at least one of these months, there is a stretch of days with no entries at all.',
};

export const INCOMPLETE_HEADLINE = 'Some entries may be missing, so this may be built on incomplete data.';

export function incompleteReasons(basis: Basis): string[] {
  return basis.incompleteReasons.map((r) => INCOMPLETE_REASONS[r]);
}

/** The projection as a few plain sentences. Never more than facts and the basis behind them. */
export function projectionText(g: Goal, basis: Basis): string[] {
  const proj: Projection | null = g.projection;
  if (!proj) return [];
  const lines: string[] = [];

  switch (proj.kind) {
    case 'REACHED':
      return [];
    case 'INSUFFICIENT_HISTORY': {
      const have =
        proj.monthsAvailable === 0
          ? 'No completed month has entries yet.'
          : `${monthsPhrase(proj.monthsAvailable)} with entries so far.`;
      return [
        `There is not enough history yet to estimate a timeline. It uses the last ${proj.monthsRequired} completed months. ${have}`,
      ];
    }
    case 'NO_SURPLUS': {
      const t = proj.typicalMinor;
      const had = t === 0 ? 'nothing left' : `${signedRupees(t)} left`;
      lines.push(
        `Over the last three completed months, the typical month had ${had}, so there is no money left to project a timeline from. This describes those months, not a judgement.`,
      );
      break;
    }
    case 'PROJECTED': {
      lines.push(
        `Over the last three completed months you had ${leftEach(basis)} left. In a typical month that is about ${formatRupees(proj.typicalMinor)}.`,
      );
      if (proj.distant || proj.projectedMonth === null) {
        lines.push('At that pace this goal would take more than 50 years, so no date is shown.');
      } else {
        lines.push(
          `At that pace, this goal takes about ${monthsPhrase(proj.monthsNeeded)} (${formatMonthYear(proj.projectedMonth)}).`,
        );
      }
      if (proj.volatile) {
        const { fastestMonths, slowestMonths } = proj.range;
        lines.push(
          slowestMonths === null
            ? 'Those months differ a lot, and at least one had nothing left, so the date is a rough estimate.'
            : `Those months differ a lot, which would mean between about ${monthsPhrase(fastestMonths)} and ${monthsPhrase(slowestMonths)}, so the date is a rough estimate.`,
        );
      }
      if (g.targetDate && !g.targetDatePassed && g.targetComparison && proj.projectedMonth) {
        lines.push(
          `Your target date is ${formatLongDate(g.targetDate)}. At this pace the goal is reached around ${formatMonthYear(proj.projectedMonth)}, ${COMPARISON[g.targetComparison]}.`,
        );
      }
      break;
    }
  }

  if (g.targetDate && g.targetDatePassed) {
    lines.push(`The target date (${formatLongDate(g.targetDate)}) has passed.`);
  } else if (g.targetDate && proj.kind !== 'PROJECTED') {
    lines.push(`Your target date is ${formatLongDate(g.targetDate)}.`);
  }
  return lines;
}

export function connectionIntro(c: Connection): string {
  return `Over the same ${c.monthsUsed} months, spending in these categories averaged this much a month.`;
}

export function connectionShift(c: Connection): string {
  return `Each ₹1,000 a month more left changes the timeline by about ${tenthsPhrase(c.perThousandShiftTenths)}.`;
}

export function categoryAverage(name: string, averageMonthlyMinor: number): string {
  return `${name}: ${formatRupees(averageMonthlyMinor)} a month`;
}

export function fillLabel(name: string, averageMonthlyMinor: number): string {
  return `${STATIC.exploreFill} ${formatRupees(averageMonthlyMinor)} (${name} average)`;
}

function when(e: Extract<Exploration, { kind: 'PROJECTED' }>): string {
  return e.projectedMonth === null
    ? 'more than 50 years'
    : `about ${monthsPhrase(e.monthsNeeded)} (${formatMonthYear(e.projectedMonth)})`;
}

export function explorationText(changeMinor: number, baseline: Exploration, adjusted: Exploration): string {
  const amount = formatRupees(Math.abs(changeMinor));
  const how = changeMinor >= 0 ? `${amount} a month more left` : `${amount} a month less left`;
  if (adjusted.kind === 'NO_SURPLUS_AT_AMOUNT') {
    return `With ${how}, nothing would be left each month, so no timeline can be shown.`;
  }
  if (adjusted.kind !== 'PROJECTED') return 'There is not enough history yet to show this.';
  const now = baseline.kind === 'PROJECTED' ? ` Currently it is ${when(baseline)}.` : '';
  return `With ${how}, the timeline is ${when(adjusted)}.${now}`;
}

/** Every string the screen can produce for a goal, for the tone-lint test. */
export function allCopyFor(g: Goal, basis: Basis): string[] {
  const out: string[] = [
    progressLine(g),
    remainingLine(g),
    observedLine(g),
    ...projectionText(g, basis),
    INCOMPLETE_HEADLINE,
    ...incompleteReasons(basis),
  ];
  const t = targetDateLine(g);
  if (t) out.push(t);
  const s = statusLine(g);
  if (s) out.push(s);
  if (g.connection) {
    out.push(connectionIntro(g.connection), connectionShift(g.connection));
    for (const c of g.connection.categories) {
      out.push(categoryAverage(c.name, c.averageMonthlyMinor), fillLabel(c.name, c.averageMonthlyMinor));
    }
  }
  return out;
}
