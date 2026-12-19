/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { useTestDatabase } from './support/test-db';
import { lintTone } from '../src/understanding/content/tone-lint';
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

/** What the dashboard's help buttons open. */
const DASHBOARD_FIGURES = [
  'concept.money_in',
  'concept.money_out',
  'concept.surplus',
  'concept.breakdown',
  'concept.comparison',
];
/** Concepts named by Story 7.2. */
const REQUIRED_CONCEPTS = [
  'concept.surplus',
  'essential.emergency_buffer',
  'essential.health_cover',
  'essential.term_cover',
  'concept.asset_liability',
  'concept.obligation',
];

describeDb('Concept education and essentials (e2e, real test database)', () => {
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
  const read = async (auth: Auth, key: string) =>
    (
      (await http().get(`/api/v1/education/${key}`).set(auth).expect(200))
        .body as { title: string; paragraphs: string[] }
    ).paragraphs.join(' ');

  it('has an available explanation for every dashboard figure and every v1 concept', async () => {
    const u = await user();
    for (const key of [...DASHBOARD_FIGURES, ...REQUIRED_CONCEPTS]) {
      const text = await read(u.auth, key);
      expect(text.length).toBeGreaterThan(100);
    }
  });

  it('is complete and useful with no personal data, and never directive, evaluative or product-naming', async () => {
    const u = await user();
    for (const key of [...DASHBOARD_FIGURES, ...REQUIRED_CONCEPTS]) {
      const text = await read(u.auth, key);
      expect({ key, v: lintTone(text) }).toEqual({ key, v: [] });
      expect(text).not.toMatch(/\{\{|undefined|NaN/);
    }
  });

  it('keeps asset and liability as an idea, never a tracked balance', async () => {
    const u = await user();
    const text = await read(u.auth, 'concept.asset_liability');
    expect(text).toContain('does not keep a balance of either');
    expect(text).not.toMatch(/₹/);
  });

  it('stays reachable after the first view, whatever has happened since', async () => {
    const u = await user();
    for (let i = 0; i < 4; i++) await read(u.auth, 'concept.surplus');
    await http()
      .post('/api/v1/education/concept.surplus/dismiss')
      .set(u.auth)
      .expect(204);
    expect((await read(u.auth, 'concept.surplus')).length).toBeGreaterThan(100);
  });

  describe('the pre-investing essentials (Story 7.4)', () => {
    it('are listed under one predictable place with no order, count or progress', async () => {
      const u = await user();
      const body = (
        await http().get('/api/v1/education').set(u.auth).expect(200)
      ).body as {
        items: Record<string, unknown>[];
      };
      const essentials = body.items.filter((i) => i.group === 'essentials');
      expect(essentials.map((i) => i.contentKey).sort()).toEqual([
        'essential.beyond_the_basics',
        'essential.emergency_buffer',
        'essential.health_cover',
        'essential.term_cover',
      ]);
      for (const i of body.items) {
        expect(Object.keys(i).sort()).toEqual([
          'contentKey',
          'group',
          'state',
          'summary',
          'title',
          'version',
        ]);
      }
    });

    it('describes later steps as asset types and behaviours, and names no product', async () => {
      const u = await user();
      const text = await read(u.auth, 'essential.beyond_the_basics');
      expect(text).toMatch(/equity/);
      expect(text).toMatch(/does not point to specific products/);
      expect(lintTone(text)).toEqual([]);
    });

    it('uses the person’s own spending to show what a buffer of a given length means', async () => {
      const u = await user();
      for (const back of [3, 2, 1]) {
        await addTxn(prisma, u.userId, 4_000_000, day(monthStart(back), 5));
      }
      const text = await read(u.auth, 'essential.emergency_buffer');
      expect(text).toContain('Your usual month of spending is about ₹40,000');
      expect(text).toContain(
        'three months is ₹1,20,000 and six months is ₹2,40,000',
      );
    });

    it('uses what the person declared: savings, cover and regular payments (QA D7, 4.1-4.3, 7.4)', async () => {
      const u = await user();
      for (const back of [3, 2, 1]) {
        await addTxn(prisma, u.userId, 4_000_000, day(monthStart(back), 5));
      }
      await prisma.user.update({
        where: { id: u.userId },
        data: { monthlyIncomeMinor: 10_000_000 },
      });
      await http()
        .patch('/api/v1/declaration')
        .set(u.auth)
        .send({
          savedMinor: 12_000_000,
          healthCover: 'YES',
          termCover: 'UNSURE',
        })
        .expect(200);
      await http()
        .post('/api/v1/declaration/obligations')
        .set(u.auth)
        .send({ name: 'Rent', amountMinor: 2_500_000 })
        .expect(201);

      const buffer = await read(u.auth, 'essential.emergency_buffer');
      expect(buffer).toContain(
        'The savings you added, ₹1,20,000, would cover about 3.0 months',
      );
      expect(await read(u.auth, 'essential.health_cover')).toContain(
        'You said you have health cover.',
      );
      expect(await read(u.auth, 'essential.term_cover')).toContain(
        'You said you are not sure whether you have it.',
      );
      expect(await read(u.auth, 'concept.obligation')).toContain(
        'The regular payments you listed add up to ₹25,000 a month, which is 25%',
      );
      for (const key of [
        'essential.emergency_buffer',
        'essential.health_cover',
        'essential.term_cover',
        'concept.obligation',
      ]) {
        expect(lintTone(await read(u.auth, key))).toEqual([]);
      }

      // Changing an answer changes the explanation straight away (4.2).
      await http()
        .patch('/api/v1/declaration')
        .set(u.auth)
        .send({ healthCover: 'NO' })
        .expect(200);
      expect(await read(u.auth, 'essential.health_cover')).toContain(
        'You said you do not have health cover.',
      );
    });

    it('gives the general form, with an illustration, when nothing is known', async () => {
      const u = await user();
      const text = await read(u.auth, 'essential.emergency_buffer');
      expect(text).toContain('As an illustration');
      expect(text).not.toContain('Your usual month');
    });

    it('treats a zero or tiny amount of savings with the same neutral framing as a large buffer', async () => {
      const u = await user();
      await addTxn(prisma, u.userId, 1, day(monthStart(2), 5));
      await addTxn(prisma, u.userId, 1, day(monthStart(1), 5));
      const text = await read(u.auth, 'essential.emergency_buffer');
      expect(text).toContain('Nothing about it depends on the amount.');
      expect(lintTone(text)).toEqual([]);
    });

    it('frames term cover for someone with no dependants as background, never an omission', async () => {
      const u = await user();
      await prisma.user.update({
        where: { id: u.userId },
        data: { dependants: 0 },
      });
      const text = await read(u.auth, 'essential.term_cover');
      expect(text).toContain('You said nobody depends on your income');
      expect(text).toContain('so for you this is background.');
      expect(lintTone(text)).toEqual([]);
    });

    it('makes term cover specific when someone depends on the person', async () => {
      const u = await user();
      await prisma.user.update({
        where: { id: u.userId },
        data: { dependants: 2 },
      });
      const text = await read(u.auth, 'essential.term_cover');
      expect(text).toContain('You said 2 people depend on your income');
      await prisma.user.update({
        where: { id: u.userId },
        data: { dependants: 1 },
      });
      expect(await read(u.auth, 'essential.term_cover')).toContain(
        'You said 1 person depends on your income',
      );
    });

    it('states what would change the question when dependants were never stated', async () => {
      const u = await user();
      const text = await read(u.auth, 'essential.term_cover');
      expect(text).toContain('Whether anyone depends on a person');
      expect(text).not.toContain('You said');
    });

    it('never tracks anything: no completion, checklist, percentage or ordering anywhere', async () => {
      const u = await user();
      for (const key of REQUIRED_CONCEPTS) await read(u.auth, key);
      const listing = JSON.stringify(
        (await http().get('/api/v1/education').set(u.auth).expect(200)).body,
      );
      // No field in the listing can carry progress or order; only a read mark.
      const parsed = JSON.parse(listing) as {
        items: Record<string, unknown>[];
      };
      for (const i of parsed.items) {
        expect(['new', 'updated', 'seen']).toContain(i.state);
        expect(Object.keys(i)).not.toEqual(
          expect.arrayContaining(['progress']),
        );
      }
      // Having read all of them changes nothing but the marks on individual items.
      const items = JSON.parse(listing).items as { state: string }[];
      expect(
        items.filter((i) => i.state === 'seen').length,
      ).toBeGreaterThanOrEqual(5);
    });
  });
});
