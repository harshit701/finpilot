import { MissingValueError, renderTemplate } from './template';
import { formatDayShort, formatRupees } from '../../common/format';

describe('content template rendering (Story 7.1)', () => {
  it('formats money with the same rules as everywhere else', () => {
    expect(renderTemplate('You have {{a:money}}.', { a: 12345678 })).toEqual([
      'You have ₹1,23,456.78.',
    ]);
    expect(formatRupees(0)).toBe('₹0');
    expect(formatRupees(5)).toBe('₹0.05');
    expect(formatRupees(-250000)).toBe('−₹2,500');
    // A very large figure still reads naturally.
    expect(formatRupees(10_000_000_000_000)).toBe('₹1,00,00,00,00,000');
  });

  it('formats dates as short days, adding the year only when it differs', () => {
    expect(formatDayShort('2026-12-11', '2026')).toBe('11 Dec');
    expect(formatDayShort('2025-12-11', '2026')).toBe('11 Dec 2025');
    expect(
      renderTemplate(
        'On {{d:date}}.',
        { d: '2026-03-04' },
        { currentYear: '2026' },
      ),
    ).toEqual(['On 4 Mar.']);
  });

  it('chooses the personalised branch when a value is present, else the general form', () => {
    const t =
      '{{#if x}}Your figure is {{x:money}}.{{else}}Here is the general idea.{{/if}}';
    expect(renderTemplate(t, { x: 100 })).toEqual(['Your figure is ₹1.']);
    expect(renderTemplate(t, {})).toEqual(['Here is the general idea.']);
    expect(renderTemplate(t, { x: null })).toEqual([
      'Here is the general idea.',
    ]);
  });

  it('treats a stated zero as present, not missing', () => {
    expect(
      renderTemplate(
        '{{#if x}}Zero is a fact: {{x:money}}.{{else}}Nothing.{{/if}}',
        { x: 0 },
      ),
    ).toEqual(['Zero is a fact: ₹0.']);
  });

  it('never leaves a gap: a sentence with an unresolved placeholder is dropped', () => {
    const out = renderTemplate(
      'First sentence. It is {{missing}} today. Last sentence.',
      {},
    );
    expect(out).toEqual(['First sentence. Last sentence.']);
    expect(out.join(' ')).not.toMatch(/\{\{|undefined|null/);
  });

  it('drops a paragraph that ends up empty', () => {
    expect(renderTemplate('Kept.\n\nOnly {{missing}} here.', {})).toEqual([
      'Kept.',
    ]);
  });

  it('throws on an unresolved placeholder when strict (development)', () => {
    expect(() =>
      renderTemplate('Hello {{who}}.', {}, { strict: true }),
    ).toThrow(MissingValueError);
  });

  it('splits paragraphs on a blank line', () => {
    expect(renderTemplate('A.\n\nB.', {})).toEqual(['A.', 'B.']);
  });
});
