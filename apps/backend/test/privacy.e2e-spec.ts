/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument */
import { useTestDatabase } from './support/test-db';
import { bootApp, type TestUser } from './support/import-app';

const enabled = useTestDatabase();
const describeDb = enabled ? describe : describe.skip;

describeDb('Privacy: consent, export, deletion (Stories 1.9-1.11)', () => {
  jest.setTimeout(60_000);
  let ctx: Awaited<ReturnType<typeof bootApp>>;
  const http = () => ctx.http();

  beforeAll(async () => {
    ctx = await bootApp();
  });
  afterAll(async () => {
    await ctx?.app.close();
  });

  async function addEntry(user: TestUser, amountMinor: number, note: string) {
    await http()
      .post('/api/v1/transactions')
      .set(user.auth)
      .send({ amountMinor, direction: 'EXPENSE', note })
      .expect(201);
  }

  it('requires a session on every privacy route', async () => {
    await http().get('/api/v1/users/me/consent').expect(401);
    await http()
      .post('/api/v1/users/me/consent')
      .send({ version: 'x' })
      .expect(401);
    await http().get('/api/v1/users/me/export').expect(401);
    await http()
      .delete('/api/v1/users/me')
      .send({ confirmation: 'DELETE' })
      .expect(401);
  });

  it('asks for consent, records it, and rejects a stale version', async () => {
    const user = await ctx.newUser();
    const before = await http()
      .get('/api/v1/users/me/consent')
      .set(user.auth)
      .expect(200);
    expect(before.body.needsConsent).toBe(true);

    await http()
      .post('/api/v1/users/me/consent')
      .set(user.auth)
      .send({ version: 'not-current' })
      .expect(400);

    const after = await http()
      .post('/api/v1/users/me/consent')
      .set(user.auth)
      .send({ version: before.body.current.version })
      .expect(200);
    expect(after.body.needsConsent).toBe(false);
    expect(after.body.accepted.version).toBe(before.body.current.version);
  });

  it('exports only the caller own data, without secrets', async () => {
    const a = await ctx.newUser();
    const b = await ctx.newUser();
    await addEntry(a, 12345, 'a-private-note');
    await addEntry(b, 999, 'b-private-note');

    const json = await http()
      .get('/api/v1/users/me/export')
      .set(a.auth)
      .expect(200);
    expect(json.headers['content-disposition']).toMatch(
      /attachment; filename="finpilot-data-/,
    );
    const text = JSON.stringify(json.body);
    expect(text).toContain('a-private-note');
    expect(text).not.toContain('b-private-note');
    expect(text).not.toMatch(/passwordHash|tokenHash|refresh/i);
    expect(json.body.transactions[0].amountMinor).toBe(12345);

    const csv = await http()
      .get('/api/v1/users/me/export?format=csv')
      .set(a.auth)
      .expect(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toContain('123.45');
    expect(csv.text).not.toContain('b-private-note');
  });

  it('does not delete without the typed word', async () => {
    const user = await ctx.newUser();
    await http()
      .delete('/api/v1/users/me')
      .set(user.auth)
      .send({ confirmation: 'delete' })
      .expect(400);
    await http().get('/api/v1/users/me').set(user.auth).expect(200);
  });

  it('deletes everything for the caller and nothing for anyone else', async () => {
    const a = await ctx.newUser();
    const b = await ctx.newUser();
    await addEntry(a, 100, 'gone');
    await addEntry(b, 200, 'stays');

    await http()
      .delete('/api/v1/users/me')
      .set(a.auth)
      .send({ confirmation: 'DELETE' })
      .expect(200);

    // Their session is dead and no row of theirs is left in any table.
    await http().get('/api/v1/users/me').set(a.auth).expect(401);
    const prisma = ctx.prisma;
    expect(await prisma.user.count({ where: { id: a.userId } })).toBe(0);
    expect(
      await prisma.transaction.count({ where: { userId: a.userId } }),
    ).toBe(0);
    expect(await prisma.category.count({ where: { userId: a.userId } })).toBe(
      0,
    );
    expect(await prisma.session.count({ where: { userId: a.userId } })).toBe(0);

    // The other person is untouched.
    expect(
      await prisma.transaction.count({ where: { userId: b.userId } }),
    ).toBe(1);
    expect(
      await prisma.category.count({ where: { userId: b.userId } }),
    ).toBeGreaterThan(0);
    await http().get('/api/v1/users/me').set(b.auth).expect(200);
  });
});
