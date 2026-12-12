/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument */
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { UNDO_WINDOW_MS } from '../src/transactions/transactions.service';
import { useTestDatabase } from './support/test-db';

const enabled = useTestDatabase();
const describeDb = enabled ? describe : describe.skip;

const PASSWORD = 'Password1!x';

interface Tx {
  id: string;
  amountMinor: number;
  direction: 'EXPENSE' | 'INCOME';
  date: string;
  categoryId: string | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}
interface Listing {
  items: Tx[];
  page: number;
  pageSize: number;
  total: number;
  sum: { incomeMinor: number; expenseMinor: number; investedNetMinor: number };
}
interface Category {
  id: string;
  name: string;
  type: 'EXPENSE' | 'INCOME';
}

describeDb(
  'Transactions: edit, delete, search (e2e, real test database)',
  () => {
    jest.setTimeout(60_000);
    let app: INestApplication<App>;
    let prisma: any;

    const http = () => request(app.getHttpServer());

    async function newUser() {
      const email = `txm-e2e-${randomUUID()}@finpilot.test`;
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
      const cats = (
        await http().get('/api/v1/categories').set(auth).expect(200)
      ).body as { items: Category[] };
      const cat = (name: string, type: 'EXPENSE' | 'INCOME' = 'EXPENSE') =>
        cats.items.find((c) => c.name === name && c.type === type)!;
      return { userId: user.id as string, auth, cat };
    }

    type Auth = Record<string, string>;
    const add = async (auth: Auth, body: Record<string, unknown>) =>
      (
        await http()
          .post('/api/v1/transactions')
          .set(auth)
          .send({ direction: 'EXPENSE', ...body })
          .expect(201)
      ).body as Tx;

    const list = async (auth: Auth, query = '') =>
      (await http().get(`/api/v1/transactions${query}`).set(auth).expect(200))
        .body as Listing;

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

    describe('edit (Story 3.3)', () => {
      it('edits amount, date, category and note, and reads them back', async () => {
        const { auth, cat } = await newUser();
        const tx = await add(auth, { amountMinor: 1000, date: '2026-12-01' });

        const res = await http()
          .patch(`/api/v1/transactions/${tx.id}`)
          .set(auth)
          .send({
            amountMinor: 123456,
            date: '2026-11-30',
            categoryId: cat('Groceries').id,
            note: ' fixed ',
          })
          .expect(200);

        expect(res.body).toMatchObject({
          amountMinor: 123456,
          date: '2026-11-30',
          categoryId: cat('Groceries').id,
          note: 'fixed',
          direction: 'EXPENSE',
        });
        const l = await list(auth);
        expect(l.items[0].amountMinor).toBe(123456);
      });

      it('can clear the category and the note', async () => {
        const { auth, cat } = await newUser();
        const tx = await add(auth, {
          amountMinor: 100,
          categoryId: cat('Groceries').id,
          note: 'x',
        });
        const res = await http()
          .patch(`/api/v1/transactions/${tx.id}`)
          .set(auth)
          .send({ categoryId: null, note: '  ' })
          .expect(200);
        expect(res.body).toMatchObject({ categoryId: null, note: null });
      });

      it('keeps createdAt and advances updatedAt', async () => {
        const { auth } = await newUser();
        const tx = await add(auth, { amountMinor: 100 });
        await new Promise((r) => setTimeout(r, 15));
        const res = (
          await http()
            .patch(`/api/v1/transactions/${tx.id}`)
            .set(auth)
            .send({ amountMinor: 200 })
            .expect(200)
        ).body as Tx;
        expect(res.createdAt).toBe(tx.createdAt);
        expect(new Date(res.updatedAt).getTime()).toBeGreaterThan(
          new Date(tx.updatedAt).getTime(),
        );
      });

      it('rejects a direction change at the API', async () => {
        const { auth } = await newUser();
        const tx = await add(auth, { amountMinor: 100 });
        await http()
          .patch(`/api/v1/transactions/${tx.id}`)
          .set(auth)
          .send({ direction: 'INCOME' })
          .expect(400);
        expect((await list(auth)).items[0].direction).toBe('EXPENSE');
      });

      it('applies the creation rules on edit', async () => {
        const { auth, cat } = await newUser();
        const tx = await add(auth, { amountMinor: 100 });
        const patch = (body: object) =>
          http().patch(`/api/v1/transactions/${tx.id}`).set(auth).send(body);

        await patch({ amountMinor: 0 }).expect(400);
        await patch({ amountMinor: -5 }).expect(400);
        await patch({ amountMinor: 1.5 }).expect(400);
        await patch({ date: '2999-01-01' }).expect(400);
        await patch({ note: 'x'.repeat(201) }).expect(400);
        await patch({ categoryId: cat('Salary', 'INCOME').id }).expect(400);
        await patch({ categoryId: randomUUID() }).expect(404);
        expect((await list(auth)).items[0].amountMinor).toBe(100);
      });

      it('moves an entry between periods when the date changes', async () => {
        const { auth } = await newUser();
        const tx = await add(auth, { amountMinor: 5000, date: '2026-12-01' });
        const inDec = '?from=2026-12-01&to=2026-12-31';
        const inNov = '?from=2026-11-01&to=2026-11-30';
        expect((await list(auth, inDec)).sum.expenseMinor).toBe(5000);

        await http()
          .patch(`/api/v1/transactions/${tx.id}`)
          .set(auth)
          .send({ date: '2026-11-30' })
          .expect(200);

        expect((await list(auth, inDec)).sum.expenseMinor).toBe(0);
        expect((await list(auth, inNov)).sum.expenseMinor).toBe(5000);
      });

      it('returns not-found for another user’s, a deleted and an unknown entry', async () => {
        const a = await newUser();
        const b = await newUser();
        const tx = await add(a.auth, { amountMinor: 100 });
        const gone = await add(a.auth, { amountMinor: 100 });
        await http().delete(`/api/v1/transactions/${gone.id}`).set(a.auth);

        for (const id of [tx.id, gone.id, randomUUID()]) {
          const who = id === tx.id ? b.auth : a.auth;
          await http()
            .patch(`/api/v1/transactions/${id}`)
            .set(who)
            .send({ amountMinor: 5 })
            .expect(404);
        }
        expect(
          (await list(a.auth)).items.find((t) => t.id === tx.id)!.amountMinor,
        ).toBe(100);
      });
    });

    describe('delete and undo (Story 3.4)', () => {
      it('removes the entry from the list and the totals', async () => {
        const { auth } = await newUser();
        const keep = await add(auth, { amountMinor: 700 });
        const doomed = await add(auth, { amountMinor: 300 });
        expect((await list(auth)).sum.expenseMinor).toBe(1000);

        const res = await http()
          .delete(`/api/v1/transactions/${doomed.id}`)
          .set(auth)
          .expect(200);
        expect(res.body).toMatchObject({ deleted: true, id: doomed.id });
        expect(new Date(res.body.undoUntil).getTime()).toBeGreaterThan(
          Date.now(),
        );

        const l = await list(auth);
        expect(l.items.map((t) => t.id)).toEqual([keep.id]);
        expect(l.sum.expenseMinor).toBe(700);
        expect(l.total).toBe(1);
      });

      it('is a soft delete: the row is kept with deleted_at set', async () => {
        const { auth, userId } = await newUser();
        const tx = await add(auth, { amountMinor: 100 });
        await http()
          .delete(`/api/v1/transactions/${tx.id}`)
          .set(auth)
          .expect(200);
        const row = await prisma.transaction.findUnique({
          where: { id: tx.id },
        });
        expect(row.deletedAt).not.toBeNull();
        expect(row.userId).toBe(userId);
      });

      it('restores the entry exactly within the window', async () => {
        const { auth, cat } = await newUser();
        const tx = await add(auth, {
          amountMinor: 4242,
          date: '2026-10-05',
          categoryId: cat('Travel').id,
          note: 'train',
        });
        await http()
          .delete(`/api/v1/transactions/${tx.id}`)
          .set(auth)
          .expect(200);
        const res = await http()
          .post(`/api/v1/transactions/${tx.id}/restore`)
          .set(auth)
          .expect(201);
        // Restoring is a write, so updatedAt moves; everything else is as it was.
        expect({ ...res.body, updatedAt: tx.updatedAt }).toEqual(tx);
        expect((await list(auth)).total).toBe(1);
      });

      it('says clearly when the undo window has passed', async () => {
        const { auth } = await newUser();
        const tx = await add(auth, { amountMinor: 100 });
        await http()
          .delete(`/api/v1/transactions/${tx.id}`)
          .set(auth)
          .expect(200);
        await prisma.transaction.update({
          where: { id: tx.id },
          data: { deletedAt: new Date(Date.now() - UNDO_WINDOW_MS - 1000) },
        });
        const res = await http()
          .post(`/api/v1/transactions/${tx.id}/restore`)
          .set(auth)
          .expect(410);
        expect(JSON.stringify(res.body)).toContain('time to undo');
        expect((await list(auth)).total).toBe(0);
      });

      it('returns not-found for another user’s entry, on delete and restore', async () => {
        const a = await newUser();
        const b = await newUser();
        const tx = await add(a.auth, { amountMinor: 100 });
        await http()
          .delete(`/api/v1/transactions/${tx.id}`)
          .set(b.auth)
          .expect(404);
        await http()
          .delete(`/api/v1/transactions/${tx.id}`)
          .set(a.auth)
          .expect(200);
        await http()
          .post(`/api/v1/transactions/${tx.id}/restore`)
          .set(b.auth)
          .expect(404);
        // Deleting twice, or restoring something never deleted, is not found.
        await http()
          .delete(`/api/v1/transactions/${tx.id}`)
          .set(a.auth)
          .expect(404);
        const live = await add(a.auth, { amountMinor: 100 });
        await http()
          .post(`/api/v1/transactions/${live.id}/restore`)
          .set(a.auth)
          .expect(404);
      });

      it('leaves a correct empty state after deleting the last entry in a period', async () => {
        const { auth } = await newUser();
        const tx = await add(auth, { amountMinor: 900, date: '2026-09-10' });
        await http()
          .delete(`/api/v1/transactions/${tx.id}`)
          .set(auth)
          .expect(200);
        const l = await list(auth, '?from=2026-09-01&to=2026-09-30');
        expect(l).toMatchObject({
          total: 0,
          items: [],
          sum: { incomeMinor: 0, expenseMinor: 0, investedNetMinor: 0 },
        });
      });
    });

    describe('browse, search and filter (Story 3.5)', () => {
      async function seed() {
        const u = await newUser();
        const g = u.cat('Groceries').id;
        const t = u.cat('Travel').id;
        const sal = u.cat('Salary', 'INCOME').id;
        await add(u.auth, {
          amountMinor: 1000,
          date: '2026-12-01',
          categoryId: g,
          note: 'Milk and Eggs',
        });
        await add(u.auth, {
          amountMinor: 2500,
          date: '2026-12-05',
          categoryId: t,
          note: 'cab to airport',
        });
        await add(u.auth, { amountMinor: 4000, date: '2026-12-05' });
        await add(u.auth, {
          amountMinor: 900000,
          date: '2026-12-01',
          direction: 'INCOME',
          categoryId: sal,
          note: 'December salary',
        });
        await add(u.auth, {
          amountMinor: 700,
          date: '2026-11-30',
          note: '100% juice_box',
        });
        return { ...u, g, t, sal };
      }

      it('returns only the requesting user’s transactions', async () => {
        const a = await seed();
        const b = await newUser();
        expect((await list(a.auth)).total).toBe(5);
        expect((await list(b.auth)).total).toBe(0);
        // Naming another user's category as a filter reveals nothing.
        expect((await list(b.auth, `?categoryId=${a.g}`)).total).toBe(0);
      });

      it('treats the date range as inclusive at both ends', async () => {
        const { auth } = await seed();
        expect((await list(auth, '?from=2026-12-01&to=2026-12-01')).total).toBe(
          2,
        );
        expect((await list(auth, '?from=2026-12-05&to=2026-12-05')).total).toBe(
          2,
        );
        expect((await list(auth, '?from=2026-11-30&to=2026-12-01')).total).toBe(
          3,
        );
        expect((await list(auth, '?from=2026-12-02')).total).toBe(2);
        expect((await list(auth, '?to=2026-11-30')).total).toBe(1);
      });

      it('rejects an end date before the start date and malformed dates', async () => {
        const { auth } = await newUser();
        const res = await http()
          .get('/api/v1/transactions?from=2026-12-05&to=2026-12-01')
          .set(auth)
          .expect(400);
        expect(JSON.stringify(res.body)).toContain('after the end date');
        await http()
          .get('/api/v1/transactions?from=2026-02-30')
          .set(auth)
          .expect(400);
        await http()
          .get('/api/v1/transactions?from=yesterday')
          .set(auth)
          .expect(400);
      });

      it('filters by direction', async () => {
        const { auth } = await seed();
        expect((await list(auth, '?direction=INCOME')).total).toBe(1);
        expect((await list(auth, '?direction=EXPENSE')).total).toBe(4);
        await http()
          .get('/api/v1/transactions?direction=NOPE')
          .set(auth)
          .expect(400);
      });

      it('filters by category, and uncategorised as its own value', async () => {
        const { auth, g } = await seed();
        expect((await list(auth, `?categoryId=${g}`)).total).toBe(1);
        const un = await list(auth, '?uncategorised=true&direction=EXPENSE');
        expect(un.total).toBe(2);
        expect(un.items.every((t) => t.categoryId === null)).toBe(true);
        await http()
          .get(`/api/v1/transactions?categoryId=${g}&uncategorised=true`)
          .set(auth)
          .expect(400);
      });

      it('degrades cleanly for a category that no longer exists', async () => {
        const { auth } = await seed();
        const l = await list(auth, `?categoryId=${randomUUID()}`);
        expect(l).toMatchObject({ total: 0, items: [] });
      });

      it('filters by amount range, inclusive', async () => {
        const { auth } = await seed();
        expect(
          (await list(auth, '?minAmountMinor=1000&maxAmountMinor=2500')).total,
        ).toBe(2);
        expect((await list(auth, '?minAmountMinor=4000')).total).toBe(2);
        expect((await list(auth, '?maxAmountMinor=700')).total).toBe(1);
        await http()
          .get('/api/v1/transactions?minAmountMinor=500&maxAmountMinor=100')
          .set(auth)
          .expect(400);
      });

      it('searches notes: partial, case-insensitive, wildcards literal', async () => {
        const { auth } = await seed();
        expect((await list(auth, '?q=milk')).total).toBe(1);
        expect((await list(auth, '?q=EGG')).total).toBe(1);
        expect((await list(auth, '?q=air')).total).toBe(1);
        expect((await list(auth, '?q=nothing-like-this')).total).toBe(0);
        // LIKE wildcards in the search text match themselves, not everything.
        expect((await list(auth, `?q=${encodeURIComponent('%')}`)).total).toBe(
          1,
        );
        expect((await list(auth, `?q=${encodeURIComponent('_')}`)).total).toBe(
          1,
        );
        expect(
          (
            await list(
              auth,
              `?q=${encodeURIComponent("'; drop table transactions;--")}`,
            )
          ).total,
        ).toBe(0);
        expect((await list(auth)).total).toBe(5);
      });

      it('combines filters', async () => {
        const { auth, g } = await seed();
        const l = await list(
          auth,
          `?direction=EXPENSE&from=2026-12-01&to=2026-12-31&categoryId=${g}&q=milk&minAmountMinor=500`,
        );
        expect(l.total).toBe(1);
        expect(l.items[0].note).toBe('Milk and Eggs');
        expect(
          (await list(auth, `?categoryId=${g}&from=2026-12-02`)).total,
        ).toBe(0);
      });

      it('returns sums that match the filtered set exactly, per direction', async () => {
        const { auth } = await seed();
        expect((await list(auth)).sum).toEqual({
          incomeMinor: 900000,
          expenseMinor: 1000 + 2500 + 4000 + 700,
          investedNetMinor: 0,
        });
        expect(
          (await list(auth, '?from=2026-12-05&to=2026-12-05')).sum,
        ).toEqual({
          incomeMinor: 0,
          expenseMinor: 6500,
          investedNetMinor: 0,
        });
      });

      it('sums over the whole filtered set, not just the page', async () => {
        const { auth, userId } = await newUser();
        await prisma.transaction.createMany({
          data: Array.from({ length: 120 }, () => ({
            userId,
            direction: 'EXPENSE',
            amountMinor: 10n,
            txnDate: new Date('2026-12-01'),
          })),
        });
        const l = await list(auth, '?pageSize=10');
        expect(l.items).toHaveLength(10);
        expect(l.total).toBe(120);
        expect(l.sum.expenseMinor).toBe(1200);
      });

      it('sorts by date and amount, in both directions', async () => {
        const { auth } = await seed();
        const amounts = async (sort: string) =>
          (await list(auth, `?sort=${sort}&direction=EXPENSE`)).items.map(
            (t) => t.amountMinor,
          );
        expect(await amounts('amount_desc')).toEqual([4000, 2500, 1000, 700]);
        expect(await amounts('amount_asc')).toEqual([700, 1000, 2500, 4000]);
        const dates = async (sort: string) =>
          (await list(auth, `?sort=${sort}`)).items.map((t) => t.date);
        const desc = await dates('date_desc');
        expect(desc).toEqual([...desc].sort().reverse());
        expect(await dates('date_asc')).toEqual([...desc].reverse());
        await http()
          .get('/api/v1/transactions?sort=random')
          .set(auth)
          .expect(400);
      });

      it('pages a filtered set without skipping or repeating, for every sort', async () => {
        const { auth, userId } = await newUser();
        await prisma.transaction.createMany({
          data: Array.from({ length: 23 }, (_, i) => ({
            userId,
            direction: 'EXPENSE',
            amountMinor: BigInt(100 + (i % 3)),
            txnDate: new Date('2026-12-01'),
          })),
        });
        for (const sort of [
          'date_desc',
          'date_asc',
          'amount_desc',
          'amount_asc',
        ]) {
          const seen: string[] = [];
          for (const page of [1, 2, 3]) {
            seen.push(
              ...(
                await list(
                  auth,
                  `?sort=${sort}&page=${page}&pageSize=10&from=2026-12-01`,
                )
              ).items.map((t) => t.id),
            );
          }
          expect(seen).toHaveLength(23);
          expect(new Set(seen).size).toBe(23);
        }
      });

      it('never includes deleted entries in rows, totals or sums', async () => {
        const { auth } = await seed();
        const all = await list(auth);
        const victim = all.items.find((t) => t.amountMinor === 4000)!;
        await http()
          .delete(`/api/v1/transactions/${victim.id}`)
          .set(auth)
          .expect(200);
        const l = await list(auth);
        expect(l.total).toBe(4);
        expect(l.sum.expenseMinor).toBe(1000 + 2500 + 700);
        expect(
          (await list(auth, '?uncategorised=true&direction=EXPENSE')).total,
        ).toBe(1);
      });
    });
  },
);
