/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { randomUUID } from 'node:crypto';
import { useTestDatabase } from './support/test-db';
import { bootApp, TestUser } from './support/import-app';
import { addDays, startOfMonth, todayInIST } from '../src/common/calendar';
import { lintTone } from '../src/understanding/content/tone-lint';

const enabled = useTestDatabase();
const describeDb = enabled ? describe : describe.skip;

describeDb('Right lesson at the right moment (Story 12.7)', () => {
  jest.setTimeout(120_000);
  let ctx: Awaited<ReturnType<typeof bootApp>>;
  const http = () => ctx.http();
  const FLAG = 'FEATURE_TIMELY_LESSONS';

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

  const categoryOf = async (u: TestUser, type: string) =>
    (
      await http().get('/api/v1/categories').set(u.auth).expect(200)
    ).body.items.find((c: any) => c.type === type);
  const add = (
    u: TestUser,
    direction: string,
    amountMinor: number,
    categoryId?: string,
    date?: string,
  ) =>
    http()
      .post('/api/v1/transactions')
      .set(u.auth)
      .send({
        amountMinor,
        direction,
        categoryId,
        date,
        clientRequestId: randomUUID(),
      })
      .expect(201);
  const moment = async (u: TestUser) =>
    (await http().get('/api/v1/lessons/moment').set(u.auth).expect(200)).body
      .lesson;
  /** Moves the last showing back past the visit window. */
  const nextVisit = (u: TestUser) =>
    ctx.prisma.lessonMoment.updateMany({
      where: { userId: u.userId },
      data: { shownAt: new Date(Date.now() - 13 * 3_600_000) },
    });

  it('shows nothing when nothing has happened', async () => {
    const u = await ctx.newUser();
    expect(await moment(u)).toBeNull();
  });

  it('shows the investing explanation once, after the first investing entry (test 1)', async () => {
    const u = await ctx.newUser();
    const inv = await categoryOf(u, 'INVESTING');
    await add(u, 'EXPENSE', 500000, inv.id);
    const lesson = await moment(u);
    expect(lesson).toEqual(
      expect.objectContaining({
        contentKey: 'concept.investing',
        trigger: 'first_investing_entry',
      }),
    );
    expect(lesson.paragraphs.length).toBeGreaterThan(0);
    // Shown once: not volunteered again, even on a later visit.
    await nextVisit(u);
    expect(await moment(u)).toBeNull();
    // And it counts as read in Learn, like any other read.
    const learn = (
      await http().get('/api/v1/education').set(u.auth).expect(200)
    ).body.items;
    expect(
      learn.find((i: any) => i.contentKey === 'concept.investing').state,
    ).toBe('seen');
  });

  it('shows one lesson per visit when two triggers fire; the other waits (test 2)', async () => {
    const u = await ctx.newUser();
    await add(u, 'EXPENSE', 500000, (await categoryOf(u, 'INVESTING')).id);
    await add(u, 'EXPENSE', 200000, (await categoryOf(u, 'TRANSFER')).id);
    expect((await moment(u)).contentKey).toBe('concept.investing');
    expect(await moment(u)).toBeNull();
    await nextVisit(u);
    expect((await moment(u)).contentKey).toBe('concept.transfers');
  });

  it('stores "This helped" with key and version (test 3)', async () => {
    const u = await ctx.newUser();
    await add(u, 'EXPENSE', 500000, (await categoryOf(u, 'INVESTING')).id);
    const lesson = await moment(u);
    await http()
      .post('/api/v1/lessons/helped')
      .set(u.auth)
      .send({ contentKey: lesson.contentKey, contentVersion: lesson.version })
      .expect(204);
    const rows = await ctx.prisma.lessonFeedback.findMany({
      where: { userId: u.userId },
    });
    expect(rows).toEqual([
      expect.objectContaining({
        contentKey: 'concept.investing',
        contentVersion: lesson.version,
        helped: true,
      }),
    ]);
    // A lesson that was never shown cannot be marked.
    await http()
      .post('/api/v1/lessons/helped')
      .set(u.auth)
      .send({ contentKey: 'concept.transfers', contentVersion: 1 })
      .expect(404);
  });

  it('passes the tone lint on every lesson it shows (test 4)', async () => {
    const u = await ctx.newUser();
    await add(u, 'EXPENSE', 500000, (await categoryOf(u, 'INVESTING')).id);
    const lesson = await moment(u);
    const text = [lesson.title, ...lesson.paragraphs].join('\n');
    expect(lintTone(text)).toEqual([]);
  });

  it('does not fire on a month the app flags as possibly incomplete (Story 6.5)', async () => {
    const u = await ctx.newUser();
    const last = startOfMonth(addDays(startOfMonth(todayInIST()), -1));
    // Two entries a month apart: the gap makes the month possibly incomplete.
    await add(u, 'INCOME', 100000, undefined, last);
    await add(u, 'EXPENSE', 500000, undefined, addDays(last, 1));
    expect(await moment(u)).toBeNull();
  });

  it('fires the surplus explanation for a recorded month where more went out than came in', async () => {
    const u = await ctx.newUser();
    const last = startOfMonth(addDays(startOfMonth(todayInIST()), -1));
    await add(u, 'INCOME', 100000, undefined, last);
    for (let d = 0; d < 28; d += 3) {
      await add(u, 'EXPENSE', 50000, undefined, addDays(last, d));
    }
    expect((await moment(u))?.contentKey).toBe('concept.surplus');
  });

  it('with the switch off, the route does not exist', async () => {
    process.env[FLAG] = 'false';
    const u = await ctx.newUser();
    await http().get('/api/v1/lessons/moment').set(u.auth).expect(404);
  });
});
