/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument */
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { addDays, todayInIST } from '../src/common/calendar';
import { useTestDatabase } from './support/test-db';

const enabled = useTestDatabase();
const describeDb = enabled ? describe : describe.skip;

const PASSWORD = 'Password1!x';

interface Entry {
  categoryId: string | null;
  name: string;
  colour: string | null;
  amountMinor: number;
  count: number;
  sharePercent: number;
}
interface Dash {
  period: string;
  range: {
    from: string;
    to: string;
    days: number;
    isCurrent: boolean;
    inProgress: boolean;
    elapsedDays: number;
    prevAnchor: string | null;
    nextAnchor: string | null;
  };
  earliestDate: string | null;
  totals: {
    incomeMinor: number;
    expenseMinor: number;
    surplusMinor: number;
    count: number;
  };
  breakdown: { expense: Entry[]; income: Entry[] };
}
interface Category {
  id: string;
  name: string;
  type: 'EXPENSE' | 'INCOME';
}

describeDb('Dashboard (e2e, real test database)', () => {
  jest.setTimeout(60_000);
  let app: INestApplication<App>;
  let prisma: any;

  const http = () => request(app.getHttpServer());

  async function newUser() {
    const email = `dash-e2e-${randomUUID()}@finpilot.test`;
    await http()
      .post('/api/v1/auth/register')
      .send({ email, password: PASSWORD })
      .expect(201);
    const res = await http()
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD })
      .expect(201);
    const { accessToken } = res.body as { accessToken: string };
    const user = await prisma.user.findUnique({ where: { email } });
    const auth = { Authorization: `Bearer ${accessToken}` };
    const cats = (await http().get('/api/v1/categories').set(auth).expect(200))
      .body as { items: Category[] };
    const cat = (name: string, type: 'EXPENSE' | 'INCOME' = 'EXPENSE') =>
      cats.items.find((c) => c.name === name && c.type === type)!;
    return { userId: user.id as string, auth, cat };
  }

  type Auth = Record<string, string>;
  const add = (
    userId: string,
    amountMinor: number,
    date: string,
    opts: { categoryId?: string | null; direction?: string } = {},
  ) =>
    prisma.transaction.create({
      data: {
        userId,
        direction: opts.direction ?? 'EXPENSE',
        amountMinor: BigInt(amountMinor),
        txnDate: new Date(`${date}T00:00:00.000Z`),
        categoryId: opts.categoryId ?? null,
      },
    });

  const dash = async (auth: Auth, query: string) =>
    (await http().get(`/api/v1/dashboard?${query}`).set(auth).expect(200))
      .body as Dash;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app?.close();
  });

  describe('period ranges (Story 6.1)', () => {
    it('returns the correct range for each lens', async () => {
      const { auth } = await newUser();
      expect(await dash(auth, 'period=week&anchor=2026-12-09')).toMatchObject({
        range: { from: '2026-12-07', to: '2026-12-13', days: 7 },
      });
      expect(await dash(auth, 'period=month&anchor=2026-02-10')).toMatchObject({
        range: { from: '2026-02-01', to: '2026-02-28', days: 28 },
      });
      expect(await dash(auth, 'period=month&anchor=2024-02-10')).toMatchObject({
        range: { to: '2024-02-29', days: 29 },
      });
      expect(await dash(auth, 'period=year&anchor=2025-07-01')).toMatchObject({
        range: { from: '2025-01-01', to: '2025-12-31', days: 365 },
      });
    });

    it('uses the same boundaries as the transaction filters', async () => {
      const { auth, userId } = await newUser();
      // One entry on each edge of the week of 7-13 Dec, one just outside each.
      for (const d of [
        '2026-12-06',
        '2026-12-07',
        '2026-12-13',
        '2026-12-14',
      ]) {
        await add(userId, 100, d);
      }
      const d = await dash(auth, 'period=week&anchor=2026-12-10');
      const list = (
        await http()
          .get(`/api/v1/transactions?from=${d.range.from}&to=${d.range.to}`)
          .set(auth)
          .expect(200)
      ).body as { total: number; sum: { expenseMinor: number } };
      expect(d.totals.count).toBe(2);
      expect(list.total).toBe(d.totals.count);
      expect(list.sum.expenseMinor).toBe(d.totals.expenseMinor);
    });

    it('labels the current period as in progress with elapsed days', async () => {
      const { auth, userId } = await newUser();
      await add(userId, 100, todayInIST());
      const d = await dash(auth, 'period=month');
      expect(d.range.isCurrent).toBe(true);
      expect(d.range.inProgress).toBe(true);
      expect(d.range.elapsedDays).toBe(Number(todayInIST().slice(8, 10)));
      expect(d.range.nextAnchor).toBeNull();
    });

    it('does not label a finished period as in progress', async () => {
      const { auth, userId } = await newUser();
      await add(userId, 100, '2025-03-10');
      const d = await dash(auth, 'period=month&anchor=2025-03-10');
      expect(d.range.inProgress).toBe(false);
      expect(d.range.elapsedDays).toBe(31);
      expect(d.range.nextAnchor).toBe('2025-04-01');
    });

    it('treats a future anchor as the current period', async () => {
      const { auth } = await newUser();
      const d = await dash(auth, 'period=month&anchor=2999-01-01');
      expect(d.range.isCurrent).toBe(true);
    });

    it('navigates at month and year edges and stops at the earliest data', async () => {
      const { auth, userId } = await newUser();
      await add(userId, 100, '2025-12-20');

      const dec = await dash(auth, 'period=month&anchor=2025-12-20');
      expect(dec.earliestDate).toBe('2025-12-20');
      // Data starts inside December, so there is nothing earlier to visit.
      expect(dec.range.prevAnchor).toBeNull();
      expect(dec.range.nextAnchor).toBe('2026-01-01');

      const jan = await dash(auth, 'period=month&anchor=2026-01-01');
      expect(jan.range.prevAnchor).toBe('2025-12-31');

      const y = await dash(auth, 'period=year&anchor=2026-03-01');
      expect(y.range.prevAnchor).toBe('2025-12-31');
      expect(
        (await dash(auth, 'period=year&anchor=2025-03-01')).range.prevAnchor,
      ).toBeNull();
    });

    it('gives a user with one day of data a sound view in every lens', async () => {
      const { auth, userId } = await newUser();
      const today = todayInIST();
      await add(userId, 12345, today);
      for (const period of ['week', 'month', 'year']) {
        const d = await dash(auth, `period=${period}`);
        expect(d.totals).toMatchObject({ expenseMinor: 12345, count: 1 });
        expect(d.range.prevAnchor).toBeNull();
      }
    });

    it('rejects a bad period or anchor', async () => {
      const { auth } = await newUser();
      await http().get('/api/v1/dashboard').set(auth).expect(400);
      await http().get('/api/v1/dashboard?period=decade').set(auth).expect(400);
      await http()
        .get('/api/v1/dashboard?period=week&anchor=2026-02-30')
        .set(auth)
        .expect(400);
      await http().get('/api/v1/dashboard?period=week').expect(401);
    });
  });

  describe('in, out and surplus (Story 6.2)', () => {
    it('matches an independently computed sum exactly', async () => {
      const { auth, userId, cat } = await newUser();
      const g = cat('Groceries').id;
      let expected = 0;
      for (let i = 0; i < 40; i++) {
        const amount = 1 + ((i * 7919) % 100003);
        expected += amount;
        await add(userId, amount, '2026-10-15', { categoryId: g });
      }
      await add(userId, 5_000_000, '2026-10-01', {
        direction: 'INCOME',
        categoryId: cat('Salary', 'INCOME').id,
      });
      const d = await dash(auth, 'period=month&anchor=2026-10-20');
      expect(d.totals.expenseMinor).toBe(expected);
      expect(d.totals.incomeMinor).toBe(5_000_000);
      expect(d.totals.surplusMinor).toBe(5_000_000 - expected);
    });

    it('includes uncategorised entries in the totals', async () => {
      const { auth, userId, cat } = await newUser();
      await add(userId, 1000, '2026-10-05', { categoryId: cat('Travel').id });
      await add(userId, 250, '2026-10-06');
      const d = await dash(auth, 'period=month&anchor=2026-10-05');
      expect(d.totals.expenseMinor).toBe(1250);
    });

    it('reports a negative surplus as a plain signed number', async () => {
      const { auth, userId } = await newUser();
      await add(userId, 1000, '2026-10-05', { direction: 'INCOME' });
      await add(userId, 4000, '2026-10-06');
      const d = await dash(auth, 'period=month&anchor=2026-10-05');
      expect(d.totals.surplusMinor).toBe(-3000);
    });

    it('shows zero income, not missing data, for an expense-only period', async () => {
      const { auth, userId } = await newUser();
      await add(userId, 500, '2026-10-05');
      const d = await dash(auth, 'period=month&anchor=2026-10-05');
      expect(d.totals.incomeMinor).toBe(0);
      expect(d.breakdown.income).toEqual([]);
    });

    it('handles income with no expenses', async () => {
      const { auth, userId } = await newUser();
      await add(userId, 900, '2026-10-05', { direction: 'INCOME' });
      const d = await dash(auth, 'period=month&anchor=2026-10-05');
      expect(d.totals).toMatchObject({
        incomeMinor: 900,
        expenseMinor: 0,
        surplusMinor: 900,
      });
    });

    it('tells an empty period apart from having no data at all', async () => {
      const { auth, userId } = await newUser();
      const none = await dash(auth, 'period=month&anchor=2026-10-05');
      expect(none.earliestDate).toBeNull();
      expect(none.totals.count).toBe(0);

      await add(userId, 100, '2026-01-05');
      const empty = await dash(auth, 'period=month&anchor=2026-10-05');
      expect(empty.earliestDate).toBe('2026-01-05');
      expect(empty.totals.count).toBe(0);
    });

    it('never counts deleted entries or another user’s entries', async () => {
      const a = await newUser();
      const b = await newUser();
      await add(a.userId, 700, '2026-10-05');
      const gone = await add(a.userId, 300, '2026-10-05');
      await add(b.userId, 99999, '2026-10-05');
      await prisma.transaction.update({
        where: { id: gone.id },
        data: { deletedAt: new Date() },
      });
      const d = await dash(a.auth, 'period=month&anchor=2026-10-05');
      expect(d.totals).toMatchObject({ expenseMinor: 700, count: 1 });
      expect(d.earliestDate).toBe('2026-10-05');
    });

    it('updates after an edit and after a delete', async () => {
      const { auth } = await newUser();
      const today = todayInIST();
      const tx = (
        await http()
          .post('/api/v1/transactions')
          .set(auth)
          .send({ amountMinor: 1000, direction: 'EXPENSE', date: today })
          .expect(201)
      ).body as { id: string };
      expect((await dash(auth, 'period=month')).totals.expenseMinor).toBe(1000);
      await http()
        .patch(`/api/v1/transactions/${tx.id}`)
        .set(auth)
        .send({ amountMinor: 2500 })
        .expect(200);
      expect((await dash(auth, 'period=month')).totals.expenseMinor).toBe(2500);
      await http()
        .delete(`/api/v1/transactions/${tx.id}`)
        .set(auth)
        .expect(200);
      expect((await dash(auth, 'period=month')).totals.count).toBe(0);
    });

    it('moves an entry between periods when its date changes', async () => {
      const { auth } = await newUser();
      const today = todayInIST();
      const tx = (
        await http()
          .post('/api/v1/transactions')
          .set(auth)
          .send({ amountMinor: 800, direction: 'EXPENSE', date: today })
          .expect(201)
      ).body as { id: string };
      const old = addDays(today.slice(0, 7) + '-01', -1);
      await http()
        .patch(`/api/v1/transactions/${tx.id}`)
        .set(auth)
        .send({ date: old })
        .expect(200);
      expect((await dash(auth, 'period=month')).totals.count).toBe(0);
      expect(
        (await dash(auth, `period=month&anchor=${old}`)).totals.expenseMinor,
      ).toBe(800);
    });
  });

  describe('category breakdown (Story 6.3)', () => {
    it('sums exactly to the period total and is ordered by amount', async () => {
      const { auth, userId, cat } = await newUser();
      await add(userId, 3000, '2026-10-05', { categoryId: cat('Rent').id });
      await add(userId, 1000, '2026-10-06', { categoryId: cat('Travel').id });
      await add(userId, 2000, '2026-10-07', {
        categoryId: cat('Groceries').id,
      });
      await add(userId, 500, '2026-10-08');
      const d = await dash(auth, 'period=month&anchor=2026-10-05');
      const e = d.breakdown.expense;
      expect(e.map((x) => x.name)).toEqual([
        'Rent',
        'Groceries',
        'Travel',
        'Uncategorised',
      ]);
      expect(e.reduce((a, x) => a + x.amountMinor, 0)).toBe(
        d.totals.expenseMinor,
      );
      expect(e.reduce((a, x) => a + x.count, 0)).toBe(4);
    });

    it('lists uncategorised as its own entry, also when it is the only spending', async () => {
      const { auth, userId } = await newUser();
      await add(userId, 400, '2026-10-05');
      const d = await dash(auth, 'period=month&anchor=2026-10-05');
      expect(d.breakdown.expense).toEqual([
        expect.objectContaining({
          categoryId: null,
          name: 'Uncategorised',
          amountMinor: 400,
          sharePercent: 100,
        }),
      ]);
    });

    it('computes shares that always total exactly 100', async () => {
      const { auth, userId, cat } = await newUser();
      for (const n of ['Rent', 'Travel', 'Groceries']) {
        await add(userId, 1000, '2026-10-05', { categoryId: cat(n).id });
      }
      const d = await dash(auth, 'period=month&anchor=2026-10-05');
      const shares = d.breakdown.expense.map((x) => x.sharePercent);
      expect(shares.reduce((a, b) => a + b, 0)).toBe(100);
      expect([...shares].sort()).toEqual([33, 33, 34]);
    });

    it('breaks income down separately, as a secondary list', async () => {
      const { auth, userId, cat } = await newUser();
      await add(userId, 8000, '2026-10-05', {
        direction: 'INCOME',
        categoryId: cat('Salary', 'INCOME').id,
      });
      await add(userId, 2000, '2026-10-06', { direction: 'INCOME' });
      const d = await dash(auth, 'period=month&anchor=2026-10-05');
      expect(d.breakdown.income.map((x) => [x.name, x.sharePercent])).toEqual([
        ['Salary', 80],
        ['Uncategorised', 20],
      ]);
      expect(d.breakdown.expense).toEqual([]);
    });

    it('shows the new name after a rename', async () => {
      const { auth, userId, cat } = await newUser();
      const g = cat('Groceries');
      await add(userId, 100, '2026-10-05', { categoryId: g.id });
      await http()
        .patch(`/api/v1/categories/${g.id}`)
        .set(auth)
        .send({ name: 'Food shopping' })
        .expect(200);
      const d = await dash(auth, 'period=month&anchor=2026-10-05');
      expect(d.breakdown.expense[0].name).toBe('Food shopping');
    });

    it('moves a deleted category’s entries to uncategorised or the chosen category', async () => {
      const { auth, userId, cat } = await newUser();
      const g = cat('Groceries');
      await add(userId, 700, '2026-10-05', { categoryId: g.id });
      await http()
        .delete(`/api/v1/categories/${g.id}?uncategorise=true`)
        .set(auth)
        .expect(200);
      const d = await dash(auth, 'period=month&anchor=2026-10-05');
      expect(d.breakdown.expense).toEqual([
        expect.objectContaining({ name: 'Uncategorised', amountMinor: 700 }),
      ]);
      expect(d.totals.expenseMinor).toBe(700);
    });

    it('keeps every category in the response so a long tail can be expanded', async () => {
      const { auth, userId } = await newUser();
      const cats = (await http().get('/api/v1/categories').set(auth)).body as {
        items: Category[];
      };
      const spending = cats.items.filter((c) => c.type === 'EXPENSE');
      for (const [i, c] of spending.entries()) {
        await add(userId, 100 + i, '2026-10-05', { categoryId: c.id });
      }
      const d = await dash(auth, 'period=month&anchor=2026-10-05');
      expect(d.breakdown.expense).toHaveLength(16);
      expect(d.breakdown.expense.reduce((a, x) => a + x.sharePercent, 0)).toBe(
        100,
      );
    });
  });
});
