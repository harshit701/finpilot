/**
 * Display formatting for figures that appear inside sentences (Story 7.1:
 * "substituted values are formatted by the same money and date rules as
 * everywhere else"). These mirror the frontend's formatRupees and day
 * formatting, so a figure reads the same in a card and in an explanation.
 * Display only; nothing here feeds a calculation.
 */

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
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

/** ₹1,23,456.50 in Indian grouping; a minus sign (U+2212) for negatives. */
export function formatRupees(paise: number): string {
  const negative = paise < 0;
  const abs = Math.abs(Math.trunc(paise));
  const whole = Math.floor(abs / 100).toString();
  const rest = abs % 100;
  const last3 = whole.slice(-3);
  const head = whole.slice(0, -3);
  const grouped = head
    ? `${head.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}`
    : last3;
  const body = `₹${grouped}${rest === 0 ? '' : `.${String(rest).padStart(2, '0')}`}`;
  return negative ? `−${body}` : body;
}

/** "11 Dec", or "11 Dec 2025" when the year differs from `currentYear`. */
export function formatDayShort(date: string, currentYear?: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const year = currentYear && String(y) !== currentYear ? ` ${y}` : '';
  return `${d} ${MONTHS[m - 1]}${year}`;
}

/** "November 2026". */
export function formatMonthYear(date: string): string {
  const [y, m] = date.split('-').map(Number);
  return `${FULL_MONTHS[m - 1]} ${y}`;
}

/** "5 entries" / "1 entry". */
export function entriesText(count: number): string {
  return count === 1 ? '1 entry' : `${count} entries`;
}
