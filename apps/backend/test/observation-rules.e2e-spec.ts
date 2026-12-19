/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { useTestDatabase } from './support/test-db';
import {
  addDays,
  endOfMonth,
  todayInIST,
  toDateOnly,
} from '../src/common/calendar';
import { lintTone } from '../src/understanding/content/tone-lint';
import {
  addTxn,
  createApp,
  day,
  monthStart,
  newUser,
  type Auth,
} from './support/understanding-helpers';

const enabled = useTestDatabase();
const describeDb = enabled ? describe : describe.skip;

interface Obs {
  key: string;
  rule: string;
  text: string;
  basedOn: string;
  evidence: {
    from: string;
    to: string;
    direction?: string;
    categoryId?: string;
  };
  explain: { contentKey: string; prominence: string } | null;
}

describeDb('Situational observation rules (e2e, real test database)', () => {
  jest.setTimeout(120_000);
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
  type U = Awaited<ReturnType<typeof user>>;

  /** Observations for the completed month before this one. */
  const lastMonth = async (auth: Auth) =>
    (
      (
        await http()
          .get(
            `/api/v1/observations?period=month&anchor=${day(monthStart(1), 10)}`,
          )
          .set(auth)
          .expect(200)
      ).body as { items: Obs[] }
    ).items;
  const rule = (items: Obs[], name: string) =>
    items.find((o) => o.rule === name);

  async function setProfile(u: U, data: Record<string, unknown>) {
    await prisma.user.update({ where: { id: u.userId }, data });
  }

  describe('recorded spending far below stated income', () => {
    async function seed(u: U) {
      const m = monthStart(1);
      await addTxn(prisma, u.userId, 10_000, day(monthStart(3), 5));
      for (const d of [3, 10, 17]) {
        await addTxn(prisma, u.userId, 50_000, day(m, d));
      }
    }

    it('describes the figures, never the person, and says what it is based on', async () => {
      const u = await user();
      await setProfile(u, { monthlyIncomeMinor: 6_000_000 });
      await seed(u);
      const o = rule(await lastMonth(u.auth), 'logged_low')!;
      expect(o).toBeDefined();
      expect(o.text).toContain(
        'is ₹1,500, while the monthly income on your profile is ₹60,000',
      );
      expect(o.text).toContain(
        'it can mean some entries have not been added yet',
      );
      expect(o.text).not.toContain('irregular');
      expect(lintTone(o.text)).toEqual([]);
      expect(o.basedOn).toMatch(/^Based on 3 entries in everything recorded/);
      expect(o.explain?.contentKey).toBe('concept.money_out');
    });

    it('phrases irregular income differently', async () => {
      const u = await user();
      await setProfile(u, {
        monthlyIncomeMinor: 6_000_000,
        incomeRegularity: 'IRREGULAR',
      });
      await seed(u);
      const o = rule(await lastMonth(u.auth), 'logged_low')!;
      expect(o.text).toContain(
        'Because your income is marked as irregular, a monthly figure is only a rough guide.',
      );
    });

    it('makes no judgement without a stated income', async () => {
      const u = await user();
      await seed(u);
      expect(rule(await lastMonth(u.auth), 'logged_low')).toBeUndefined();
    });

    it('is not raised for a brand-new account', async () => {
      const u = await user();
      await setProfile(u, { monthlyIncomeMinor: 6_000_000 });
      const today = todayInIST();
      for (const back of [1, 2, 3, 4, 5]) {
        await addTxn(prisma, u.userId, 10_000, addDays(today, -back));
      }
      const res = await http()
        .get('/api/v1/observations?period=month')
        .set(u.auth)
        .expect(200);
      expect(res.body.items).toEqual([]);
    });

    it('is not raised when spending is in proportion to income', async () => {
      const u = await user();
      await setProfile(u, { monthlyIncomeMinor: 6_000_000 });
      const m = monthStart(1);
      await addTxn(prisma, u.userId, 10_000, day(monthStart(3), 5));
      for (const d of [3, 10, 17, 20]) {
        await addTxn(prisma, u.userId, 2_000_000, day(m, d));
      }
      expect(rule(await lastMonth(u.auth), 'logged_low')).toBeUndefined();
    });
  });

  describe('one entry shaping a period', () => {
    async function seed(u: U, bigCategory: string) {
      const m = monthStart(1);
      const before = monthStart(2);
      for (const d of [1, 9, 16]) {
        await addTxn(prisma, u.userId, 50_000, day(before, d));
      }
      for (const d of [3, 9, 14, 21]) {
        await addTxn(prisma, u.userId, 50_000, day(m, d));
      }
      await prisma.transaction.create({
        data: {
          userId: u.userId,
          direction: 'EXPENSE',
          amountMinor: 5_500_000n,
          txnDate: toDateOnly(day(m, 12)),
          categoryId: u.cat(bigCategory).id,
          merchant: 'Laptop',
        },
      });
    }

    it('states the share and the picture without it, as arithmetic only', async () => {
      const u = await user();
      await seed(u, 'Shopping');
      const o = rule(await lastMonth(u.auth), 'one_off')!;
      expect(o).toBeDefined();
      expect(o.text).toMatch(
        /^One entry, Laptop on 12 \w+ \(₹55,000\), is 96% of everything that went out in /,
      );
      expect(o.text).toContain(
        'Without it, the total would be ₹2,000, against ₹1,500 in the previous month.',
      );
      expect(lintTone(o.text)).toEqual([]);
      expect(o.evidence).toMatchObject({ direction: 'expense' });
    });

    it('does not treat regular rent as a one-off', async () => {
      const u = await user();
      await seed(u, 'Rent');
      expect(rule(await lastMonth(u.auth), 'one_off')).toBeUndefined();
    });

    it('stays silent when the earlier period has too little to compare with', async () => {
      const u = await user();
      const m = monthStart(1);
      await addTxn(prisma, u.userId, 50_000, day(monthStart(2), 2));
      for (const d of [3, 9, 14, 21]) {
        await addTxn(prisma, u.userId, 50_000, day(m, d));
      }
      await addTxn(prisma, u.userId, 5_500_000, day(m, 12));
      expect(rule(await lastMonth(u.auth), 'one_off')).toBeUndefined();
    });
  });

  describe('money left over moving one way across several periods', () => {
    async function seed(u: U, expenses: number[]) {
      const salary = u.cat('Salary', 'INCOME').id;
      const shopping = u.cat('Shopping').id;
      for (const [i, expense] of expenses.entries()) {
        const m = monthStart(4 - i);
        await addTxn(prisma, u.userId, 10_000_000, day(m, 1), {
          direction: 'INCOME',
          categoryId: salary,
        });
        for (const d of [4, 9, 14, 19]) {
          await addTxn(prisma, u.userId, expense / 4, day(m, d), {
            categoryId: shopping,
          });
        }
      }
    }

    it('reports four steps in one direction, with the figures', async () => {
      const u = await user();
      await seed(u, [5_000_000, 6_000_000, 7_000_000, 8_000_000]);
      const o = rule(await lastMonth(u.auth), 'surplus_direction')!;
      expect(o).toBeDefined();
      expect(o.text).toBe(
        'The Difference, money in minus money spent, has been lower in each of the last four months: ₹50,000, ₹40,000, ₹30,000, ₹20,000.',
      );
      expect(o.explain?.contentKey).toBe('concept.surplus');
      expect(lintTone(o.text)).toEqual([]);
    });

    it('can describe a rise as plainly as a fall', async () => {
      const u = await user();
      await seed(u, [8_000_000, 7_000_000, 6_000_000, 5_000_000]);
      const o = rule(await lastMonth(u.auth), 'surplus_direction')!;
      expect(o.text).toContain(
        'has been higher in each of the last four months',
      );
    });

    it('does not call a single unusual month a trend', async () => {
      const u = await user();
      await seed(u, [5_000_000, 5_000_000, 5_000_000, 9_000_000]);
      expect(
        rule(await lastMonth(u.auth), 'surplus_direction'),
      ).toBeUndefined();
      const v = await user();
      await seed(v, [5_000_000, 6_000_000, 6_000_000, 8_000_000]);
      expect(
        rule(await lastMonth(v.auth), 'surplus_direction'),
      ).toBeUndefined();
    });
  });

  describe('spending that lands on particular days', () => {
    /** Dates in the twelve weeks ending the last day of last month, by weekday (Monday = 0). */
    function windowDates(weekdays: number[]) {
      const to = endOfMonth(monthStart(1));
      const from = addDays(to, -83);
      const out: string[] = [];
      for (let d = from; d <= to; d = addDays(d, 1)) {
        const idx = (toDateOnly(d).getUTCDay() + 6) % 7;
        if (weekdays.includes(idx)) out.push(d);
      }
      return { from, dates: out };
    }

    it('names the share and the days, and routes to the entries', async () => {
      const u = await user();
      const food = u.cat('Food & dining').id;
      const { from, dates } = windowDates([5, 6]);
      await addTxn(prisma, u.userId, 10_000, from, {
        categoryId: u.cat('Groceries').id,
      });
      for (const d of dates.slice(0, 14)) {
        await addTxn(prisma, u.userId, 50_000, d, { categoryId: food });
      }
      for (const d of windowDates([2]).dates.slice(0, 3)) {
        await addTxn(prisma, u.userId, 10_000, d, { categoryId: food });
      }
      const o = rule(await lastMonth(u.auth), 'weekday')!;
      expect(o).toBeDefined();
      expect(o.text).toBe(
        '96% of Food & dining spending over the last 12 weeks fell on Saturdays and Sundays.',
      );
      expect(o.evidence).toMatchObject({
        categoryId: food,
        direction: 'expense',
      });
      expect(lintTone(o.text)).toEqual([]);
    });

    it('stays silent on a handful of entries, or an even spread', async () => {
      const sparse = await user();
      const { from, dates } = windowDates([5, 6]);
      await addTxn(prisma, sparse.userId, 10_000, from);
      for (const d of dates.slice(0, 5)) {
        await addTxn(prisma, sparse.userId, 50_000, d, {
          categoryId: sparse.cat('Food & dining').id,
        });
      }
      expect(rule(await lastMonth(sparse.auth), 'weekday')).toBeUndefined();

      const even = await user();
      await addTxn(prisma, even.userId, 10_000, from);
      for (const d of windowDates([0, 1, 2, 3, 4, 5, 6]).dates.slice(0, 28)) {
        await addTxn(prisma, even.userId, 50_000, d, {
          categoryId: even.cat('Food & dining').id,
        });
      }
      expect(rule(await lastMonth(even.auth), 'weekday')).toBeUndefined();
    });
  });

  describe('selection, dismissal and decay', () => {
    /** Triggers a category movement, a falling trend and (with income set) the recorded-spending note. */
    async function crowded() {
      const u = await user();
      await setProfile(u, { monthlyIncomeMinor: 100_000_000 });
      const salary = u.cat('Salary', 'INCOME').id;
      const shopping = u.cat('Shopping').id;
      for (const [i, expense] of [
        5_000_000, 6_000_000, 7_000_000, 8_000_000,
      ].entries()) {
        const m = monthStart(4 - i);
        await addTxn(prisma, u.userId, 10_000_000, day(m, 1), {
          direction: 'INCOME',
          categoryId: salary,
        });
        for (const d of [4, 9, 14, 19]) {
          await addTxn(prisma, u.userId, expense / 4, day(m, d), {
            categoryId: shopping,
          });
        }
      }
      return u;
    }

    it('returns at most two, most useful first, never a feed', async () => {
      const u = await crowded();
      const items = await lastMonth(u.auth);
      expect(items.map((o) => o.rule)).toEqual([
        'category_shift',
        'logged_low',
      ]);
    });

    it('brings the next one forward when one is dismissed, and respects it afterwards', async () => {
      const u = await crowded();
      const [first] = await lastMonth(u.auth);
      await http()
        .post('/api/v1/observations/dismissals')
        .set(u.auth)
        .send({ observationKey: first.key })
        .expect(204);
      const after = await lastMonth(u.auth);
      expect(after.map((o) => o.rule)).toEqual([
        'logged_low',
        'surplus_direction',
      ]);
      expect(after.some((o) => o.key === first.key)).toBe(false);
    });

    it('every observation carries its basis, a route to its entries, and clean wording', async () => {
      const u = await crowded();
      const all = await lastMonth(u.auth);
      expect(all.length).toBeGreaterThan(0);
      for (const o of all) {
        expect(o.basedOn).toMatch(/^Based on \d+ entr/);
        expect(o.evidence.from <= o.evidence.to).toBe(true);
        expect(o.explain).not.toBeNull();
        expect({ t: o.text, v: lintTone(o.text) }).toEqual({
          t: o.text,
          v: [],
        });
        expect({ t: o.basedOn, v: lintTone(o.basedOn) }).toEqual({
          t: o.basedOn,
          v: [],
        });
      }
    });

    it('lets the prompt to explain decay with viewing, yet always answers when asked', async () => {
      const u = await crowded();
      const prominence = async () =>
        (await lastMonth(u.auth)).find((o) => o.rule === 'category_shift')!
          .explain!.prominence;
      const read = () =>
        http()
          .get('/api/v1/education/concept.comparison')
          .set(u.auth)
          .expect(200);

      expect(await prominence()).toBe('normal');
      await read();
      expect(await prominence()).toBe('normal'); // one view
      await read();
      expect(await prominence()).toBe('reduced'); // the first couple of views are done

      // Someone away for a long time is not treated as having read it yesterday.
      await prisma.educationDelivery.update({
        where: {
          userId_contentKey: {
            userId: u.userId,
            contentKey: 'concept.comparison',
          },
        },
        data: { lastShownAt: new Date(Date.now() - 120 * 86_400_000) },
      });
      expect(await prominence()).toBe('normal');

      // Dismissal is the stronger signal; the explanation is still there when asked for.
      await http()
        .post('/api/v1/education/concept.comparison/dismiss')
        .set(u.auth)
        .expect(204);
      expect(await prominence()).toBe('hidden');
      await read();
      expect(await prominence()).toBe('hidden');

      // A substantive revision surfaces again; a tone-only edit does not.
      const key = 'concept.comparison';
      const row = await prisma.educationContent.findUnique({
        where: { contentKey: key },
      });
      try {
        await prisma.educationContent.update({
          where: { contentKey: key },
          data: { bodyTemplate: row.bodyTemplate + ' ' },
        });
        expect(await prominence()).toBe('hidden');
        await prisma.educationContent.update({
          where: { contentKey: key },
          data: { version: row.version + 1 },
        });
        expect(await prominence()).toBe('normal');
        // Reading the revised version records it, and the old state does not carry over.
        await read();
        const d = await prisma.educationDelivery.findUnique({
          where: { userId_contentKey: { userId: u.userId, contentKey: key } },
        });
        expect(d).toMatchObject({
          contentVersion: row.version + 1,
          shownCount: 1,
          dismissedAt: null,
        });
      } finally {
        await prisma.educationContent.update({
          where: { contentKey: key },
          data: { version: row.version, bodyTemplate: row.bodyTemplate },
        });
      }
    });

    it('keeps decay state per person', async () => {
      const a = await crowded();
      const b = await crowded();
      for (let i = 0; i < 3; i++) {
        await http()
          .get('/api/v1/education/concept.comparison')
          .set(a.auth)
          .expect(200);
      }
      const of = async (u: U) =>
        (await lastMonth(u.auth)).find((o) => o.rule === 'category_shift')!
          .explain!.prominence;
      expect(await of(a)).toBe('reduced');
      expect(await of(b)).toBe('normal');
    });
  });
});
