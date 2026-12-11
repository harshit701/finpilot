/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { useTestDatabase } from './support/test-db';
import { addDays, todayInIST } from '../src/common/calendar';
import { lintTone } from '../src/understanding/content/tone-lint';
import {
  addTxn,
  createApp,
  newUser,
  type Auth,
} from './support/understanding-helpers';

const enabled = useTestDatabase();
const describeDb = enabled ? describe : describe.skip;

interface Row {
  categoryId: string | null;
  name: string;
  currentMinor: number;
  previousMinor: number;
  changeMinor: number;
  changePercent: number | null;
  categoryState: 'changed' | 'unchanged' | 'new' | 'none_now';
  note: string | null;
}
interface Change {
  currentMinor: number;
  previousMinor: number;
  changeMinor: number;
  changePercent: number | null;
  state: string;
  note: string | null;
}
interface Comparison {
  status: 'available' | 'unavailable';
  reason: string | null;
  message: string | null;
  current: { from: string; to: string; days: number };
  previous: {
    from: string;
    to: string;
    days: number;
    periodFrom: string;
    periodTo: string;
  };
  likeForLike: boolean;
  lengthDiffers: boolean;
  notes: string[];
  totals?: { income: Change; expense: Change; surplus: Change };
  categories?: { expense: Row[]; income: Row[] };
}

