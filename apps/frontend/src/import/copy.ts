/**
 * Every fixed sentence on the import screens lives here, so tone review
 * (Story 7.6) reads one file and a test can check all of it. Copy that
 * depends on a figure is a function in this file for the same reason.
 */
export const COPY = {
  pageTitle: 'Import a statement',
  stepNames: ['Choose', 'Match columns', 'Review', 'Add'] as const,
  stepLabel: (n: number, total: number) => `Import · Step ${n} of ${total}`,

  // Step 1: choose a file
  chooseTitle: 'Choose a statement',
  chooseIntro: (limit: string) =>
    `Upload a CSV or XLSX file from your bank, up to ${limit}. Nothing is added to your entries until you have reviewed it.`,
  dropTitle: 'CSV or XLSX',
  dropHint: 'Drop a file here, or choose one.',
  chooseButton: 'Choose a file',
  uploading: (name: string) => `Uploading ${name}`,
  uploadPercent: (pct: number) => `${pct}% uploaded`,
  cancelUpload: 'Cancel upload',
  uploadCancelled: 'The upload was cancelled. Nothing was saved.',
  uploadFailed: 'That did not go through. Check your connection and try again.',
  tooBig: (limit: string) =>
    `This file is larger than the ${limit} limit. Export a shorter date range and try again.`,
  oneFileAtATime: 'One file is uploading. Wait for it to finish, or cancel it first.',
  unfinishedNote:
    'You have an import in progress. It stays saved, and starting a new one does not remove it.',
  unfinishedTitle: 'In progress',
  unfinishedRow: (rows: number) => `${rows} ${rows === 1 ? 'row' : 'rows'}`,
  continueImport: 'Continue',
  discardImport: 'Discard',
  discardTitle: 'Discard this import?',
  discardBody: 'The file and anything you have set up for it will be removed. Your entries are not changed.',
  discardKeep: 'Keep it',
  discardConfirm: 'Discard',
  discarded: 'Import discarded',
  headingsOnly:
    'This file has column headings but no transaction rows below them, so there is nothing to import.',
  chooseAnother: 'Choose another file',

  // Step 2: match columns
  matchTitle: 'Match the columns',
  matchIntro:
    'Banks name their columns differently. These are suggestions, so check each one and change anything that is not right.',
  fileCard: (rows: number, fmt: string) =>
    `${rows} ${rows === 1 ? 'row' : 'rows'} · ${fmt.toUpperCase()}`,
  savedApplied: 'Set up the way you did last time. Check it and continue.',
  roleDate: 'Date',
  roleDescription: 'Description',
  roleAmountLayout: 'How amounts are shown',
  layoutSigned: 'One column, money out has a minus sign',
  layoutSplit: 'Two columns, one for money out and one for money in',
  layoutIndicator: 'One amount column and a column that says out or in',
  roleAmount: 'Amount',
  roleDebit: 'Money out',
  roleCredit: 'Money in',
  roleIndicator: 'Direction column',
  roleReference: 'Reference (optional)',
  negativeMeans: 'A minus sign means',
  negativeOut: 'Money out',
  negativeIn: 'Money in',
  dateFormatLabel: 'How dates are written',
  noColumn: 'Not used',
  chooseColumn: 'Choose a column',
  dateAskTitle: 'Which way round are the dates?',
  dateAskBody: (sample: string) =>
    `Every date in this file could be read two ways, for example ${sample}. Choose the one that matches your bank.`,
  dateOption: (label: string, example: string) => `${label}: ${example}`,
  confidenceNote: {
    high: 'Looks right',
    medium: 'Please check',
    low: 'A guess, please check',
  } as const,
  sampleTitle: 'The first rows of your file',
  readTitle: 'How the first rows will read',
  readRow: (date: string, desc: string, dir: 'out' | 'in', amount: string) =>
    `${date} · ${desc} · money ${dir} ${amount}`,
  readProblem: (problem: string) => problem,
  noDescription: 'No description',
  readableCount: (readable: number, total: number) =>
    `${readable} of ${total} rows read cleanly with these settings.`,
  continueToReview: 'Save and continue',
  nothingAddedYet: 'Nothing is added yet.',
  back: 'Back',
  mappingSaving: 'Saving…',
  mappingSavedTitle: 'Your columns are set',
  mappingSavedBody: (rows: number) =>
    `${rows} ${rows === 1 ? 'row has' : 'rows have'} been read from your file and are waiting. Nothing has been added to your entries.`,
  backToImports: 'Back to imports',

  // Shared
  loading: 'Loading…',
  genericError: 'That did not go through. Check your connection and try again.',
  notFound: 'This import could not be found. It may have been discarded.',
} as const;
