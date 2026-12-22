/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { randomUUID } from 'node:crypto';
import { useTestDatabase } from './support/test-db';
import { bootApp, TestUser } from './support/import-app';
import {
  addDays,
  shiftPeriod,
  startOfMonth,
  todayInIST,
} from '../src/common/calendar';

const enabled = useTestDatabase();
const describeDb = enabled ? describe : describe.skip;

describeDb('What-if explorer and goal date ranges (Stories 12.5, 12.6)', () => {
  jest.setTimeout(180_000);
  let ctx: Awaited<ReturnType<typeof bootApp>>;
  const http = () => ctx.http();

  beforeAll(async () => {
    process.env.FEATURE_WHAT_IF = 'true';
    process.env.FEATURE_GOAL_RANGE = 'true';
    ctx = await bootApp();
  });
  afterAll(async () => {
    delete process.env.FEATURE_WHAT_IF;
    delete process.env.FEATURE_GOAL_RANGE;
    await ctx?.app.close();
  });
  afterEach(() => {
    process.env.FEATURE_WHAT_IF = 'true';
    process.env.FEATURE_GOAL_RANGE = 'true';
  });

  const food = async (u: TestUser) =>
    (
      await http().get('/api/v1/categories').set(u.auth).expect(200)
    ).body.items.find((c: any) => c.name === 'Food & dining');

  /**
   * `months` completed months before this one, each with ₹50,000 in and
   * ₹42,000 out (₹10,000 of it on food), spread through the month so no
   * month is flagged as incomplete. ₹8,000 left each month.
   */
  async function steadyMonths(u: TestUser, months: number) {
    const foodId = (await food(u)).id;
    const rows: any[] = [];
    let anchor = todayInIST();
    for (let i = 0; i < months; i++) {
      anchor = shiftPeriod('month', anchor, -1);
      const first = startOfMonth(anchor);
      rows.push({ d: first, dir: 'INCOME', amt: 5_000_000 });
      for (let k = 0; k < 4; k++) {
        rows.push({
          d: addDays(first, 1 + k * 7),
          dir: 'EXPENSE',
          amt: 800_000,
        });
        rows.push({
          d: addDays(first, 2 + k * 7),
          dir: 'EXPENSE',
          amt: 250_000,
          cat: foodId,
        });
      }
    }
    await ctx.prisma.transaction.createMany({
      data: rows.map((r) => ({
        id: randomUUID(),
        userId: u.userId,
        direction: r.dir,
        amountMinor: BigInt(r.amt),
        txnDate: new Date(`${r.d}T00:00:00.000Z`),
        categoryId: r.cat ?? null,
      })),
    });
  }

  const goal = async (u: TestUser, targetAmountMinor: number) =>
    (
      await http()
        .post('/api/v1/goals')
        .set(u.auth)
        .send({ name: 'Laptop', targetAmountMinor })
        .expect(201)
    ).body;

  it('lowering Food by ₹2,000 a month raises money left by exactly ₹2,000 a month (12.5 test 1)', async () => {
    const u = await ctx.newUser();
    await steadyMonths(u, 3);
    await goal(u, 4_000_000);
    const res = await http()
      .get('/api/v1/what-if')
      .query({
        change: 'category',
        categoryId: (await food(u)).id,
        amountMinor: -200_000,
      })
      .set(u.auth)
      .expect(200);
    expect(res.body.whatIf).toBe(true);
    expect(res.body.thinBase).toBe(false);
    expect(res.body.moneyLeftPerMonth).toEqual({
      baseMinor: 800_000,
      scenarioMinor: 1_000_000,
    });
    expect(res.body.category).toEqual(
      expect.objectContaining({
        name: 'Food & dining',
        averageMonthlyMinor: 1_000_000,
      }),
    );
    const g = res.body.goals[0];
    expect(g.base.projection.monthsNeeded).toBe(5);
    expect(g.scenario.projection.monthsNeeded).toBe(4);
  });

  it('never writes an entry, a goal or anything else (12.5 test 2)', async () => {
    const u = await ctx.newUser();
    await steadyMonths(u, 3);
    const g = await goal(u, 4_000_000);
    const before = await ctx.prisma.transaction.count({
      where: { userId: u.userId },
    });
    for (const query of [
      { change: 'income', amountMinor: 500_000 },
      { change: 'oneOff', amountMinor: 1_000_000 },
    ]) {
      await http().get('/api/v1/what-if').query(query).set(u.auth).expect(200);
    }
    expect(
      await ctx.prisma.transaction.count({ where: { userId: u.userId } }),
    ).toBe(before);
    const after = await ctx.prisma.goal.findUnique({ where: { id: g.id } });
    expect(Number(after!.targetAmountMinor)).toBe(4_000_000);
  });

  it('uses base figures that match the dashboard for the same months (12.5 test 3)', async () => {
    const u = await ctx.newUser();
    await steadyMonths(u, 3);
    const res = await http()
      .get('/api/v1/what-if')
      .query({ change: 'income', amountMinor: 0 })
      .set(u.auth)
      .expect(200);
    for (const m of res.body.basis.months) {
      const dash = (
        await http()
          .get('/api/v1/dashboard')
          .query({ period: 'month', anchor: `${m.month}-15` })
          .set(u.auth)
          .expect(200)
      ).body.totals;
      expect([m.incomeMinor, m.expenseMinor, m.surplusMinor]).toEqual([
        dash.incomeMinor,
        dash.expenseMinor,
        dash.surplusMinor,
      ]);
    }
  });

  it('says the base is thin with fewer than three months', async () => {
    const u = await ctx.newUser();
    await steadyMonths(u, 1);
    const res = await http()
      .get('/api/v1/what-if')
      .query({ change: 'income', amountMinor: 100_000 })
      .set(u.auth)
      .expect(200);
    expect(res.body.thinBase).toBe(true);
  });

  it('applies a one-off to what each goal still needs, not to the monthly figure', async () => {
    const u = await ctx.newUser();
    await steadyMonths(u, 3);
    await goal(u, 4_000_000);
    const res = await http()
      .get('/api/v1/what-if')
      .query({ change: 'oneOff', amountMinor: 800_000 })
      .set(u.auth)
      .expect(200);
    expect(res.body.moneyLeftPerMonth.scenarioMinor).toBe(800_000);
    const g = res.body.goals[0];
    expect(g.scenario.remainingMinor - g.base.remainingMinor).toBe(800_000);
  });

  it("refuses another person's category", async () => {
    const a = await ctx.newUser();
    const b = await ctx.newUser();
    await http()
      .get('/api/v1/what-if')
      .query({
        change: 'category',
        categoryId: (await food(a)).id,
        amountMinor: -100,
      })
      .set(b.auth)
      .expect(404);
  });

  it('shows a goal date range from six steady months (12.6 test 1)', async () => {
    const u = await ctx.newUser();
    await steadyMonths(u, 6);
    const g = await goal(u, 4_000_000);
    const res = await http()
      .get(`/api/v1/goals/${g.id}`)
      .set(u.auth)
      .expect(200);
    expect(res.body.dateRange).toEqual(
      expect.objectContaining({
        kind: 'RANGE',
        earliestMonths: 5,
        latestMonths: 5,
        monthsUsed: 6,
      }),
    );
  });

  it('shows no range with fewer than three months (12.6 test 2)', async () => {
    const u = await ctx.newUser();
    await steadyMonths(u, 2);
    const g = await goal(u, 4_000_000);
    const res = await http()
      .get(`/api/v1/goals/${g.id}`)
      .set(u.auth)
      .expect(200);
    expect(res.body.dateRange).toEqual({
      kind: 'NOT_ENOUGH_HISTORY',
      monthsAvailable: 2,
      monthsRequired: 3,
    });
  });

  it('with the switches off, there is no what-if route and no range', async () => {
    process.env.FEATURE_WHAT_IF = 'false';
    process.env.FEATURE_GOAL_RANGE = 'false';
    const u = await ctx.newUser();
    await steadyMonths(u, 6);
    const g = await goal(u, 4_000_000);
    await http()
      .get('/api/v1/what-if')
      .query({ change: 'income', amountMinor: 1 })
      .set(u.auth)
      .expect(404);
    const res = await http()
      .get(`/api/v1/goals/${g.id}`)
      .set(u.auth)
      .expect(200);
    expect(res.body).not.toHaveProperty('dateRange');
  });
});
