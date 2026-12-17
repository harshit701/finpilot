import { Test } from '@nestjs/testing';
import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { UsersService } from './users.service';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { AuthTokensService } from '../tokens/auth-tokens.service';
import { Prisma } from '../generated/prisma/client';

jest.mock('bcrypt', () => ({
  compare: jest.fn((plain: string, hash: string) =>
    Promise.resolve(hash === `hashed:${plain}`),
  ),
}));

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('UsersService — profile', () => {
  let service: UsersService;
  let prisma: { user: { findUnique: jest.Mock; update: jest.Mock } };
  let tokens: { issue: jest.Mock };
  let mail: { sendVerificationEmail: jest.Mock };

  const current = {
    id: 'u1',
    email: 'a@finpilot.test',
    passwordHash: 'hashed:Password1!',
    isDeleted: false,
  };

  beforeEach(async () => {
    prisma = { user: { findUnique: jest.fn(), update: jest.fn() } };
    prisma.user.findUnique.mockResolvedValue(current);
    prisma.user.update.mockImplementation(({ data }) =>
      Promise.resolve({ ...current, ...data }),
    );
    tokens = { issue: jest.fn().mockResolvedValue('raw') };
    mail = { sendVerificationEmail: jest.fn().mockResolvedValue(undefined) };

    const module = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: PrismaService, useValue: prisma },
        { provide: MailService, useValue: mail },
        { provide: AuthTokensService, useValue: tokens },
      ],
    }).compile();

    service = module.get(UsersService);
  });

  it('only writes the fields that were sent', async () => {
    await service.updateProfile('u1', { dependants: 0 });

    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { dependants: 0 } }),
    );
  });

  it('distinguishes zero dependants from cleared', async () => {
    await service.updateProfile('u1', { dependants: null });

    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { dependants: null } }),
    );
  });

  it('stores income as the integer it was sent, and clears it on null', async () => {
    await service.updateProfile('u1', { monthlyIncomeMinor: 6_000_000 });
    await service.updateProfile('u1', { monthlyIncomeMinor: null });

    expect(prisma.user.update.mock.calls[0][0].data).toEqual({
      monthlyIncomeMinor: 6_000_000,
    });
    expect(prisma.user.update.mock.calls[1][0].data).toEqual({
      monthlyIncomeMinor: null,
    });
  });

  it('requires the current password to change email', async () => {
    await expect(
      service.updateProfile('u1', {
        email: 'new@finpilot.test',
        currentPassword: 'wrong',
      }),
    ).rejects.toThrow(UnauthorizedException);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('resets verification and sends a new link when the email changes', async () => {
    await service.updateProfile('u1', {
      email: 'new@finpilot.test',
      currentPassword: 'Password1!',
    });
    await flush();

    expect(prisma.user.update.mock.calls[0][0].data).toMatchObject({
      email: 'new@finpilot.test',
      isEmailVerified: false,
      emailVerifiedAt: null,
    });
    expect(tokens.issue).toHaveBeenCalledWith('u1', 'EMAIL_VERIFICATION');
    expect(mail.sendVerificationEmail).toHaveBeenCalledWith(
      'new@finpilot.test',
      'raw',
    );
  });

  it('does not touch verification when the email is unchanged', async () => {
    await service.updateProfile('u1', { email: current.email });

    expect(prisma.user.update.mock.calls[0][0].data).toEqual({});
    expect(tokens.issue).not.toHaveBeenCalled();
  });

  it('rejects an email that is already taken', async () => {
    prisma.user.update.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('unique', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );

    await expect(
      service.updateProfile('u1', {
        email: 'taken@finpilot.test',
        currentPassword: 'Password1!',
      }),
    ).rejects.toThrow(ConflictException);
  });
});
