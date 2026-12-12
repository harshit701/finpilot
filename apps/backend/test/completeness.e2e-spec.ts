/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return */
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { addDays, todayInIST } from '../src/common/calendar';
import { CompletenessService } from '../src/completeness/completeness.service';
import { useTestDatabase } from './support/test-db';

const enabled = useTestDatabase();
const describeDb = enabled ? describe : describe.skip;

const PASSWORD = 'Password1!x';
type Auth = Record<string, string>;

describeDb('Completeness signal (e2e, real test database)', () => {
  jest.setTimeout(60_000);
  let app: INestApplication<App>;
  let prisma: any;

  const http = () => request(app.getHttpServer());

  async function newUser(income?: number | null, regularity?: string) {
    const email = `comp-e2e-${randomUUID()}@finpilot.test`;
    await http()
      .post('/api/v1/auth/register')
      .send({ email, password: PASSWORD })
      .expect(201);
    const res = await http()
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD })
      .expect(201);
    const user = await prisma.user.findUnique({ where: { email } });
    const auth: Auth = {
      Authorization: `Bearer ${(res.body as { accessToken: string }).accessToken}`,
    };
    if (income !== undefined || regularity !== undefined) {
      await http()
        .patch('/api/v1/users/me')
        .set(auth)
        .send({
          ...(income !== undefined ? { monthlyIncomeMinor: income } : {}),
          ...(regularity ? { incomeRegularity: regularity } : {}),
        })
        .expect(200);
    }
    return { userId: user.id as string, auth };
  }

  const add = (
    userId: string,
    amountMinor: number,
    date: string,
    direction = 'EXPENSE',
  ) =>
    prisma.transaction.create({
      data: {
        userId,
        direction,
        amountMinor: BigInt(amountMinor),
        txnDate: new Date(`${date}T00:00:00.000Z`),
      },
    });

  /** One entry a day for `days` days ending today, `each` paise per entry. */
  async function everyDay(userId: string, days: number, each: number) {
    const today = todayInIST();
    for (let i = 0; i < days; i++) await add(userId, each, addDays(today, -i));
  }

  const dash = async (auth: Auth, q = 'period=year') =>
    (await http().get(`/api/v1/dashboard?${q}`).set(auth).expect(200)).body;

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

  it('is a new top-level field and leaves the existing dashboard fields in place', async () => {
    const { auth } = await newUser();
    const body = await dash(auth);
    expect(body).toHaveProperty('completeness');
    for (const k of ['period', 'range', 'earliestDate', 'totals', 'breakdown'])
      expect(body).toHaveProperty(k);
  });

  it('a large gap between stated income and logged spending raises the signal', async () => {
    const { userId, auth } = await newUser(6_000_000);
    await everyDay(userId, 30, 10_000); // 100 rupees a day, 3,000 over 30 days
    const { completeness: c } = await dash(auth, 'period=year');
    // 100 a day is far below what 60,000 a month would usually go along with.
    expect(c.status).toBe('may_be_incomplete');
    expect(c.reasons[0].code).toBe('spending_low_against_income');
    expect(c.message.title).toBe('These figures may be incomplete');
    expect(c.message.lines[0]).toContain('₹60,000');
    expect(c.dismissed).toBe(false);
  });

  it('plausible spending against stated income raises nothing', async () => {
    const { userId, auth } = await newUser(6_000_000);
    await everyDay(userId, 30, 150_000); // 1,500 a day
    const { completeness: c } = await dash(auth, 'period=year');
    expect(c.status).toBe('no_signal');
    expect(c.message).toBeNull();
  });

  it('extended stretches with no entries raise the signal, income or not', async () => {
    const { userId, auth } = await newUser();
    const today = todayInIST();
    await add(userId, 50_000, addDays(today, -25));
    await add(userId, 50_000, addDays(today, -1));
    await add(userId, 50_000, today);
    const { completeness: c } = await dash(auth, 'period=year');
    expect(c.incomeBasis).toBe('not_declared');
    const gap = c.reasons.find((r: any) => r.code === 'logging_gap');
    expect(gap).toBeDefined();
    expect(gap.days).toBeGreaterThanOrEqual(10);
  });

  it('no declared income means no income-based judgement', async () => {
    const { userId, auth } = await newUser();
    await everyDay(userId, 30, 100);
    const { completeness: c } = await dash(auth, 'period=year');
    expect(c.incomeBasis).toBe('not_declared');
    expect(c.status).toBe('no_signal');
    expect(c.reasons).toEqual([]);
  });

  it('irregular income changes the phrasing', async () => {
    const regular = await newUser(6_000_000, 'REGULAR');
    const irregular = await newUser(6_000_000, 'IRREGULAR');
    for (const u of [regular, irregular]) await everyDay(u.userId, 30, 10_000);
    const r = (await dash(regular.auth, 'period=year')).completeness;
    const i = (await dash(irregular.auth, 'period=year')).completeness;
    expect(i.incomeBasis).toBe('declared_irregular');
    expect(i.message.lines[0]).not.toEqual(r.message.lines[0]);
    expect(i.message.lines[0]).toContain('varies');
  });

  it('a brand-new account with two days of data raises nothing', async () => {
    const { userId, auth } = await newUser(6_000_000);
    await add(userId, 100, todayInIST());
    await add(userId, 100, addDays(todayInIST(), -1));
    const { completeness: c } = await dash(auth, 'period=month');
    expect(c.status).toBe('not_assessed');
    expect(c.reasons).toEqual([]);
    expect(c.message).toBeNull();
  });

  it('dismissal persists for the period, not for other periods, and the state stays readable', async () => {
    const { userId, auth } = await newUser(6_000_000);
    await everyDay(userId, 30, 10_000);
    expect((await dash(auth, 'period=year')).completeness.dismissed).toBe(
      false,
    );

    const res = await http()
      .post('/api/v1/completeness/dismiss')
      .set(auth)
      .send({ period: 'year' })
      .expect(200);
    expect(res.body.dismissed).toBe(true);
    // Idempotent.
    await http()
      .post('/api/v1/completeness/dismiss')
      .set(auth)
      .send({ period: 'year' })
      .expect(200);

    const after = (await dash(auth, 'period=year')).completeness;
    expect(after.dismissed).toBe(true);
    expect(after.status).toBe('may_be_incomplete'); // still readable downstream
    // A different year is a different period.
    const priorYear = Number(todayInIST().slice(0, 4)) - 1;
    const prior = (await dash(auth, `period=year&anchor=${priorYear}-06-15`))
      .completeness;
    expect(prior.dismissed).toBe(false);
    expect(
      await prisma.completenessDismissal.count({ where: { userId } }),
    ).toBe(1);
  });

  it('other modules can read the state through the injectable service', async () => {
    const { userId } = await newUser(6_000_000);
    await everyDay(userId, 30, 10_000);
    const svc = app.get(CompletenessService);
    const state = await svc.get(userId, 'year');
    expect(state.status).toBe('may_be_incomplete');
    expect(state.reasons.length).toBeGreaterThan(0);
  });

  it('GET /completeness exposes the same state', async () => {
    const { userId, auth } = await newUser(6_000_000);
    await everyDay(userId, 30, 10_000);
    const res = await http()
      .get('/api/v1/completeness?period=year')
      .set(auth)
      .expect(200);
    expect(res.body.status).toBe('may_be_incomplete');
    await http()
      .get('/api/v1/completeness?period=decade')
      .set(auth)
      .expect(400);
    await http().get('/api/v1/completeness?period=year').expect(401);
  });

  it("another user's entries and dismissals never leak in", async () => {
    const a = await newUser(6_000_000);
    const b = await newUser(6_000_000);
    await everyDay(a.userId, 30, 10_000);
    // B has plenty of spending; A's low figures must not be affected by it.
    await everyDay(b.userId, 30, 300_000);
    await http()
      .post('/api/v1/completeness/dismiss')
      .set(a.auth)
      .send({ period: 'year' })
      .expect(200);
    const forB = (await dash(b.auth, 'period=year')).completeness;
    expect(forB.dismissed).toBe(false);
    expect(forB.status).toBe('no_signal');
    const forA = (await dash(a.auth, 'period=year')).completeness;
    expect(forA.status).toBe('may_be_incomplete');
  });

  it('soft-deleted entries are not counted', async () => {
    const { userId, auth } = await newUser(6_000_000);
    await everyDay(userId, 30, 150_000);
    await prisma.transaction.updateMany({
      where: { userId },
      data: { deletedAt: new Date() },
    });
    await add(userId, 100, addDays(todayInIST(), -20));
    const { completeness: c } = await dash(auth, 'period=year');
    // Only one live entry remains, 20 days ago: nothing in this week window.
    expect(c.status).toBe('may_be_incomplete');
  });
});
