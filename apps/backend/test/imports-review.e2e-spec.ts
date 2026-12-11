/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { useTestDatabase } from './support/test-db';
import { bootApp, TestUser } from './support/import-app';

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

describeDb(
  'Import: validation, duplicates, categorising (Stories 5.4-5.6)',
  () => {
    jest.setTimeout(60_000);
    let ctx: Awaited<ReturnType<typeof bootApp>>;
    const http = () => ctx.http();

    beforeAll(async () => {
      ctx = await bootApp();
    });
    afterAll(async () => {
      await ctx?.app.close();
    });

    /** Uploads, confirms the signed mapping and returns the import id. */
    async function staged(u: TestUser, file: Buffer, name = 'a.csv') {
      const up = await ctx.upload(u, file, name).expect(201);
      await http()
        .put(`/api/v1/imports/${up.body.id}/mapping`)
        .set(u.auth)
        .send({ mapping: SIGNED })
        .expect(200);
      return up.body.id as string;
    }
    const rows = async (u: TestUser, id: string, view = 'all') =>
      (
        await http()
          .get(`/api/v1/imports/${id}/rows?view=${view}&pageSize=200`)
          .set(u.auth)
          .expect(200)
      ).body;
    const patch = (u: TestUser, id: string, rowId: string, body: object) =>
      http()
        .patch(`/api/v1/imports/${id}/rows/${rowId}`)
        .set(u.auth)
        .send(body);
    const category = async (u: TestUser, name: string, type = 'EXPENSE') =>
      (
        await http()
          .post('/api/v1/categories')
          .set(u.auth)
          .send({ name, type })
          .expect(201)
      ).body.id as string;
    const addTxn = (u: TestUser, body: object) =>
      http().post('/api/v1/transactions').set(u.auth).send(body).expect(201);

    describe('5.4 validation and normalisation', () => {
      it('classifies rows, gives each problem its own reason and rounds nothing', async () => {
        const u = await ctx.newUser();
        const id = await staged(
          u,
          csv(
            '2026-11-01,UPI-ZOMATO-111111111111,"-₹1,450.50"',
            '2026-11-02,Fee (bracketed),(380.00)',
            '2026-11-03,SALARY ACME,"85,000.00"',
            '2026-11-04,Opening balance,0.00',
            '2026-11-05,Coffee,-12.345',
            '2026-11-06,,-100.00',
            ',Mystery,-50.00',
            '2026-11-08,Rent,abc',
            '2026-11-09,Zero marker,0.00',
          ),
        );
        const r = await rows(u, id);
        const by = (n: number) =>
          r.items.find((i: { position: number }) => i.position === n);

        expect(by(1)).toMatchObject({
          status: 'READY',
          amountMinor: 145050,
          direction: 'EXPENSE',
        });
        expect(by(2)).toMatchObject({
          status: 'READY',
          amountMinor: 38000,
          direction: 'EXPENSE',
        });
        expect(by(3)).toMatchObject({
          status: 'READY',
          amountMinor: 8500000,
          direction: 'INCOME',
        });
        // Balance lines and zero amounts are left out by default, with the reason.
        expect(by(4)).toMatchObject({ status: 'EXCLUDED', autoExcluded: true });
        expect(by(4).problem).toMatch(/balance or total/);
        expect(by(9)).toMatchObject({ status: 'EXCLUDED', autoExcluded: true });
        expect(by(9).problem).toMatch(/zero/);
        // Excess precision is reported, not rounded.
        expect(by(5).status).toBe('NEEDS_ATTENTION');
        expect(by(5).amountMinor).toBeNull();
        expect(by(5).problem).toMatch(/more than two decimal places/);
        expect(by(6).status).toBe('READY');
        expect(by(7)).toMatchObject({ status: 'UNUSABLE' });
        expect(by(7).problem).toBe('There is no date in this row.');
        expect(by(8).problem).toMatch(/could not be read as a number/);
        expect(r.counts).toMatchObject({
          total: 9,
          ready: 4,
          needsAttention: 1,
          unusable: 2,
          excluded: 2,
        });
      });

      it('flags dates outside a sane range without importing them', async () => {
        const u = await ctx.newUser();
        const id = await staged(
          u,
          csv(
            '1995-01-01,Old,-10',
            '2999-01-01,Future,-10',
            '2026-11-01,Fine,-10',
          ),
        );
        const r = await rows(u, id, 'attention');
        expect(r.items).toHaveLength(2);
        expect(
          r.items.map((i: { problem: string }) => i.problem).join(' '),
        ).toMatch(/before 1 January 2000/);
        expect(
          r.items.map((i: { problem: string }) => i.problem).join(' '),
        ).toMatch(/in the future/);
      });

      it('corrects a row inline without a re-upload, and counts follow', async () => {
        const u = await ctx.newUser();
        const id = await staged(
          u,
          csv('2026-11-05,Coffee,-12.345', ',Mystery,-50.00'),
        );
        const r = await rows(u, id);
        const coffee = r.items[0];
        const mystery = r.items[1];

        const a = await patch(u, id, coffee.id, { amount: '12.35' }).expect(
          200,
        );
        expect(a.body.row).toMatchObject({
          status: 'READY',
          amountMinor: 1235,
        });
        // The correction goes through the same exact reader.
        await patch(u, id, coffee.id, { amount: '12.345' }).expect(400);
        await patch(u, id, coffee.id, { amount: '-5' }).expect(400);

        const b = await patch(u, id, mystery.id, { date: '2026-11-07' }).expect(
          200,
        );
        expect(b.body.row.status).toBe('READY');
        expect(b.body.counts).toMatchObject({
          ready: 2,
          unusable: 0,
          needsAttention: 0,
        });
        await patch(u, id, mystery.id, { date: '2026-13-45' }).expect(400);
      });

      it('excludes and re-includes a row, reflected in the counts', async () => {
        const u = await ctx.newUser();
        const id = await staged(
          u,
          csv('2026-11-05,Coffee,-12.35', '2026-11-06,Tea,-10.00'),
        );
        const r = await rows(u, id);
        const out = await patch(u, id, r.items[0].id, {
          excluded: true,
        }).expect(200);
        expect(out.body.row.status).toBe('EXCLUDED');
        expect(out.body.counts).toMatchObject({ excluded: 1, ready: 1 });
        const back = await patch(u, id, r.items[0].id, {
          excluded: false,
        }).expect(200);
        expect(back.body.row.status).toBe('READY');
        expect(back.body.counts).toMatchObject({ excluded: 0, ready: 2 });
      });

      it('keeps a zero-amount row out until it is given an amount', async () => {
        const u = await ctx.newUser();
        const id = await staged(u, csv('2026-11-05,Marker,0.00'));
        const r = await rows(u, id);
        const back = await patch(u, id, r.items[0].id, {
          excluded: false,
        }).expect(200);
        expect(back.body.row.status).toBe('UNUSABLE');
        const fixed = await patch(u, id, r.items[0].id, {
          amount: '5',
          direction: 'EXPENSE',
        }).expect(200);
        expect(fixed.body.row.status).toBe('READY');
      });

      it('reports one pattern when every row is unusable for the same reason', async () => {
        const u = await ctx.newUser();
        const lines = Array.from(
          { length: 12 },
          (_, i) => `2026-11-0${(i % 9) + 1},Item ${i},oops${i}`,
        );
        const id = await staged(u, csv(...lines));
        const r = await rows(u, id);
        expect(r.counts.unusable).toBe(12);
        expect(r.pattern).toMatchObject({ count: 12 });
        expect(r.pattern.reason).toMatch(/could not be read as a number/);
      });
    });

    describe('5.5 duplicate detection', () => {
      const file = csv(
        '2026-11-01,UPI-ZOMATO-111111111111,-450.00',
        '2026-11-02,BIGBASKET,-2350.00',
        '2026-11-03,SALARY ACME,85000.00',
      );

      it('flags rows that match existing entries on date, amount and direction', async () => {
        const u = await ctx.newUser();
        await addTxn(u, {
          amountMinor: 45000,
          direction: 'EXPENSE',
          date: '2026-11-01',
          note: 'Zomato dinner',
        });
        await addTxn(u, {
          amountMinor: 235000,
          direction: 'EXPENSE',
          date: '2026-11-02',
          note: 'BigBasket',
        });
        const id = await staged(u, file);
        const r = await rows(u, id);
        const dup = r.items.filter(
          (i: { status: string }) => i.status === 'SUSPECTED_DUPLICATE',
        );
        expect(dup).toHaveLength(2);
        // Shown against the record it matches, nothing discarded.
        expect(dup[0].duplicate.existing).toMatchObject({
          amountMinor: 45000,
          date: '2026-11-01',
        });
        expect(dup[1].duplicate.confidence).toBe('likely');
        expect(
          r.items.filter((i: { status: string }) => i.status === 'READY'),
        ).toHaveLength(1);
        expect(r.counts.total).toBe(3);
      });

      it('treats a wholly overlapping file as all duplicates, and a partial one as partly new', async () => {
        const u = await ctx.newUser();
        for (const [d, a, n] of [
          ['2026-11-01', 45000, 'Zomato'],
          ['2026-11-02', 235000, 'BigBasket'],
          ['2026-11-03', 8500000, 'Salary'],
        ] as const) {
          await addTxn(u, {
            amountMinor: a,
            direction: n === 'Salary' ? 'INCOME' : 'EXPENSE',
            date: d,
            note: n,
          });
        }
        const all = await staged(u, file);
        expect((await rows(u, all)).counts).toMatchObject({
          duplicates: 3,
          ready: 0,
        });

        const u2 = await ctx.newUser();
        await addTxn(u2, {
          amountMinor: 45000,
          direction: 'EXPENSE',
          date: '2026-11-01',
          note: 'Zomato',
        });
        const part = await staged(u2, file);
        expect((await rows(u2, part)).counts).toMatchObject({
          duplicates: 1,
          ready: 2,
        });
      });

      it('matches on direction too: the same amount the other way is not a duplicate', async () => {
        const u = await ctx.newUser();
        await addTxn(u, {
          amountMinor: 45000,
          direction: 'INCOME',
          date: '2026-11-01',
          note: 'Refund',
        });
        const id = await staged(
          u,
          csv('2026-11-01,UPI-ZOMATO-111111111111,-450.00'),
        );
        expect((await rows(u, id)).counts).toMatchObject({
          duplicates: 0,
          ready: 1,
        });
      });

      it('detects duplicates within the file and offers genuine repeats for a decision', async () => {
        const u = await ctx.newUser();
        const id = await staged(
          u,
          csv(
            '2026-11-13,BIGBASKET GROCERIES,-2350.00',
            '2026-11-13,BIGBASKET GROCERIES,-2350.00',
            '2026-11-13,Uber ride,-2350.00',
          ),
        );
        const r = await rows(u, id);
        expect(r.items[0].status).toBe('READY');
        expect(r.items[1].status).toBe('SUSPECTED_DUPLICATE');
        expect(r.items[1].duplicate.matchedRow).toMatchObject({ position: 1 });
        // Same date and amount but a different description is its own entry.
        expect(r.items[2].status).toBe('READY');
      });

      it('imports a row marked "not a duplicate" and does not ask again for the same file', async () => {
        const u = await ctx.newUser();
        await addTxn(u, {
          amountMinor: 45000,
          direction: 'EXPENSE',
          date: '2026-11-01',
          note: 'Zomato',
        });
        const one = csv('2026-11-01,UPI-ZOMATO-111111111111,-450.00');
        const id = await staged(u, one);
        const row = (await rows(u, id)).items[0];
        expect(row.status).toBe('SUSPECTED_DUPLICATE');

        const ok = await patch(u, id, row.id, { notDuplicate: true }).expect(
          200,
        );
        expect(ok.body.row.status).toBe('CONFIRMED_NOT_DUPLICATE');
        // An unrelated correction keeps the decision.
        const keep = await patch(u, id, row.id, {
          description: 'Zomato order',
        }).expect(200);
        expect(keep.body.row.status).toBe('CONFIRMED_NOT_DUPLICATE');

        // Uploading the same row again does not raise the same question.
        const again = await staged(u, one, 'again.csv');
        const r = await rows(u, again);
        expect(r.items[0].status).toBe('READY');
      });

      it('applies skip-all and add-all to every flagged row, optionally by date range', async () => {
        const u = await ctx.newUser();
        for (const d of ['2026-11-01', '2026-11-02', '2026-11-03']) {
          await addTxn(u, {
            amountMinor: 1000,
            direction: 'EXPENSE',
            date: d,
            note: 'Tea',
          });
        }
        const id = await staged(
          u,
          csv('2026-11-01,Tea,-10', '2026-11-02,Tea,-10', '2026-11-03,Tea,-10'),
        );
        expect((await rows(u, id)).counts.duplicates).toBe(3);

        const add = await http()
          .post(`/api/v1/imports/${id}/duplicates/bulk`)
          .set(u.auth)
          .send({ action: 'add_all', from: '2026-11-01', to: '2026-11-02' })
          .expect(201);
        expect(add.body.changed).toBe(2);
        expect(add.body.counts).toMatchObject({
          notDuplicates: 2,
          duplicates: 1,
        });

        const skip = await http()
          .post(`/api/v1/imports/${id}/duplicates/bulk`)
          .set(u.auth)
          .send({ action: 'skip_all' })
          .expect(201);
        expect(skip.body.counts).toMatchObject({
          notDuplicates: 0,
          duplicates: 3,
        });
      });

      it('still recognises an imported entry after it has been edited', async () => {
        const u = await ctx.newUser();
        const file2 = csv('2026-11-01,UPI-ZOMATO-111111111111,-450.00');
        const first = await staged(u, file2);
        const row = await ctx.prisma.importRow.findFirst({
          where: { importId: first },
        });
        // Stand in for a commit (sprint 13): the entry exists, linked to the row,
        // and the person has since changed its amount and note.
        const txn = await ctx.prisma.transaction.create({
          data: {
            userId: u.userId,
            direction: 'EXPENSE',
            amountMinor: 99900n,
            txnDate: new Date('2026-11-20'),
            note: 'Something else entirely',
          },
        });
        await ctx.prisma.importRow.update({
          where: { id: row.id },
          data: { transactionId: txn.id },
        });
        await ctx.prisma.import.update({
          where: { id: first },
          data: { status: 'COMMITTED' },
        });

        const again = await staged(u, file2, 'again.csv');
        const r = await rows(u, again);
        expect(r.items[0].status).toBe('SUSPECTED_DUPLICATE');
        expect(r.items[0].duplicate.existing.id).toBe(txn.id);
        expect(r.items[0].duplicate.confidence).toBe('likely');
      });
    });

    describe('5.6 bulk categorisation', () => {
      const big = csv(
        '2026-11-01,UPI-ZOMATO-111111111111,-450.00',
        '2026-11-02,UPI-ZOMATO-222222222222,-380.00',
        '2026-11-03,UPI-ZOMATO-333333333333,-120.00',
        '2026-11-04,AMAZON PAY INDIA REF8827412,-1299.50',
        '2026-11-05,AMAZON PAY INDIA REF9931205,-250.00',
        '2026-11-06,Starbucks Coffee,-300.00',
        '2026-11-07,AMAZON PAY INDIA REF1112223,500.00',
      );

      it('groups similar descriptions, splits a group that spans both directions, and starts with no suggestions', async () => {
        const u = await ctx.newUser();
        const id = await staged(u, big);
        const res = await http()
          .get(`/api/v1/imports/${id}/groups`)
          .set(u.auth)
          .expect(200);
        const g = res.body.items as {
          key: string;
          direction: string;
          rowCount: number;
          suggestion: unknown;
        }[];
        expect(g.find((x) => x.key.startsWith('upi zomato'))).toMatchObject({
          rowCount: 3,
          direction: 'EXPENSE',
        });
        const amazon = g.filter((x) => x.key === 'amazon pay india');
        expect(amazon.map((a) => [a.direction, a.rowCount]).sort()).toEqual([
          ['EXPENSE', 2],
          ['INCOME', 1],
        ]);
        expect(res.body.summary).toMatchObject({
          groups: 4,
          rows: 7,
          singleRowGroups: 2,
          hasHistory: false,
        });
        expect(g.every((x) => x.suggestion === null)).toBe(true);
      });

      it('assigns a category to every row of a group, validating direction and owner', async () => {
        const u = await ctx.newUser();
        const other = await ctx.newUser();
        const id = await staged(u, big);
        const food = await category(u, 'Takeaway');
        const income = await category(u, 'Refunds', 'INCOME');
        const key =
          'upi zomato zomato'.slice(0, 0) +
          (
            (await http().get(`/api/v1/imports/${id}/groups`).set(u.auth)).body
              .items as { key: string }[]
          ).find((x) => x.key.startsWith('upi zomato'))!.key;

        const res = await http()
          .post(`/api/v1/imports/${id}/groups/assign`)
          .set(u.auth)
          .send({ groupKey: key, direction: 'EXPENSE', categoryId: food })
          .expect(201);
        expect(res.body.updated).toBe(3);
        const r = await rows(u, id);
        expect(
          r.items.filter((i: { categoryId: string }) => i.categoryId === food),
        ).toHaveLength(3);

        // Wrong direction, and someone else's category, are refused.
        await http()
          .post(`/api/v1/imports/${id}/groups/assign`)
          .set(u.auth)
          .send({ groupKey: key, direction: 'EXPENSE', categoryId: income })
          .expect(400);
        const theirs = await category(other, 'Theirs');
        await http()
          .post(`/api/v1/imports/${id}/groups/assign`)
          .set(u.auth)
          .send({ groupKey: key, direction: 'EXPENSE', categoryId: theirs })
          .expect(404);

        const g = await http()
          .get(`/api/v1/imports/${id}/groups`)
          .set(u.auth)
          .expect(200);
        expect(g.body.summary.assignedRows).toBe(3);
        expect(
          g.body.items.find((x: { key: string }) => x.key === key),
        ).toMatchObject({ state: 'assigned', categoryId: food });
      });

      it("suggests from the person's own history and applies nothing until accepted", async () => {
        const u = await ctx.newUser();
        const food = await category(u, 'Takeaway');
        await addTxn(u, {
          amountMinor: 20000,
          direction: 'EXPENSE',
          date: '2026-10-01',
          categoryId: food,
          note: 'UPI-ZOMATO-999999999999',
        });
        const id = await staged(u, big);
        const res = await http()
          .get(`/api/v1/imports/${id}/groups`)
          .set(u.auth)
          .expect(200);
        const z = res.body.items.find((x: { key: string }) =>
          x.key.startsWith('upi zomato'),
        );
        expect(z.suggestion).toMatchObject({ categoryId: food, matches: 1 });
        expect(z.state).toBe('none');
        expect(res.body.summary.hasHistory).toBe(true);
        // Visible, but not applied.
        expect(
          (await rows(u, id)).items.every(
            (i: { categoryId: unknown }) => i.categoryId === null,
          ),
        ).toBe(true);

        const acc = await http()
          .post(`/api/v1/imports/${id}/groups/accept-suggestions`)
          .set(u.auth)
          .expect(201);
        expect(acc.body.updated).toBe(3);
      });

      it('lets rows stay uncategorised and keeps progress across a resume', async () => {
        const u = await ctx.newUser();
        const id = await staged(u, big);
        const food = await category(u, 'Takeaway');
        const g = (await http().get(`/api/v1/imports/${id}/groups`).set(u.auth))
          .body.items[0];
        await http()
          .post(`/api/v1/imports/${id}/groups/assign`)
          .set(u.auth)
          .send({ groupKey: g.key, direction: g.direction, categoryId: food })
          .expect(201);
        // A fresh read of the session, as after leaving and coming back.
        const again = await http()
          .get(`/api/v1/imports/${id}/groups`)
          .set(u.auth)
          .expect(200);
        expect(again.body.summary.assignedRows).toBe(g.rowCount);
        expect(again.body.summary.rows).toBe(7);
        // Clearing a group is allowed.
        await http()
          .post(`/api/v1/imports/${id}/groups/assign`)
          .set(u.auth)
          .send({ groupKey: g.key, direction: g.direction, categoryId: null })
          .expect(201);
        expect(
          (await http().get(`/api/v1/imports/${id}/groups`).set(u.auth)).body
            .summary.assignedRows,
        ).toBe(0);
      });

      it('assigns a very large group in one action', async () => {
        const u = await ctx.newUser();
        const lines = Array.from(
          { length: 3000 },
          (_, i) =>
            `2026-11-${String((i % 27) + 1).padStart(2, '0')},CAFE REF${100000 + i},-${10 + (i % 5)}.00`,
        );
        const id = await staged(u, csv(...lines));
        const food = await category(u, 'Cafes');
        const groups = (
          await http().get(`/api/v1/imports/${id}/groups`).set(u.auth)
        ).body;
        expect(groups.items[0].rowCount).toBe(3000);
        const res = await http()
          .post(`/api/v1/imports/${id}/groups/assign`)
          .set(u.auth)
          .send({
            groupKey: groups.items[0].key,
            direction: 'EXPENSE',
            categoryId: food,
          })
          .expect(201);
        expect(res.body.updated).toBe(3000);
      });

      it('says how many groups are single rows when descriptions are all different', async () => {
        const u = await ctx.newUser();
        const id = await staged(
          u,
          csv(
            '2026-11-01,Alpha shop,-10',
            '2026-11-02,Beta store,-20',
            '2026-11-03,Gamma mart,-30',
          ),
        );
        const g = (await http().get(`/api/v1/imports/${id}/groups`).set(u.auth))
          .body;
        expect(g.summary).toMatchObject({ groups: 3, singleRowGroups: 3 });
      });
    });

    describe('1.7 isolation', () => {
      it('hides rows, groups and row changes from other users', async () => {
        const a = await ctx.newUser();
        const b = await ctx.newUser();
        const id = await staged(a, csv('2026-11-01,Tea,-10'));
        const row = (await rows(a, id)).items[0];
        await http().get(`/api/v1/imports/${id}/rows`).set(b.auth).expect(404);
        await http()
          .get(`/api/v1/imports/${id}/groups`)
          .set(b.auth)
          .expect(404);
        await patch(b, id, row.id, { excluded: true }).expect(404);
        await http()
          .post(`/api/v1/imports/${id}/duplicates/bulk`)
          .set(b.auth)
          .send({ action: 'skip_all' })
          .expect(404);
        await http()
          .post(`/api/v1/imports/${id}/groups/accept-suggestions`)
          .set(b.auth)
          .expect(404);
        // A's row is untouched, and B cannot reach it through their own import.
        const bId = await staged(b, csv('2026-11-01,Tea,-10'));
        await patch(b, bId, row.id, { excluded: true }).expect(404);
        expect((await rows(a, id)).items[0].status).toBe('READY');
      });

      it("does not use another person's history for suggestions or duplicates", async () => {
        const a = await ctx.newUser();
        const b = await ctx.newUser();
        const food = await category(a, 'Takeaway');
        await addTxn(a, {
          amountMinor: 45000,
          direction: 'EXPENSE',
          date: '2026-11-01',
          categoryId: food,
          note: 'UPI-ZOMATO-1',
        });
        const id = await staged(
          b,
          csv('2026-11-01,UPI-ZOMATO-111111111111,-450.00'),
        );
        expect((await rows(b, id)).counts).toMatchObject({
          duplicates: 0,
          ready: 1,
        });
        const g = (await http().get(`/api/v1/imports/${id}/groups`).set(b.auth))
          .body;
        expect(g.items[0].suggestion).toBeNull();
      });
    });
  },
);
