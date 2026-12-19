/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { useTestDatabase } from './support/test-db';
import { bootApp, TestUser } from './support/import-app';

const enabled = useTestDatabase();
const describeDb = enabled ? describe : describe.skip;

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

const csv = (...lines: string[]) =>
  Buffer.from(['Date,Description,Amount', ...lines].join('\n') + '\n');

const FILE = csv(
  '2026-11-01,UPI-ZOMATO-111111111111,-450.00',
  '2026-11-02,AMAZON PAY INDIA REF8827412,-1299.50',
  '2026-11-03,SALARY ACME,85000.00',
  '2026-11-04,Opening balance,0.00',
  '2026-11-05,Coffee,-12.345',
);

describeDb(
  'Import: preview, commit, history, reversal (Stories 5.7, 5.8)',
  () => {
    jest.setTimeout(120_000);
    let ctx: Awaited<ReturnType<typeof bootApp>>;
    const http = () => ctx.http();

    beforeAll(async () => {
      ctx = await bootApp();
    });
    afterAll(async () => {
      await ctx?.app.close();
    });

    async function staged(u: TestUser, file: Buffer, name = 'a.csv') {
      const up = await ctx.upload(u, file, name).expect(201);
      await http()
        .put(`/api/v1/imports/${up.body.id}/mapping`)
        .set(u.auth)
        .send({ mapping: SIGNED })
        .expect(200);
      return up.body.id as string;
    }
    const commit = (u: TestUser, id: string) =>
      http().post(`/api/v1/imports/${id}/commit`).set(u.auth);
    const live = (u: TestUser) =>
      ctx.prisma.transaction.count({
        where: { userId: u.userId, deletedAt: null },
      });
    const txns = async (u: TestUser) =>
      (
        await http()
          .get('/api/v1/transactions?pageSize=100')
          .set(u.auth)
          .expect(200)
      ).body;
    const category = async (u: TestUser, name: string, type = 'EXPENSE') =>
      (
        await http()
          .post('/api/v1/categories')
          .set(u.auth)
          .send({ name, type })
          .expect(201)
      ).body.id as string;

    describe('5.7 preview and commit', () => {
      it('writes nothing before commit, previews the totals, and matches them on commit', async () => {
        const u = await ctx.newUser();
        const id = await staged(u, FILE);
        const food = await category(u, 'Takeaway');
        const groups = (
          await http().get(`/api/v1/imports/${id}/groups`).set(u.auth)
        ).body;
        const z = groups.items.find((g: { key: string }) =>
          g.key.startsWith('upi zomato'),
        );
        await http()
          .post(`/api/v1/imports/${id}/groups/assign`)
          .set(u.auth)
          .send({ groupKey: z.key, direction: 'EXPENSE', categoryId: food })
          .expect(201);

        expect(await live(u)).toBe(0);
        const pre = await http()
          .get(`/api/v1/imports/${id}/preview`)
          .set(u.auth)
          .expect(200);
        expect(await live(u)).toBe(0);
        expect(pre.body.summary).toMatchObject({
          total: 5,
          toImport: 3,
          skippedDuplicates: 0,
          excluded: 1,
          needsAttention: 1,
          uncategorised: 2,
          moneyInMinor: 8500000,
          moneyOutMinor: 45000 + 129950,
          dateFrom: '2026-11-01',
          dateTo: '2026-11-03',
        });
        // The full list is inspectable, not just the summary.
        expect(pre.body.rows.items).toHaveLength(3);
        expect(
          (await http().get(`/api/v1/imports/${id}`).set(u.auth)).body.status,
        ).toBe('PREVIEWED');

        const res = await commit(u, id).expect(200);
        expect(res.body).toMatchObject({
          imported: 3,
          toImport: 3,
          excluded: 1,
          needsAttention: 1,
          uncategorised: 2,
          moneyInMinor: 8500000,
          moneyOutMinor: 174950,
        });

        const list = await txns(u);
        expect(list.total).toBe(3);
        // Every imported entry is marked and linked to its session.
        expect(
          list.items.every((t: { importId: string }) => t.importId === id),
        ).toBe(true);
        const withCat = list.items.filter(
          (t: { categoryId: string | null }) => t.categoryId === food,
        );
        expect(withCat).toHaveLength(1);
        expect(list.sum).toEqual({
          incomeMinor: 8500000,
          expenseMinor: 174950,
          investedNetMinor: 0,
        });

        const rows = await ctx.prisma.importRow.findMany({
          where: { importId: id, transactionId: { not: null } },
        });
        expect(rows).toHaveLength(3);
        const done = await http()
          .get(`/api/v1/imports/${id}`)
          .set(u.auth)
          .expect(200);
        expect(done.body).toMatchObject({
          status: 'COMMITTED',
          result: { imported: 3 },
        });
      });

      it('is atomic: an induced mid-commit failure leaves no partial state', async () => {
        const u = await ctx.newUser();
        const id = await staged(
          u,
          csv(
            '2026-11-01,Alpha,-10',
            '2026-11-02,Beta,-20',
            '2026-11-03,Gamma,-30',
          ),
        );
        const third = await ctx.prisma.importRow.findFirst({
          where: { importId: id, position: 3 },
        });
        // A transaction already holds the id the third row would take.
        await ctx.prisma.transaction.create({
          data: {
            id: third.id,
            userId: u.userId,
            direction: 'EXPENSE',
            amountMinor: 100n,
            txnDate: new Date('2026-11-09'),
          },
        });
        const res = await commit(u, id).expect(500);
        expect(JSON.stringify(res.body)).not.toMatch(
          /unique|constraint|prisma|stack|P2002/i,
        );
        expect(res.body.error.message).toMatch(/Nothing was added/);
        expect(await live(u)).toBe(1);
        const after = await http()
          .get(`/api/v1/imports/${id}`)
          .set(u.auth)
          .expect(200);
        expect(['MAPPED', 'PREVIEWED']).toContain(after.body.status);
        expect(
          await ctx.prisma.transaction.count({ where: { importId: id } }),
        ).toBe(0);
        expect(
          await ctx.prisma.importRow.count({
            where: { importId: id, transactionId: { not: null } },
          }),
        ).toBe(0);
      });

      it('produces one result from a double commit, sequential or simultaneous', async () => {
        const u = await ctx.newUser();
        const id = await staged(
          u,
          csv('2026-11-01,Alpha,-10', '2026-11-02,Beta,-20'),
        );
        const [a, b] = await Promise.all([commit(u, id), commit(u, id)]);
        expect([a.status, b.status].sort()).toEqual([200, 409]);
        expect(await live(u)).toBe(2);
        const third = await commit(u, id).expect(409);
        expect(third.body.error.message).toMatch(/already been added/);
        expect(await live(u)).toBe(2);
      });

      it('will not commit before the columns are confirmed', async () => {
        const u = await ctx.newUser();
        const up = await ctx
          .upload(u, csv('2026-11-01,Alpha,-10'), 'a.csv')
          .expect(201);
        await commit(u, up.body.id).expect(400);
        await http()
          .get(`/api/v1/imports/${up.body.id}/preview`)
          .set(u.auth)
          .expect(400);
      });

      it('leaves uncategorised rows importable and not treated as incomplete', async () => {
        const u = await ctx.newUser();
        const id = await staged(u, csv('2026-11-01,Alpha,-10'));
        const res = await commit(u, id).expect(200);
        expect(res.body).toMatchObject({ imported: 1, uncategorised: 1 });
        expect((await txns(u)).items[0].categoryId).toBeNull();
      });

      it('adds nothing for an exact re-import and says so plainly', async () => {
        const u = await ctx.newUser();
        const file = csv('2026-11-01,Alpha,-10', '2026-11-02,Beta,-20');
        const first = await staged(u, file);
        await commit(u, first).expect(200);
        const again = await staged(u, file, 'again.csv');
        const pre = await http()
          .get(`/api/v1/imports/${again}/preview`)
          .set(u.auth)
          .expect(200);
        expect(pre.body.summary).toMatchObject({
          toImport: 0,
          skippedDuplicates: 2,
        });
        const res = await commit(u, again).expect(200);
        expect(res.body).toMatchObject({ imported: 0, skippedDuplicates: 2 });
        expect(await live(u)).toBe(2);
      });

      it('imports only the new part of a partly overlapping file', async () => {
        const u = await ctx.newUser();
        const first = await staged(
          u,
          csv('2026-11-01,Alpha,-10', '2026-11-02,Beta,-20'),
        );
        await commit(u, first).expect(200);
        const second = await staged(
          u,
          csv('2026-11-02,Beta,-20', '2026-11-03,Gamma,-30'),
          'b.csv',
        );
        const res = await commit(u, second).expect(200);
        expect(res.body).toMatchObject({ imported: 1, skippedDuplicates: 1 });
        expect(await live(u)).toBe(3);
      });

      it('still matches an imported entry after the person edited it', async () => {
        const u = await ctx.newUser();
        const file = csv('2026-11-01,UPI-ZOMATO-111111111111,-450.00');
        const first = await staged(u, file);
        await commit(u, first).expect(200);
        const t = (await txns(u)).items[0];
        await http()
          .patch(`/api/v1/transactions/${t.id}`)
          .set(u.auth)
          .send({ amountMinor: 99900, date: '2026-11-20', note: 'Dinner out' })
          .expect(200);
        const again = await staged(u, file, 'again.csv');
        const rows = (
          await http().get(`/api/v1/imports/${again}/rows`).set(u.auth)
        ).body;
        expect(rows.items[0].status).toBe('SUSPECTED_DUPLICATE');
        expect(rows.items[0].duplicate.existing.id).toBe(t.id);
      });

      it('commits a large file in one atomic step', async () => {
        const u = await ctx.newUser();
        const lines = Array.from(
          { length: 4000 },
          (_, i) =>
            `2026-11-${String((i % 27) + 1).padStart(2, '0')},Shop ${i} item,-${10 + Math.floor(i / 100)}.${String(i % 100).padStart(2, '0')}`,
        );
        const id = await staged(u, csv(...lines));
        const res = await commit(u, id).expect(200);
        expect(res.body.imported).toBe(4000);
        expect(await live(u)).toBe(4000);
      });
    });

    describe('5.8 history and reversal', () => {
      it('lists past imports with date, file name, row count and date range, scoped to the user', async () => {
        const a = await ctx.newUser();
        const b = await ctx.newUser();
        const id = await staged(
          a,
          csv('2026-11-01,Alpha,-10', '2026-11-09,Beta,-20'),
          'november.csv',
        );
        await commit(a, id).expect(200);
        const list = await http()
          .get('/api/v1/imports')
          .set(a.auth)
          .expect(200);
        expect(list.body.items[0]).toMatchObject({
          fileName: 'november.csv',
          status: 'COMMITTED',
          dateRange: { from: '2026-11-01', to: '2026-11-09' },
          result: { imported: 2 },
        });
        expect(list.body.items[0].committedAt).toBeTruthy();
        expect(
          (await http().get('/api/v1/imports').set(b.auth).expect(200)).body
            .items,
        ).toEqual([]);
      });

      it('removes exactly the entries of that import and updates the figures', async () => {
        const u = await ctx.newUser();
        await http()
          .post('/api/v1/transactions')
          .set(u.auth)
          .send({
            amountMinor: 5000,
            direction: 'EXPENSE',
            date: '2026-11-10',
            note: 'By hand',
          })
          .expect(201);
        const id = await staged(
          u,
          csv('2026-11-01,Alpha,-10', '2026-11-02,Beta,-20'),
        );
        await commit(u, id).expect(200);
        expect((await txns(u)).sum.expenseMinor).toBe(5000 + 1000 + 2000);

        const pre = await http()
          .get(`/api/v1/imports/${id}/reversal`)
          .set(u.auth)
          .expect(200);
        expect(pre.body).toMatchObject({
          willRemove: 2,
          editedCount: 0,
          canReverse: true,
        });
        const res = await http()
          .post(`/api/v1/imports/${id}/reverse`)
          .set(u.auth)
          .send({})
          .expect(200);
        expect(res.body).toMatchObject({ removed: 2, alreadyReversed: false });

        const after = await txns(u);
        expect(after.total).toBe(1);
        expect(after.items[0].note).toBe('By hand');
        expect(after.sum.expenseMinor).toBe(5000);
        const imp = await http()
          .get(`/api/v1/imports/${id}`)
          .set(u.auth)
          .expect(200);
        expect(imp.body.status).toBe('REVERSED');
      });

      it('does not let undo bring back an entry that was removed by reversing its import (QA D2)', async () => {
        const u = await ctx.newUser();
        const id = await staged(
          u,
          csv('2026-11-01,Alpha,-10', '2026-11-02,Beta,-20'),
        );
        await commit(u, id).expect(200);
        const rowIds = (await txns(u)).items.map((t: { id: string }) => t.id);
        expect(rowIds).toHaveLength(2);

        await http()
          .post(`/api/v1/imports/${id}/reverse`)
          .set(u.auth)
          .send({})
          .expect(200);
        expect(await live(u)).toBe(0);

        const res = await http()
          .post(`/api/v1/transactions/${rowIds[0]}/restore`)
          .set(u.auth)
          .expect(409);
        expect(res.body.error.code).toBe('CONFLICT');
        expect(await live(u)).toBe(0);
      });

      it('still lets undo restore an imported entry the person deleted themselves', async () => {
        const u = await ctx.newUser();
        const id = await staged(u, csv('2026-11-01,Alpha,-10'));
        await commit(u, id).expect(200);
        const [row] = (await txns(u)).items;

        await http()
          .delete(`/api/v1/transactions/${row.id}`)
          .set(u.auth)
          .expect((r) => expect([200, 204]).toContain(r.status));
        await http()
          .post(`/api/v1/transactions/${row.id}/restore`)
          .set(u.auth)
          .expect(201);
        expect(await live(u)).toBe(1);
      });

      it('identifies entries edited since the import and needs confirmation before removing them', async () => {
        const u = await ctx.newUser();
        const id = await staged(
          u,
          csv('2026-11-01,Alpha,-10', '2026-11-02,Beta,-20'),
        );
        await commit(u, id).expect(200);
        const first = (await txns(u)).items[0];
        await http()
          .patch(`/api/v1/transactions/${first.id}`)
          .set(u.auth)
          .send({ note: 'My own note' })
          .expect(200);

        const pre = await http()
          .get(`/api/v1/imports/${id}/reversal`)
          .set(u.auth)
          .expect(200);
        expect(pre.body.editedCount).toBe(1);
        expect(pre.body.edited[0]).toMatchObject({
          id: first.id,
          description: 'My own note',
        });

        const refused = await http()
          .post(`/api/v1/imports/${id}/reverse`)
          .set(u.auth)
          .send({})
          .expect(409);
        expect(refused.body.error.message).toMatch(/edited since the import/);
        // The refusal rolled back completely: still committed, nothing removed.
        expect(
          (await http().get(`/api/v1/imports/${id}`).set(u.auth)).body.status,
        ).toBe('COMMITTED');
        expect(await live(u)).toBe(2);

        const ok = await http()
          .post(`/api/v1/imports/${id}/reverse`)
          .set(u.auth)
          .send({ acknowledgeEdited: true })
          .expect(200);
        expect(ok.body).toMatchObject({ removed: 2, editedRemoved: 1 });
        expect(await live(u)).toBe(0);
      });

      it('removes only the right entries when a later import added similar rows', async () => {
        const u = await ctx.newUser();
        const file = csv('2026-11-01,Alpha,-10', '2026-11-02,Beta,-20');
        const a = await staged(u, file, 'a.csv');
        await commit(u, a).expect(200);
        const b = await staged(u, file, 'b.csv');
        await http()
          .post(`/api/v1/imports/${b}/duplicates/bulk`)
          .set(u.auth)
          .send({ action: 'add_all' })
          .expect(201);
        await commit(u, b).expect(200);
        expect(await live(u)).toBe(4);

        await http()
          .post(`/api/v1/imports/${a}/reverse`)
          .set(u.auth)
          .send({})
          .expect(200);
        expect(await live(u)).toBe(2);
        expect(
          await ctx.prisma.transaction.count({
            where: { importId: b, deletedAt: null },
          }),
        ).toBe(2);
      });

      it('reports a second reversal clearly rather than erroring', async () => {
        const u = await ctx.newUser();
        const id = await staged(u, csv('2026-11-01,Alpha,-10'));
        await commit(u, id).expect(200);
        await http()
          .post(`/api/v1/imports/${id}/reverse`)
          .set(u.auth)
          .send({})
          .expect(200);
        const again = await http()
          .post(`/api/v1/imports/${id}/reverse`)
          .set(u.auth)
          .send({})
          .expect(200);
        expect(again.body).toMatchObject({ alreadyReversed: true, removed: 0 });
        const pre = await http()
          .get(`/api/v1/imports/${id}/reversal`)
          .set(u.auth)
          .expect(200);
        expect(pre.body).toMatchObject({
          alreadyReversed: true,
          canReverse: false,
        });
      });

      it('does not count entries the person already deleted, and cannot be committed again once undone', async () => {
        const u = await ctx.newUser();
        const id = await staged(
          u,
          csv('2026-11-01,Alpha,-10', '2026-11-02,Beta,-20'),
        );
        await commit(u, id).expect(200);
        const t = (await txns(u)).items[0];
        await http()
          .delete(`/api/v1/transactions/${t.id}`)
          .set(u.auth)
          .expect(200);
        const pre = await http()
          .get(`/api/v1/imports/${id}/reversal`)
          .set(u.auth)
          .expect(200);
        expect(pre.body.willRemove).toBe(1);
        await http()
          .post(`/api/v1/imports/${id}/reverse`)
          .set(u.auth)
          .send({})
          .expect(200);
        await commit(u, id).expect(409);
      });

      it('refuses to undo an import that was never added', async () => {
        const u = await ctx.newUser();
        const id = await staged(u, csv('2026-11-01,Alpha,-10'));
        await http()
          .post(`/api/v1/imports/${id}/reverse`)
          .set(u.auth)
          .send({})
          .expect(409);
      });
    });

    describe('1.7 isolation', () => {
      it('hides preview, commit, reversal and history of other users', async () => {
        const a = await ctx.newUser();
        const b = await ctx.newUser();
        const id = await staged(a, csv('2026-11-01,Alpha,-10'));
        await http()
          .get(`/api/v1/imports/${id}/preview`)
          .set(b.auth)
          .expect(404);
        await commit(b, id).expect(404);
        await commit(a, id).expect(200);
        await http()
          .get(`/api/v1/imports/${id}/reversal`)
          .set(b.auth)
          .expect(404);
        await http()
          .post(`/api/v1/imports/${id}/reverse`)
          .set(b.auth)
          .send({})
          .expect(404);
        expect(await live(a)).toBe(1);
        expect(await live(b)).toBe(0);
      });
    });
  },
);
