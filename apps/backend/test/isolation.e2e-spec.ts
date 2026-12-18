/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument */
import { randomUUID } from 'node:crypto';
import { useTestDatabase } from './support/test-db';
import { bootApp, type TestUser } from './support/import-app';

const enabled = useTestDatabase();
const describeDb = enabled ? describe : describe.skip;

/**
 * Story 1.7: one person can never read, change or remove another person's
 * data, and a foreign id is "not found", never "forbidden". Every resource is
 * created by A and then attacked by B; B's own lists must stay free of A.
 */
describeDb('Data isolation across every resource (Story 1.7)', () => {
  jest.setTimeout(90_000);
  let ctx: Awaited<ReturnType<typeof bootApp>>;
  let a: TestUser;
  let b: TestUser;
  const ids: Record<string, string> = {};
  const http = () => ctx.http();

  beforeAll(async () => {
    ctx = await bootApp();
    a = await ctx.newUser();
    b = await ctx.newUser();

    const cat = await http()
      .post('/api/v1/categories')
      .set(a.auth)
      .send({ name: 'A-only', type: 'EXPENSE' })
      .expect(201);
    ids.category = cat.body.id;

    const txn = await http()
      .post('/api/v1/transactions')
      .set(a.auth)
      .send({
        amountMinor: 54321,
        direction: 'EXPENSE',
        categoryId: ids.category,
        note: 'a-secret-note',
        clientRequestId: randomUUID(),
      })
      .expect(201);
    ids.transaction = txn.body.id;

    const goal = await http()
      .post('/api/v1/goals')
      .set(a.auth)
      .send({ name: 'a-secret-goal', targetAmountMinor: 1_000_000 })
      .expect(201);
    ids.goal = goal.body.id;

    const obligation = await http()
      .post('/api/v1/declaration/obligations')
      .set(a.auth)
      .send({ name: 'a-secret-rent', amountMinor: 1_500_000 })
      .expect(201);
    ids.obligation = obligation.body.obligations.items[0].id;

    const csv = Buffer.from(
      'Date,Description,Amount\n2026-12-01,a-secret-row,100.00\n',
      'utf8',
    );
    const imp = await http()
      .post('/api/v1/imports')
      .set(a.auth)
      .attach('file', csv, 'a-secret.csv')
      .expect(201);
    ids.import = imp.body.id ?? imp.body.importId;
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  const notFound = (res: { status: number }) => expect(res.status).toBe(404);

  it('has a real record of each kind to attack', () => {
    for (const key of [
      'category',
      'transaction',
      'goal',
      'obligation',
      'import',
    ]) {
      expect(ids[key]).toBeTruthy();
    }
    expect(a.userId).not.toBe(b.userId);
  });

  describe('B cannot reach A by id (404, never 403)', () => {
    it('categories', async () => {
      notFound(
        await http()
          .patch(`/api/v1/categories/${ids.category}`)
          .set(b.auth)
          .send({ name: 'taken' }),
      );
      notFound(
        await http().delete(`/api/v1/categories/${ids.category}`).set(b.auth),
      );
    });

    it('transactions', async () => {
      notFound(
        await http()
          .patch(`/api/v1/transactions/${ids.transaction}`)
          .set(b.auth)
          .send({ note: 'hijacked' }),
      );
      notFound(
        await http()
          .delete(`/api/v1/transactions/${ids.transaction}`)
          .set(b.auth),
      );
      notFound(
        await http()
          .post(`/api/v1/transactions/${ids.transaction}/restore`)
          .set(b.auth),
      );
    });

    it('goals', async () => {
      notFound(await http().get(`/api/v1/goals/${ids.goal}`).set(b.auth));
      notFound(
        await http()
          .get(`/api/v1/goals/${ids.goal}/explore?changeMinor=1000`)
          .set(b.auth),
      );
      notFound(
        await http()
          .patch(`/api/v1/goals/${ids.goal}`)
          .set(b.auth)
          .send({ name: 'hijacked' }),
      );
      notFound(await http().delete(`/api/v1/goals/${ids.goal}`).set(b.auth));
    });

    it('declared obligations', async () => {
      notFound(
        await http()
          .patch(`/api/v1/declaration/obligations/${ids.obligation}`)
          .set(b.auth)
          .send({ name: 'hijacked' }),
      );
      notFound(
        await http()
          .delete(`/api/v1/declaration/obligations/${ids.obligation}`)
          .set(b.auth),
      );
    });

    it('imports', async () => {
      for (const path of ['', '/rows', '/groups', '/preview', '/reversal']) {
        notFound(
          await http().get(`/api/v1/imports/${ids.import}${path}`).set(b.auth),
        );
      }
      notFound(
        await http().delete(`/api/v1/imports/${ids.import}`).set(b.auth),
      );
    });
  });

  describe("B's own views stay free of A", () => {
    it('lists, totals and the export contain nothing of A', async () => {
      const txns = await http()
        .get('/api/v1/transactions')
        .set(b.auth)
        .expect(200);
      expect(txns.body.total).toBe(0);
      expect(txns.body.sum).toEqual({
        incomeMinor: 0,
        expenseMinor: 0,
        investedNetMinor: 0,
      });

      const goals = await http().get('/api/v1/goals').set(b.auth).expect(200);
      expect(JSON.stringify(goals.body)).not.toContain('a-secret-goal');

      const cats = await http()
        .get('/api/v1/categories')
        .set(b.auth)
        .expect(200);
      expect(JSON.stringify(cats.body)).not.toContain('A-only');

      const decl = await http()
        .get('/api/v1/declaration')
        .set(b.auth)
        .expect(200);
      expect(JSON.stringify(decl.body)).not.toContain('a-secret-rent');

      const imports = await http()
        .get('/api/v1/imports')
        .set(b.auth)
        .expect(200);
      expect(JSON.stringify(imports.body)).not.toContain('a-secret');

      const dash = await http()
        .get('/api/v1/dashboard?period=month')
        .set(b.auth)
        .expect(200);
      expect(dash.body.totals.expenseMinor).toBe(0);

      const exp = await http()
        .get('/api/v1/users/me/export')
        .set(b.auth)
        .expect(200);
      expect(JSON.stringify(exp.body)).not.toMatch(/a-secret|A-only/);
    });
  });

  describe('B cannot borrow A through a body or a query', () => {
    it("rejects a foreign category on B's own entry as not found", async () => {
      notFound(
        await http().post('/api/v1/transactions').set(b.auth).send({
          amountMinor: 100,
          direction: 'EXPENSE',
          categoryId: ids.category,
        }),
      );
    });

    it('ignores or rejects a userId supplied by the client', async () => {
      const res = await http()
        .post('/api/v1/transactions')
        .set(b.auth)
        .send({ amountMinor: 100, direction: 'EXPENSE', userId: a.userId });
      expect([400, 201]).toContain(res.status);
      if (res.status === 201) {
        const mine = await ctx.prisma.transaction.findUnique({
          where: { id: res.body.id },
        });
        expect(mine.userId).toBe(b.userId);
      }
      const q = await http()
        .get(`/api/v1/transactions?userId=${a.userId}`)
        .set(b.auth);
      expect([200, 400]).toContain(q.status);
      if (q.status === 200) {
        expect(JSON.stringify(q.body)).not.toContain('a-secret-note');
      }
    });
  });

  it('A still has everything after all of that', async () => {
    const txns = await http()
      .get('/api/v1/transactions')
      .set(a.auth)
      .expect(200);
    expect(txns.body.total).toBe(1);
    await http().get(`/api/v1/goals/${ids.goal}`).set(a.auth).expect(200);
    await http().get(`/api/v1/imports/${ids.import}`).set(a.auth).expect(200);
  });

  it('every protected route rejects a request with no session', async () => {
    for (const path of [
      '/api/v1/transactions',
      '/api/v1/categories',
      '/api/v1/goals',
      '/api/v1/imports',
      '/api/v1/declaration',
      '/api/v1/dashboard?period=month',
      '/api/v1/users/me/export',
    ]) {
      await http().get(path).expect(401);
    }
  });
});
