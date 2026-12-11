import { readAmount } from './amount';
import { DATE_FORMAT_LABELS, readDate } from './dates';
import { ColumnMapping } from './structure';

export type Direction = 'EXPENSE' | 'INCOME';

export interface RowProblem {
  code:
    | 'no_date'
    | 'bad_date'
    | 'no_amount'
    | 'bad_amount'
    | 'excess_decimals'
    | 'both_amounts'
    | 'bad_indicator'
    | 'negative_in_column';
  message: string;
  /** Unusable: no date or amount could be read. Attention: read, but doubtful. */
  severity: 'unusable' | 'attention';
}

export interface ReadRow {
  date: string | null;
  amountMinor: number | null;
  direction: Direction | null;
  description: string | null;
  problems: RowProblem[];
}

const OUT_WORDS = new Set([
  'dr',
  'debit',
  'd',
  'w',
  'withdrawal',
  'out',
  'paid',
  'expense',
  'spent',
]);
const IN_WORDS = new Set([
  'cr',
  'credit',
  'c',
  'deposit',
  'in',
  'received',
  'income',
]);

/** Collapses runs of whitespace; an empty result means "no description". */
export function cleanDescription(text: string | undefined): string | null {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  return t === '' ? null : t;
}

/**
 * Reads one data row through a confirmed mapping. Every figure comes out as
 * integer paise, direction is separate from amount, and any problem is
 * returned with a specific message instead of a guess.
 */
export function readRow(cells: string[], m: ColumnMapping): ReadRow {
  const cell = (i: number | null) => (i === null ? '' : (cells[i] ?? ''));
  const problems: RowProblem[] = [];
  const out: ReadRow = {
    date: null,
    amountMinor: null,
    direction: null,
    description: cleanDescription(cell(m.description)),
    problems,
  };

  // Date.
  const dateText = cell(m.date).trim();
  if (dateText === '') {
    problems.push({
      code: 'no_date',
      message: 'There is no date in this row.',
      severity: 'unusable',
    });
  } else {
    const date = m.dateFormat ? readDate(dateText, m.dateFormat) : null;
    if (date) out.date = date;
    else {
      problems.push({
        code: 'bad_date',
        message: `The date "${dateText.slice(0, 40)}" could not be read as ${
          m.dateFormat
            ? DATE_FORMAT_LABELS[m.dateFormat].toLowerCase()
            : 'a date'
        }.`,
        severity: 'unusable',
      });
    }
  }

  // Amount and direction.
  const amountProblem = (
    text: string,
    reading: Extract<ReturnType<typeof readAmount>, { ok: false }>,
  ) => {
    problems.push({
      code:
        reading.reason === 'blank'
          ? 'no_amount'
          : reading.reason === 'excess_decimals'
            ? 'excess_decimals'
            : 'bad_amount',
      message:
        reading.reason === 'blank'
          ? reading.message
          : `${reading.message} (“${text.slice(0, 40)}”)`,
      severity: reading.reason === 'excess_decimals' ? 'attention' : 'unusable',
    });
  };

  if (m.amountMode === 'split') {
    const outText = cell(m.debit);
    const inText = cell(m.credit);
    const outR = readAmount(outText);
    const inR = readAmount(inText);
    const outFilled = outR.ok ? outR.minor !== 0 : outR.reason !== 'blank';
    const inFilled = inR.ok ? inR.minor !== 0 : inR.reason !== 'blank';
    if (outFilled && inFilled) {
      problems.push({
        code: 'both_amounts',
        message: 'Both a money out and a money in amount are filled in.',
        severity: 'unusable',
      });
    } else if (outFilled || (!inFilled && outR.ok)) {
      if (!outR.ok) amountProblem(outText, outR);
      else if (outR.negative) {
        problems.push({
          code: 'negative_in_column',
          message:
            'The money out amount has a minus sign, so its direction is unclear.',
          severity: 'attention',
        });
      } else {
        out.amountMinor = outR.minor;
        out.direction = 'EXPENSE';
      }
    } else if (inFilled || inR.ok) {
      if (!inR.ok) amountProblem(inText, inR);
      else if (inR.negative) {
        problems.push({
          code: 'negative_in_column',
          message:
            'The money in amount has a minus sign, so its direction is unclear.',
          severity: 'attention',
        });
      } else {
        out.amountMinor = inR.minor;
        out.direction = 'INCOME';
      }
    } else {
      problems.push({
        code: 'no_amount',
        message: 'There is no amount in this row.',
        severity: 'unusable',
      });
    }
    return out;
  }

  const text = cell(m.amount);
  const reading = readAmount(text);
  if (!reading.ok) {
    amountProblem(text, reading);
    // A figure with too many decimals still says which way the money went.
    if (m.amountMode === 'signed' && reading.sign) {
      out.direction = reading.sign.marker
        ? reading.sign.marker === 'DR'
          ? 'EXPENSE'
          : 'INCOME'
        : reading.sign.negative === (m.negativeMeans === 'out')
          ? 'EXPENSE'
          : 'INCOME';
    }
    return out;
  }
  out.amountMinor = reading.minor;

  if (m.amountMode === 'indicator') {
    const word = cell(m.indicator).trim().toLowerCase().replace(/[.\s]/g, '');
    if (reading.negative) {
      problems.push({
        code: 'bad_indicator',
        message:
          'The amount has a minus sign and a direction column, so its direction is unclear.',
        severity: 'attention',
      });
    } else if (OUT_WORDS.has(word)) out.direction = 'EXPENSE';
    else if (IN_WORDS.has(word)) out.direction = 'INCOME';
    else {
      problems.push({
        code: 'bad_indicator',
        message:
          word === ''
            ? 'The direction column is empty for this row.'
            : `The direction “${cell(m.indicator).slice(0, 20)}” is not recognised.`,
        severity: 'unusable',
      });
    }
    return out;
  }

  // Signed: a Dr or Cr marker in the cell decides; otherwise the sign does.
  if (reading.marker) {
    out.direction = reading.marker === 'DR' ? 'EXPENSE' : 'INCOME';
  } else {
    const minusIsOut = m.negativeMeans === 'out';
    out.direction = reading.negative === minusIsOut ? 'EXPENSE' : 'INCOME';
  }
  return out;
}
