import { readRow } from './row-reader';
import { ColumnMapping } from './structure';

export interface Fit {
  fits: boolean;
  reason?: string;
}

/**
 * Does a remembered mapping still read this file's data? A bank can change an
 * export without changing its headings, so a matching heading row is not proof
 * enough. If too many dates or amounts stop reading, the mapping is not applied.
 */
export function mappingFits(body: string[][], m: ColumnMapping): Fit {
  const sample = body.slice(0, 200);
  if (sample.length === 0) return { fits: true };
  let badDates = 0;
  let badAmounts = 0;
  for (const cells of sample) {
    const r = readRow(cells, m);
    if (r.problems.some((p) => p.code === 'bad_date' || p.code === 'no_date')) {
      badDates++;
    }
    if (
      r.problems.some(
        (p) =>
          p.code === 'bad_amount' ||
          p.code === 'no_amount' ||
          p.code === 'bad_indicator',
      )
    ) {
      badAmounts++;
    }
  }
  const limit = sample.length * 0.2;
  if (badDates > limit) {
    return {
      fits: false,
      reason:
        'The dates in this file do not match the way they were read last time.',
    };
  }
  if (badAmounts > limit) {
    return {
      fits: false,
      reason:
        'The amounts in this file do not match the way they were read last time.',
    };
  }
  return { fits: true };
}
