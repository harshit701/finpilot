/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { StructuredLogger } from '../src/observability/structured-logger';
import {
  addDays,
  periodRange,
  shiftPeriod,
  todayInIST,
} from '../src/common/calendar';
import { useTestDatabase } from './support/test-db';

const enabled = useTestDatabase();
const describeDb = enabled ? describe : describe.skip;

const PASSWORD = 'Password1!x';

describeDb('Goals and observability (e2e, real test database)', () => {
  jest.setTimeout(60_000);
  let app: INestApplication<App>;
  let prisma: any;
  const logLines: string[] = [];

  const http = () => request(app.getHttpServer());

  async function newUser() {
    const email = `goals-e2e-${randomUUID()}@finpilot.test`;
    await http()
      .post('/api/v1/auth/register')
      .send({ email, password: PASSWORD })
      .expect(201);
    const res = await http()
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    const { accessToken } = res.body as { accessToken: string };
    const user = await prisma.user.findUnique({ where: { email } });
    return {
      userId: user.id as string,
      email,
      auth: { Authorization: `Bearer ${accessToken}` },
    };
  }
  type Auth = Record<string, string>;

  const addTxn = (
    userId: string,
    amountMinor: number,
    date: string,
    direction: 'INCOME' | 'EXPENSE',
    categoryId: string | null = null,
  ) =>
    prisma.transaction.create({
      data: {
        userId,
        direction,
        amountMinor: BigInt(amountMinor),
        txnDate: new Date(`${date}T00:00:00.000Z`),
        categoryId,
      },
    });

  /** The last three completed calendar months, oldest first. */
  function lastThreeMonths() {
    const out: { from: string; to: string }[] = [];
    let anchor = todayInIST();
    for (let i = 0; i < 3; i++) {
      anchor = shiftPeriod('month', anchor, -1);
      out.unshift(periodRange('month', anchor));
    }
    return out;
  }

  /**
   * Seeds the three completed months so each has exactly the given surplus.
   * Entries sit on the first and second of the month, so the history starts
   * on a month boundary and nothing is flagged incomplete unless asked.
   */
  async function seedMonths(
    userId: string,
    surpluses: [number, number, number],
    spendCategory?: string | null,
    spend = 1_000_000,
  ) {
    const months = lastThreeMonths();
    for (let i = 0; i < 3; i++) {
      const s = surpluses[i];
      await addTxn(userId, spend + Math.max(s, 0), months[i].from, 'INCOME');
      await addTxn(
        userId,
        spend + Math.max(-s, 0),
        addDays(months[i].from, 1),
        'EXPENSE',
        spendCategory ?? null,
      );
    }
  }

  const make = async (auth: Auth, body: Record<string, unknown>) =>
    (await http().post('/api/v1/goals').set(auth).send(body).expect(201)).body;
  const get = async (auth: Auth, id: string) =>
    (await http().get(`/api/v1/goals/${id}`).set(auth).expect(200)).body;

  const target = 18_000_000;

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
    app.useLogger(new StructuredLogger('debug', (l) => logLines.push(l)));
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app?.close();
  });

  describe('create (Story 8.1)', () => {
    it('creates a goal scoped to the user, with integer paise and no date', async () => {
      const { auth, userId } = await newUser();
      const g = await make(auth, {
        name: '  Emergency fund ',
        targetAmountMinor: target,
        savedAmountMinor: 4_000_000,
      });
      expect(g).toMatchObject({
        name: 'Emergency fund',
        targetAmountMinor: target,
        savedAmountMinor: 4_000_000,
        targetDate: null,
        status: 'ACTIVE',
      });
      const row = await prisma.goal.findUnique({ where: { id: g.id } });
      expect(row.userId).toBe(userId);
      expect(typeof row.targetAmountMinor).toBe('bigint');
      const list = (await http().get('/api/v1/goals').set(auth).expect(200))
        .body;
      expect(list.items.map((x: any) => x.id)).toEqual([g.id]);
    });

    it('works without a target date and without a saved amount', async () => {
      const { auth } = await newUser();
      const g = await make(auth, { name: 'Trip', targetAmountMinor: 500_000 });
      expect(g.savedAmountMinor).toBe(0);
      expect(g.targetDate).toBeNull();
      expect(g.projection).toBeTruthy();
    });

    it('supports several goals, never ranked, same names allowed', async () => {
      const { auth } = await newUser();
      const a = await make(auth, { name: 'Same', targetAmountMinor: 100_000 });
      const b = await make(auth, { name: 'Same', targetAmountMinor: 200_000 });
      const list = (await http().get('/api/v1/goals').set(auth).expect(200))
        .body;
      expect(list.items.map((x: any) => x.id)).toEqual([a.id, b.id]);
      for (const item of list.items) {
        expect(Object.keys(item)).not.toEqual(
          expect.arrayContaining(['rank', 'priority']),
        );
      }
    });

    it('rejects bad input all at once, with clear messages', async () => {
      const { auth } = await newUser();
      const res = await http()
        .post('/api/v1/goals')
        .set(auth)
        .send({
          name: '   ',
          targetAmountMinor: 0,
          savedAmountMinor: -1,
          note: 'x'.repeat(201),
        })
        .expect(400);
      const text = JSON.stringify(res.body.error);
      expect(text).toMatch(/name/);
      expect(text).toMatch(/targetAmountMinor/);
      expect(text).toMatch(/savedAmountMinor/);
      expect(text).toMatch(/note/);
      await http()
        .post('/api/v1/goals')
        .set(auth)
        .send({ name: 'a'.repeat(61), targetAmountMinor: 100 })
        .expect(400);
      await http()
        .post('/api/v1/goals')
        .set(auth)
        .send({ name: 'a', targetAmountMinor: 10.5 })
        .expect(400);
      await http()
        .post('/api/v1/goals')
        .set(auth)
        .send({ name: 'a', targetAmountMinor: '100' })
        .expect(400);
      await http()
        .post('/api/v1/goals')
        .set(auth)
        .send({ name: 'a', targetAmountMinor: 100, userId: 'x' })
        .expect(400);
    });

    it('rejects a past or present target date clearly, and accepts a distant one', async () => {
      const { auth } = await newUser();
      const today = todayInIST();
      for (const d of [addDays(today, -1), today]) {
        const res = await http()
          .post('/api/v1/goals')
          .set(auth)
          .send({ name: 'a', targetAmountMinor: 100, targetDate: d })
          .expect(400);
        expect(JSON.stringify(res.body.error)).toMatch(/targetDate/);
      }
      await http()
        .post('/api/v1/goals')
        .set(auth)
        .send({ name: 'a', targetAmountMinor: 100, targetDate: '2026-02-30' })
        .expect(400);
      const far = await make(auth, {
        name: 'Far',
        targetAmountMinor: 100,
        targetDate: '2099-12-31',
      });
      expect(far.targetDate).toBe('2099-12-31');
    });

    it('treats a target below the saved amount as reached, not as an error', async () => {
      const { auth } = await newUser();
      const g = await make(auth, {
        name: 'Done already',
        targetAmountMinor: 100_000,
        savedAmountMinor: 500_000,
      });
      expect(g.progress).toMatchObject({
        reached: true,
        remainingMinor: 0,
        percentComplete: 100,
      });
      expect(g.projection).toEqual({ kind: 'REACHED' });
    });

    it('requires a session', async () => {
      await http().get('/api/v1/goals').expect(401);
      await http()
        .post('/api/v1/goals')
        .send({ name: 'a', targetAmountMinor: 100 })
        .expect(401);
    });
  });

  describe('progress from observed surplus (Story 8.2)', () => {
    it('adds observed money left since the goal began to the declared amount, exactly', async () => {
      const { auth, userId } = await newUser();
      const g = await make(auth, {
        name: 'Fund',
        targetAmountMinor: target,
        savedAmountMinor: 4_000_000,
      });
      await addTxn(userId, 300_000, todayInIST(), 'INCOME');
      await addTxn(userId, 50_000, todayInIST(), 'EXPENSE');
      const after = await get(auth, g.id);
      expect(after.progress).toMatchObject({
        declaredMinor: 4_000_000,
        observedSurplusMinor: 250_000,
        savedMinor: 4_250_000,
        remainingMinor: 13_750_000,
        percentComplete: 23,
        reached: false,
      });
    });

    it('does not count entries from before the goal began', async () => {
      const { auth, userId } = await newUser();
      await addTxn(userId, 900_000, addDays(todayInIST(), -40), 'INCOME');
      const g = await make(auth, { name: 'Fund', targetAmountMinor: target });
      expect((await get(auth, g.id)).progress.observedSurplusMinor).toBe(0);
    });

    it('does not count entries logged earlier on the day the goal began', async () => {
      const { auth, userId } = await newUser();
      // Logged this morning, before the goal existed: covered by the starting amount.
      await addTxn(userId, 5_000_000, todayInIST(), 'INCOME');
      await addTxn(userId, 123_456, todayInIST(), 'EXPENSE');
      const g = await make(auth, {
        name: 'Fund',
        targetAmountMinor: 10_000_000,
        savedAmountMinor: 1_000_000,
      });
      expect((await get(auth, g.id)).progress).toMatchObject({
        observedSurplusMinor: 0,
        savedMinor: 1_000_000,
        percentComplete: 10,
      });

      // Logged after the goal began, dated today: counts.
      await addTxn(userId, 200_000, todayInIST(), 'INCOME');
      expect((await get(auth, g.id)).progress).toMatchObject({
        observedSurplusMinor: 200_000,
        savedMinor: 1_200_000,
      });

      // Logged after the goal began but dated before it: still out of range.
      await addTxn(userId, 300_000, addDays(todayInIST(), -1), 'INCOME');
      expect((await get(auth, g.id)).progress.observedSurplusMinor).toBe(
        200_000,
      );
    });

    it('updates when a transaction the goal depends on is deleted or edited', async () => {
      const { auth, userId } = await newUser();
      const g = await make(auth, {
        name: 'Fund',
        targetAmountMinor: target,
        savedAmountMinor: 1_000_000,
      });
      const income = (
        await http()
          .post('/api/v1/transactions')
          .set(auth)
          .send({ amountMinor: 400_000, direction: 'INCOME' })
          .expect(201)
      ).body;
      expect((await get(auth, g.id)).progress.savedMinor).toBe(1_400_000);

      await http()
        .patch(`/api/v1/transactions/${income.id}`)
        .set(auth)
        .send({ amountMinor: 100_000 })
        .expect(200);
      expect((await get(auth, g.id)).progress.savedMinor).toBe(1_100_000);

      await http()
        .delete(`/api/v1/transactions/${income.id}`)
        .set(auth)
        .expect(200);
      const after = await get(auth, g.id);
      expect(after.progress).toMatchObject({
        observedSurplusMinor: 0,
        savedMinor: 1_000_000,
      });
      // The goal still exists; only its observed part changed.
      expect(userId).toBeTruthy();
    });

    it('keeps the declared amount when money left since the goal began is negative', async () => {
      const { auth, userId } = await newUser();
      const g = await make(auth, {
        name: 'Fund',
        targetAmountMinor: target,
        savedAmountMinor: 1_000_000,
      });
      await addTxn(userId, 600_000, todayInIST(), 'EXPENSE');
      const after = await get(auth, g.id);
      expect(after.progress).toMatchObject({
        observedSurplusMinor: -600_000,
        savedMinor: 1_000_000,
      });
    });
  });

  describe('projection (Story 8.2)', () => {
    it('projects from the recent completed months, not from any stated income', async () => {
      const { auth, userId } = await newUser();
      await prisma.user.update({
        where: { id: userId },
        data: { monthlyIncomeMinor: 99_999_999 },
      });
      await seedMonths(userId, [2_000_000, 2_100_000, 1_900_000]);
      const g = await make(auth, {
        name: 'Fund',
        targetAmountMinor: target,
        savedAmountMinor: 4_000_000,
      });
      const p = (await get(auth, g.id)).projection;
      expect(p).toMatchObject({
        kind: 'PROJECTED',
        typicalMinor: 2_000_000,
        monthsNeeded: 7,
        volatile: false,
      });
      const basis = (await get(auth, g.id)).basis;
      expect(basis.months.map((m: any) => m.surplusMinor)).toEqual([
        2_000_000, 2_100_000, 1_900_000,
      ]);
      // A stated income far above the logged spending is read as possibly
      // incomplete (Story 8.2); it has no effect on the projection above.
      expect(basis.mayBeIncomplete).toBe(true);
    });

    it('gives no timeline when the typical month has nothing left, and says so with figures', async () => {
      const { auth, userId } = await newUser();
      await seedMonths(userId, [-500_000, -100_000, 300_000]);
      const g = await make(auth, { name: 'Fund', targetAmountMinor: target });
      expect((await get(auth, g.id)).projection).toEqual({
        kind: 'NO_SURPLUS',
        typicalMinor: -100_000,
      });
    });

    it('withdraws the projection when surplus turns negative', async () => {
      const { auth, userId } = await newUser();
      await seedMonths(userId, [1_000_000, 1_000_000, 1_000_000]);
      const g = await make(auth, { name: 'Fund', targetAmountMinor: target });
      expect((await get(auth, g.id)).projection.kind).toBe('PROJECTED');
      const months = lastThreeMonths();
      // Two of the three months become overspent: the typical month is now negative.
      await addTxn(userId, 5_000_000, addDays(months[1].from, 2), 'EXPENSE');
      await addTxn(userId, 5_000_000, addDays(months[2].from, 2), 'EXPENSE');
      expect((await get(auth, g.id)).projection.kind).toBe('NO_SURPLUS');
    });

    it('says there is too little history instead of guessing', async () => {
      const { auth, userId } = await newUser();
      const empty = await make(auth, {
        name: 'Fund',
        targetAmountMinor: target,
      });
      expect(empty.projection).toEqual({
        kind: 'INSUFFICIENT_HISTORY',
        monthsAvailable: 0,
        monthsRequired: 3,
      });

      const months = lastThreeMonths();
      await addTxn(userId, 900_000, months[2].from, 'INCOME');
      const one = await get(auth, empty.id);
      expect(one.projection).toEqual({
        kind: 'INSUFFICIENT_HISTORY',
        monthsAvailable: 1,
        monthsRequired: 3,
      });
    });

    it('shows a range when months differ a lot, and ignores one unusual month for the typical value', async () => {
      const { auth, userId } = await newUser();
      await seedMonths(userId, [500_000, 2_000_000, 3_000_000]);
      const g = await make(auth, {
        name: 'Fund',
        targetAmountMinor: 6_000_000,
      });
      expect((await get(auth, g.id)).projection).toMatchObject({
        kind: 'PROJECTED',
        volatile: true,
        monthsNeeded: 3,
        range: { fastestMonths: 2, slowestMonths: 12 },
      });

      const second = await newUser();
      await seedMonths(second.userId, [2_000_000, 2_000_000, 90_000_000]);
      const g2 = await make(second.auth, {
        name: 'Fund',
        targetAmountMinor: 6_000_000,
      });
      expect((await get(second.auth, g2.id)).projection).toMatchObject({
        typicalMinor: 2_000_000,
        monthsNeeded: 3,
      });
    });

    it('discloses possibly incomplete data', async () => {
      const { auth, userId } = await newUser();
      const months = lastThreeMonths();
      // Income logged in every month, spending missing from the middle one,
      // and the earliest entry partway through the first month.
      await addTxn(userId, 1_000_000, addDays(months[0].from, 9), 'INCOME');
      await addTxn(userId, 100_000, addDays(months[0].from, 10), 'EXPENSE');
      await addTxn(userId, 1_000_000, months[1].from, 'INCOME');
      await addTxn(userId, 1_000_000, months[2].from, 'INCOME');
      await addTxn(userId, 100_000, addDays(months[2].from, 1), 'EXPENSE');
      const g = await make(auth, { name: 'Fund', targetAmountMinor: target });
      const basis = (await get(auth, g.id)).basis;
      expect(basis.mayBeIncomplete).toBe(true);
      expect(basis.incompleteReasons).toEqual(
        expect.arrayContaining([
          'NO_SPENDING_IN_MONTH',
          'HISTORY_STARTS_MID_MONTH',
        ]),
      );
    });

    it('compares a stated target date as information only', async () => {
      const { auth, userId } = await newUser();
      await seedMonths(userId, [2_000_000, 2_000_000, 2_000_000]);
      const near = await make(auth, {
        name: 'Soon',
        targetAmountMinor: 60_000_000,
        targetDate: addDays(todayInIST(), 40),
      });
      const far = await make(auth, {
        name: 'Later',
        targetAmountMinor: 6_000_000,
        targetDate: '2099-01-01',
      });
      expect((await get(auth, near.id)).targetComparison).toBe(
        'PROJECTED_AFTER',
      );
      expect((await get(auth, far.id)).targetComparison).toBe(
        'PROJECTED_BEFORE',
      );
      expect((await get(auth, near.id)).targetDatePassed).toBe(false);
    });

    it('discloses that several goals share one surplus, and never divides it', async () => {
      const { auth, userId } = await newUser();
      await seedMonths(userId, [2_000_000, 2_000_000, 2_000_000]);
      await make(auth, { name: 'One', targetAmountMinor: 6_000_000 });
      let list = (await http().get('/api/v1/goals').set(auth).expect(200)).body;
      expect(list.sharedSurplus).toEqual({ activeGoals: 1, applies: false });
      await make(auth, { name: 'Two', targetAmountMinor: 6_000_000 });
      list = (await http().get('/api/v1/goals').set(auth).expect(200)).body;
      expect(list.sharedSurplus).toEqual({ activeGoals: 2, applies: true });
      // Each is estimated against the full typical month, on its own.
      expect(list.items.map((i: any) => i.projection.typicalMinor)).toEqual([
        2_000_000, 2_000_000,
      ]);
    });
  });

  describe('spending connection (Story 8.3)', () => {
    async function foodCategory(auth: Auth) {
      const cats = (
        await http().get('/api/v1/categories').set(auth).expect(200)
      ).body.items;
      return {
        food: cats.find((c: any) => c.name === 'Food & dining'),
        rent: cats.find((c: any) => c.name === 'Rent'),
      };
    }

    it('states category averages and the per-thousand shift as arithmetic', async () => {
      const { auth, userId } = await newUser();
      const { food } = await foodCategory(auth);
      await seedMonths(
        userId,
        [2_000_000, 2_000_000, 2_000_000],
        food.id,
        1_260_000 / 3,
      );
      const g = await make(auth, {
        name: 'Fund',
        targetAmountMinor: 6_000_000,
      });
      const c = (await get(auth, g.id)).connection;
      expect(c).toMatchObject({
        monthsUsed: 3,
        typicalMinor: 2_000_000,
        perThousandShiftTenths: 1,
      });
      expect(c.categories).toEqual([
        {
          categoryId: food.id,
          name: 'Food & dining',
          averageMonthlyMinor: 420_000,
        },
      ]);
    });

    it('leaves out rent, and returns nothing at all rather than filler', async () => {
      const { auth, userId } = await newUser();
      const { rent } = await foodCategory(auth);
      await seedMonths(
        userId,
        [2_000_000, 2_000_000, 2_000_000],
        rent.id,
        1_260_000,
      );
      const g = await make(auth, {
        name: 'Fund',
        targetAmountMinor: 6_000_000,
      });
      expect((await get(auth, g.id)).connection).toBeNull();
    });

    it('relates nothing when there is no surplus to project from', async () => {
      const { auth, userId } = await newUser();
      const { food } = await foodCategory(auth);
      await seedMonths(
        userId,
        [-100_000, -100_000, -100_000],
        food.id,
        1_260_000,
      );
      const g = await make(auth, {
        name: 'Fund',
        targetAmountMinor: 6_000_000,
      });
      const detail = await get(auth, g.id);
      expect(detail.projection.kind).toBe('NO_SURPLUS');
      expect(detail.connection).toBeNull();
    });

    it('lets a person try an amount and returns exact figures', async () => {
      const { auth, userId } = await newUser();
      await seedMonths(userId, [2_000_000, 2_000_000, 2_000_000]);
      const g = await make(auth, {
        name: 'Fund',
        targetAmountMinor: 6_000_000,
      });
      const res = (
        await http()
          .get(`/api/v1/goals/${g.id}/explore?changeMinor=1000000`)
          .set(auth)
          .expect(200)
      ).body;
      expect(res.baseline).toMatchObject({
        kind: 'PROJECTED',
        monthsNeeded: 3,
      });
      expect(res.adjusted).toMatchObject({
        kind: 'PROJECTED',
        adjustedMinor: 3_000_000,
        monthsNeeded: 2,
      });
      const none = (
        await http()
          .get(`/api/v1/goals/${g.id}/explore?changeMinor=-2000000`)
          .set(auth)
          .expect(200)
      ).body;
      expect(none.adjusted.kind).toBe('NO_SURPLUS_AT_AMOUNT');
      await http()
        .get(`/api/v1/goals/${g.id}/explore?changeMinor=1.5`)
        .set(auth)
        .expect(400);
      await http().get(`/api/v1/goals/${g.id}/explore`).set(auth).expect(400);
    });
  });

  describe('manage (Story 8.4)', () => {
    it('edits every field and recalculates at once', async () => {
      const { auth, userId } = await newUser();
      await seedMonths(userId, [2_000_000, 2_000_000, 2_000_000]);
      const g = await make(auth, {
        name: 'Fund',
        targetAmountMinor: 6_000_000,
      });
      const next = addDays(todayInIST(), 200);
      const res = (
        await http()
          .patch(`/api/v1/goals/${g.id}`)
          .set(auth)
          .send({
            name: 'Renamed',
            targetAmountMinor: 12_000_000,
            savedAmountMinor: 2_000_000,
            targetDate: next,
            note: 'for later',
          })
          .expect(200)
      ).body;
      expect(res).toMatchObject({
        name: 'Renamed',
        targetAmountMinor: 12_000_000,
        savedAmountMinor: 2_000_000,
        targetDate: next,
        note: 'for later',
      });
      expect(res.progress.remainingMinor).toBe(10_000_000);
      expect(res.projection).toMatchObject({ monthsNeeded: 5 });

      const cleared = (
        await http()
          .patch(`/api/v1/goals/${g.id}`)
          .set(auth)
          .send({ targetDate: null, note: '' })
          .expect(200)
      ).body;
      expect(cleared.targetDate).toBeNull();
      expect(cleared.note).toBeNull();
    });

    it('treats raising the target on a nearly complete goal as a plain recalculation', async () => {
      const { auth } = await newUser();
      const g = await make(auth, {
        name: 'Fund',
        targetAmountMinor: 1_000_000,
        savedAmountMinor: 990_000,
      });
      expect(g.progress.percentComplete).toBe(99);
      const raised = (
        await http()
          .patch(`/api/v1/goals/${g.id}`)
          .set(auth)
          .send({ targetAmountMinor: 5_000_000 })
          .expect(200)
      ).body;
      expect(raised.progress).toMatchObject({
        reached: false,
        remainingMinor: 4_010_000,
        percentComplete: 19,
      });
    });

    it('records completion and setting aside, keeps both viewable, and allows restore', async () => {
      const { auth } = await newUser();
      const g = await make(auth, {
        name: 'Fund',
        targetAmountMinor: 6_000_000,
      });
      const done = (
        await http()
          .patch(`/api/v1/goals/${g.id}`)
          .set(auth)
          .send({ status: 'COMPLETED' })
          .expect(200)
      ).body;
      expect(done).toMatchObject({
        status: 'COMPLETED',
        projection: null,
        connection: null,
      });
      expect(done.closedAt).toBeTruthy();

      const aside = (
        await http()
          .patch(`/api/v1/goals/${g.id}`)
          .set(auth)
          .send({ status: 'ABANDONED' })
          .expect(200)
      ).body;
      expect(aside.status).toBe('ABANDONED');

      const list = (await http().get('/api/v1/goals').set(auth).expect(200))
        .body;
      expect(list.items).toHaveLength(1);

      const back = (
        await http()
          .patch(`/api/v1/goals/${g.id}`)
          .set(auth)
          .send({ status: 'ACTIVE' })
          .expect(200)
      ).body;
      expect(back).toMatchObject({ status: 'ACTIVE', closedAt: null });
      expect(back.projection).toBeTruthy();
      await http()
        .patch(`/api/v1/goals/${g.id}`)
        .set(auth)
        .send({ status: 'DONE' })
        .expect(400);
    });

    it('stops counting observed surplus once a goal is closed', async () => {
      const { auth, userId } = await newUser();
      const g = await make(auth, { name: 'Fund', targetAmountMinor: target });
      await addTxn(userId, 100_000, todayInIST(), 'INCOME');
      await http()
        .patch(`/api/v1/goals/${g.id}`)
        .set(auth)
        .send({ status: 'COMPLETED' })
        .expect(200);
      // Move the closing moment back, then add an entry dated after it.
      await prisma.goal.update({
        where: { id: g.id },
        data: { closedAt: new Date(Date.now() - 3 * 86_400_000) },
      });
      await addTxn(userId, 700_000, todayInIST(), 'INCOME');
      const after = await get(auth, g.id);
      expect(after.progress.observedSurplusMinor).toBe(0); // created today, closed three days ago: nothing in range
    });

    it('states a passed target date as a fact, and still edits other fields', async () => {
      const { auth } = await newUser();
      const g = await make(auth, {
        name: 'Fund',
        targetAmountMinor: target,
        targetDate: addDays(todayInIST(), 5),
      });
      await prisma.goal.update({
        where: { id: g.id },
        data: {
          targetDate: new Date(`${addDays(todayInIST(), -3)}T00:00:00.000Z`),
        },
      });
      const detail = await get(auth, g.id);
      expect(detail.targetDatePassed).toBe(true);
      expect(detail.status).toBe('ACTIVE');
      // Re-sending the unchanged, now-passed date is accepted; a different past date is not.
      await http()
        .patch(`/api/v1/goals/${g.id}`)
        .set(auth)
        .send({ name: 'Still here', targetDate: detail.targetDate })
        .expect(200);
      await http()
        .patch(`/api/v1/goals/${g.id}`)
        .set(auth)
        .send({ targetDate: addDays(todayInIST(), -9) })
        .expect(400);
    });

    it('deletes a goal without touching any transaction', async () => {
      const { auth, userId } = await newUser();
      await seedMonths(userId, [1, 2, 3]);
      const before = await prisma.transaction.count({ where: { userId } });
      const g = await make(auth, { name: 'Fund', targetAmountMinor: target });
      const res = await http()
        .delete(`/api/v1/goals/${g.id}`)
        .set(auth)
        .expect(200);
      expect(res.body).toEqual({ deleted: true });
      expect(await prisma.transaction.count({ where: { userId } })).toBe(
        before,
      );
      expect(
        await prisma.transaction.count({
          where: { userId, deletedAt: { not: null } },
        }),
      ).toBe(0);
      await http().get(`/api/v1/goals/${g.id}`).set(auth).expect(404);
    });
  });

  describe('data isolation (Story 1.7)', () => {
    it('returns not-found, never forbidden, for another user goal on every route', async () => {
      const a = await newUser();
      const b = await newUser();
      const mine = await make(a.auth, {
        name: 'Private',
        targetAmountMinor: target,
      });

      await http().get(`/api/v1/goals/${mine.id}`).set(b.auth).expect(404);
      await http()
        .get(`/api/v1/goals/${mine.id}/explore?changeMinor=1`)
        .set(b.auth)
        .expect(404);
      await http()
        .patch(`/api/v1/goals/${mine.id}`)
        .set(b.auth)
        .send({ name: 'Taken' })
        .expect(404);
      await http()
        .patch(`/api/v1/goals/${mine.id}`)
        .set(b.auth)
        .send({ status: 'COMPLETED' })
        .expect(404);
      await http().delete(`/api/v1/goals/${mine.id}`).set(b.auth).expect(404);
      // A made-up id is indistinguishable from someone else's.
      await http().get(`/api/v1/goals/${randomUUID()}`).set(b.auth).expect(404);

      const list = (await http().get('/api/v1/goals').set(b.auth).expect(200))
        .body;
      expect(list.items).toEqual([]);

      const still = await get(a.auth, mine.id);
      expect(still).toMatchObject({ name: 'Private', status: 'ACTIVE' });
    });

    it('never counts another user transactions in progress or projection', async () => {
      const a = await newUser();
      const b = await newUser();
      await seedMonths(b.userId, [5_000_000, 5_000_000, 5_000_000]);
      await addTxn(b.userId, 9_000_000, todayInIST(), 'INCOME');
      const g = await make(a.auth, { name: 'Mine', targetAmountMinor: target });
      const detail = await get(a.auth, g.id);
      expect(detail.progress.observedSurplusMinor).toBe(0);
      expect(detail.projection.kind).toBe('INSUFFICIENT_HISTORY');
    });
  });

  describe('logging, correlation and health (Story 9.7)', () => {
    it('reports healthy when the database is reachable', async () => {
      const res = await http().get('/api/v1/health').expect(200);
      expect(res.body).toEqual({ status: 'ok', database: 'up' });
    });

    it('fails the health check when the database cannot be reached', async () => {
      const spy = jest
        .spyOn(prisma, '$queryRaw')
        .mockRejectedValueOnce(new Error('connection refused'));
      const res = await http().get('/api/v1/health').expect(503);
      expect(res.body).toEqual({ status: 'unavailable', database: 'down' });
      expect(JSON.stringify(res.body)).not.toMatch(/refused/);
      spy.mockRestore();
    });

    it('gives each request a correlation id, shows it, and carries it into the logs', async () => {
      const { auth } = await newUser();
      logLines.length = 0;
      const sent = 'e2e-correlation-12345';
      const res = await http()
        .get('/api/v1/goals')
        .set(auth)
        .set('X-Request-Id', sent)
        .expect(200);
      expect(res.headers['x-request-id']).toBe(sent);

      const generated = await http().get('/api/v1/goals').set(auth).expect(200);
      expect(generated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);

      const mine = logLines
        .map((l) => JSON.parse(l))
        .filter((l) => l.requestId === sent);
      expect(mine.length).toBeGreaterThan(0);
      expect(mine.find((l) => l.msg?.event === 'request')).toMatchObject({
        msg: { method: 'GET', path: '/api/v1/goals', status: 200 },
      });
      // An unsafe inbound id is replaced, not echoed into logs.
      const unsafe = await http()
        .get('/api/v1/health')
        .set('X-Request-Id', 'bad id with spaces')
        .expect(200);
      expect(unsafe.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    });

    it('never logs bodies, query strings, credentials or tokens', async () => {
      const email = `log-e2e-${randomUUID()}@finpilot.test`;
      logLines.length = 0;
      await http()
        .post('/api/v1/auth/register')
        .send({ email, password: PASSWORD })
        .expect(201);
      const login = await http()
        .post('/api/v1/auth/login')
        .send({ email, password: PASSWORD })
        .expect(200);
      await http()
        .get('/api/v1/goals?secret=queryvalue')
        .set({ Authorization: `Bearer ${login.body.accessToken}` })
        .expect(200);
      const all = logLines.join('\n');
      expect(all).not.toContain(PASSWORD);
      expect(all).not.toContain(login.body.accessToken);
      expect(all).not.toContain(login.body.refreshToken);
      expect(all).not.toContain('queryvalue');
      expect(all).not.toContain(email);
      for (const l of logLines) expect(() => JSON.parse(l)).not.toThrow();
    });

    it('captures an unhandled error with context and reveals nothing to the caller', async () => {
      const { auth } = await newUser();
      logLines.length = 0;
      const spy = jest
        .spyOn(prisma.goal, 'findMany')
        .mockRejectedValueOnce(new Error('SECRET-ROW amount=1234500 a@b.co'));
      const res = await http()
        .get('/api/v1/goals')
        .set(auth)
        .set('X-Request-Id', 'unhandled-req-1234')
        .expect(500);
      spy.mockRestore();
      expect(JSON.stringify(res.body)).not.toMatch(
        /SECRET-ROW|1234500|a@b\.co|stack/i,
      );
      const captured = logLines
        .map((l) => JSON.parse(l))
        .find((l) => l.msg?.event === 'unhandled_error');
      expect(captured).toMatchObject({
        requestId: 'unhandled-req-1234',
        msg: { method: 'GET', path: '/api/v1/goals', errorName: 'Error' },
      });
      expect(logLines.join('\n')).not.toMatch(/SECRET-ROW|1234500/);
    });

    it('records the activity timestamps re-engagement will need', async () => {
      const { auth, userId } = await newUser();
      const afterLogin = await prisma.user.findUnique({
        where: { id: userId },
      });
      expect(afterLogin.lastLoginAt).toBeInstanceOf(Date);
      expect(afterLogin.lastTransactionAt).toBeNull();

      await http()
        .post('/api/v1/transactions')
        .set(auth)
        .send({ amountMinor: 1000, direction: 'EXPENSE' })
        .expect(201);
      const afterEntry = await prisma.user.findUnique({
        where: { id: userId },
      });
      expect(afterEntry.lastTransactionAt).toBeInstanceOf(Date);
    });
  });
});
