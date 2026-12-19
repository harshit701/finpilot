/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
import fc from 'fast-check';
import { useTestDatabase } from './support/test-db';
import { bootApp, type TestUser } from './support/import-app';

const enabled = useTestDatabase();
const describeDb = enabled ? describe : describe.skip;

const SIGNED = {
  date: 0,
  description: 1,
  amountMode: 'signed',
  amount: 2,
  debit: null,
  credit: null,
  indicator: null,
  negativeMeans: 'out',
  dateFormat: 'YMD',
  reference: null,
};

const csv = (...lines: string[]) =>
  Buffer.from(['Date,Description,Amount', ...lines].join('\n') + '\n');

/** Three statements that overlap, as real monthly downloads do. */
const FILES = [
  csv(
    '2026-11-01,Alpha,-10.00',
    '2026-11-02,Beta,-20.00',
    '2026-11-03,Pay,500.00',
  ),
  csv(
    '2026-11-02,Beta,-20.00',
    '2026-11-03,Pay,500.00',
    '2026-11-04,Gamma,-30.50',
  ),
  csv('2026-11-05,Delta,-1.25', '2026-11-06,Refund,2.00'),
];

type Op =
  | { kind: 'import'; file: number }
  | { kind: 'reverse'; pick: number }
  | { kind: 'delete'; pick: number }
  | { kind: 'restore'; pick: number }
  | { kind: 'edit'; pick: number };

/**
 * R4 Import and undo. A random sequence of imports, undos, deletes,
 * restores and edits runs against a fresh account, and after every step the
 * invariants are checked: a reversed import stays reversed, nothing it
 * removed can come back, and Home's figures equal the live rows. This is
 * the bug class behind QA D2.
 */
