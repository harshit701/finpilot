/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument */
import { randomUUID } from 'node:crypto';
import { useTestDatabase } from './support/test-db';
import { bootApp, type TestUser } from './support/import-app';

const enabled = useTestDatabase();
const describeDb = enabled ? describe : describe.skip;

/** Epic 10: investing and transfers are flows, never counted as spending or income. */
describeDb('Investing and transfers (Epic 10)', () => {
  jest.setTimeout(90_000);
  let ctx: Awaited<ReturnType<typeof bootApp>>;
  const http = () => ctx.http();

  beforeAll(async () => {
    ctx = await bootApp();
  });
  afterAll(async () => {
    await ctx?.app.close();
  });

  const categories = async (u: TestUser) =>
    (await http().get('/api/v1/categories').set(u.auth).expect(200)).body.items;
  const byType = (items: any[], type: string) =>
    items.filter((c) => c.type === type);
  const add = (
    u: TestUser,
    direction: string,
    amountMinor: number,
    categoryId?: string,
  ) =>
    http().post('/api/v1/transactions').set(u.auth).send({
      amountMinor,
      direction,
      categoryId,
      clientRequestId: randomUUID(),
    });
  const dashboard = async (u: TestUser) =>
    (await http().get('/api/v1/dashboard?period=month').set(u.auth).expect(200))
      .body;

  it('starts every account with 16 spending, 3 income, 1 investing and 1 transfer (10.1)', async () => {
    const u = await ctx.newUser();
    const items = await categories(u);
    expect([
      byType(items, 'EXPENSE').length,
      byType(items, 'INCOME').length,
      byType(items, 'INVESTING').length,
      byType(items, 'TRANSFER').length,
    ]).toEqual([16, 3, 1, 1]);
  });

  it('lets investing and transfer categories take either direction, and keeps the old rules (10.1)', async () => {
    const u = await ctx.newUser();
    const items = await categories(u);
    const inv = byType(items, 'INVESTING')[0].id;
    const spend = byType(items, 'EXPENSE')[0].id;
    const inc = byType(items, 'INCOME')[0].id;
    await add(u, 'EXPENSE', 1000, inv).expect(201);
    await add(u, 'INCOME', 500, inv).expect(201);
    await add(u, 'INCOME', 500, spend).expect(400);
    await add(u, 'EXPENSE', 500, inc).expect(400);
  });

  it('offers investing and transfer categories for entries of either direction (10.1)', async () => {
    const u = await ctx.newUser();
    for (const direction of ['EXPENSE', 'INCOME']) {
      const res = await http()
        .get(`/api/v1/transactions/suggestions?direction=${direction}`)
        .set(u.auth)
        .expect(200);
      const types = res.body.items.map((c: any) => c.type);
      expect(types).toEqual(expect.arrayContaining(['INVESTING', 'TRANSFER']));
    }
  });

  it('restores a deleted default of the new types (10.1)', async () => {
    const u = await ctx.newUser();
    const inv = byType(await categories(u), 'INVESTING')[0];
    await http().delete(`/api/v1/categories/${inv.id}`).set(u.auth).expect(200);
    const res = await http()
      .post('/api/v1/categories/restore-defaults')
      .set(u.auth)
      .expect(201);
    expect(res.body).toEqual({ restored: 1 });
    expect(byType(await categories(u), 'INVESTING')).toHaveLength(1);
  });

  it('does not double count: the worked example, and a transfer changes nothing (10.2)', async () => {
    const u = await ctx.newUser();
    const items = await categories(u);
    const inc = byType(items, 'INCOME')[0].id;
    const spend = byType(items, 'EXPENSE')[0].id;
    const inv = byType(items, 'INVESTING')[0].id;
    const move = byType(items, 'TRANSFER')[0].id;
    await add(u, 'INCOME', 6_000_000, inc).expect(201);
    await add(u, 'EXPENSE', 3_000_000, spend).expect(201);
    await add(u, 'EXPENSE', 1_000_000, inv).expect(201);

    let t = (await dashboard(u)).totals;
    expect(t).toMatchObject({
      incomeMinor: 6_000_000,
      expenseMinor: 3_000_000,
      surplusMinor: 3_000_000,
      investedNetMinor: 1_000_000,
      keptAsCashMinor: 2_000_000,
      movedBetweenAccountsMinor: 0,
      investingCount: 1,
    });

    await add(u, 'EXPENSE', 777_000, move).expect(201);
    await add(u, 'INCOME', 111_000, move).expect(201);
    t = (await dashboard(u)).totals;
    expect(t).toMatchObject({
      incomeMinor: 6_000_000,
      expenseMinor: 3_000_000,
      surplusMinor: 3_000_000,
      investedNetMinor: 1_000_000,
      keptAsCashMinor: 2_000_000,
      movedBetweenAccountsMinor: 888_000,
    });

    // Money taken out of investing nets down, and can go below zero.
    await add(u, 'INCOME', 1_500_000, inv).expect(201);
    t = (await dashboard(u)).totals;
    expect(t.investedNetMinor).toBe(-500_000);
    expect(t.keptAsCashMinor).toBe(3_500_000);
  });

  it('keeps investing and transfers out of the spending breakdown and History totals (10.2)', async () => {
    const u = await ctx.newUser();
    const items = await categories(u);
    const inv = byType(items, 'INVESTING')[0].id;
    await add(u, 'EXPENSE', 40_000, inv).expect(201);
    const dash = await dashboard(u);
    expect(dash.breakdown.expense).toEqual([]);
    const list = (
      await http().get('/api/v1/transactions').set(u.auth).expect(200)
    ).body;
    expect(list.sum).toEqual({
      incomeMinor: 0,
      expenseMinor: 0,
      investedNetMinor: 40_000,
    });
  });

  it('makes the list behind each Home figure add up to that figure (QA D3, 6.2, 10.2)', async () => {
    const u = await ctx.newUser();
    const items = await categories(u);
    const inc = byType(items, 'INCOME')[0].id;
    const spend = byType(items, 'EXPENSE')[0].id;
    const inv = byType(items, 'INVESTING')[0].id;
    const move = byType(items, 'TRANSFER')[0].id;
    await add(u, 'INCOME', 5_000_000, inc).expect(201);
    await add(u, 'INCOME', 100_000).expect(201); // uncategorised money in
    await add(u, 'EXPENSE', 2_000_000, spend).expect(201);
    await add(u, 'EXPENSE', 30_000).expect(201); // uncategorised money out
    await add(u, 'EXPENSE', 500_000, inv).expect(201); // SIP
    await add(u, 'INCOME', 200_000, inv).expect(201); // redemption
    await add(u, 'EXPENSE', 300_000, move).expect(201); // card bill
    await add(u, 'INCOME', 300_000, move).expect(201);

    const list = async (kind: string) =>
      (
        await http()
          .get(`/api/v1/transactions?kind=${kind}&pageSize=100`)
          .set(u.auth)
          .expect(200)
      ).body as {
        items: { amountMinor: number; categoryId: string | null }[];
        total: number;
        sum: { incomeMinor: number; expenseMinor: number };
      };
    const added = (rows: { amountMinor: number }[]) =>
      rows.reduce((n, r) => n + r.amountMinor, 0);

    const t = (await dashboard(u)).totals;
    const out = await list('spending');
    const into = await list('income');
    expect(t.expenseMinor).toBe(2_030_000);
    expect(added(out.items)).toBe(t.expenseMinor);
    expect(out.sum.expenseMinor).toBe(t.expenseMinor);
    expect(t.incomeMinor).toBe(5_100_000);
    expect(added(into.items)).toBe(t.incomeMinor);
    expect(into.sum.incomeMinor).toBe(t.incomeMinor);

    const investing = await list('investing');
    expect(investing.total).toBe(2);
    expect(investing.items.every((r) => r.categoryId === inv)).toBe(true);
    const transfers = await list('transfer');
    expect(transfers.total).toBe(2);
    expect(transfers.items.every((r) => r.categoryId === move)).toBe(true);

    await http()
      .get('/api/v1/transactions?kind=everything')
      .set(u.auth)
      .expect(400);
  });

  it('counts money put into investing as goal progress, and ignores transfers (10.4)', async () => {
    const u = await ctx.newUser();
    const items = await categories(u);
    const inc = byType(items, 'INCOME')[0].id;
    const inv = byType(items, 'INVESTING')[0].id;
    const move = byType(items, 'TRANSFER')[0].id;
    const goal = (
      await http()
        .post('/api/v1/goals')
        .set(u.auth)
        .send({ name: 'Fund', targetAmountMinor: 10_000_000 })
        .expect(201)
    ).body;
    await add(u, 'INCOME', 300_000, inc).expect(201);
    await add(u, 'EXPENSE', 100_000, inv).expect(201);
    await add(u, 'EXPENSE', 999_000, move).expect(201);
    const g = (
      await http().get(`/api/v1/goals/${goal.id}`).set(u.auth).expect(200)
    ).body;
    expect(g.progress.observedSurplusMinor).toBe(300_000);
  });

  it('does not report a lump-sum investment as spending in completeness (10.5)', async () => {
    const u = await ctx.newUser();
    const inv = byType(await categories(u), 'INVESTING')[0].id;
    await add(u, 'EXPENSE', 5_000_000, inv).expect(201);
    const c = (await dashboard(u)).completeness;
    expect(JSON.stringify(c)).not.toMatch(/5000000/);
  });

  describe('import (10.6)', () => {
    const SIGNED = {
      date: 0,
      description: 1,
      amountMode: 'signed',
      amount: 2,
      debit: null,
      credit: null,
      indicator: null,
      negativeMeans: 'out',
      dateFormat: 'YMD',
      reference: null,
    };

    it('lets a group go to Investments or Transfers, keeps it out of money out, and commits it', async () => {
      const u = await ctx.newUser();
      const items = await categories(u);
      const inv = byType(items, 'INVESTING')[0].id;
      const move = byType(items, 'TRANSFER')[0].id;
      const file = Buffer.from(
        [
          'Date,Description,Amount',
          '2026-11-01,SIP MONTHLY 111111,-5000.00',
          '2026-11-02,CARD BILL PAYMENT 222222,-3000.00',
          '2026-11-03,SALARY ACME,85000.00',
        ].join('\n') + '\n',
      );
      const up = await ctx.upload(u, file, 'a.csv').expect(201);
      const id = up.body.id as string;
      await http()
        .put(`/api/v1/imports/${id}/mapping`)
        .set(u.auth)
        .send({ mapping: SIGNED })
        .expect(200);
      const groups = (
        await http().get(`/api/v1/imports/${id}/groups`).set(u.auth).expect(200)
      ).body;
      const assign = (prefix: string, categoryId: string) => {
        const g = groups.items.find((x: { key: string }) =>
          x.key.startsWith(prefix),
        );
        return http()
          .post(`/api/v1/imports/${id}/groups/assign`)
          .set(u.auth)
          .send({ groupKey: g.key, direction: 'EXPENSE', categoryId })
          .expect(201);
      };
      await assign('sip monthly', inv);
      await assign('card bill payment', move);

      const pre = await http()
        .get(`/api/v1/imports/${id}/preview`)
        .set(u.auth)
        .expect(200);
      expect(pre.body.summary).toMatchObject({
        moneyInMinor: 8_500_000,
        moneyOutMinor: 0,
      });

      await http().post(`/api/v1/imports/${id}/commit`).set(u.auth).expect(200);
      const t = (
        await http()
          .get('/api/v1/dashboard?period=month&anchor=2026-11-15')
          .set(u.auth)
          .expect(200)
      ).body.totals;
      expect(t).toMatchObject({
        expenseMinor: 0,
        investedNetMinor: 500_000,
        movedBetweenAccountsMinor: 300_000,
      });
    });

    it('rejects an income category on a money-out group', async () => {
      const u = await ctx.newUser();
      const inc = byType(await categories(u), 'INCOME')[0].id;
      const file = Buffer.from(
        'Date,Description,Amount\n2026-11-01,SIP MONTHLY 111111,-5000.00\n',
      );
      const up = await ctx.upload(u, file, 'a.csv').expect(201);
      const id = up.body.id as string;
      await http()
        .put(`/api/v1/imports/${id}/mapping`)
        .set(u.auth)
        .send({ mapping: SIGNED })
        .expect(200);
      const groups = (
        await http().get(`/api/v1/imports/${id}/groups`).set(u.auth).expect(200)
      ).body;
      await http()
        .post(`/api/v1/imports/${id}/groups/assign`)
        .set(u.auth)
        .send({
          groupKey: groups.items[0].key,
          direction: 'EXPENSE',
          categoryId: inc,
        })
        .expect(400);
    });
  });
});
