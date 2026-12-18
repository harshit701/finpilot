import { flowOf, summariseFlows, type FlowRow } from './totals';

const types: Record<string, 'EXPENSE' | 'INCOME' | 'INVESTING' | 'TRANSFER'> = {
  spend: 'EXPENSE',
  salary: 'INCOME',
  invest: 'INVESTING',
  move: 'TRANSFER',
};
const typeOf = (id: string) => types[id];
const row = (
  direction: 'EXPENSE' | 'INCOME',
  categoryId: string | null,
  amountMinor: number,
): FlowRow => ({ direction, categoryId, amountMinor });

describe('flows that do not double count (Story 10.2)', () => {
  it('worked example: income 60,000, spending 30,000, investing out 10,000', () => {
    const t = summariseFlows(
      [
        row('INCOME', 'salary', 6_000_000),
        row('EXPENSE', 'spend', 3_000_000),
        row('EXPENSE', 'invest', 1_000_000),
      ],
      typeOf,
    );
    expect(t.differenceMinor).toBe(3_000_000);
    expect(t.investedNetMinor).toBe(1_000_000);
    expect(t.keptAsCashMinor).toBe(2_000_000);
  });

  it('nets money taken out of investing', () => {
    const t = summariseFlows(
      [row('EXPENSE', 'invest', 1_000_000), row('INCOME', 'invest', 400_000)],
      typeOf,
    );
    expect(t.investedNetMinor).toBe(600_000);
  });

  it('reports a negative net when more came out than went in', () => {
    const t = summariseFlows(
      [row('EXPENSE', 'invest', 1_000_000), row('INCOME', 'invest', 1_200_000)],
      typeOf,
    );
    expect(t.investedNetMinor).toBe(-200_000);
    expect(t.keptAsCashMinor).toBe(t.differenceMinor + 200_000);
  });

  it('leaves transfers out of every figure but their own', () => {
    const base = [row('INCOME', 'salary', 500), row('EXPENSE', 'spend', 200)];
    const a = summariseFlows(base, typeOf);
    const b = summariseFlows(
      [...base, row('EXPENSE', 'move', 9_999), row('INCOME', 'move', 7_777)],
      typeOf,
    );
    expect({ ...b, transferMinor: 0 }).toEqual(a);
    expect(b.transferMinor).toBe(17_776);
  });

  it('keeps uncategorised out as spending and in as money in', () => {
    expect(flowOf('EXPENSE', null)).toBe('spending');
    expect(flowOf('INCOME', null)).toBe('income');
    const t = summariseFlows(
      [row('EXPENSE', null, 100), row('INCOME', null, 300)],
      typeOf,
    );
    expect(t.spendingMinor).toBe(100);
    expect(t.incomeMinor).toBe(300);
  });

  it('logging the same money as spending would lower the difference; as investing it does not', () => {
    const asSpend = summariseFlows(
      [row('INCOME', 'salary', 100), row('EXPENSE', 'spend', 40)],
      typeOf,
    );
    const asInvest = summariseFlows(
      [row('INCOME', 'salary', 100), row('EXPENSE', 'invest', 40)],
      typeOf,
    );
    expect(asSpend.differenceMinor).toBe(60);
    expect(asInvest.differenceMinor).toBe(100);
  });
});
