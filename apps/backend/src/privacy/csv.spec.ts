import { csvCell, csvRows, paiseToRupeeText } from './csv';

describe('csv', () => {
  it('leaves plain text alone and quotes what needs it', () => {
    expect(csvCell('Rent')).toBe('Rent');
    expect(csvCell('a, b')).toBe('"a, b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(12345)).toBe('12345');
  });

  it('defuses cells a spreadsheet would run as a formula', () => {
    expect(csvCell('=SUM(A1:A9)')).toBe("'=SUM(A1:A9)");
    expect(csvCell('+91 98')).toBe("'+91 98");
    expect(csvCell('-cmd')).toBe("'-cmd");
    expect(csvCell('@home')).toBe("'@home");
  });

  it('does not alter a negative number given as a number', () => {
    expect(csvCell(-5)).toBe('-5');
  });

  it('joins rows with CRLF', () => {
    expect(
      csvRows([
        ['a', 'b'],
        ['c', 1],
      ]),
    ).toBe('a,b\r\nc,1\r\n');
  });

  it('writes paise as exact rupees', () => {
    expect(paiseToRupeeText(0)).toBe('0.00');
    expect(paiseToRupeeText(5)).toBe('0.05');
    expect(paiseToRupeeText(100)).toBe('1.00');
    expect(paiseToRupeeText(12345)).toBe('123.45');
    expect(paiseToRupeeText(10_000_000_000_000)).toBe('100000000000.00');
  });
});
