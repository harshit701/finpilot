/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { randomUUID } from 'node:crypto';
import { useTestDatabase } from './support/test-db';
import { bootApp, TestUser } from './support/import-app';
import {
  addDays,
  shiftPeriod,
  startOfMonth,
  toDateOnly,
  todayInIST,
} from '../src/common/calendar';
import { formatRupees } from '../src/common/format';

const enabled = useTestDatabase();
const describeDb = enabled ? describe : describe.skip;

describeDb('Two-question checks with spaced review (Story 12.8)', () => {
  jest.setTimeout(120_000);
  let ctx: Awaited<ReturnType<typeof bootApp>>;
  const http = () => ctx.http();
  const FLAG = 'FEATURE_LESSON_CHECKS';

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

  const read = (u: TestUser, key: string) =>
    http().get(`/api/v1/education/${key}`).set(u.auth).expect(200);
  const forLesson = async (u: TestUser, key: string) =>
    (await http().get(`/api/v1/checks/lessons/${key}`).set(u.auth).expect(200))
      .body.questions;
  const answer = (u: TestUser, questionKey: string, choice: string) =>
    http()
      .post('/api/v1/checks/answers')
      .set(u.auth)
      .send({ questionKey, choice });
  /** Moves the person's latest answer's review date to today. */
  const makeDue = (u: TestUser, questionKey: string) =>
    ctx.prisma.checkAnswer.updateMany({
      where: { userId: u.userId, questionKey },
      data: { nextDueOn: toDateOnly(todayInIST()) },
    });

  it('asks nothing before the lesson has been read', async () => {
    const u = await ctx.newUser();
    expect(await forLesson(u, 'concept.investing')).toEqual([]);
    await answer(u, 'check.investing.how_counted', 'own').expect(404);
  });

  it('schedules 3 days after a first right answer, 2 weeks after a right review and 3 days after a wrong one (test 1)', async () => {
    const u = await ctx.newUser();
    await read(u, 'concept.investing');
    const [q] = await forLesson(u, 'concept.investing');
    expect(q.questionKey).toBe('check.investing.how_counted');
    // The right answer is not sent with the question.
    expect(JSON.stringify(q)).not.toContain('correct');

    const first = await answer(u, q.questionKey, 'own').expect(201);
    expect(first.body).toEqual({
      correct: true,
      answer: { id: 'own', text: 'On its own, outside money spent' },
      nextDueOn: addDays(todayInIST(), 3),
    });
    // Not asked again before its review date.
    expect(await forLesson(u, 'concept.investing')).toEqual([]);
    await answer(u, q.questionKey, 'own').expect(409);

    await makeDue(u, q.questionKey);
    const due = (await http().get('/api/v1/checks/due').set(u.auth).expect(200))
      .body.questions;
    expect(due.map((d: any) => d.questionKey)).toEqual([q.questionKey]);
    const right = await answer(u, q.questionKey, 'own').expect(201);
    expect(right.body.nextDueOn).toBe(addDays(todayInIST(), 14));

    await makeDue(u, q.questionKey);
    const wrong = await answer(u, q.questionKey, 'spending').expect(201);
    expect(wrong.body.correct).toBe(false);
    expect(wrong.body.nextDueOn).toBe(addDays(todayInIST(), 3));
  });

  it("computes a figure question's right answer from the dashboard's own totals (test 2)", async () => {
    const u = await ctx.newUser();
    const last = startOfMonth(shiftPeriod('month', todayInIST(), -1));
    for (const [d, dir, amt] of [
      [0, 'INCOME', 6_000_000],
      [3, 'EXPENSE', 2_000_000],
      [9, 'EXPENSE', 1_015_000],
    ] as const) {
      await http()
        .post('/api/v1/transactions')
        .set(u.auth)
        .send({
          amountMinor: amt,
          direction: dir,
          date: addDays(last, d),
          clientRequestId: randomUUID(),
        })
        .expect(201);
    }
    await read(u, 'concept.surplus');
    const qs = await forLesson(u, 'concept.surplus');
    const fig = qs.find((q: any) => q.questionKey === 'check.surplus.figures');
    const dash = (
      await http()
        .get('/api/v1/dashboard')
        .query({ period: 'month', anchor: last })
        .set(u.auth)
        .expect(200)
    ).body.totals;
    const res = await answer(u, fig.questionKey, 'difference').expect(201);
    expect(res.body.correct).toBe(true);
    expect(res.body.answer.text).toBe(formatRupees(dash.surplusMinor));
    expect(fig.text).toContain(formatRupees(dash.incomeMinor));
  });

  it('returns no score, mark or streak anywhere (test 3)', async () => {
    const u = await ctx.newUser();
    await read(u, 'concept.transfers');
    const [q] = await forLesson(u, 'concept.transfers');
    const res = await answer(u, q.questionKey, 'neither').expect(201);
    expect(Object.keys(res.body).sort()).toEqual([
      'answer',
      'correct',
      'nextDueOn',
    ]);
    expect(JSON.stringify(res.body)).not.toMatch(/score|streak|points|mark/i);
  });

  it('with the switch off, the routes do not exist', async () => {
    process.env[FLAG] = 'false';
    const u = await ctx.newUser();
    await http().get('/api/v1/checks/due').set(u.auth).expect(404);
  });
});
