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

/** Heading for a day group: Today, Yesterday, or the formatted date. */
export function dayLabel(date: string, today: string = todayInIST()): string {
  if (date === today) return 'Today';
  const [y, m, d] = today.split('-').map(Number);
  const yesterday = new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
  return date === yesterday ? 'Yesterday' : formatDay(date, today);
}
