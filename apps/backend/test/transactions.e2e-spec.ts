import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { todayInIST } from '../src/common/calendar';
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
interface Category {
  id: string;
  name: string;
  type: 'EXPENSE' | 'INCOME';
}

describeDb('Transactions (e2e, real test database)', () => {
  jest.setTimeout(60_000);
  let app: INestApplication<App>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let prisma: any;

  const http = () => request(app.getHttpServer());

  async function newUser() {
    const email = `txn-e2e-${randomUUID()}@finpilot.test`;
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
    const auth = { Authorization: `Bearer ${accessToken}` };
    const cats = (await http().get('/api/v1/categories').set(auth).expect(200))
      .body as { items: Category[] };
    const cat = (name: string, type: 'EXPENSE' | 'INCOME' = 'EXPENSE') =>
      cats.items.find((c) => c.name === name && c.type === type)!;
    return { userId: user.id as string, auth, cat };
  }

  const post = (auth: Record<string, string>, body: unknown) =>
    http()
      .post('/api/v1/transactions')
      .set(auth)
      .send(body as object);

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

  describe('record a transaction (Story 3.1)', () => {
    it('creates an expense and reads back the exact amount', async () => {
      const { auth, cat } = await newUser();
      const res = await post(auth, {
        amountMinor: 123457,
        direction: 'EXPENSE',
        date: '2026-12-01',
        categoryId: cat('Groceries').id,
        note: '  weekly shop  ',
      }).expect(201);

      const tx = res.body as Tx;
      expect(tx).toMatchObject({
        amountMinor: 123457,
        direction: 'EXPENSE',
        date: '2026-12-01',
        categoryId: cat('Groceries').id,
        note: 'weekly shop',
      });

      const list = await http().get('/api/v1/transactions').set(auth);
      expect((list.body as { items: Tx[] }).items[0].amountMinor).toBe(123457);
    });

    it('creates an income entry', async () => {
      const { auth, cat } = await newUser();
      const res = await post(auth, {
        amountMinor: 5000000,
        direction: 'INCOME',
        categoryId: cat('Salary', 'INCOME').id,
      }).expect(201);
      expect((res.body as Tx).direction).toBe('INCOME');
    });

    it('stores integer minor units, verified at the database', async () => {
      const { auth, userId } = await newUser();
      await post(auth, { amountMinor: 99999, direction: 'EXPENSE' }).expect(
        201,
      );
      const rows = (await prisma.$queryRawUnsafe(
        `select amount_minor::text as a, pg_typeof(amount_minor)::text as t from transactions where user_id = '${userId}'`,
      )) as { a: string; t: string }[];
      expect(rows).toEqual([{ a: '99999', t: 'bigint' }]);
    });

    it('defaults the date to today in IST and keeps it separate from createdAt', async () => {
      const { auth } = await newUser();
      const tx = (await post(auth, { amountMinor: 100, direction: 'EXPENSE' }))
        .body as Tx;
      expect(tx.date).toBe(todayInIST());

      const past = (
        await post(auth, {
          amountMinor: 100,
          direction: 'EXPENSE',
          date: '2020-02-29',
        }).expect(201)
      ).body as Tx;
      expect(past.date).toBe('2020-02-29');
      expect(past.createdAt.slice(0, 10)).not.toBe('2020-02-29');
      expect(past.updatedAt).toBeDefined();
    });

    it('allows an uncategorised entry', async () => {
      const { auth } = await newUser();
      const tx = (
        await post(auth, { amountMinor: 100, direction: 'EXPENSE' }).expect(201)
      ).body as Tx;
      expect(tx.categoryId).toBeNull();
    });

    it('treats a blank note as no note', async () => {
      const { auth } = await newUser();
      const tx = (
        await post(auth, {
          amountMinor: 100,
          direction: 'EXPENSE',
          note: '   ',
        }).expect(201)
      ).body as Tx;
      expect(tx.note).toBeNull();
    });

    it('accepts a very large amount within the bound and rejects beyond it', async () => {
      const { auth } = await newUser();
      const big = (
        await post(auth, {
          amountMinor: 10_000_000_000_000,
          direction: 'INCOME',
        }).expect(201)
      ).body as Tx;
      expect(big.amountMinor).toBe(10_000_000_000_000);
      await post(auth, {
        amountMinor: 10_000_000_000_001,
        direction: 'INCOME',
      }).expect(400);
    });

    it('accepts a date before the account existed', async () => {
      const { auth } = await newUser();
      await post(auth, {
        amountMinor: 100,
        direction: 'EXPENSE',
        date: '2001-06-15',
      }).expect(201);
    });
  });

  describe('validation', () => {
    it.each([
      ['zero', 0],
      ['negative', -500],
      ['fractional paise', 10.5],
      ['a string', '100'],
      ['null', null],
    ])('rejects an amount that is %s', async (_label, amountMinor) => {
      const { auth } = await newUser();
      await post(auth, { amountMinor, direction: 'EXPENSE' }).expect(400);
    });

    it('rejects a missing amount and an unknown direction', async () => {
      const { auth } = await newUser();
      await post(auth, { direction: 'EXPENSE' }).expect(400);
      await post(auth, { amountMinor: 100, direction: 'REFUND' }).expect(400);
    });

    it('explains rather than scolds on a zero amount', async () => {
      const { auth } = await newUser();
      const res = await post(auth, {
        amountMinor: 0,
        direction: 'EXPENSE',
      }).expect(400);
      expect(JSON.stringify(res.body)).toContain('greater than zero');
    });

    it('rejects a future date with an explanation', async () => {
      const { auth } = await newUser();
      const res = await post(auth, {
        amountMinor: 100,
        direction: 'EXPENSE',
        date: '2999-01-01',
      }).expect(400);
      expect(JSON.stringify(res.body)).toContain('future');
    });

    it.each(['2026-02-30', '2026-13-01', 'yesterday', '1999-12-31'])(
      'rejects the date %s',
      async (date) => {
        const { auth } = await newUser();
        await post(auth, {
          amountMinor: 100,
          direction: 'EXPENSE',
          date,
        }).expect(400);
      },
    );

    it('rejects a note over 200 characters', async () => {
      const { auth } = await newUser();
      await post(auth, {
        amountMinor: 100,
        direction: 'EXPENSE',
        note: 'x'.repeat(201),
      }).expect(400);
      await post(auth, {
        amountMinor: 100,
        direction: 'EXPENSE',
        note: 'x'.repeat(200),
      }).expect(201);
    });

    it('rejects a category of the wrong type, in both directions', async () => {
      const { auth, cat } = await newUser();
      await post(auth, {
        amountMinor: 100,
        direction: 'EXPENSE',
        categoryId: cat('Salary', 'INCOME').id,
      }).expect(400);
      await post(auth, {
        amountMinor: 100,
        direction: 'INCOME',
        categoryId: cat('Groceries').id,
      }).expect(400);
    });

    it('rejects another user’s category as not found', async () => {
      const a = await newUser();
      const b = await newUser();
      await post(b.auth, {
        amountMinor: 100,
        direction: 'EXPENSE',
        categoryId: a.cat('Groceries').id,
      }).expect(404);
      await post(b.auth, {
        amountMinor: 100,
        direction: 'EXPENSE',
        categoryId: randomUUID(),
      }).expect(404);
    });

    it('ignores any attempt to name the owner', async () => {
      const a = await newUser();
      const b = await newUser();
      await post(b.auth, {
        amountMinor: 100,
        direction: 'EXPENSE',
        userId: a.userId,
      }).expect(400);
    });

    it('requires authentication', async () => {
      await http()
        .post('/api/v1/transactions')
        .send({ amountMinor: 100, direction: 'EXPENSE' })
        .expect(401);
      await http().get('/api/v1/transactions').expect(401);
    });
  });

  describe('double submission', () => {
    it('produces exactly one transaction for one request key', async () => {
      const { auth, userId } = await newUser();
      const body = {
        amountMinor: 4200,
        direction: 'EXPENSE',
        clientRequestId: randomUUID(),
      };

      const [first, second] = await Promise.all([
        post(auth, body),
        post(auth, body),
      ]);
      const third = await post(auth, body);

      for (const r of [first, second, third]) {
        expect([200, 201]).toContain(r.status);
      }
      expect((first.body as Tx).id).toBe((second.body as Tx).id);
      expect((third.body as Tx).id).toBe((first.body as Tx).id);
      expect(await prisma.transaction.count({ where: { userId } })).toBe(1);
    });

    it('refuses one key reused for a different entry, and keeps the first (QA re-test)', async () => {
      const { auth, userId } = await newUser();
      const key = randomUUID();
      const first = (
        await post(auth, {
          amountMinor: 100,
          direction: 'EXPENSE',
          note: 'tea',
          clientRequestId: key,
        }).expect(201)
      ).body as Tx;

      for (const changed of [
        { amountMinor: 250, direction: 'EXPENSE', note: 'tea' },
        { amountMinor: 100, direction: 'INCOME', note: 'tea' },
        { amountMinor: 100, direction: 'EXPENSE', note: 'coffee' },
        {
          amountMinor: 100,
          direction: 'EXPENSE',
          note: 'tea',
          date: '2026-01-02',
        },
      ]) {
        const res = await post(auth, { ...changed, clientRequestId: key });
        expect(res.status).toBe(409);
        expect((res.body as { error: { code: string } }).error.code).toBe(
          'CONFLICT',
        );
      }

      // An exact retry still gets the original back.
      const retry = await post(auth, {
        amountMinor: 100,
        direction: 'EXPENSE',
        note: 'tea',
        clientRequestId: key,
      });
      expect([200, 201]).toContain(retry.status);
      expect((retry.body as Tx).id).toBe(first.id);
      expect(await prisma.transaction.count({ where: { userId } })).toBe(1);
    });

    it('keeps two different keys as two transactions', async () => {
      const { auth, userId } = await newUser();
      await post(auth, {
        amountMinor: 100,
        direction: 'EXPENSE',
        clientRequestId: randomUUID(),
      }).expect(201);
      await post(auth, {
        amountMinor: 100,
        direction: 'EXPENSE',
        clientRequestId: randomUUID(),
      }).expect(201);
      expect(await prisma.transaction.count({ where: { userId } })).toBe(2);
    });

    it('does not let one user’s key collide with another’s', async () => {
      const a = await newUser();
      const b = await newUser();
      const key = randomUUID();
      const first = (
        await post(a.auth, {
          amountMinor: 100,
          direction: 'EXPENSE',
          clientRequestId: key,
        }).expect(201)
      ).body as Tx;
      const second = (
        await post(b.auth, {
          amountMinor: 100,
          direction: 'EXPENSE',
          clientRequestId: key,
        }).expect(201)
      ).body as Tx;
      expect(second.id).not.toBe(first.id);
    });
  });

  describe('list (newest first, own rows only)', () => {
    it('orders by transaction date, newest first', async () => {
      const { auth } = await newUser();
      for (const date of ['2026-11-02', '2026-12-05', '2026-10-20']) {
        await post(auth, {
          amountMinor: 100,
          direction: 'EXPENSE',
          date,
        }).expect(201);
      }
      const items = (
        (await http().get('/api/v1/transactions').set(auth)).body as {
          items: Tx[];
        }
      ).items;
      expect(items.map((t) => t.date)).toEqual([
        '2026-12-05',
        '2026-11-02',
        '2026-10-20',
      ]);
    });

    it('returns only the requesting user’s rows', async () => {
      const a = await newUser();
      const b = await newUser();
      await post(a.auth, { amountMinor: 111, direction: 'EXPENSE' }).expect(
        201,
      );
      const res = (await http().get('/api/v1/transactions').set(b.auth))
        .body as { items: Tx[]; total: number };
      expect(res.items).toEqual([]);
      expect(res.total).toBe(0);
    });

    it('excludes soft-deleted rows', async () => {
      const { auth, userId } = await newUser();
      await post(auth, { amountMinor: 100, direction: 'EXPENSE' }).expect(201);
      await prisma.transaction.updateMany({
        where: { userId },
        data: { deletedAt: new Date() },
      });
      const res = (await http().get('/api/v1/transactions').set(auth)).body as {
        total: number;
      };
      expect(res.total).toBe(0);
    });

    it('pages without skipping or repeating, even with identical dates', async () => {
      const { auth, userId } = await newUser();
      await prisma.transaction.createMany({
        data: Array.from({ length: 25 }, (_, i) => ({
          userId,
          direction: 'EXPENSE',
          amountMinor: BigInt(100 + i),
          txnDate: new Date('2026-12-01'),
        })),
      });

      const seen: string[] = [];
      for (const page of [1, 2, 3]) {
        const res = (
          await http()
            .get(`/api/v1/transactions?page=${page}&pageSize=10`)
            .set(auth)
            .expect(200)
        ).body as { items: Tx[]; total: number };
        expect(res.total).toBe(25);
        seen.push(...res.items.map((t) => t.id));
      }
      expect(seen).toHaveLength(25);
      expect(new Set(seen).size).toBe(25);
    });

    it('rejects an out-of-range page size', async () => {
      const { auth } = await newUser();
      await http()
        .get('/api/v1/transactions?pageSize=1000')
        .set(auth)
        .expect(400);
    });
  });

  describe('money integrity (Story 3.6)', () => {
    it('sums a large set exactly, with no drift', async () => {
      const { userId } = await newUser();
      // 5,000 entries of 10 paise: a float running total of 0.10 drifts.
      await prisma.transaction.createMany({
        data: Array.from({ length: 5000 }, () => ({
          userId,
          direction: 'EXPENSE',
          amountMinor: 10n,
          txnDate: new Date('2026-12-01'),
        })),
      });
      const agg = await prisma.transaction.aggregate({
        where: { userId },
        _sum: { amountMinor: true },
      });
      expect(agg._sum.amountMinor).toBe(50000n);
    });

    it('rejects a CHECK-violating zero amount at the database too', async () => {
      const { userId } = await newUser();
      await expect(
        prisma.transaction.create({
          data: {
            userId,
            direction: 'EXPENSE',
            amountMinor: 0n,
            txnDate: new Date('2026-12-01'),
          },
        }),
      ).rejects.toBeDefined();
    });
  });

  describe('category suggestions (Story 3.2)', () => {
    it('lists spending categories for a user with no history, in default order', async () => {
      const { auth } = await newUser();
      const res = (
        await http()
          .get('/api/v1/transactions/suggestions?direction=EXPENSE')
          .set(auth)
          .expect(200)
      ).body as { items: Category[] };
      // Investing and transfer categories take money out too (Story 10.1).
      expect(res.items).toHaveLength(18);
      expect(res.items.filter((c) => c.type === 'EXPENSE')).toHaveLength(16);
      expect(res.items.every((c) => c.type !== 'INCOME')).toBe(true);
    });

    it('puts frequently and recently used categories first', async () => {
      const { auth, cat } = await newUser();
      const use = (name: string, times: number) =>
        Promise.all(
          Array.from({ length: times }, () =>
            post(auth, {
              amountMinor: 100,
              direction: 'EXPENSE',
              categoryId: cat(name).id,
            }).expect(201),
          ),
        );

      await use('Shopping', 1);
      await use('Groceries', 3);
      await use('Entertainment', 2);

      const res = (
        await http().get('/api/v1/transactions/suggestions').set(auth)
      ).body as { items: Category[] };
      expect(res.items.slice(0, 3).map((c) => c.name)).toEqual([
        'Groceries',
        'Entertainment',
        'Shopping',
      ]);
      expect(res.items).toHaveLength(18);
    });

    it('keeps income and spending separate, and scoped to the user', async () => {
      const a = await newUser();
      const b = await newUser();
      await post(a.auth, {
        amountMinor: 100,
        direction: 'EXPENSE',
        categoryId: a.cat('Travel').id,
      }).expect(201);

      const income = (
        await http()
          .get('/api/v1/transactions/suggestions?direction=INCOME')
          .set(a.auth)
      ).body as { items: Category[] };
      expect(income.items.every((c) => c.type !== 'EXPENSE')).toBe(true);

      const other = (
        await http().get('/api/v1/transactions/suggestions').set(b.auth)
      ).body as { items: Category[] };
      expect(other.items[0].name).not.toBe('Travel');
      expect(other.items.map((c) => c.id)).not.toContain(a.cat('Travel').id);
    });

    it('ignores soft-deleted entries when ranking', async () => {
      const { auth, cat, userId } = await newUser();
      await post(auth, {
        amountMinor: 100,
        direction: 'EXPENSE',
        categoryId: cat('Travel').id,
      }).expect(201);
      await prisma.transaction.updateMany({
        where: { userId },
        data: { deletedAt: new Date() },
      });
      const res = (
        await http().get('/api/v1/transactions/suggestions').set(auth)
      ).body as { items: Category[] };
      expect(res.items[0].name).not.toBe('Travel');
    });
  });
});
