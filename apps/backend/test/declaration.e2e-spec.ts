/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument */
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

type Auth = Record<string, string>;

/** Every key anywhere in a JSON value. */
function keysOf(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((v) => keysOf(v, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      out.push(k);
      keysOf(v, out);
    }
  }
  return out;
}

describeDb('Declaration (e2e, real test database)', () => {
  jest.setTimeout(60_000);
  let app: INestApplication<App>;
  let prisma: any;

  const http = () => request(app.getHttpServer());

  async function newUser() {
    const email = `decl-e2e-${randomUUID()}@finpilot.test`;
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
    return { userId: user.id as string, auth };
  }

  const get = (auth: Auth) =>
    http().get('/api/v1/declaration').set(auth).expect(200);
  const patch = (auth: Auth, body: object) =>
    http().patch('/api/v1/declaration').set(auth).send(body);
  const monthsAgo = (n: number) => {
    const d = new Date();
    d.setUTCMonth(d.getUTCMonth() - n);
    d.setUTCDate(d.getUTCDate() - 3);
    return d;
  };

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

  it('requires a signed-in user', async () => {
    await http().get('/api/v1/declaration').expect(401);
    await http().patch('/api/v1/declaration').send({}).expect(401);
  });

  describe('Story 4.1 - guided declaration', () => {
    it('starts entirely unanswered, and the app is unaffected', async () => {
      const { auth } = await newUser();
      const { body } = await get(auth);
      expect(body.healthCover).toEqual({
        value: null,
        answeredAt: null,
        aged: false,
      });
      expect(body.termCover.value).toBeNull();
      expect(body.savedMinor.value).toBeNull();
      expect(body.obligations).toMatchObject({
        answered: false,
        totalMinor: null,
        items: [],
      });
      expect(body.staleness.showPrompt).toBe(false);
      expect(body.offer).toEqual({ dismissed: false, anyAnswered: false });
      // A user who answered nothing reaches the same app.
      await http().get('/api/v1/dashboard?period=month').set(auth).expect(200);
    });

    it('stores unsure distinctly from yes, no and unanswered', async () => {
      const { auth } = await newUser();
      const r = await patch(auth, { healthCover: 'UNSURE' }).expect(200);
      expect(r.body.healthCover.value).toBe('UNSURE');
      expect(r.body.termCover.value).toBeNull();
      await patch(auth, { termCover: 'NO' }).expect(200);
      const { body } = await get(auth);
      expect(body.healthCover.value).toBe('UNSURE');
      expect(body.termCover.value).toBe('NO');
    });

    it('stores zero saved distinctly from unanswered, as integer paise', async () => {
      const { auth, userId } = await newUser();
      const r = await patch(auth, { savedMinor: 0 }).expect(200);
      expect(r.body.savedMinor.value).toBe(0);
      expect(r.body.savedMinor.answeredAt).not.toBeNull();
      const row = await prisma.declaration.findUnique({ where: { userId } });
      expect(row.savedMinor).toBe(0n);
      await patch(auth, { savedMinor: 12_345_600 }).expect(200);
      const { body } = await get(auth);
      expect(body.savedMinor.value).toBe(12_345_600);
    });

    it('rejects non-integer, negative and unknown values', async () => {
      const { auth } = await newUser();
      await patch(auth, { savedMinor: 100.5 }).expect(400);
      await patch(auth, { savedMinor: -1 }).expect(400);
      await patch(auth, { savedMinor: '500' }).expect(400);
      await patch(auth, { healthCover: 'MAYBE' }).expect(400);
      await patch(auth, { score: 3 }).expect(400);
      await patch(auth, { obligationsNone: false }).expect(400);
    });

    it('each answer carries the date it was given, and partial answers are kept', async () => {
      const { auth } = await newUser();
      const before = Date.now();
      await patch(auth, { healthCover: 'YES' }).expect(200);
      const { body } = await get(auth);
      expect(new Date(body.healthCover.answeredAt).getTime()).toBeGreaterThan(
        before - 5000,
      );
      // Others stay unanswered; exit after one question keeps that one.
      expect(body.termCover.answeredAt).toBeNull();
      expect(body.offer.anyAnswered).toBe(true);
    });

    it('never returns a score, stage, rating or completion figure', async () => {
      const { auth } = await newUser();
      await patch(auth, {
        healthCover: 'YES',
        termCover: 'UNSURE',
        savedMinor: 5_000_000,
      }).expect(200);
      await http()
        .post('/api/v1/declaration/obligations')
        .set(auth)
        .send({ name: 'Rent', amountMinor: 1_800_000 })
        .expect(201);
      const { body } = await get(auth);
      const banned =
        /score|stage|rating|grade|rank|percent|progress|complete|level|verdict/i;
      for (const k of keysOf(body)) expect(k).not.toMatch(banned);
    });

    it('records "not now" on the offer and keeps it across reads', async () => {
      const { auth } = await newUser();
      const r = await http()
        .post('/api/v1/declaration/offer/dismiss')
        .set(auth)
        .expect(200);
      expect(r.body.offer.dismissed).toBe(true);
      expect((await get(auth)).body.offer.dismissed).toBe(true);
    });
  });

  describe('Story 4.2 - update declared facts', () => {
    it('editing updates the fact timestamp, and only that fact', async () => {
      const { auth, userId } = await newUser();
      await patch(auth, { healthCover: 'YES', savedMinor: 100 }).expect(200);
      const old = monthsAgo(2);
      await prisma.declaration.update({
        where: { userId },
        data: { healthCoverAt: old, savedAt: old },
      });
      await patch(auth, { savedMinor: 200 }).expect(200);
      const { body } = await get(auth);
      expect(new Date(body.savedMinor.answeredAt).getTime()).toBeGreaterThan(
        old.getTime() + 30 * 86_400_000,
      );
      expect(new Date(body.healthCover.answeredAt).getTime()).toBe(
        old.getTime(),
      );
    });

    it('clearing returns a fact to unanswered, not to a default', async () => {
      const { auth } = await newUser();
      await patch(auth, {
        healthCover: 'NO',
        termCover: 'YES',
        savedMinor: 0,
      }).expect(200);
      const r = await patch(auth, {
        healthCover: null,
        savedMinor: null,
      }).expect(200);
      expect(r.body.healthCover).toEqual({
        value: null,
        answeredAt: null,
        aged: false,
      });
      expect(r.body.savedMinor.value).toBeNull();
      expect(r.body.savedMinor.answeredAt).toBeNull();
      expect(r.body.termCover.value).toBe('YES');
    });

    it('lowering a saved figure is handled exactly like raising it', async () => {
      const { auth } = await newUser();
      await patch(auth, { savedMinor: 5_000_000 }).expect(200);
      const down = await patch(auth, { savedMinor: 1_000_000 }).expect(200);
      expect(down.body.savedMinor.value).toBe(1_000_000);
    });

    it('lists, edits and removes itemised obligations, with a total in paise', async () => {
      const { auth } = await newUser();
      const add = (name: string, amountMinor: number) =>
        http()
          .post('/api/v1/declaration/obligations')
          .set(auth)
          .send({ name, amountMinor });
      const first = await add('Rent', 1_800_000).expect(201);
      expect(first.body.obligations.answered).toBe(true);
      const second = await add('Phone and internet', 89_900).expect(201);
      expect(second.body.obligations.totalMinor).toBe(1_889_900);
      const id = second.body.obligations.items[1].id as string;

      const edited = await http()
        .patch(`/api/v1/declaration/obligations/${id}`)
        .set(auth)
        .send({ amountMinor: 99_900 })
        .expect(200);
      expect(edited.body.obligations.totalMinor).toBe(1_899_900);

      await http()
        .delete(`/api/v1/declaration/obligations/${id}`)
        .set(auth)
        .expect(200);
      const { body } = await get(auth);
      expect(body.obligations.items).toHaveLength(1);

      // Removing the last item clears the answer to unanswered.
      await http()
        .delete(
          `/api/v1/declaration/obligations/${body.obligations.items[0].id}`,
        )
        .set(auth)
        .expect(200);
      const cleared = (await get(auth)).body;
      expect(cleared.obligations).toMatchObject({
        answered: false,
        totalMinor: null,
        items: [],
      });
    });

    it('validates obligations: integer positive paise and a short name', async () => {
      const { auth } = await newUser();
      const post = (b: object) =>
        http().post('/api/v1/declaration/obligations').set(auth).send(b);
      await post({ name: 'Rent', amountMinor: 0 }).expect(400);
      await post({ name: 'Rent', amountMinor: 10.5 }).expect(400);
      await post({ name: '', amountMinor: 100 }).expect(400);
      await post({ name: 'x'.repeat(41), amountMinor: 100 }).expect(400);
    });

    it('records "no regular obligations" as an answer, distinct from unanswered', async () => {
      const { auth } = await newUser();
      const r = await patch(auth, { obligationsNone: true }).expect(200);
      expect(r.body.obligations).toMatchObject({
        answered: true,
        totalMinor: 0,
        items: [],
      });
      await http()
        .post('/api/v1/declaration/obligations')
        .set(auth)
        .send({ name: 'Loan EMI', amountMinor: 500_000 })
        .expect(201);
      // Items exist now, so "none" would contradict them.
      await patch(auth, { obligationsNone: true }).expect(400);
      // Clearing removes the whole answer, items included.
      const cleared = await patch(auth, { obligationsNone: null }).expect(200);
      expect(cleared.body.obligations).toMatchObject({
        answered: false,
        items: [],
      });
    });

    it('a previously skipped declaration can be started later', async () => {
      const { auth } = await newUser();
      await http()
        .post('/api/v1/declaration/offer/dismiss')
        .set(auth)
        .expect(200);
      const r = await patch(auth, { termCover: 'YES' }).expect(200);
      expect(r.body.termCover.value).toBe('YES');
    });
  });

  describe('Story 4.3 - staleness', () => {
    async function ageEverything(
      userId: string,
      savedMonths: number,
      coverMonths: number,
    ) {
      await prisma.declaration.update({
        where: { userId },
        data: {
          savedAt: monthsAgo(savedMonths),
          healthCoverAt: monthsAgo(coverMonths),
          termCoverAt: monthsAgo(coverMonths),
        },
      });
    }

    it('flags facts past their own interval and leaves the rest', async () => {
      const { auth, userId } = await newUser();
      await patch(auth, {
        healthCover: 'YES',
        termCover: 'NO',
        savedMinor: 100,
      }).expect(200);
      // 4 months: savings aged (3), insurance not (12).
      await ageEverything(userId, 4, 4);
      let { body } = await get(auth);
      expect(body.savedMinor.aged).toBe(true);
      expect(body.healthCover.aged).toBe(false);
      expect(body.staleness.agedFacts).toEqual(['savedMinor']);
      // 13 months: insurance aged too.
      await ageEverything(userId, 13, 13);
      ({ body } = await get(auth));
      expect(body.staleness.agedFacts).toEqual([
        'healthCover',
        'termCover',
        'savedMinor',
      ]);
      // An aged value is still returned, since an old fact beats none.
      expect(body.savedMinor.value).toBe(100);
    });

    it('several aged facts produce a single prompt flag', async () => {
      const { auth, userId } = await newUser();
      await patch(auth, { healthCover: 'YES', savedMinor: 1 }).expect(200);
      await ageEverything(userId, 13, 13);
      const { body } = await get(auth);
      expect(body.staleness.agedFacts.length).toBeGreaterThan(1);
      expect(body.staleness.showPrompt).toBe(true);
    });

    it('aged obligations are flagged from the item timestamps', async () => {
      const { auth, userId } = await newUser();
      await http()
        .post('/api/v1/declaration/obligations')
        .set(auth)
        .send({ name: 'Rent', amountMinor: 100 })
        .expect(201);
      await prisma.declaredObligation.updateMany({
        where: { userId },
        data: { confirmedAt: monthsAgo(4) },
      });
      const { body } = await get(auth);
      expect(body.obligations.aged).toBe(true);
      expect(body.staleness.agedFacts).toEqual(['obligations']);
    });

    it('dismissal persists across reads and is not re-asked', async () => {
      const { auth, userId } = await newUser();
      await patch(auth, { savedMinor: 1 }).expect(200);
      await ageEverything(userId, 5, 5);
      expect((await get(auth)).body.staleness.showPrompt).toBe(true);
      await http()
        .post('/api/v1/declaration/staleness/dismiss')
        .set(auth)
        .expect(200);
      const again = (await get(auth)).body;
      expect(again.staleness.dismissed).toBe(true);
      expect(again.staleness.showPrompt).toBe(false);
      // The flag itself is still available to downstream phrasing.
      expect(again.staleness.agedFacts).toEqual(['savedMinor']);
    });

    it('confirming without editing refreshes the timestamp and keeps the value', async () => {
      const { auth, userId } = await newUser();
      await patch(auth, { savedMinor: 777, healthCover: 'YES' }).expect(200);
      await ageEverything(userId, 5, 13);
      const r = await http()
        .post('/api/v1/declaration/confirm')
        .set(auth)
        .send({ facts: ['savedMinor', 'healthCover'] })
        .expect(200);
      expect(r.body.savedMinor.value).toBe(777);
      expect(r.body.savedMinor.aged).toBe(false);
      expect(r.body.healthCover.aged).toBe(false);
      expect(r.body.staleness.agedFacts).toEqual([]);
    });

    it('a change the person makes lifts an earlier dismissal', async () => {
      const { auth, userId } = await newUser();
      await patch(auth, { savedMinor: 1 }).expect(200);
      await http()
        .post('/api/v1/declaration/staleness/dismiss')
        .set(auth)
        .expect(200);
      await patch(auth, { termCover: 'YES' }).expect(200);
      await ageEverything(userId, 5, 5);
      expect((await get(auth)).body.staleness.showPrompt).toBe(true);
    });

    it('confirm rejects unknown facts and empty lists', async () => {
      const { auth } = await newUser();
      const post = (b: object) =>
        http().post('/api/v1/declaration/confirm').set(auth).send(b);
      await post({ facts: [] }).expect(400);
      await post({ facts: ['score'] }).expect(400);
      await post({}).expect(400);
    });
  });

  describe('data isolation (Story 1.7)', () => {
    it('each user sees only their own declaration', async () => {
      const a = await newUser();
      const b = await newUser();
      await patch(a.auth, { savedMinor: 999, healthCover: 'YES' }).expect(200);
      const seenByB = (await get(b.auth)).body;
      expect(seenByB.savedMinor.value).toBeNull();
      expect(seenByB.healthCover.value).toBeNull();
    });

    it("another user's obligation is 404 to read-write-delete, never 403", async () => {
      const a = await newUser();
      const b = await newUser();
      const created = await http()
        .post('/api/v1/declaration/obligations')
        .set(a.auth)
        .send({ name: 'Rent', amountMinor: 1_000 })
        .expect(201);
      const id = created.body.obligations.items[0].id as string;
      // B has a declaration row of their own so the failure is about ownership.
      await patch(b.auth, { healthCover: 'NO' }).expect(200);

      await http()
        .patch(`/api/v1/declaration/obligations/${id}`)
        .set(b.auth)
        .send({ amountMinor: 5 })
        .expect(404);
      await http()
        .delete(`/api/v1/declaration/obligations/${id}`)
        .set(b.auth)
        .expect(404);

      const still = (await get(a.auth)).body;
      expect(still.obligations.items[0].amountMinor).toBe(1_000);
      expect((await get(b.auth)).body.obligations.items).toEqual([]);
    });

    it('confirm and dismiss act only on the caller', async () => {
      const a = await newUser();
      const b = await newUser();
      await patch(a.auth, { savedMinor: 1 }).expect(200);
      await http()
        .post('/api/v1/declaration/staleness/dismiss')
        .set(b.auth)
        .expect(200);
      expect((await get(a.auth)).body.staleness.dismissed).toBe(false);
    });
  });
});
