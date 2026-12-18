import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { useTestDatabase } from './support/test-db';

const enabled = useTestDatabase();
const describeDb = enabled ? describe : describe.skip;

const PASSWORD = 'Password1!x';

interface Category {
  id: string;
  name: string;
  type: 'EXPENSE' | 'INCOME' | 'INVESTING' | 'TRANSFER';
  isDefault: boolean;
  transactionCount: number;
}
interface Listing {
  items: Category[];
  uncategorisedCount: number;
}

describeDb('Categories (e2e, real test database)', () => {
  jest.setTimeout(60_000);
  let app: INestApplication<App>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let prisma: any;

  const http = () => request(app.getHttpServer());

  async function newUser() {
    const email = `cat-e2e-${randomUUID()}@finpilot.test`;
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
    return {
      email,
      userId: user.id as string,
      auth: { Authorization: `Bearer ${accessToken}` },
    };
  }

  const list = async (auth: Record<string, string>) =>
    (await http().get('/api/v1/categories').set(auth).expect(200))
      .body as Listing;

  const byName = (l: Listing, name: string, type = 'EXPENSE') =>
    l.items.find((c) => c.name === name && c.type === type)!;

  async function addTransactions(
    userId: string,
    categoryId: string | null,
    n: number,
    deleted = false,
  ) {
    await prisma.transaction.createMany({
      data: Array.from({ length: n }, () => ({
        userId,
        categoryId,
        direction: 'EXPENSE',
        amountMinor: 10000n,
        txnDate: new Date('2026-12-01'),
        deletedAt: deleted ? new Date() : null,
      })),
    });
  }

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

  describe('defaults (Story 2.1)', () => {
    it('provisions 16 spending, 3 income, 1 investing and 1 transfer category per account', async () => {
      const { auth } = await newUser();
      const l = await list(auth);

      expect(l.items.filter((c) => c.type === 'EXPENSE')).toHaveLength(16);
      expect(l.items.filter((c) => c.type === 'INVESTING')).toHaveLength(1);
      expect(l.items.filter((c) => c.type === 'TRANSFER')).toHaveLength(1);
      expect(l.items.filter((c) => c.type === 'INCOME')).toHaveLength(3);
      expect(l.items.every((c) => c.isDefault)).toBe(true);
      expect(l.uncategorisedCount).toBe(0);
    });

    it('gives each user their own rows; editing one does not affect another', async () => {
      const a = await newUser();
      const b = await newUser();
      const food = byName(await list(a.auth), 'Food & dining');

      await http()
        .patch(`/api/v1/categories/${food.id}`)
        .set(a.auth)
        .send({ name: 'Eating out' })
        .expect(200);

      expect(byName(await list(b.auth), 'Food & dining')).toBeDefined();
      expect((await list(b.auth)).items.map((c) => c.id)).not.toContain(
        food.id,
      );
    });

    it('rolls back account creation if provisioning fails', async () => {
      const email = `cat-e2e-rollback-${randomUUID()}@finpilot.test`;
      const row = {
        name: 'Dup',
        nameKey: 'dup',
        type: 'EXPENSE',
        defaultKey: 'dup',
      };

      // Two conflicting categories make provisioning fail part-way through.
      await expect(
        prisma.user.create({
          data: {
            email,
            passwordHash: 'x',
            categories: { create: [row, { ...row, defaultKey: 'dup2' }] },
          },
        }),
      ).rejects.toBeDefined();

      expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
    });

    it('requires authentication', () =>
      http().get('/api/v1/categories').expect(401));
  });

  describe('create (Story 2.2)', () => {
    it('creates a category scoped to the user and usable immediately', async () => {
      const { auth } = await newUser();
      const res = await http()
        .post('/api/v1/categories')
        .set(auth)
        .send({ name: '  Fuel  ', type: 'EXPENSE', icon: '⛽' })
        .expect(201);

      expect(res.body).toMatchObject({
        name: 'Fuel',
        type: 'EXPENSE',
        icon: '⛽',
        isDefault: false,
        transactionCount: 0,
      });
      expect(byName(await list(auth), 'Fuel')).toBeDefined();
    });

    it.each(['groceries', 'GROCERIES', '  Groceries ', 'Gro  ceries'])(
      'rejects the duplicate variant %j and names the conflict',
      async (name) => {
        const { auth } = await newUser();
        const res = await http()
          .post('/api/v1/categories')
          .set(auth)
          .send({ name, type: 'EXPENSE' });

        if (name === 'Gro  ceries') {
          expect(res.status).toBe(201); // a different word, not a variant
        } else {
          expect(res.status).toBe(409);
          expect(
            (res.body as { error: { message: string } }).error.message,
          ).toMatch(/already have a spending category/);
        }
      },
    );

    it('allows the same name once as spending and once as income', async () => {
      const { auth } = await newUser();
      await http()
        .post('/api/v1/categories')
        .set(auth)
        .send({ name: 'Other', type: 'INCOME' })
        .expect(201);
    });

    it('rejects whitespace-only, over-long and invalid input', async () => {
      const { auth } = await newUser();
      for (const body of [
        { name: '   ', type: 'EXPENSE' },
        { name: 'x'.repeat(41), type: 'EXPENSE' },
        { name: 'Fine', type: 'SAVINGS' },
        { name: 'Fine', type: 'EXPENSE', colour: 'red' },
        { name: 'Fine', type: 'EXPENSE', userId: 'someone-else' },
      ]) {
        await http()
          .post('/api/v1/categories')
          .set(auth)
          .send(body)
          .expect(400);
      }
    });

    it('stores emoji and non-Latin names intact', async () => {
      const { auth } = await newUser();
      await http()
        .post('/api/v1/categories')
        .set(auth)
        .send({ name: '🎓 शिक्षा', type: 'EXPENSE' })
        .expect(201);
      expect(byName(await list(auth), '🎓 शिक्षा')).toBeDefined();
    });

    it('lets a deleted name be reused', async () => {
      const { auth } = await newUser();
      const c = byName(await list(auth), 'Travel');
      await http().delete(`/api/v1/categories/${c.id}`).set(auth).expect(200);
      await http()
        .post('/api/v1/categories')
        .set(auth)
        .send({ name: 'Travel', type: 'EXPENSE' })
        .expect(201);
    });

    it('concurrent duplicate creation yields exactly one category', async () => {
      const { auth } = await newUser();
      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          http()
            .post('/api/v1/categories')
            .set(auth)
            .send({ name: 'Racey', type: 'EXPENSE' }),
        ),
      );
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409)).toHaveLength(4);
    });
  });

  describe('edit (Story 2.3)', () => {
    it('renames while keeping transaction links', async () => {
      const { auth, userId } = await newUser();
      const c = byName(await list(auth), 'Shopping');
      await addTransactions(userId, c.id, 3);

      const res = await http()
        .patch(`/api/v1/categories/${c.id}`)
        .set(auth)
        .send({ name: 'Retail' })
        .expect(200);

      expect(res.body).toMatchObject({ name: 'Retail', transactionCount: 3 });
    });

    it('treats a rename to its own name as a no-op and rejects other duplicates', async () => {
      const { auth } = await newUser();
      const l = await list(auth);
      const shopping = byName(l, 'Shopping');

      await http()
        .patch(`/api/v1/categories/${shopping.id}`)
        .set(auth)
        .send({ name: 'shopping' })
        .expect(200); // only case differs: still its own row
      await http()
        .patch(`/api/v1/categories/${shopping.id}`)
        .set(auth)
        .send({ name: 'Groceries' })
        .expect(409);
    });

    it('never allows the type to change', async () => {
      const { auth } = await newUser();
      const c = byName(await list(auth), 'Shopping');
      await http()
        .patch(`/api/v1/categories/${c.id}`)
        .set(auth)
        .send({ type: 'INCOME' })
        .expect(400);
    });

    it('returns a clean 404 for a category that is gone', async () => {
      const { auth } = await newUser();
      const c = byName(await list(auth), 'Shopping');
      await http().delete(`/api/v1/categories/${c.id}`).set(auth).expect(200);
      await http()
        .patch(`/api/v1/categories/${c.id}`)
        .set(auth)
        .send({ name: 'Anything' })
        .expect(404);
    });
  });

  describe('delete (Story 2.4)', () => {
    it('deletes an unused category directly', async () => {
      const { auth } = await newUser();
      const c = byName(await list(auth), 'Travel');
      const res = await http()
        .delete(`/api/v1/categories/${c.id}`)
        .set(auth)
        .expect(200);
      expect(res.body).toEqual({ deleted: true, transactionsReassigned: 0 });
    });

    it('refuses without an explicit decision, stating the exact count', async () => {
      const { auth, userId } = await newUser();
      const c = byName(await list(auth), 'Shopping');
      await addTransactions(userId, c.id, 4);
      await addTransactions(userId, c.id, 2, true); // soft-deleted: not counted

      const res = await http()
        .delete(`/api/v1/categories/${c.id}`)
        .set(auth)
        .expect(409);
      expect(
        (res.body as { error: { message: string } }).error.message,
      ).toMatch(/4 entries/);
      expect(byName(await list(auth), 'Shopping')).toBeDefined();
    });

    it('reassigns every transaction to the chosen category', async () => {
      const { auth, userId } = await newUser();
      const l = await list(auth);
      const from = byName(l, 'Shopping');
      const to = byName(l, 'Groceries');
      await addTransactions(userId, from.id, 5);

      const res = await http()
        .delete(`/api/v1/categories/${from.id}?reassignTo=${to.id}`)
        .set(auth)
        .expect(200);

      expect(res.body).toEqual({ deleted: true, transactionsReassigned: 5 });
      expect(byName(await list(auth), 'Groceries').transactionCount).toBe(5);
      expect(await prisma.transaction.count({ where: { userId } })).toBe(5);
    });

    it('can leave transactions uncategorised without losing any', async () => {
      const { auth, userId } = await newUser();
      const c = byName(await list(auth), 'Shopping');
      await addTransactions(userId, c.id, 3);

      await http()
        .delete(`/api/v1/categories/${c.id}?uncategorise=true`)
        .set(auth)
        .expect(200);

      const l = await list(auth);
      expect(l.uncategorisedCount).toBe(3);
      expect(await prisma.transaction.count({ where: { userId } })).toBe(3);
    });

    it('rejects reassigning to itself, to another type, to a missing id, or both options', async () => {
      const { auth, userId } = await newUser();
      const l = await list(auth);
      const c = byName(l, 'Shopping');
      await addTransactions(userId, c.id, 1);

      for (const q of [
        `reassignTo=${c.id}`,
        `reassignTo=${byName(l, 'Salary', 'INCOME').id}`,
        `reassignTo=${randomUUID()}`,
        `reassignTo=${byName(l, 'Groceries').id}&uncategorise=true`,
      ]) {
        await http()
          .delete(`/api/v1/categories/${c.id}?${q}`)
          .set(auth)
          .expect(409);
      }
      expect(byName(await list(auth), 'Shopping').transactionCount).toBe(1);
    });

    it('is atomic: a failure mid-way leaves transactions and category intact', async () => {
      const { auth, userId } = await newUser();
      const l = await list(auth);
      const from = byName(l, 'Shopping');
      const to = byName(l, 'Groceries');
      await addTransactions(userId, from.id, 3);

      // Fail the final step inside the real transaction, after the
      // reassignment write has already happened within it.
      const realTransaction = prisma.$transaction.bind(prisma);
      const spy = jest
        .spyOn(prisma, '$transaction')
        .mockImplementationOnce((fn: (tx: unknown) => Promise<unknown>) =>
          realTransaction((tx: { transaction: unknown }) =>
            fn({
              transaction: tx.transaction,
              category: {
                delete: () => Promise.reject(new Error('simulated failure')),
              },
            }),
          ),
        );
      await http()
        .delete(`/api/v1/categories/${from.id}?reassignTo=${to.id}`)
        .set(auth)
        .expect(500);
      spy.mockRestore();

      const after = await list(auth);
      expect(byName(after, 'Shopping').transactionCount).toBe(3);
      expect(byName(after, 'Groceries').transactionCount).toBe(0);
    });

    it('handles a large volume in one operation', async () => {
      const { auth, userId } = await newUser();
      const l = await list(auth);
      const from = byName(l, 'Shopping');
      const to = byName(l, 'Groceries');
      await addTransactions(userId, from.id, 5000);

      const res = await http()
        .delete(`/api/v1/categories/${from.id}?reassignTo=${to.id}`)
        .set(auth)
        .expect(200);
      expect(res.body).toEqual({ deleted: true, transactionsReassigned: 5000 });
    });

    it('lets a user delete every category', async () => {
      const { auth } = await newUser();
      for (const c of (await list(auth)).items) {
        await http().delete(`/api/v1/categories/${c.id}`).set(auth).expect(200);
      }
      expect((await list(auth)).items).toEqual([]);
    });
  });

  describe('restore defaults (Story 2.1)', () => {
    it('recreates only what is missing, without duplicating', async () => {
      const { auth } = await newUser();
      const l = await list(auth);
      await http()
        .delete(`/api/v1/categories/${byName(l, 'Travel').id}`)
        .set(auth)
        .expect(200);
      await http()
        .delete(`/api/v1/categories/${byName(l, 'Salary', 'INCOME').id}`)
        .set(auth)
        .expect(200);

      const first = await http()
        .post('/api/v1/categories/restore-defaults')
        .set(auth)
        .expect(201);
      expect(first.body).toEqual({ restored: 2 });
      const second = await http()
        .post('/api/v1/categories/restore-defaults')
        .set(auth)
        .expect(201);
      expect(second.body).toEqual({ restored: 0 });
      expect((await list(auth)).items).toHaveLength(21);
    });

    it('does not duplicate a renamed default', async () => {
      const { auth } = await newUser();
      const food = byName(await list(auth), 'Food & dining');
      await http()
        .patch(`/api/v1/categories/${food.id}`)
        .set(auth)
        .send({ name: 'Eating out' })
        .expect(200);

      const res = await http()
        .post('/api/v1/categories/restore-defaults')
        .set(auth)
        .expect(201);
      expect(res.body).toEqual({ restored: 0 });
    });

    it('restores everything after all were deleted', async () => {
      const { auth } = await newUser();
      for (const c of (await list(auth)).items) {
        await http().delete(`/api/v1/categories/${c.id}`).set(auth);
      }
      const res = await http()
        .post('/api/v1/categories/restore-defaults')
        .set(auth)
        .expect(201);
      expect(res.body).toEqual({ restored: 21 });
    });
  });

  describe('view (Story 2.5)', () => {
    it('counts only live transactions and reports uncategorised ones', async () => {
      const { auth, userId } = await newUser();
      const c = byName(await list(auth), 'Groceries');
      await addTransactions(userId, c.id, 2);
      await addTransactions(userId, c.id, 3, true);
      await addTransactions(userId, null, 4);

      const l = await list(auth);
      expect(byName(l, 'Groceries').transactionCount).toBe(2);
      expect(l.uncategorisedCount).toBe(4);
    });
  });

  describe('data isolation (Story 1.7)', () => {
    it("never exposes or lets one user change another's categories", async () => {
      const a = await newUser();
      const b = await newUser();
      const aCat = byName(await list(a.auth), 'Shopping');
      const bCat = byName(await list(b.auth), 'Groceries');

      const listB = await list(b.auth);
      expect(listB.items.map((c) => c.id)).not.toContain(aCat.id);

      await http()
        .patch(`/api/v1/categories/${aCat.id}`)
        .set(b.auth)
        .send({ name: 'Hijacked' })
        .expect(404);
      await http()
        .delete(`/api/v1/categories/${aCat.id}`)
        .set(b.auth)
        .expect(404);
      // Reassigning into someone else's category is rejected, not applied.
      await addTransactions(b.userId, byName(listB, 'Shopping').id, 1);
      await http()
        .delete(
          `/api/v1/categories/${byName(listB, 'Shopping').id}?reassignTo=${aCat.id}`,
        )
        .set(b.auth)
        .expect(409);

      expect(byName(await list(a.auth), 'Shopping').name).toBe('Shopping');
      expect(bCat).toBeDefined();
    });

    it('ignores a user id supplied in the body', async () => {
      const a = await newUser();
      const b = await newUser();
      await http()
        .post('/api/v1/categories')
        .set(a.auth)
        .send({ name: 'Mine', type: 'EXPENSE', userId: b.userId })
        .expect(400);
    });
  });
});
