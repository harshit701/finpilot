/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import { Test } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrivacyService } from './privacy.service';
import { PrismaService } from '../prisma/prisma.service';
import { CONSENT_VERSION } from './consent.content';

const TABLES = [
  'merchantMemory',
  'lessonMoment',
  'lessonFeedback',
  'checkAnswer',
  'transaction',
  'importRow',
  'import',
  'duplicateDecision',
  'savedMapping',
  'category',
  'goal',
  'declaredObligation',
  'declaration',
  'completenessDismissal',
  'educationDelivery',
  'observationDismissal',
  'consentRecord',
  'authToken',
  'session',
] as const;

describe('PrivacyService', () => {
  let service: PrivacyService;
  let prisma: Record<string, any>;
  const calls: string[] = [];

  beforeEach(async () => {
    calls.length = 0;
    prisma = {
      user: {
        findUnique: jest.fn(),
        delete: jest.fn((a) => {
          calls.push('user');
          return Promise.resolve(a);
        }),
      },
      $transaction: jest.fn((ops: unknown[]) => Promise.all(ops)),
    };
    for (const t of TABLES) {
      prisma[t] = {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
        deleteMany: jest.fn((a) => {
          calls.push(t);
          return Promise.resolve(a);
        }),
      };
    }

    const module = await Test.createTestingModule({
      providers: [PrivacyService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = module.get(PrivacyService);
  });

  describe('consent (1.9)', () => {
    it('asks for consent when the current wording has not been accepted', async () => {
      const s = await service.consentStatus('u1');
      expect(s.needsConsent).toBe(true);
      expect(s.accepted).toBeNull();
      expect(s.current.version).toBe(CONSENT_VERSION);
      expect(prisma.consentRecord.findUnique).toHaveBeenCalledWith({
        where: { userId_version: { userId: 'u1', version: CONSENT_VERSION } },
      });
    });

    it('does not ask again once the current version is accepted', async () => {
      const acceptedAt = new Date('2026-12-12T00:00:00Z');
      prisma.consentRecord.findUnique.mockResolvedValue({
        version: CONSENT_VERSION,
        acceptedAt,
      });
      const s = await service.consentStatus('u1');
      expect(s.needsConsent).toBe(false);
      expect(s.accepted).toEqual({ version: CONSENT_VERSION, acceptedAt });
    });

    it('records acceptance of the current version, once, without overwriting', async () => {
      await service.acceptConsent('u1', CONSENT_VERSION);
      expect(prisma.consentRecord.upsert).toHaveBeenCalledWith({
        where: { userId_version: { userId: 'u1', version: CONSENT_VERSION } },
        create: { userId: 'u1', version: CONSENT_VERSION },
        update: {},
      });
    });

    it('rejects a version that is not the current wording', async () => {
      await expect(service.acceptConsent('u1', 'old')).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(prisma.consentRecord.upsert).not.toHaveBeenCalled();
    });
  });

  describe('account deletion (1.10)', () => {
    it.each(['', 'delete', 'Delete', 'DELETE ', 'yes'])(
      'refuses to delete when confirmation is %j',
      async (word) => {
        await expect(service.deleteAccount('u1', word)).rejects.toBeInstanceOf(
          BadRequestException,
        );
        expect(prisma.$transaction).not.toHaveBeenCalled();
      },
    );

    it('is not found for an account that does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(
        service.deleteAccount('u1', 'DELETE'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('removes every table for this user only, in one transaction, user last', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'u1' });
      await service.deleteAccount('u1', 'DELETE');

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      for (const t of TABLES) {
        expect(prisma[t].deleteMany).toHaveBeenCalledWith({
          where: { userId: 'u1' },
        });
      }
      expect(prisma.user.delete).toHaveBeenCalledWith({ where: { id: 'u1' } });
      // Child rows go before the rows they point at.
      expect(calls.at(-1)).toBe('user');
      expect(calls.indexOf('transaction')).toBeLessThan(
        calls.indexOf('import'),
      );
      expect(calls.indexOf('transaction')).toBeLessThan(
        calls.indexOf('category'),
      );
      expect(calls.indexOf('importRow')).toBeLessThan(calls.indexOf('import'));
      expect(calls).toHaveLength(TABLES.length + 1);
    });
  });

  describe('export (1.11)', () => {
    const user = {
      id: 'u1',
      email: 'a@finpilot.test',
      firstName: 'A',
      lastName: 'B',
      monthlyIncomeMinor: 6_000_000,
      incomeRegularity: 'REGULAR',
      dependants: 0,
      isEmailVerified: true,
      isDeleted: false,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    };

    beforeEach(() => {
      prisma.user.findUnique.mockResolvedValue(user);
      prisma.category.findMany.mockResolvedValue([
        {
          id: 'c1',
          name: 'Food',
          type: 'EXPENSE',
          icon: null,
          colour: null,
          createdAt: new Date('2026-01-01'),
        },
      ]);
      prisma.transaction.findMany.mockResolvedValue([
        {
          txnDate: new Date('2026-12-10'),
          direction: 'EXPENSE',
          amountMinor: 12345n,
          categoryId: 'c1',
          note: '=HYPERLINK("x")',
          importId: null,
          createdAt: new Date('2026-12-10T05:00:00Z'),
        },
        {
          txnDate: new Date('2026-12-11'),
          direction: 'INCOME',
          amountMinor: 500n,
          categoryId: null,
          note: null,
          importId: 'i1',
          createdAt: new Date('2026-12-11T05:00:00Z'),
        },
      ]);
    });

    it('reads only this user, and only live entries', async () => {
      await service.exportJson('u1');
      expect(prisma.category.findMany.mock.calls[0][0].where).toEqual({
        userId: 'u1',
      });
      expect(prisma.transaction.findMany.mock.calls[0][0].where).toEqual(
        expect.objectContaining({ userId: 'u1', deletedAt: null }),
      );
      // The password hash is never even read.
      expect(prisma.user.findUnique.mock.calls[0][0].omit).toEqual({
        passwordHash: true,
      });
    });

    it('gives money as integer paise and dates as calendar dates', async () => {
      const out = await service.exportJson('u1');
      expect(out.transactions[0]).toMatchObject({
        date: '2026-12-10',
        direction: 'EXPENSE',
        amountMinor: 12345,
        category: 'Food',
        categoryType: 'EXPENSE',
      });
      expect(out.transactions[1]).toMatchObject({
        amountMinor: 500,
        category: null,
        imported: true,
      });
      expect(JSON.stringify(out)).not.toMatch(/passwordHash|tokenHash/);
    });

    it('writes the CSV with exact rupees and defused text cells', async () => {
      const csv = await service.exportCsv('u1');
      const lines = csv.trim().split('\r\n');
      expect(lines[0]).toBe(
        'Date,Direction,Amount (₹),Amount (paise),Category,Category type,Note,Imported',
      );
      expect(lines[1]).toBe(
        '2026-12-10,Money out,123.45,12345,Food,EXPENSE,"\'=HYPERLINK(""x"")",No',
      );
      expect(lines[2]).toBe('2026-12-11,Money in,5.00,500,,,,Yes');
    });

    it('is not found for a deleted account', async () => {
      prisma.user.findUnique.mockResolvedValue({ ...user, isDeleted: true });
      await expect(service.exportJson('u1')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });
});
