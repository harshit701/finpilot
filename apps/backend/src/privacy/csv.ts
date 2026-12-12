/**
 * One CSV cell. A cell that starts with =, +, - or @ would be run as a
 * formula by a spreadsheet, so it is prefixed with a quote; quotes, commas
 * and line breaks are escaped as RFC 4180 describes.
 */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function csvRows(rows: (string | number | null | undefined)[][]) {
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** Integer paise as a plain rupee amount, by integer maths: 12345 -> "123.45". */
export function paiseToRupeeText(paise: number): string {
  const whole = Math.trunc(paise / 100);
  const part = String(paise % 100).padStart(2, '0');
  return `${whole}.${part}`;
}
