/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useTestDatabase } from './support/test-db';
import { bootApp } from './support/import-app';
import { buildXlsx, buildZipBomb, oleContainer } from './support/xlsx-builder';

const enabled = useTestDatabase();
const describeDb = enabled ? describe : describe.skip;

const fixture = (name: string) =>
  readFileSync(join(__dirname, 'fixtures/imports', name));

describeDb('Import: upload, detection, mapping (Stories 5.1-5.3)', () => {
  jest.setTimeout(60_000);
  let ctx: Awaited<ReturnType<typeof bootApp>>;
  const { http } = {
    http: () => ctx.http(),
  };

  beforeAll(async () => {
    ctx = await bootApp();
  });
  afterAll(async () => {
    await ctx?.app.close();
  });

  const stagedCount = (importId: string) =>
    ctx.prisma.importRow.count({ where: { importId } });
  const txnCount = (userId: string) =>
    ctx.prisma.transaction.count({ where: { userId } });

  describe('5.1 upload', () => {
    it('states the limits before any upload', async () => {
      const u = await ctx.newUser();
      const res = await http()
        .get('/api/v1/imports/limits')
        .set(u.auth)
        .expect(200);
      expect(res.body).toMatchObject({
        maxFileBytes: 5242880,
        maxFileLabel: '5 MB',
      });
    });

    it('accepts a CSV, creates a session and writes no transaction', async () => {
      const u = await ctx.newUser();
      const res = await ctx
        .upload(u, fixture('bank-comma.csv'), 'hdfc.csv')
        .expect(201);
      expect(res.body).toMatchObject({
        status: 'UPLOADED',
        rowCount: 6,
        fileFormat: 'csv',
        fileName: 'hdfc.csv',
      });
      expect(res.body.id).toBeDefined();
      expect(await stagedCount(res.body.id)).toBe(6);
      expect(await txnCount(u.userId)).toBe(0);
    });

    it('accepts an XLSX', async () => {
      const u = await ctx.newUser();
      const xlsx = buildXlsx([
        {
          name: 'S',
          rows: [
            ['Date', 'Description', 'Amount'],
            [{ date: 46000 }, 'Tea', -10],
          ],
        },
      ]);
      const res = await ctx.upload(u, xlsx, 'a.xlsx').expect(201);
      expect(res.body).toMatchObject({ fileFormat: 'xlsx', rowCount: 1 });
    });

    it('rejects a renamed file, an empty file and a corrupt file with readable messages', async () => {
      const u = await ctx.newUser();
      const renamed = await ctx
        .upload(u, buildXlsx([{ name: 'S', rows: [['a', 'b']] }]), 'a.csv')
        .expect(400);
      expect(renamed.body.error.message).toMatch(/do not match its name/);

      const empty = await ctx.upload(u, Buffer.alloc(0), 'a.csv').expect(400);
      expect(empty.body.error.message).toMatch(/empty/i);

      const corrupt = await ctx
        .upload(u, Buffer.from('PK\x03\x04 broken'), 'a.xlsx')
        .expect(400);
      expect(corrupt.body.error.message).toMatch(/could not be read/i);
      expect(JSON.stringify(corrupt.body)).not.toMatch(/stack|zlib|saxes/i);

      expect(await txnCount(u.userId)).toBe(0);
    });

    it('reports a password-protected workbook plainly', async () => {
      const u = await ctx.newUser();
      const res = await ctx.upload(u, oleContainer(), 'a.xlsx').expect(400);
      expect(res.body.error.message).toMatch(/password/i);
    });

    it('rejects an oversized file with the stated limit (413)', async () => {
      const u = await ctx.newUser();
      const big = Buffer.alloc(5 * 1024 * 1024 + 10, 65);
      const res = await ctx.upload(u, big, 'a.csv').expect(413);
      expect(res.body.error.message).toMatch(/5 MB limit/);
    });

    it('stops a compression bomb without exhausting memory', async () => {
      const u = await ctx.newUser();
      const res = await ctx.upload(
        u,
        buildZipBomb(60 * 1024 * 1024, true),
        'a.xlsx',
      );
      expect([400, 413]).toContain(res.status);
    });

    it('refuses a file with headings and no rows, saying why, and keeps nothing (QA D10)', async () => {
      const u = await ctx.newUser();
      const res = await ctx
        .upload(u, fixture('headers-only.csv'), 'h.csv')
        .expect(400);
      expect(res.body.error.message).toMatch(/no transaction rows/);
      expect(
        await ctx.prisma.import.count({ where: { userId: u.userId } }),
      ).toBe(0);
    });

    it('says what is missing when a file has only one column', async () => {
      const u = await ctx.newUser();
      const res = await ctx
        .upload(u, Buffer.from('just some words\nand more words\n'), 'a.csv')
        .expect(400);
      expect(res.body.error.message).toMatch(/Only one column/);
    });

    it('requires a file', async () => {
      const u = await ctx.newUser();
      await http().post('/api/v1/imports').set(u.auth).expect(400);
    });

    it('requires a signed-in user', async () => {
      await http().post('/api/v1/imports').expect(401);
      await http().get('/api/v1/imports').expect(401);
    });

    it('limits how many unfinished sessions one person holds', async () => {
      const u = await ctx.newUser();
      for (let i = 0; i < 10; i++) {
        await ctx
          .upload(u, fixture('semicolon-signed.csv'), `f${i}.csv`)
          .expect(201);
      }
      const res = await ctx
        .upload(u, fixture('semicolon-signed.csv'), 'f11.csv')
        .expect(409);
      expect(res.body.error.message).toMatch(/not finished/);
    });

    it('lets an unfinished import be discarded, with its staged rows', async () => {
      const u = await ctx.newUser();
      const up = await ctx
        .upload(u, fixture('semicolon-signed.csv'), 'a.csv')
        .expect(201);
      await http()
        .delete(`/api/v1/imports/${up.body.id}`)
        .set(u.auth)
        .expect(200);
      expect(await stagedCount(up.body.id)).toBe(0);
      await http().get(`/api/v1/imports/${up.body.id}`).set(u.auth).expect(404);
    });
  });

  describe('5.2 detection', () => {
    it('suggests roles with confidence and asks about an ambiguous date column', async () => {
      const u = await ctx.newUser();
      const res = await ctx
        .upload(
          u,
          Buffer.from(
            'Date,Description,Amount\n03/04/2026,A,-10\n05/06/2026,B,20\n',
          ),
          'a.csv',
        )
        .expect(201);
      expect(res.body.detection.dateAmbiguous).toBe(true);
      expect(res.body.detection.dateFormat).toBeNull();
      expect(
        res.body.detection.dateOptions
          .map((o: { format: string }) => o.format)
          .sort(),
      ).toEqual(['DMY', 'MDY']);
      expect(res.body.suggestedMapping.dateFormat).toBeNull();
      expect(res.body.detection.roles.date.confidence).toBeDefined();
    });

    it('suggests split columns and the day-first format for a bank file', async () => {
      const u = await ctx.newUser();
      const res = await ctx
        .upload(u, fixture('bank-comma.csv'), 'hdfc.csv')
        .expect(201);
      expect(res.body.suggestedMapping).toMatchObject({
        date: 0,
        description: 1,
        amountMode: 'split',
        debit: 3,
        credit: 4,
        dateFormat: 'DMY',
      });
      expect(res.body.headers[0]).toBe('Date');
      expect(res.body.sampleRows).toHaveLength(6);
    });
  });

  describe('5.3 mapping', () => {
    const goodMapping = {
      date: 0,
      description: 1,
      amountMode: 'split',
      amount: null,
      debit: 3,
      credit: 4,
      indicator: null,
      negativeMeans: 'out',
      dateFormat: 'DMY',
      reference: 2,
    };

    it('previews how rows read before anything is saved', async () => {
      const u = await ctx.newUser();
      const up = await ctx
        .upload(u, fixture('bank-comma.csv'), 'a.csv')
        .expect(201);
      const res = await http()
        .post(`/api/v1/imports/${up.body.id}/mapping/preview`)
        .set(u.auth)
        .send({ mapping: goodMapping })
        .expect(201);
      expect(res.body.canConfirm).toBe(true);
      expect(res.body.samples[1]).toMatchObject({
        date: '2026-11-02',
        amountMinor: 8500000,
        direction: 'INCOME',
      });
      const row = await ctx.prisma.importRow.findFirst({
        where: { importId: up.body.id },
      });
      expect(row.parsedDate).toBeNull();
    });

    it('re-reads dates when the format changes', async () => {
      const u = await ctx.newUser();
      const up = await ctx
        .upload(u, fixture('bank-comma.csv'), 'a.csv')
        .expect(201);
      const day = await http()
        .post(`/api/v1/imports/${up.body.id}/mapping/preview`)
        .set(u.auth)
        .send({ mapping: goodMapping })
        .expect(201);
      const month = await http()
        .post(`/api/v1/imports/${up.body.id}/mapping/preview`)
        .set(u.auth)
        .send({ mapping: { ...goodMapping, dateFormat: 'MDY' } })
        .expect(201);
      expect(day.body.totals.dateProblems).toBe(0);
      expect(month.body.totals.dateProblems).toBeGreaterThan(0);
      expect(month.body.samples[0].date).toBe('2026-01-11');
    });

    it('blocks confirmation naming the missing role', async () => {
      const u = await ctx.newUser();
      const up = await ctx
        .upload(u, fixture('bank-comma.csv'), 'a.csv')
        .expect(201);
      const res = await http()
        .put(`/api/v1/imports/${up.body.id}/mapping`)
        .set(u.auth)
        .send({ mapping: { ...goodMapping, date: null, dateFormat: null } })
        .expect(400);
      const text = JSON.stringify(res.body.error);
      expect(text).toMatch(/date/i);
      const after = await http()
        .get(`/api/v1/imports/${up.body.id}`)
        .set(u.auth)
        .expect(200);
      expect(after.body.status).toBe('UPLOADED');
    });

    it('prevents one column from taking two roles', async () => {
      const u = await ctx.newUser();
      const up = await ctx
        .upload(u, fixture('bank-comma.csv'), 'a.csv')
        .expect(201);
      const res = await http()
        .put(`/api/v1/imports/${up.body.id}/mapping`)
        .set(u.auth)
        .send({ mapping: { ...goodMapping, credit: 3 } })
        .expect(400);
      expect(JSON.stringify(res.body.error)).toMatch(/one role/);
    });

    it('rejects malformed mappings through validation', async () => {
      const u = await ctx.newUser();
      const up = await ctx
        .upload(u, fixture('bank-comma.csv'), 'a.csv')
        .expect(201);
      await http()
        .put(`/api/v1/imports/${up.body.id}/mapping`)
        .set(u.auth)
        .send({ mapping: { ...goodMapping, dateFormat: 'XYZ' } })
        .expect(400);
      await http()
        .put(`/api/v1/imports/${up.body.id}/mapping`)
        .set(u.auth)
        .send({ mapping: { ...goodMapping, extra: 1 } })
        .expect(400);
    });

    it('confirms a mapping, reads every row into staging and writes no transaction', async () => {
      const u = await ctx.newUser();
      const up = await ctx
        .upload(u, fixture('bank-comma.csv'), 'a.csv')
        .expect(201);
      const res = await http()
        .put(`/api/v1/imports/${up.body.id}/mapping`)
        .set(u.auth)
        .send({ mapping: goodMapping })
        .expect(200);
      expect(res.body.status).toBe('MAPPED');
      expect(res.body.mapping.dateFormat).toBe('DMY');
      expect(res.body.dateRange).toEqual({
        from: '2026-11-01',
        to: '2026-11-13',
      });
      const row = await ctx.prisma.importRow.findFirst({
        where: { importId: up.body.id, position: 3 },
      });
      expect(row.parsedAmountMinor).toBe(129950n);
      expect(row.parsedDirection).toBe('EXPENSE');
      expect(await txnCount(u.userId)).toBe(0);
    });

    it('remembers the confirmed mapping and applies it to the next matching file', async () => {
      const u = await ctx.newUser();
      const first = await ctx
        .upload(u, fixture('bank-comma.csv'), 'a.csv')
        .expect(201);
      expect(first.body.detection.savedMapping).toBe('none');
      await http()
        .put(`/api/v1/imports/${first.body.id}/mapping`)
        .set(u.auth)
        .send({ mapping: { ...goodMapping, reference: null } })
        .expect(200);

      const second = await ctx
        .upload(u, fixture('bank-comma.csv'), 'b.csv')
        .expect(201);
      expect(second.body.detection.savedMapping).toBe('applied');
      expect(second.body.suggestedMapping.reference).toBeNull();
    });

    it('does not apply a remembered mapping that no longer fits the data', async () => {
      const u = await ctx.newUser();
      const csv = (d1: string, d2: string) =>
        Buffer.from(
          `Date,Description,Amount\n${d1},Tea,-10\n${d2},Coffee,-20\n`,
        );
      const first = await ctx
        .upload(u, csv('13/11/2026', '14/11/2026'), 'a.csv')
        .expect(201);
      await http()
        .put(`/api/v1/imports/${first.body.id}/mapping`)
        .set(u.auth)
        .send({
          mapping: {
            date: 0,
            description: 1,
            amountMode: 'signed',
            amount: 2,
            debit: null,
            credit: null,
            indicator: null,
            negativeMeans: 'out',
            dateFormat: 'DMY',
            reference: null,
          },
        })
        .expect(200);
      // Same headings, but the bank now writes dates year-first.
      const next = await ctx
        .upload(u, csv('2026-11-13', '2026-11-14'), 'b.csv')
        .expect(201);
      expect(next.body.detection.savedMapping).toBe('stale');
      expect(next.body.detection.savedMappingNote).toMatch(/not applied/);
      expect(next.body.suggestedMapping.dateFormat).toBe('YMD');
    });
  });

  describe('1.7 isolation', () => {
    it('hides imports, rows and mappings from other users (404, never 403)', async () => {
      const a = await ctx.newUser();
      const b = await ctx.newUser();
      const up = await ctx
        .upload(a, fixture('bank-comma.csv'), 'a.csv')
        .expect(201);
      const id = up.body.id as string;
      const mapping = {
        date: 0,
        description: 1,
        amountMode: 'split',
        amount: null,
        debit: 3,
        credit: 4,
        indicator: null,
        negativeMeans: 'out',
        dateFormat: 'DMY',
        reference: null,
      };

      await http().get(`/api/v1/imports/${id}`).set(b.auth).expect(404);
      await http().delete(`/api/v1/imports/${id}`).set(b.auth).expect(404);
      await http()
        .post(`/api/v1/imports/${id}/mapping/preview`)
        .set(b.auth)
        .send({ mapping })
        .expect(404);
      await http()
        .put(`/api/v1/imports/${id}/mapping`)
        .set(b.auth)
        .send({ mapping })
        .expect(404);
      const list = await http().get('/api/v1/imports').set(b.auth).expect(200);
      expect(list.body.items).toEqual([]);

      // A's saved mapping is not offered to B for the same headings.
      await http()
        .put(`/api/v1/imports/${id}/mapping`)
        .set(a.auth)
        .send({ mapping })
        .expect(200);
      const bUp = await ctx
        .upload(b, fixture('bank-comma.csv'), 'b.csv')
        .expect(201);
      expect(bUp.body.detection.savedMapping).toBe('none');

      // And the original is untouched.
      const still = await http()
        .get(`/api/v1/imports/${id}`)
        .set(a.auth)
        .expect(200);
      expect(still.body.status).toBe('MAPPED');
    });
  });
});
