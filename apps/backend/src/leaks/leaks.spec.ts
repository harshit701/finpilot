import { findLeaks, type LeakEntry } from './leaks';

const e = (
  id: string,
  date: string,
  amountMinor: number,
  note: string | null,
): LeakEntry => ({
  id,
  date,
  amountMinor,
  direction: 'EXPENSE',
  note,
  merchantKey: null,
});
const window = { from: '2025-12-23', to: '2026-12-22' };

describe('money leaks (Story 12.4)', () => {
  it('shows ₹236 of charges for two ₹118 SMS charge entries (test 1)', () => {
    const leaks = findLeaks(
      [
        e('a', '2026-03-31', 11800, 'SMS CHGS FOR QTR'),
        e('b', '2026-06-30', 11800, 'SMS CHGS FOR QTR'),
        e('c', '2026-07-01', 50000, 'Groceries'),
      ],
      window,
    );
    expect(leaks).toEqual([
      expect.objectContaining({
        kind: 'bank_charges',
        totalMinor: 23600,
        count: 2,
        entryIds: ['a', 'b'],
      }),
    ]);
  });

  it('links a possible double charge to both entries (test 2)', () => {
    const leaks = findLeaks(
      [
        e(
          'a',
          '2026-11-01',
          49900,
          'UPI/DR/412345678901/NETFLIX/HDFC/netflix@hdfcbank',
        ),
        e(
          'b',
          '2026-11-03',
          49900,
          'UPI/DR/499999999999/Netflix/HDFC/netflix@icici',
        ),
      ],
      window,
    );
    expect(leaks).toEqual([
      expect.objectContaining({
        kind: 'possible_double_charge',
        entryIds: ['a', 'b'],
        merchantKey: 'netflix',
      }),
    ]);
  });

  it('does not pair entries more than three days apart, or different amounts', () => {
    expect(
      findLeaks(
        [
          e('a', '2026-11-01', 49900, 'Netflix'),
          e('b', '2026-11-05', 49900, 'Netflix'),
          e('c', '2026-11-06', 50000, 'Netflix'),
        ],
        window,
      ),
    ).toEqual([]);
  });

  it('never pairs person-to-person payments, which have no key', () => {
    const p2p = 'UPI/DR/412345678901/RAHUL SHARMA/SBIN/9876543210@ybl';
    expect(
      findLeaks(
        [e('a', '2026-11-01', 50000, p2p), e('b', '2026-11-01', 50000, p2p)],
        window,
      ),
    ).toEqual([]);
  });

  it('shows nothing when there is nothing to show', () => {
    expect(findLeaks([], window)).toEqual([]);
  });

  it('gives the charges line a new key when a new charge arrives', () => {
    const one = findLeaks([e('a', '2026-03-31', 11800, 'SMS CHGS')], window);
    const two = findLeaks(
      [
        e('a', '2026-03-31', 11800, 'SMS CHGS'),
        e('b', '2026-06-30', 11800, 'SMS CHGS'),
      ],
      window,
    );
    expect(one[0].key).not.toBe(two[0].key);
  });
});
