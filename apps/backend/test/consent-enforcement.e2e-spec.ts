/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment */
import { useTestDatabase } from './support/test-db';
import { bootApp } from './support/import-app';
import { CONSENT_REQUIRED_MESSAGE } from '../src/privacy/consent.guard';

const enabled = useTestDatabase();
const describeDb = enabled ? describe : describe.skip;

describeDb('Consent enforced on the server (Story 1.9, QA re-test)', () => {
  jest.setTimeout(60_000);
  let ctx: Awaited<ReturnType<typeof bootApp>>;
  const http = () => ctx.http();

  beforeAll(async () => {
    ctx = await bootApp();
  });
  afterAll(async () => {
    delete process.env.ENFORCE_CONSENT;
    await ctx?.app.close();
  });
  afterEach(() => {
    delete process.env.ENFORCE_CONSENT;
  });

  it('with the setting off, someone who has not agreed is not blocked', async () => {
    const user = await ctx.newUser();
    await http().get('/api/v1/categories').set(user.auth).expect(200);
  });

  it('with the setting on, data routes wait for agreement but the account and privacy routes do not', async () => {
    const user = await ctx.newUser();
    process.env.ENFORCE_CONSENT = 'true';

    for (const path of [
      '/api/v1/categories',
      '/api/v1/transactions',
      '/api/v1/dashboard',
      '/api/v1/goals',
    ]) {
      const res = await http().get(path).set(user.auth).expect(403);
      expect(res.body.error.message).toBe(CONSENT_REQUIRED_MESSAGE);
    }
    await http()
      .post('/api/v1/transactions')
      .set(user.auth)
      .send({ amountMinor: 100, direction: 'EXPENSE' })
      .expect(403);

    // Always reachable: profile, the wording itself, export and deletion.
    await http().get('/api/v1/users/me').set(user.auth).expect(200);
    const status = await http()
      .get('/api/v1/users/me/consent')
      .set(user.auth)
      .expect(200);
    await http().get('/api/v1/users/me/export').set(user.auth).expect(200);

    await http()
      .post('/api/v1/users/me/consent')
      .set(user.auth)
      .send({ version: status.body.current.version })
      .expect(200);
    await http().get('/api/v1/categories').set(user.auth).expect(200);
    await http()
      .post('/api/v1/transactions')
      .set(user.auth)
      .send({ amountMinor: 100, direction: 'EXPENSE' })
      .expect(201);
  });

  it('with the setting on, a session without a token still answers 401, not 403', async () => {
    process.env.ENFORCE_CONSENT = 'true';
    await http().get('/api/v1/categories').expect(401);
  });
});