describeDb('R4 import and undo invariants (e2e)', () => {
  jest.setTimeout(300_000);
  let ctx: Awaited<ReturnType<typeof bootApp>>;
  const http = () => ctx.http();

  beforeAll(async () => {
    ctx = await bootApp();
  });
  afterAll(async () => {
    await ctx?.app.close();
  });

  async function staged(u: TestUser, file: Buffer) {
    const up = await ctx.upload(u, file, 'statement.csv').expect(201);
    await http()
      .put(`/api/v1/imports/${up.body.id}/mapping`)
      .set(u.auth)
      .send({ mapping: SIGNED })
      .expect(200);
    return up.body.id as string;
  }
  const commit = (u: TestUser, id: string) =>
    http().post(`/api/v1/imports/${id}/commit`).set(u.auth);
  const reverse = (u: TestUser, id: string) =>
    http()
      .post(`/api/v1/imports/${id}/reverse`)
      .set(u.auth)
      .send({ acknowledgeEdited: true });

  async function checkInvariants(u: TestUser, reversed: Set<string>) {
    const prisma = ctx.prisma;
    // 1. A reversed import has no live rows.
    if (reversed.size) {
      const revived = await prisma.transaction.count({
        where: {
          userId: u.userId,
          importId: { in: [...reversed] },
          deletedAt: null,
        },
      });
      expect(revived).toBe(0);
    }
    // 2. Home's figures equal the live rows (all uncategorised here).
    const rows = await prisma.transaction.findMany({
      where: {
        userId: u.userId,
        deletedAt: null,
        txnDate: { gte: new Date('2026-11-01'), lte: new Date('2026-11-30') },
      },
      select: { direction: true, amountMinor: true },
    });
    const sum = (d: string) =>
      rows
        .filter((r: any) => r.direction === d)
        .reduce((n: number, r: any) => n + Number(r.amountMinor), 0);
    const d = (
      await http()
        .get('/api/v1/dashboard?period=month&anchor=2026-11-15')
        .set(u.auth)
        .expect(200)
    ).body;
    expect(d.totals.expenseMinor).toBe(sum('EXPENSE'));
    expect(d.totals.incomeMinor).toBe(sum('INCOME'));
    // 3. History lists exactly the live rows.
    const list = (
      await http()
        .get('/api/v1/transactions?pageSize=100&from=2026-11-01&to=2026-11-30')
        .set(u.auth)
        .expect(200)
    ).body;
    expect(list.total).toBe(rows.length);
  }

  const op: fc.Arbitrary<Op> = fc.oneof(
    fc.record({
      kind: fc.constant('import' as const),
      file: fc.integer({ min: 0, max: 2 }),
    }),
    fc.record({ kind: fc.constant('reverse' as const), pick: fc.nat() }),
    fc.record({ kind: fc.constant('delete' as const), pick: fc.nat() }),
    fc.record({ kind: fc.constant('restore' as const), pick: fc.nat() }),
    fc.record({ kind: fc.constant('edit' as const), pick: fc.nat() }),
  );

  it('keeps undo final and the figures true through any sequence of steps', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(op, { minLength: 3, maxLength: 10 }),
        async (ops) => {
          const u = await ctx.newUser();
          const committed: string[] = [];
          const reversed = new Set<string>();
          const deleted: string[] = [];

          const liveIds = async () =>
            (
              await ctx.prisma.transaction.findMany({
                where: { userId: u.userId, deletedAt: null },
                select: { id: true },
                orderBy: { id: 'asc' },
              })
            ).map((r: { id: string }) => r.id);

          for (const step of ops) {
            if (step.kind === 'import') {
              const id = await staged(u, FILES[step.file]);
              const [a, b] = await Promise.all([commit(u, id), commit(u, id)]);
              // A double commit gives one result, never two sets of rows.
              for (const r of [a, b]) expect([200, 409]).toContain(r.status);
              const ok = [a, b].filter((r) => r.status === 200);
              expect(ok.length).toBeGreaterThanOrEqual(1);
              const rows = await ctx.prisma.transaction.count({
                where: { importId: id },
              });
              expect(rows).toBe(ok[0].body.imported);
              committed.push(id);
            } else if (step.kind === 'reverse' && committed.length) {
              const id = committed[step.pick % committed.length];
              await reverse(u, id).expect(200);
              reversed.add(id);
            } else if (step.kind === 'delete') {
              const ids = await liveIds();
              if (!ids.length) continue;
              const id = ids[step.pick % ids.length];
              await http()
                .delete(`/api/v1/transactions/${id}`)
                .set(u.auth)
                .expect((r) => expect([200, 204]).toContain(r.status));
              deleted.push(id);
            } else if (step.kind === 'restore' && deleted.length) {
              const id = deleted[step.pick % deleted.length];
              const row = await ctx.prisma.transaction.findUnique({
                where: { id },
              });
              const res = await http()
                .post(`/api/v1/transactions/${id}/restore`)
                .set(u.auth);
              if (row.importId && reversed.has(row.importId)) {
                // Undo never brings back what reversing an import removed.
                expect(res.status).toBeGreaterThanOrEqual(400);
              }
            } else if (step.kind === 'edit') {
              const ids = await liveIds();
              if (!ids.length) continue;
              const id = ids[step.pick % ids.length];
              await http()
                .patch(`/api/v1/transactions/${id}`)
                .set(u.auth)
                .send({ note: 'edited' })
                .expect(200);
            }
            await checkInvariants(u, reversed);
          }

          // Every reversed row is unreachable through the API.
          for (const id of reversed) {
            const rows = await ctx.prisma.transaction.findMany({
              where: { importId: id },
              select: { id: true },
            });
            for (const r of rows) {
              const edit = await http()
                .patch(`/api/v1/transactions/${r.id}`)
                .set(u.auth)
                .send({ note: 'revive' });
              expect(edit.status).toBe(404);
            }
          }
        },
      ),
      { numRuns: 10 },
    );
  });

  it('imports a statement again after its first import was undone', async () => {
    const u = await ctx.newUser();
    const first = await staged(u, FILES[0]);
    await commit(u, first).expect(200);
    await reverse(u, first).expect(200);
    const again = await staged(u, FILES[0]);
    const res = await commit(u, again).expect(200);
    // The undone rows are gone, so they are not duplicates of anything.
    expect(res.body).toMatchObject({ imported: 3, skippedDuplicates: 0 });
  });
});
