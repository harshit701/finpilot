/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { randomUUID } from 'node:crypto';
import { useTestDatabase } from './support/test-db';
import { bootApp, TestUser } from './support/import-app';
import { addDays, todayInIST } from '../src/common/calendar';

const enabled = useTestDatabase();
const describeDb = enabled ? describe : describe.skip;

describeDb('Money leaks, stated as facts (Story 12.4)', () => {
  jest.setTimeout(120_000);
  let ctx: Awaited<ReturnType<typeof bootApp>>;
  const http = () => ctx.http();
  const FLAG = 'FEATURE_MONEY_LEAKS';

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

  const add = async (
    u: TestUser,
    amountMinor: number,
    note: string,
    daysAgo: number,
  ) =>
    (
      await http()
        .post('/api/v1/transactions')
        .set(u.auth)
        .send({
          amountMinor,
          direction: 'EXPENSE',
          note,
          date: addDays(todayInIST(), -daysAgo),
          clientRequestId: randomUUID(),
        })
        .expect(201)
    ).body;
  const leaks = async (u: TestUser) =>
    (await http().get('/api/v1/money-leaks').set(u.auth).expect(200)).body
      .items;

  it('hides the panel when there is nothing to show', async () => {
    const u = await ctx.newUser();
    await add(u, 50000, 'Groceries', 3);
    expect(await leaks(u)).toEqual([]);
  });

  it('shows ₹236 of charges for two ₹118 SMS charges in a year, with their entries (test 1)', async () => {
    const u = await ctx.newUser();
    const a = await add(u, 11800, 'SMS CHGS FOR QTR', 200);
    const b = await add(u, 11800, 'SMS CHGS FOR QTR', 20);
    const items = await leaks(u);
    expect(items).toHaveLength(1);
    expect(items[0]).toEqual(
      expect.objectContaining({
        kind: 'bank_charges',
        totalMinor: 23600,
        count: 2,
      }),
    );
    expect(items[0].entries.map((e: any) => e.id).sort()).toEqual(
      [a.id, b.id].sort(),
    );
  });

  it('links a possible double charge to both entries (test 2)', async () => {
    const u = await ctx.newUser();
    const a = await add(u, 49900, 'Netflix', 5);
    const b = await add(u, 49900, 'Netflix', 4);
    const items = await leaks(u);
    expect(items).toEqual([
      expect.objectContaining({
        kind: 'possible_double_charge',
        entryIds: [a.id, b.id],
      }),
    ]);
  });

  it('keeps a hidden line hidden', async () => {
    const u = await ctx.newUser();
    await add(u, 49900, 'Netflix', 5);
    await add(u, 49900, 'Netflix', 4);
    const [line] = await leaks(u);
    await http()
      .post('/api/v1/money-leaks/hidden')
      .set(u.auth)
      .send({ key: line.key })
      .expect(204);
    expect(await leaks(u)).toEqual([]);
    expect(await leaks(u)).toEqual([]);
  });

  it("never shows another person's entries (Story 1.7)", async () => {
    const a = await ctx.newUser();
    const b = await ctx.newUser();
    await add(a, 11800, 'SMS CHGS', 10);
    expect(await leaks(b)).toEqual([]);
  });

  it('with the switch off, the route does not exist', async () => {
    process.env[FLAG] = 'false';
    const u = await ctx.newUser();
    await http().get('/api/v1/money-leaks').set(u.auth).expect(404);
  });
});
