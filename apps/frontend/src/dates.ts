/**
 * Calendar dates are YYYY-MM-DD strings and the reference timezone is fixed
 * to IST for every user (Story 3.6), so "today" never depends on the
 * browser's own timezone.
 */
const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;

export function todayInIST(now: number = Date.now()): string {
  return new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Fri, 11 Dec" — or "Fri, 11 Dec 2025" when it is not the current year. Pure string maths, no timezone. */
export function formatDay(date: string, today: string = todayInIST()): string {
  const [y, m, d] = date.split('-').map(Number);
  const weekday = DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const year = String(y) === today.slice(0, 4) ? '' : ` ${y}`;
  return `${weekday}, ${d} ${MONTHS[m - 1]}${year}`;
}

const FULL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** "Mon 7 Dec" — weekday, day and month, no year. */
export function formatShortDay(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const weekday = DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${weekday} ${d} ${MONTHS[m - 1]}`;
}

/**
 * Unmistakable label for a dashboard period, built from its inclusive range:
 * "Week of Mon 7 Dec – Sun 13 Dec 2026", "December 2026", "2026".
 */
export function formatPeriodLabel(period: 'week' | 'month' | 'year', from: string, to: string): string {
  const [fy, fm] = from.split('-').map(Number);
  if (period === 'year') return String(fy);
  if (period === 'month') return `${FULL_MONTHS[fm - 1]} ${fy}`;
  const toYear = to.slice(0, 4);
  const fromYear = from.slice(0, 4);
  const start = fromYear === toYear ? formatShortDay(from) : `${formatShortDay(from)} ${fromYear}`;
  return `Week of ${start} – ${formatShortDay(to)} ${toYear}`;
}

/** Heading for a day group: Today, Yesterday, or the formatted date. */
export function dayLabel(date: string, today: string = todayInIST()): string {
  if (date === today) return 'Today';
  const [y, m, d] = today.split('-').map(Number);
  const yesterday = new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
  return date === yesterday ? 'Yesterday' : formatDay(date, today);
}
