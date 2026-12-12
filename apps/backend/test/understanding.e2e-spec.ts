/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { useTestDatabase } from './support/test-db';
import {
  addTxn,
  createApp,
  day,
  monthStart,
  newUser,
  type Auth,
} from './support/understanding-helpers';

const enabled = useTestDatabase();
const describeDb = enabled ? describe : describe.skip;

interface Obs {
  key: string;
  rule: string;
  contentKey: string;
  version: number;
  text: string;
  basedOn: string;
  dataNote: string | null;
  evidence: {
    from: string;
    to: string;
    direction?: string;
    categoryId?: string;
  };
  explain: { contentKey: string; title: string; prominence: string } | null;
}

describeDb('Understanding layer (e2e, real test database)', () => {
  jest.setTimeout(90_000);
  let app: INestApplication<App>;
  let prisma: any;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
  });
  afterAll(async () => {
    await app?.close();
  });

  const user = () => newUser(app, prisma);
  const observations = async (auth: Auth, anchor: string) =>
    (
      await http()
        .get(`/api/v1/observations?period=month&anchor=${anchor}`)
        .set(auth)
        .expect(200)
    ).body as { items: Obs[] };

  /** Four months of food spending: three quiet ones, then a month well above them. */
  async function seedShift(
    u: Awaited<ReturnType<typeof user>>,
    thisMonthAmount = 300_000,
  ) {
    const food = u.cat('Food & dining').id;
    const groceries = u.cat('Groceries').id;
    for (const back of [4, 3, 2]) {
      const m = monthStart(back);
      for (const d of [3, 10, 17]) {
        await addTxn(prisma, u.userId, 50_000, day(m, d), { categoryId: food });
      }
      for (const d of [5, 12]) {
        await addTxn(prisma, u.userId, 150_000, day(m, d), {
          categoryId: groceries,
        });
      }
    }
    const m = monthStart(1);
    const ids: string[] = [];
    for (const d of [3, 10, 17]) {
      const t = await addTxn(prisma, u.userId, thisMonthAmount, day(m, d), {
        categoryId: food,
      });
      ids.push(t.id as string);
    }
    for (const d of [5, 12]) {
      await addTxn(prisma, u.userId, 150_000, day(m, d), {
        categoryId: groceries,
      });
    }
    return { anchor: day(m, 10), month: m, ids, foodId: food };
  }

  describe('content store (Story 7.1)', () => {
    it('serves reviewed content by stable key and records the version shown', async () => {
      const u = await user();
      const res = await http()
        .get('/api/v1/education/concept.surplus')
        .set(u.auth)
        .expect(200);
      expect(res.body).toMatchObject({
        contentKey: 'concept.surplus',
        version: 1,
        title: 'Money left over',
      });
      expect(res.body.paragraphs.length).toBeGreaterThanOrEqual(2);
      // Nothing recorded yet: the general form, with no placeholder or gap.
      expect(JSON.stringify(res.body)).not.toMatch(/\{\{|undefined|null/);
      const row = await prisma.educationDelivery.findUnique({
        where: {
          userId_contentKey: {
            userId: u.userId,
            contentKey: 'concept.surplus',
          },
        },
      });
      expect(row).toMatchObject({ contentVersion: 1, shownCount: 1 });
    });

    it('substitutes the person’s own figures, formatted like everywhere else', async () => {
      const u = await user();
      const m = monthStart(1);
      await addTxn(prisma, u.userId, 6_000_000, day(m, 1), {
        direction: 'INCOME',
        categoryId: u.cat('Salary', 'INCOME').id,
      });
      await addTxn(prisma, u.userId, 4_500_050, day(m, 8), {
        categoryId: u.cat('Groceries').id,
      });
      const res = await http()
        .get('/api/v1/education/concept.surplus')
        .set(u.auth)
        .expect(200);
      const text = (res.body.paragraphs as string[]).join(' ');
      expect(text).toContain('₹60,000 came in and ₹45,000.50 went out');
      expect(text).toContain('which leaves ₹14,999.50');
    });

    it('states a zero or negative figure plainly', async () => {
      const u = await user();
      const m = monthStart(1);
      await addTxn(prisma, u.userId, 100_000, day(m, 8));
      const res = await http()
        .get('/api/v1/education/concept.surplus')
        .set(u.auth)
        .expect(200);
      const text = (res.body.paragraphs as string[]).join(' ');
      expect(text).toContain(
        '₹0 came in and ₹1,000 went out, which leaves −₹1,000',
      );
      expect(text).toContain('more went out than came in');
    });

    it('answers 404 for unknown keys, and 400 for a malformed one', async () => {
      const u = await user();
      await http()
        .get('/api/v1/education/concept.nope')
        .set(u.auth)
        .expect(404);
      await http()
        .get('/api/v1/education/Not%20A%20Key')
        .set(u.auth)
        .expect(400);
      // Wording that belongs to an observation is not an explanation to browse.
      await http()
        .get('/api/v1/education/observation.category_shift')
        .set(u.auth)
        .expect(404);
      await http().get('/api/v1/education/concept.surplus').expect(401);
    });

    it('keeps unreviewed content unreachable, and revisions need no deployment', async () => {
      const u = await user();
      const key = `concept.e2e_${Date.now()}`;
      await prisma.educationContent.create({
        data: {
          contentKey: key,
          version: 1,
          title: 'Test idea',
          contentGroup: 'concepts',
          sortOrder: 999,
          bodyTemplate: 'First wording of the idea.',
          reviewedAgainstToneAt: null,
        },
      });
      try {
        await http().get(`/api/v1/education/${key}`).set(u.auth).expect(404);
        const hidden = await http()
          .get('/api/v1/education')
          .set(u.auth)
          .expect(200);
        expect(
          (hidden.body.items as { contentKey: string }[]).map(
            (i) => i.contentKey,
          ),
        ).not.toContain(key);

        await prisma.educationContent.update({
          where: { contentKey: key },
          data: { reviewedAgainstToneAt: new Date() },
        });
        const first = await http()
          .get(`/api/v1/education/${key}`)
          .set(u.auth)
          .expect(200);
        expect(first.body.paragraphs).toEqual(['First wording of the idea.']);

        // A tone-only edit: new wording, same version. No deploy needed.
        await prisma.educationContent.update({
          where: { contentKey: key },
          data: { bodyTemplate: 'Second wording of the idea.' },
        });
        const second = await http()
          .get(`/api/v1/education/${key}`)
          .set(u.auth)
          .expect(200);
        expect(second.body.paragraphs).toEqual(['Second wording of the idea.']);
        expect(second.body.version).toBe(1);
        // Tone-only: still marked as seen, not "updated".
        const list1 = await http()
          .get('/api/v1/education')
          .set(u.auth)
          .expect(200);
        expect(
          list1.body.items.find((i: any) => i.contentKey === key).state,
        ).toBe('seen');

        // A substantive revision: the version moves, and it reads as updated.
        await prisma.educationContent.update({
          where: { contentKey: key },
          data: { version: 2, bodyTemplate: 'A materially revised idea.' },
        });
        const list2 = await http()
          .get('/api/v1/education')
          .set(u.auth)
          .expect(200);
        expect(
          list2.body.items.find((i: any) => i.contentKey === key).state,
        ).toBe('updated');
      } finally {
        await prisma.educationDelivery.deleteMany({
          where: { contentKey: key },
        });
        await prisma.educationContent.delete({ where: { contentKey: key } });
      }
    });
  });

  describe('education read state and decay (Story 7.5)', () => {
    it('lists essentials and concepts, marking only what is new', async () => {
      const u = await user();
      const res = await http().get('/api/v1/education').set(u.auth).expect(200);
      const items = res.body.items as {
        contentKey: string;
        group: string;
        state: string;
      }[];
      const keys = items.map((i) => i.contentKey);
      expect(keys).toEqual(
        expect.arrayContaining([
          'essential.emergency_buffer',
          'essential.health_cover',
          'essential.term_cover',
          'concept.surplus',
          'concept.asset_liability',
          'concept.obligation',
        ]),
      );
      expect(
        keys.some(
          (k) => k.startsWith('observation.') || k.startsWith('comparison.'),
        ),
      ).toBe(false);
      expect(items.every((i) => i.state === 'new')).toBe(true);
      // No completion, percentage or ordering state anywhere in the listing.
      expect(JSON.stringify(res.body)).not.toMatch(/progress|complete|score/i);
    });

    it('records views per person, and a view by one person never changes another’s state', async () => {
      const a = await user();
      const b = await user();
      await http()
        .get('/api/v1/education/essential.emergency_buffer')
        .set(a.auth)
        .expect(200);
      await http()
        .get('/api/v1/education/essential.emergency_buffer')
        .set(a.auth)
        .expect(200);
      const row = await prisma.educationDelivery.findUnique({
        where: {
          userId_contentKey: {
            userId: a.userId,
            contentKey: 'essential.emergency_buffer',
          },
        },
      });
      expect(row.shownCount).toBe(2);

      const stateOf = async (auth: Auth) =>
        (
          (await http().get('/api/v1/education').set(auth).expect(200)).body
            .items as { contentKey: string; state: string }[]
        ).find((i) => i.contentKey === 'essential.emergency_buffer')
          ?.state as string;
      expect(await stateOf(a.auth)).toBe('seen');
      expect(await stateOf(b.auth)).toBe('new');
      expect(
        await prisma.educationDelivery.count({ where: { userId: b.userId } }),
      ).toBe(0);
    });

    it('treats dismissal as stronger than viewing, yet an explanation is always reachable', async () => {
      const u = await user();
      await http()
        .post('/api/v1/education/concept.comparison/dismiss')
        .set(u.auth)
        .expect(204);
      const row = await prisma.educationDelivery.findUnique({
        where: {
          userId_contentKey: {
            userId: u.userId,
            contentKey: 'concept.comparison',
          },
        },
      });
      expect(row.dismissedAt).not.toBeNull();
      await http()
        .get('/api/v1/education/concept.comparison')
        .set(u.auth)
        .expect(200);
      await http()
        .post('/api/v1/education/concept.nope/dismiss')
        .set(u.auth)
        .expect(404);
    });
  });

  describe('situational observation: a category against its own baseline (Story 7.3)', () => {
    it('produces one observation from real data, with its basis and a route to the entries', async () => {
      const u = await user();
      const { anchor, month, foodId } = await seedShift(u);
      const { items } = await observations(u.auth, anchor);
      expect(items).toHaveLength(1);
      const o = items[0];
      expect(o.rule).toBe('category_shift');
      expect(o.key).toBe(`category_shift:${foodId}:month:${month}`);
      expect(o.version).toBe(1);
      expect(o.text).toContain('Food & dining spending was ₹9,000');
      expect(o.text).toContain(
        'it was usually about ₹1,500, so this is ₹7,500 more than usual',
      );
      expect(o.basedOn).toMatch(
        /^Based on 3 entries in Food & dining, \d+ \w+ to \d+ \w+/,
      );
      // Drawn from data the completeness signal (6.5) may flag, it says so plainly.
      expect([
        null,
        'Some entries may be missing, so this may not show the full picture.',
      ]).toContain(o.dataNote);
      // Every observation routes into the concept behind it.
      expect(o.explain).toMatchObject({
        contentKey: 'concept.comparison',
        prominence: 'normal',
      });
      // And to the entries it is based on, which a person can check.
      expect(o.evidence).toMatchObject({
        direction: 'expense',
        categoryId: foodId,
      });
      const list = (
        await http()
          .get(
            `/api/v1/transactions?from=${o.evidence.from}&to=${o.evidence.to}&categoryId=${foodId}&direction=EXPENSE`,
          )
          .set(u.auth)
          .expect(200)
      ).body as { total: number; sum: { expenseMinor: number } };
      expect(list.total).toBe(3);
      expect(list.sum.expenseMinor).toBe(900_000);
      expect(JSON.stringify(o)).not.toMatch(/\{\{|undefined/);
    });

    it('says nothing when nothing is worth saying', async () => {
      const u = await user();
      const { anchor } = await seedShift(u, 50_000); // same as every other month
      expect((await observations(u.auth, anchor)).items).toEqual([]);
    });

    it('says nothing on sparse data rather than something unreliable', async () => {
      const u = await user();
      const m = monthStart(1);
      for (const d of [2, 5, 9]) {
        await addTxn(prisma, u.userId, 900_000, day(m, d), {
          categoryId: u.cat('Food & dining').id,
        });
      }
      expect((await observations(u.auth, day(m, 10))).items).toEqual([]);
      // And a person with no entries at all.
      const empty = await user();
      expect((await observations(empty.auth, day(m, 10))).items).toEqual([]);
    });

    it('needs enough history: three months of spending in a short window yields nothing', async () => {
      const u = await user();
      const food = u.cat('Food & dining').id;
      // Everything inside the last 60 days, however large the movement.
      for (const back of [1, 0]) {
        const m = monthStart(back);
        for (const d of [1, 2, 3, 4, 5]) {
          await addTxn(
            prisma,
            u.userId,
            back === 1 ? 50_000 : 900_000,
            day(m, d),
            { categoryId: food },
          );
        }
      }
      expect((await observations(u.auth, monthStart(1))).items).toEqual([]);
    });

    it('is withdrawn when the underlying data is edited or deleted', async () => {
      const u = await user();
      const { anchor, ids } = await seedShift(u);
      expect((await observations(u.auth, anchor)).items).toHaveLength(1);
      // Edit through the API: bring the amounts back to the usual level.
      for (const id of ids) {
        await http()
          .patch(`/api/v1/transactions/${id}`)
          .set(u.auth)
          .send({ amountMinor: 50_000 })
          .expect(200);
      }
      expect((await observations(u.auth, anchor)).items).toEqual([]);
    });

    it('excludes deleted entries from what an observation is based on', async () => {
      const u = await user();
      const { anchor, ids } = await seedShift(u);
      for (const id of ids) {
        await http()
          .delete(`/api/v1/transactions/${id}`)
          .set(u.auth)
          .expect(200);
      }
      expect((await observations(u.auth, anchor)).items).toEqual([]);
    });

    it('can be dismissed, and a dismissal persists', async () => {
      const u = await user();
      const { anchor } = await seedShift(u);
      const [o] = (await observations(u.auth, anchor)).items;
      await http()
        .post('/api/v1/observations/dismissals')
        .set(u.auth)
        .send({ observationKey: o.key })
        .expect(204);
      // Idempotent.
      await http()
        .post('/api/v1/observations/dismissals')
        .set(u.auth)
        .send({ observationKey: o.key })
        .expect(204);
      expect((await observations(u.auth, anchor)).items).toEqual([]);
      expect((await observations(u.auth, anchor)).items).toEqual([]);
      expect(
        await prisma.observationDismissal.count({
          where: { userId: u.userId },
        }),
      ).toBe(1);
    });

    it('validates what a dismissal may name', async () => {
      const u = await user();
      const post = (body: object) =>
        http().post('/api/v1/observations/dismissals').set(u.auth).send(body);
      await post({}).expect(400);
      await post({ observationKey: 'drop table' }).expect(400);
      await post({ observationKey: 'made_up_rule:abc' }).expect(400);
      await post({ observationKey: 'category_shift:a', extra: 1 }).expect(400);
      await http()
        .post('/api/v1/observations/dismissals')
        .send({ observationKey: 'weekday:a:b' })
        .expect(401);
    });

    it('keeps one person’s dismissals and data away from another (isolation)', async () => {
      const a = await user();
      const b = await user();
      const seededA = await seedShift(a);
      const seededB = await seedShift(b);
      const [oA] = (await observations(a.auth, seededA.anchor)).items;
      const [oB] = (await observations(b.auth, seededB.anchor)).items;
      expect(oA.key).not.toBe(oB.key); // categories are per person

      // A dismissing B's key changes nothing for B.
      await http()
        .post('/api/v1/observations/dismissals')
        .set(a.auth)
        .send({ observationKey: oB.key })
        .expect(204);
      expect((await observations(b.auth, seededB.anchor)).items).toHaveLength(
        1,
      );
      // And A's own observation is untouched.
      expect((await observations(a.auth, seededA.anchor)).items).toHaveLength(
        1,
      );

      // A person with no data of their own never sees someone else's.
      const c = await user();
      expect((await observations(c.auth, seededA.anchor)).items).toEqual([]);
      await http().get('/api/v1/observations?period=month').expect(401);
    });

    it('rejects a bad period or anchor', async () => {
      const u = await user();
      await http().get('/api/v1/observations').set(u.auth).expect(400);
      await http()
        .get('/api/v1/observations?period=month&anchor=2026-02-30')
        .set(u.auth)
        .expect(400);
    });
  });
});
