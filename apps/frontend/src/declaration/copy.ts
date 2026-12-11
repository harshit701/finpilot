import { formatRupees } from '../money';

/**
 * Every user-visible sentence of the declaration flow, the Your basics card and
 * the completeness note lives here, so tone review (Story 7.6) and the tone
 * lint test read one file. Declaration is not assessment: nothing here grades,
 * scores, ranks or instructs.
 */

export type GuideKey = 'income' | 'dependants' | 'health' | 'term' | 'saved' | 'obligations';

export interface GuideQuestion {
  key: GuideKey;
  title: string;
  /** Shown next to the question, never behind a help icon. */
  why: string;
}

export const GUIDE_QUESTIONS: GuideQuestion[] = [
  {
    key: 'income',
    title: 'What is your monthly income?',
    why: 'FinPilot uses it to notice when entries may be missing from your figures. It is never scored or compared with anyone.',
  },
  {
    key: 'dependants',
    title: 'How many people depend on your income?',
    why: 'It helps the explanations about insurance fit your situation. Enter 0 if nobody does.',
  },
  {
    key: 'health',
    title: 'Do you have health insurance?',
    why: 'Insurance cannot be worked out from spending, so asking is the only way to explain it in a way that fits you. Not sure is a fine answer.',
  },
  {
    key: 'term',
    title: 'Do you have term life insurance?',
    why: 'It matters most when other people rely on your income. Yes, no and not sure are all fine answers, and so is skipping.',
  },
  {
    key: 'saved',
    title: 'How much do you have set aside?',
    why: 'This is the starting point for explaining emergency savings. Enter 0 if you have none. FinPilot does not track balances.',
  },
  {
    key: 'obligations',
    title: 'Do you have fixed monthly payments?',
    why: 'Rent, loan instalments (EMIs) and insurance premiums that your entries may not fully show yet. List each one with its monthly amount, or say there are none.',
  },
];

export const COPY = {
  guide: {
    optional: 'Optional',
    exit: 'Exit and keep my answers',
    next: 'Next',
    skip: 'Skip this question',
    back: 'Back',
    clear: 'Clear my answer',
    doneTitle: 'That is everything you chose to answer',
    doneBody: 'You can change any of this later in Settings, whenever you like.',
    done: 'Done',
    amountLabel: 'Amount in ₹',
    incomeVaries: 'Does your income vary?',
    incomeRegular: 'About the same each month',
    incomeIrregular: 'It varies',
    incomeNotStated: 'Not stated',
    dependantsLabel: 'Number of people',
    savedHint: 'Leave blank to skip. 0 is a real answer: it means nothing is set aside.',
    noneListed: 'I have none',
    noneRecorded: 'You said there are none.',
    addPayment: 'Add a payment',
    paymentName: 'What is it?',
    paymentAmount: 'Amount each month (₹)',
    saveError: 'That could not be saved. Please try again.',
    amountError: 'Enter an amount as a number, for example 18000 or 18000.50.',
    nameError: 'Add a short name and an amount.',
  },
  yes: 'Yes',
  no: 'No',
  unsure: 'Not sure',
  offer: {
    title: 'A few optional questions',
    body: 'Answering them makes the explanations fit your situation. Each one can be skipped, and nothing is scored.',
    start: 'Start',
    notNow: 'Not now',
  },
  basics: {
    title: 'Your basics',
    sub: 'What you have told FinPilot. You can change any of it whenever you like.',
    saved: 'Money set aside',
    health: 'Health insurance',
    term: 'Term life insurance',
    obligations: 'Regular payments',
    notAdded: 'Not added',
    saidYes: 'You said yes',
    saidNo: 'You said no',
    saidUnsure: 'You said you are not sure',
    saidNone: 'You said there are none',
    nobodyDepends: 'Nobody depends on your income',
    edit: 'Edit these',
    add: 'Add some',
  },
  stale: {
    prompt: 'Some of these answers are a while old, so they may have changed.',
    stillRight: 'Still right',
    review: 'Review',
    hide: 'Hide this',
    hideLabel: 'Hide this note permanently',
    confirmLabel: 'Confirm the older answers are still right',
  },
  situation: {
    title: 'Your situation',
    back: 'Back to Settings',
    intro:
      'Everything here is optional. You can change or clear any of it at any time, and nothing is scored.',
    start: 'Answer the questions one by one',
    startAgain: 'Go through the questions again',
    insurance: 'Insurance',
    healthLabel: 'Health insurance',
    termLabel: 'Term life insurance',
    notSaid: 'Not said',
    savedTitle: 'Money set aside',
    savedHint: 'Blank means not said. 0 means nothing is set aside. FinPilot does not track balances.',
    save: 'Save',
    saving: 'Saving…',
    saved: 'Saved.',
    clear: 'Clear',
    clearList: 'Clear this list',
    paymentsTitle: 'Regular payments',
    paymentsHint: 'Rent, EMIs and premiums you pay every month. You manage this list yourself.',
    edit: 'Edit',
    remove: 'Remove',
    noneRecorded: 'You said there are none.',
    startNone: 'I have none',
    profileNote: 'Income and the number of people who depend on you are part of About you.',
    profileLink: 'Open About you',
    stillRight: 'Yes, still right',
    cancel: 'Cancel',
  },
} as const;

export const ago = (iso: string | null, now: number = Date.now()): string => {
  if (!iso) return '';
  const days = Math.floor((now - new Date(iso).getTime()) / 86_400_000);
  if (days < 1) return 'today';
  if (days < 14) return 'recently';
  if (days < 45) return 'about a month ago';
  return `${Math.round(days / 30)} months ago`;
};

export const copyFns = {
  progress: (i: number, n: number) => `Question ${i} of ${n}`,
  added: (iso: string | null) => `Added ${ago(iso)}`,
  updated: (iso: string | null) => `Last updated ${ago(iso)}.`,
  mayHaveChanged: (iso: string | null) => `Last updated ${ago(iso)}. It may have changed.`,
  dependants: (n: number) => (n === 0 ? COPY.basics.nobodyDepends : `${n} ${n === 1 ? 'person depends' : 'people depend'} on your income`),
  paymentsTotal: (totalMinor: number, count: number) =>
    `${formatRupees(totalMinor)} a month across ${count} ${count === 1 ? 'payment' : 'payments'}`,
  removeLabel: (name: string) => `Remove ${name}`,
  editLabel: (name: string) => `Edit ${name}`,
  coverValue: (v: 'YES' | 'NO' | 'UNSURE') =>
    v === 'YES' ? COPY.basics.saidYes : v === 'NO' ? COPY.basics.saidNo : COPY.basics.saidUnsure,
  completenessHide: (period: string) => `Hide for this ${period}`,
  completenessExplain: 'What does this mean?',
};
