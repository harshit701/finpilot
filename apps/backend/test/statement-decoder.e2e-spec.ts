/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { randomUUID } from 'node:crypto';
import { useTestDatabase } from './support/test-db';
import { bootApp, TestUser } from './support/import-app';

const enabled = useTestDatabase();
const describeDb = enabled ? describe : describe.skip;

describeDb('Statement decoder (Story 12.3)', () => {
  jest.setTimeout(120_000);
  let ctx: Awaited<ReturnType<typeof bootApp>>;
  const http = () => ctx.http();
  const FLAG = 'FEATURE_STATEMENT_DECODER';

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

  const add = async (u: TestUser, note: string) =>
    (
      await http()
        .post('/api/v1/transactions')
        .set(u.auth)
        .send({
          amountMinor: 11800,
          direction: 'EXPENSE',
          note,
          clientRequestId: randomUUID(),
        })
        .expect(201)
    ).body;

  it('opens the automatic-debit explanation for NACH DR, and records the read (test 1)', async () => {
    const u = await ctx.newUser();
    const t = await add(u, 'NACH DR/ABC FINANCE/123456789');
    expect(t.hasStatementCode).toBe(true);
    const res = await http()
      .get(`/api/v1/decoder/entries/${t.id}`)
      .set(u.auth)
      .expect(200);
    expect(res.body.items).toEqual([
      expect.objectContaining({
        code: 'NACH',
        contentKey: 'decoder.auto_debit',
      }),
    ]);
    expect(res.body.items[0].paragraphs.length).toBeGreaterThan(0);
    const read = await ctx.prisma.educationDelivery.findUnique({
      where: {
        userId_contentKey: {
          userId: u.userId,
          contentKey: 'decoder.auto_debit',
        },
      },
    });
    expect(read).not.toBeNull();
  });

  it('logs an unknown code as the code alone (test 2)', async () => {
    const u = await ctx.newUser();
    const t = await add(u, 'QZX/ONL/000123456789/RAHUL SHARMA');
    const res = await http()
      .get(`/api/v1/decoder/entries/${t.id}`)
      .set(u.auth)
      .expect(200);
    expect(res.body).toEqual({ items: [], unknownCodes: ['QZX'] });
    const row = await ctx.prisma.decoderUnknownCode.findUnique({
      where: { code: 'QZX' },
    });
    expect(row).toEqual(
      expect.objectContaining({ code: 'QZX', seenCount: expect.any(Number) }),
    );
    // The row has nowhere to hold a person, an amount or a name.
    expect(Object.keys(row ?? {}).sort()).toEqual([
      'code',
      'firstSeenAt',
      'lastSeenAt',
      'seenCount',
    ]);
  });

  it("does not decode another person's entry (Story 1.7)", async () => {
    const a = await ctx.newUser();
    const b = await ctx.newUser();
    const t = await add(a, 'NACH DR/ABC FINANCE/123456789');
    await http().get(`/api/v1/decoder/entries/${t.id}`).set(b.auth).expect(404);
  });

  it('with the switch off, the route does not exist and entries carry no flag', async () => {
    process.env[FLAG] = 'false';
    const u = await ctx.newUser();
    const t = await add(u, 'NACH DR/ABC FINANCE/123456789');
    expect(t).not.toHaveProperty('hasStatementCode');
    await http().get(`/api/v1/decoder/entries/${t.id}`).set(u.auth).expect(404);
  });
});
