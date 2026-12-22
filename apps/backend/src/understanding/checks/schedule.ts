import { addDays } from '../../common/calendar';

/**
 * Story 12.8 spacing: a right answer comes back after 3 days, then 2 weeks,
 * then 2 months (and every 2 months after that); a wrong one goes back to
 * 3 days.
 */
export type Interval = 'D3' | 'W2' | 'M2';
const DAYS: Record<Interval, number> = { D3: 3, W2: 14, M2: 61 };

export function nextInterval(
  previous: Interval | null,
  correct: boolean,
): Interval {
  if (!correct || previous === null) return 'D3';
  return previous === 'D3' ? 'W2' : 'M2';
}

export function dueOn(today: string, interval: Interval): string {
  return addDays(today, DAYS[interval]);
}
