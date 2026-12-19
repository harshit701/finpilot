/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment */
import { randomUUID } from 'node:crypto';
import fc from 'fast-check';
import { useTestDatabase } from './support/test-db';
import { bootApp, type TestUser } from './support/import-app';

const enabled = useTestDatabase();
const describeDb = enabled ? describe : describe.skip;

type Type = 'EXPENSE' | 'INCOME' | 'INVESTING' | 'TRANSFER' | 'NONE';
type Direction = 'EXPENSE' | 'INCOME';

interface Entry {
  type: Type;
  direction: Direction;
  amountMinor: number;
  date: string;
  deleted: boolean;
}

/**
 * R1 Money invariants, end to end. Each run makes a fresh account with a
 * random mix of spending, income, investing, transfers and uncategorised
 * entries over three months, deletes some, and then checks that every
 * figure on Home agrees with the list it links to and with an independent
 * sum of what was entered. This is the bug class behind QA D3.
 */
describeDb('R1 money invariants: Home agrees with History (e2e)', () => {
  jest.setTimeout(300_000);
  let ctx: Awaited<ReturnType<typeof bootApp>>;
  const http = () => ctx.http();

  beforeAll(async () => {
    ctx = await bootApp();
  });
  afterAll(async () => {
    await ctx?.app.close();
  });

  // A fixed, finished window so "today" never moves the answer.
  const DAYS = [
    '2026-08-30',
    '2026-08-31',
    '2026-09-01',
    '2026-09-15',
    '2026-09-28',
    '2026-09-30',
    '2026-10-01',
    '2026-10-05',
    '2026-10-31',
  ];
  const ANCHORS = [
    '2026-08-31',
    '2026-09-01',
    '2026-09-30',
    '2026-10-01',
    '2026-10-31',
  ];

  const entry: fc.Arbitrary<Entry> = fc
    .record({
      type: fc.constantFrom<Type>(
        'EXPENSE',
        'INCOME',
        'INVESTING',
        'TRANSFER',
        'NONE',
      ),
      flip: fc.boolean(),
      amountMinor: fc.oneof(
        fc.integer({ min: 1, max: 99 }),
        fc.integer({ min: 100, max: 10_000_000 }),
      ),
      date: fc.constantFrom(...DAYS),
      deleted: fc.integer({ min: 0, max: 4 }).map((n) => n === 0),
    })
    .map(({ type, flip, amountMinor, date, deleted }) => {
      const direction: Direction =
        type === 'EXPENSE'
          ? 'EXPENSE'
          : type === 'INCOME'
            ? 'INCOME'
            : flip
              ? 'INCOME'
              : 'EXPENSE';
      return { type, direction, amountMinor, date, deleted };
    });

  const flowOf = (e: Entry) =>
    e.type === 'INVESTING'
      ? 'investing'
      : e.type === 'TRANSFER'
        ? 'transfer'
        : e.direction === 'EXPENSE'
          ? 'spending'
          : 'income';

  async function categoryIds(u: TestUser) {
    const items = (
      await http().get('/api/v1/categories').set(u.auth).expect(200)
    ).body.items as { id: string; type: Type }[];
    const first = (t: Type) => items.find((c) => c.type === t)!.id;
    return {
      EXPENSE: first('EXPENSE'),
      INCOME: first('INCOME'),
      INVESTING: first('INVESTING'),
      TRANSFER: first('TRANSFER'),
      NONE: undefined,
    } as Record<Type, string | undefined>;
  }

  async function list(u: TestUser, query: string) {
    return (
      await http()
        .get(`/api/v1/transactions?pageSize=100&${query}`)
        .set(u.auth)
        .expect(200)
    ).body as {
      items: { amountMinor: number }[];
      total: number;
      sum: { incomeMinor: number; expenseMinor: number };
    };
  }
  const added = (rows: { amountMinor: number }[]) =>
    rows.reduce((n, r) => n + r.amountMinor, 0);

  it('keeps every Home figure equal to its list and to an independent sum', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(entry, { minLength: 1, maxLength: 25 }),
        fc.constantFrom('week', 'month', 'year'),
        fc.constantFrom(...ANCHORS),
        async (entries, period, anchor) => {
          const u = await ctx.newUser();
          const cats = await categoryIds(u);
          for (const e of entries) {
            const res = await http()
              .post('/api/v1/transactions')
              .set(u.auth)
              .send({
                amountMinor: e.amountMinor,
                direction: e.direction,
                categoryId: cats[e.type],
                date: e.date,
                clientRequestId: randomUUID(),
              })
              .expect(201);
            if (e.deleted) {
              await http()
                .delete(`/api/v1/transactions/${res.body.id}`)
                .set(u.auth)
                .expect((r) => expect([200, 204]).toContain(r.status));
            }
          }

          const d = (
            await http()
              .get(`/api/v1/dashboard?period=${period}&anchor=${anchor}`)
              .set(u.auth)
              .expect(200)
          ).body;
          const { from, to } = d.range;
          const live = entries.filter(
            (e) => !e.deleted && e.date >= from && e.date <= to,
          );
          const expected = (flow: string) =>
            added(live.filter((e) => flowOf(e) === flow));

          // Home against an independent sum of what was entered.
          expect(d.totals.expenseMinor).toBe(expected('spending'));
          expect(d.totals.incomeMinor).toBe(expected('income'));

          // Home against the list each figure links to.
          const range = `from=${from}&to=${to}`;
          const out = await list(u, `kind=spending&${range}`);
          const into = await list(u, `kind=income&${range}`);
          expect(added(out.items)).toBe(d.totals.expenseMinor);
          expect(out.sum.expenseMinor).toBe(d.totals.expenseMinor);
          expect(added(into.items)).toBe(d.totals.incomeMinor);
          expect(into.sum.incomeMinor).toBe(d.totals.incomeMinor);

          // Every live entry is in exactly one kind.
          const inv = await list(u, `kind=investing&${range}`);
          const mov = await list(u, `kind=transfer&${range}`);
          const everything = await list(u, range);
          expect(out.total + into.total + inv.total + mov.total).toBe(
            everything.total,
          );
          expect(everything.total).toBe(live.length);
          expect(
            added(out.items) +
              added(into.items) +
              added(inv.items) +
              added(mov.items),
          ).toBe(added(everything.items));

          // The breakdown adds up to its total, and shares to exactly 100.
          for (const side of ['expense', 'income'] as const) {
            const rows = d.breakdown[side] as {
              amountMinor: number;
              sharePercent: number;
            }[];
            const total =
              side === 'expense' ? d.totals.expenseMinor : d.totals.incomeMinor;
            expect(added(rows)).toBe(total);
            const shares = rows.reduce((n, r) => n + r.sharePercent, 0);
            expect(shares).toBe(total > 0 ? 100 : 0);
          }
        },
      ),
      { numRuns: 8 },
    );
  });
});