describeDb('Period comparison (e2e, real test database)', () => {
  jest.setTimeout(90_000);
  let app: INestApplication<App>;
  let prisma: any;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
  });
  afterAll(async () => {
    await app?.close();
  });

  const user = () => newUser(app, prisma);
  const compare = async (auth: Auth, query: string) =>
    (
      (await http().get(`/api/v1/dashboard?${query}`).set(auth).expect(200))
        .body as {
        comparison: Comparison;
      }
    ).comparison;

  /** Entries in February 2026 (28 days) and March 2026 (31 days). */
  async function seedFebMar(u: Awaited<ReturnType<typeof user>>) {
    const salary = u.cat('Salary', 'INCOME').id;
    const food = u.cat('Food & dining').id;
    const groceries = u.cat('Groceries').id;
    const travel = u.cat('Travel').id;
    await addTxn(prisma, u.userId, 10_000_000, '2026-02-01', {
      direction: 'INCOME',
      categoryId: salary,
    });
    await addTxn(prisma, u.userId, 400_000, '2026-02-05', { categoryId: food });
    await addTxn(prisma, u.userId, 300_000, '2026-02-12', { categoryId: food });
    await addTxn(prisma, u.userId, 500_000, '2026-02-20', {
      categoryId: groceries,
    });
    await addTxn(prisma, u.userId, 12_000_000, '2026-03-01', {
      direction: 'INCOME',
      categoryId: salary,
    });
    await addTxn(prisma, u.userId, 900_000, '2026-03-05', { categoryId: food });
    await addTxn(prisma, u.userId, 100_000, '2026-03-12', { categoryId: food });
    await addTxn(prisma, u.userId, 500_000, '2026-03-20', {
      categoryId: groceries,
    });
    await addTxn(prisma, u.userId, 5_000_000, '2026-03-25', {
      categoryId: travel,
    });
    return { food, groceries, travel };
  }

  it('is arithmetically correct in absolute and proportional terms, in total and per category', async () => {
    const u = await user();
    const { food, groceries, travel } = await seedFebMar(u);
    const c = await compare(u.auth, 'period=month&anchor=2026-03-10');
    expect(c.status).toBe('available');
    expect(c.previous).toMatchObject({
      from: '2026-02-01',
      to: '2026-02-28',
      days: 28,
    });
    expect(c.totals!.income).toMatchObject({
      currentMinor: 12_000_000,
      previousMinor: 10_000_000,
      changeMinor: 2_000_000,
      changePercent: 20,
    });
    // Out: March 900k+100k+500k+5,000k = 6,500k; February 400k+300k+500k = 1,200k.
    expect(c.totals!.expense).toMatchObject({
      currentMinor: 6_500_000,
      previousMinor: 1_200_000,
      changeMinor: 5_300_000,
      changePercent: 442,
    });
    // Money left over: 12,000k - 6,500k = 5,500k against 10,000k - 1,200k = 8,800k.
    expect(c.totals!.surplus).toMatchObject({
      currentMinor: 5_500_000,
      previousMinor: 8_800_000,
      changeMinor: -3_300_000,
      changePercent: -38,
    });
    const rows = Object.fromEntries(
      c.categories!.expense.map((r) => [r.name, r]),
    );
    expect(rows['Food & dining']).toMatchObject({
      categoryId: food,
      currentMinor: 1_000_000,
      previousMinor: 700_000,
      changeMinor: 300_000,
      changePercent: 43,
      categoryState: 'changed',
    });
    expect(rows['Groceries']).toMatchObject({
      categoryId: groceries,
      changeMinor: 0,
      categoryState: 'unchanged',
    });
    // A category present now but not before is described, not shown as unbounded growth.
    expect(rows['Travel']).toMatchObject({
      categoryId: travel,
      previousMinor: 0,
      changePercent: null,
      categoryState: 'new',
    });
    expect(rows['Travel'].note).toMatch(
      /Nothing was recorded in this category in the previous month/,
    );
    // Largest movement first.
    expect(c.categories!.expense[0].name).toBe('Travel');
  });

  it('discloses periods of different length', async () => {
    const u = await user();
    await seedFebMar(u);
    const c = await compare(u.auth, 'period=month&anchor=2026-03-10');
    expect(c.lengthDiffers).toBe(true);
    expect(c.current.days).toBe(31);
    expect(c.previous.days).toBe(28);
    expect(c.notes.join(' ')).toContain('different number of days (31 and 28)');
    // Equal-length periods (December and January, 31 days each) carry no such note.
    const u2 = await user();
    await addTxn(prisma, u2.userId, 100, '2025-11-20');
    for (const d of [
      '2025-12-03',
      '2025-12-04',
      '2025-12-05',
      '2026-01-03',
      '2026-01-04',
      '2026-01-05',
    ]) {
      await addTxn(prisma, u2.userId, 100, d);
    }
    const same = await compare(u2.auth, 'period=month&anchor=2026-01-10');
    expect(same.status).toBe('available');
    expect(same.lengthDiffers).toBe(false);
    expect(same.notes).toEqual([]);
  });

  it('gives no proportion against a zero previous figure, and says so', async () => {
    const u = await user();
    await addTxn(prisma, u.userId, 100_000, '2026-01-10');
    for (const d of ['2026-02-03', '2026-02-04', '2026-02-05']) {
      await addTxn(prisma, u.userId, 100_000, d);
    }
    for (const d of ['2026-03-03', '2026-03-04', '2026-03-05']) {
      await addTxn(prisma, u.userId, 100_000, d, { direction: 'INCOME' });
    }
    const c = await compare(u.auth, 'period=month&anchor=2026-03-10');
    expect(c.totals!.income).toMatchObject({
      previousMinor: 0,
      currentMinor: 300_000,
      changePercent: null,
      state: 'previous_zero',
    });
    expect(c.totals!.income.note).toBe(
      'Nothing was recorded for money in in the previous month, so there is no earlier figure to set it against.',
    );
    expect(c.totals!.expense).toMatchObject({
      currentMinor: 0,
      previousMinor: 300_000,
      changePercent: -100,
    });
    expect(JSON.stringify(c)).not.toMatch(/Infinity|NaN|null%|undefined/);
  });

  it('compares an in-progress period like for like, and discloses it', async () => {
    const u = await user();
    const today = todayInIST();
    const monthFirst = `${today.slice(0, 7)}-01`;
    const prevLast = addDays(monthFirst, -1);
    const prevFirst = `${prevLast.slice(0, 7)}-01`;
    const elapsed = Number(today.slice(8, 10));
    await addTxn(prisma, u.userId, 100_000, addDays(prevFirst, -40));
    // Previous month: three entries inside the matching stretch, one beyond it.
    for (let i = 0; i < 3; i++)
      await addTxn(prisma, u.userId, 200_000, prevFirst);
    if (elapsed < Number(prevLast.slice(8, 10))) {
      await addTxn(prisma, u.userId, 9_000_000, prevLast);
    }
    for (let i = 0; i < 3; i++) await addTxn(prisma, u.userId, 300_000, today);

    const c = await compare(u.auth, 'period=month');
    expect(c.status).toBe('available');
    expect(c.likeForLike).toBe(true);
    expect(c.current).toMatchObject({
      from: monthFirst,
      to: today,
      days: elapsed,
    });
    const prevDays = Number(prevLast.slice(8, 10));
    expect(c.previous.from).toBe(prevFirst);
    expect(c.previous.to).toBe(
      elapsed < prevDays ? addDays(prevFirst, elapsed - 1) : prevLast,
    );
    expect(c.previous.periodTo).toBe(prevLast);
    // The late entry beyond the matching stretch is not counted.
    expect(c.totals!.expense.previousMinor).toBe(600_000);
    expect(c.totals!.expense.currentMinor).toBe(900_000);
    expect(c.notes[0]).toMatch(
      /^This month is not over yet, so .* is set beside .*, the same stretch of the previous month\.$/,
    );
    expect(c.lengthDiffers).toBe(c.previous.days !== elapsed);
  });

  describe('when there is not enough to compare, it says so plainly', () => {
    it('no earlier data', async () => {
      const u = await user();
      for (const d of ['2026-03-03', '2026-03-04', '2026-03-05'])
        await addTxn(prisma, u.userId, 100, d);
      const c = await compare(u.auth, 'period=month&anchor=2026-03-10');
      expect(c).toMatchObject({
        status: 'unavailable',
        reason: 'no_earlier_data',
      });
      expect(c.message).toBe(
        'There is nothing recorded before this month yet, so there is nothing to compare with.',
      );
      expect(c.totals).toBeUndefined();
    });

    it('history that begins part-way through the previous period', async () => {
      const u = await user();
      await addTxn(prisma, u.userId, 100, '2026-02-20');
      for (const d of [
        '2026-02-21',
        '2026-02-22',
        '2026-03-03',
        '2026-03-04',
        '2026-03-05',
      ]) {
        await addTxn(prisma, u.userId, 100, d);
      }
      const c = await compare(u.auth, 'period=month&anchor=2026-03-10');
      expect(c).toMatchObject({
        status: 'unavailable',
        reason: 'history_starts_mid_period',
      });
      expect(c.message).toContain('Entries begin on 20 Feb');
    });

    it('an empty or very thin previous period', async () => {
      const u = await user();
      await addTxn(prisma, u.userId, 100, '2026-01-05');
      for (const d of ['2026-03-03', '2026-03-04', '2026-03-05'])
        await addTxn(prisma, u.userId, 100, d);
      const empty = await compare(u.auth, 'period=month&anchor=2026-03-10');
      expect(empty).toMatchObject({
        status: 'unavailable',
        reason: 'previous_period_empty',
      });
      expect(empty.message).toContain(
        'Nothing was recorded in the previous month',
      );

      await addTxn(prisma, u.userId, 100, '2026-02-05');
      await addTxn(prisma, u.userId, 100, '2026-02-06');
      const thin = await compare(u.auth, 'period=month&anchor=2026-03-10');
      expect(thin).toMatchObject({
        status: 'unavailable',
        reason: 'too_little_data',
      });
      expect(thin.message).toBe(
        'Only 2 entries were recorded in the previous month, which is not enough for a useful comparison.',
      );
    });

    it('a sparse current period: one or two entries suppress the comparison', async () => {
      const u = await user();
      for (const d of [
        '2026-01-10',
        '2026-02-03',
        '2026-02-04',
        '2026-02-05',
        '2026-02-06',
      ])
        await addTxn(prisma, u.userId, 100, d);
      await addTxn(prisma, u.userId, 100, '2026-03-03');
      await addTxn(prisma, u.userId, 100, '2026-03-04');
      const c = await compare(u.auth, 'period=month&anchor=2026-03-10');
      expect(c).toMatchObject({
        status: 'unavailable',
        reason: 'too_few_entries',
      });
      // The dashboard itself is still correct for the same period.
      const d = (
        await http()
          .get('/api/v1/dashboard?period=month&anchor=2026-03-10')
          .set(u.auth)
          .expect(200)
      ).body;
      expect(d.totals).toMatchObject({ expenseMinor: 200, count: 2 });
    });

    it('a person with no entries at all', async () => {
      const u = await user();
      const c = await compare(u.auth, 'period=month');
      expect(c).toMatchObject({
        status: 'unavailable',
        reason: 'no_earlier_data',
      });
    });
  });

  it('uses neutral wording only: every sentence passes the tone lint', async () => {
    const u = await user();
    await seedFebMar(u);
    const sentences: string[] = [];
    const collect = (c: Comparison) => {
      sentences.push(...c.notes, ...(c.message ? [c.message] : []));
      for (const t of Object.values(c.totals ?? {}))
        if (t.note) sentences.push(t.note);
      for (const r of [
        ...(c.categories?.expense ?? []),
        ...(c.categories?.income ?? []),
      ]) {
        if (r.note) sentences.push(r.note);
      }
    };
    collect(await compare(u.auth, 'period=month&anchor=2026-03-10'));
    collect(await compare(u.auth, 'period=month&anchor=2026-02-10'));
    collect(await compare(u.auth, 'period=week&anchor=2026-03-10'));
    expect(sentences.length).toBeGreaterThan(2);
    for (const s of sentences)
      expect({ s, v: lintTone(s) }).toEqual({ s, v: [] });
  });

  it('counts only this person’s live entries (isolation, soft delete)', async () => {
    const a = await user();
    const b = await user();
    await seedFebMar(b);
    await seedFebMar(a);
    const gone = await addTxn(prisma, a.userId, 99_000_000, '2026-02-15');
    await prisma.transaction.update({
      where: { id: gone.id },
      data: { deletedAt: new Date() },
    });
    const c = await compare(a.auth, 'period=month&anchor=2026-03-10');
    expect(c.totals!.expense.previousMinor).toBe(1_200_000);
    expect(c.totals!.income.previousMinor).toBe(10_000_000);
    // Another person with nothing recorded gets no comparison from someone else's data.
    const empty = await user();
    expect(
      (await compare(empty.auth, 'period=month&anchor=2026-03-10')).status,
    ).toBe('unavailable');
  });
});
