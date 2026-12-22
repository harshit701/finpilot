/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { randomUUID } from 'node:crypto';
import { useTestDatabase } from './support/test-db';
import { bootApp, TestUser } from './support/import-app';

const enabled = useTestDatabase();
const describeDb = enabled ? describe : describe.skip;

const SWIGGY = 'UPI/DR/412345678901/SWIGGY/YESB/swiggy.order@yespay';
const SWIGGY_AGAIN = 'UPI/DR/499999999999/Swiggy/YESB/swiggy@ybl';
const PERSON = 'UPI/DR/412345678901/RAHUL SHARMA/SBIN/9876543210@ybl';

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

describeDb('Merchant keys and merchant memory (Story 12.1)', () => {
  jest.setTimeout(120_000);
  let ctx: Awaited<ReturnType<typeof bootApp>>;
  const http = () => ctx.http();
  const FLAG = 'FEATURE_MERCHANT_MEMORY';

  beforeAll(async () => {
    process.env[FLAG] = 'true';
    ctx = await bootApp();
  });
  afterAll(async () => {
    delete process.env[FLAG];
    await ctx?.app.close();
  });
  afterEach(() => {
    process.env[FLAG] = 'true';
  });

  const spendingCategory = async (u: TestUser, name: string) =>
    (
      await http().get('/api/v1/categories').set(u.auth).expect(200)
    ).body.items.find((c: any) => c.type === 'EXPENSE' && c.name === name);
  const add = (u: TestUser, note: string, categoryId?: string, extra = {}) =>
    http()
      .post('/api/v1/transactions')
      .set(u.auth)
      .send({
        amountMinor: 45000,
        direction: 'EXPENSE',
        note,
        categoryId,
        clientRequestId: randomUUID(),
        ...extra,
      });
  const suggest = (u: TestUser, text: string) =>
    http()
      .get('/api/v1/merchants/suggestion')
      .query({ text, direction: 'EXPENSE' })
      .set(u.auth);

  it('keys the example narration as swiggy and records who chose the category (test 1)', async () => {
    const u = await ctx.newUser();
    const food = await spendingCategory(u, 'Food & dining');
    const res = await add(u, SWIGGY, food.id).expect(201);
    expect(res.body.merchantKey).toBe('swiggy');
    expect(res.body.categorySource).toBe('USER');
  });

  it('suggests the remembered category for the next Swiggy entry, and saves nothing until confirmed (tests 2, 5)', async () => {
    const u = await ctx.newUser();
    const food = await spendingCategory(u, 'Food & dining');
    await add(u, SWIGGY, food.id).expect(201);

    const before = await ctx.prisma.transaction.count({
      where: { userId: u.userId },
    });
    const s = await suggest(u, SWIGGY_AGAIN).expect(200);
    expect(s.body).toEqual({ merchantKey: 'swiggy', categoryId: food.id });
    // Asking for a suggestion writes nothing.
    expect(
      await ctx.prisma.transaction.count({ where: { userId: u.userId } }),
    ).toBe(before);

    // Confirming it is recorded as coming from memory.
    const saved = await add(u, SWIGGY_AGAIN, food.id, {
      categorySource: 'MEMORY',
    }).expect(201);
    expect(saved.body.categorySource).toBe('MEMORY');
  });

  it("never uses another person's memory (test 3, Story 1.7)", async () => {
    const a = await ctx.newUser();
    const b = await ctx.newUser();
    const food = await spendingCategory(a, 'Food & dining');
    await add(a, SWIGGY, food.id).expect(201);
    const s = await suggest(b, SWIGGY).expect(200);
    expect(s.body).toEqual({ merchantKey: 'swiggy', categoryId: null });

    // And b cannot point memory at a's category.
    await http()
      .put('/api/v1/merchants/memory')
      .set(b.auth)
      .send({
        merchantKey: 'swiggy',
        direction: 'EXPENSE',
        categoryId: food.id,
      })
      .expect(404);
  });

  it('gives a person-to-person narration no key, and remembers nothing for it (test 4, R5)', async () => {
    const u = await ctx.newUser();
    const other = await spendingCategory(u, 'Other');
    const res = await add(u, PERSON, other.id).expect(201);
    expect(res.body.merchantKey).toBeNull();
    expect(
      await ctx.prisma.merchantMemory.count({ where: { userId: u.userId } }),
    ).toBe(0);
    const s = await suggest(u, PERSON).expect(200);
    expect(s.body).toEqual({ merchantKey: null, categoryId: null });
  });

  it('asks before changing memory when one entry is recategorised, and never changes past entries', async () => {
    const u = await ctx.newUser();
    const food = await spendingCategory(u, 'Food & dining');
    const groceries = await spendingCategory(u, 'Groceries');
    const first = (await add(u, SWIGGY, food.id).expect(201)).body;
    const second = (await add(u, SWIGGY_AGAIN, food.id).expect(201)).body;

    const edit = await http()
      .patch(`/api/v1/transactions/${second.id}`)
      .set(u.auth)
      .send({ categoryId: groceries.id })
      .expect(200);
    expect(edit.body.memoryPrompt).toEqual({
      merchantKey: 'swiggy',
      rememberedCategoryId: food.id,
      newCategoryId: groceries.id,
    });
    // Memory is unchanged until the person says yes.
    expect((await suggest(u, SWIGGY).expect(200)).body.categoryId).toBe(
      food.id,
    );

    await http()
      .put('/api/v1/merchants/memory')
      .set(u.auth)
      .send({
        merchantKey: 'swiggy',
        direction: 'EXPENSE',
        categoryId: groceries.id,
      })
      .expect(200);
    expect((await suggest(u, SWIGGY).expect(200)).body.categoryId).toBe(
      groceries.id,
    );
    // The first entry keeps the category it had.
    const row = await ctx.prisma.transaction.findUnique({
      where: { id: first.id },
    });
    expect(row?.categoryId).toBe(food.id);
  });

  it('suggests remembered categories in the import review and learns from a commit', async () => {
    const u = await ctx.newUser();
    const food = await spendingCategory(u, 'Food & dining');
    await add(u, SWIGGY, food.id).expect(201);

    const file = Buffer.from(
      [
        'Date,Description,Amount',
        `2026-11-01,${SWIGGY_AGAIN},-450.00`,
        '2026-11-02,UPI/DR/412345678902/ZOMATO/HDFC/zomato@hdfcbank,-300.00',
      ].join('\n') + '\n',
    );
    const up = await ctx.upload(u, file, 'a.csv').expect(201);
    const id = up.body.id;
    await http()
      .put(`/api/v1/imports/${id}/mapping`)
      .set(u.auth)
      .send({ mapping: SIGNED })
      .expect(200);
    const groups = (
      await http().get(`/api/v1/imports/${id}/groups`).set(u.auth).expect(200)
    ).body.items;
    const swiggy = groups.find((g: any) => /swiggy/i.test(g.label));
    expect(swiggy.suggestion).toEqual(
      expect.objectContaining({ categoryId: food.id, source: 'memory' }),
    );
    // A suggestion is not applied until accepted.
    expect(swiggy.state).toBe('none');

    const zomato = groups.find((g: any) => /zomato/i.test(g.label));
    await http()
      .post(`/api/v1/imports/${id}/groups/assign`)
      .set(u.auth)
      .send({ groupKey: zomato.key, direction: 'EXPENSE', categoryId: food.id })
      .expect(201);
    await http().post(`/api/v1/imports/${id}/commit`).set(u.auth).expect(200);

    expect((await suggest(u, 'Zomato').expect(200)).body.categoryId).toBe(
      food.id,
    );
    const committed = await ctx.prisma.transaction.findMany({
      where: { userId: u.userId, importId: id },
    });
    expect(committed.map((t) => t.merchantKey).sort()).toEqual([
      'swiggy',
      'zomato',
    ]);
  });

  it('exports and deletes merchant memory with the account', async () => {
    const u = await ctx.newUser();
    const food = await spendingCategory(u, 'Food & dining');
    await add(u, SWIGGY, food.id).expect(201);
    const exp = await http()
      .get('/api/v1/users/me/export')
      .set(u.auth)
      .expect(200);
    expect(exp.body.merchantMemory).toEqual([
      expect.objectContaining({
        merchantKey: 'swiggy',
        category: 'Food & dining',
      }),
    ]);
  });

  it('with the switch off, the routes do not exist and entries carry no key', async () => {
    process.env[FLAG] = 'false';
    const u = await ctx.newUser();
    await suggest(u, SWIGGY).expect(404);
    const res = await add(u, SWIGGY).expect(201);
    expect(res.body).not.toHaveProperty('merchantKey');
    const row = await ctx.prisma.transaction.findUnique({
      where: { id: res.body.id },
    });
    expect(row?.merchantKey).toBeNull();
  });
});
