import { statementCodes, hasStatementCode } from './codes';
import { DECODER_CATALOG } from './decoder-catalog';
import { CODE_TABLE } from './codes';
import { lintTone } from '../content/tone-lint';
import { renderTemplate } from '../content/template';

describe('statement decoder (Story 12.3)', () => {
  it('opens the automatic-debit explanation for NACH DR (test 1)', () => {
    expect(statementCodes('NACH DR/ABC FINANCE/123456').known).toEqual([
      { code: 'NACH', contentKey: 'decoder.auto_debit' },
    ]);
  });

  it.each([
    ['ACH DR/123/HDFC LIFE', 'decoder.auto_debit'],
    ['NEFT/N1234/ACME LTD', 'decoder.neft'],
    ['IMPS/P2A/1234/X', 'decoder.imps'],
    ['UPI/DR/412345678901/SWIGGY', 'decoder.upi'],
    ['POS 4567XXXX1234 BIG BAZAAR', 'decoder.pos'],
    ['ATW-512345XXXXXX1234-S1ANMU01-MUMBAI', 'decoder.atm'],
    ['INT.PD:01-10-2026 TO 31-12-2026', 'decoder.interest'],
    ['TDS ON INTEREST', 'decoder.tds'],
    ['SMS CHGS FOR QTR', 'decoder.bank_charge'],
    ['MIN BAL CHG', 'decoder.bank_charge'],
    ['IGST ON SMS CHGS', 'decoder.gst'],
    ['CHQ DEP/123456', 'decoder.cheque'],
  ])('%s -> %s', (text, key) => {
    expect(statementCodes(text).known.map((k) => k.contentKey)).toContain(key);
  });

  it('logs an unknown code as the code alone, with no amount or name (test 2)', () => {
    const f = statementCodes('BIL/ONL/000123456789/RAHUL SHARMA/Rs 450');
    expect(f.known).toEqual([]);
    expect(f.unknown).toEqual(['BIL']);
  });

  it('offers nothing for plain notes', () => {
    expect(hasStatementCode('Dinner with friends')).toBe(false);
    expect(hasStatementCode(null)).toBe(false);
  });

  it('maps every code to an entry that exists', () => {
    const keys = new Set(DECODER_CATALOG.map((e) => e.key));
    for (const row of CODE_TABLE) expect(keys.has(row.contentKey)).toBe(true);
  });

  it.each(DECODER_CATALOG.map((e) => [e.key, e]))(
    '%s passes the tone lint and names no product (test 3)',
    (_k, entry) => {
      const text = [
        entry.title,
        entry.summary ?? '',
        ...renderTemplate(entry.template, {}, { strict: false }),
      ].join('\n');
      expect(lintTone(text)).toEqual([]);
      expect(text).not.toMatch(/\bavoid|waive|could have|save\b/i);
    },
  );
});
