import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { BadRequestException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { PrismaService } from '../prisma/prisma.service';
import { SessionsService } from '../sessions/sessions.service';
import { MailService } from '../mail/mail.service';
import { AuthTokensService } from '../tokens/auth-tokens.service';

jest.mock('bcrypt', () => ({
  hash: jest.fn(async (plain: string) => `hashed:${plain}`),
  compare: jest.fn(
    async (plain: string, hash: string) => hash === `hashed:${plain}`,
  ),
}));

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('AuthService — reset password and email verification', () => {
  let service: AuthService;
  let prisma: {
    user: { findUnique: jest.Mock; update: jest.Mock };
  };
  let tokens: { issue: jest.Mock; lookup: jest.Mock; consume: jest.Mock };
  let sessions: { revokeAllForUser: jest.Mock };
  let mail: {
    sendVerificationEmail: jest.Mock;
    sendPasswordResetEmail: jest.Mock;
    sendPasswordChangedEmail: jest.Mock;
  };

  const user = {
    id: 'u1',
    email: 'a@finpilot.test',
    passwordHash: 'hashed:OldPassword1!',
    isDeleted: false,
    isEmailVerified: false,
  };

  beforeEach(async () => {
    prisma = {
      user: { findUnique: jest.fn(), update: jest.fn() },
    };
    tokens = {
      issue: jest.fn().mockResolvedValue('raw'),
      lookup: jest.fn(),
      consume: jest.fn(),
    };
    sessions = { revokeAllForUser: jest.fn() };
    mail = {
      sendVerificationEmail: jest.fn().mockResolvedValue(undefined),
      sendPasswordResetEmail: jest.fn().mockResolvedValue(undefined),
      sendPasswordChangedEmail: jest.fn().mockResolvedValue(undefined),
    };

    const module = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: ConfigService,
          useValue: { get: () => '4', getOrThrow: () => 'x' },
        },
        { provide: JwtService, useValue: {} },
        { provide: SessionsService, useValue: sessions },
        { provide: MailService, useValue: mail },
        { provide: AuthTokensService, useValue: tokens },
      ],
    }).compile();

    service = module.get(AuthService);
  });

  describe('requestPasswordReset', () => {
    it('returns the same response for a registered and an unknown address', async () => {
      prisma.user.findUnique.mockResolvedValueOnce(user);
      const known = await service.requestPasswordReset(user.email);
      prisma.user.findUnique.mockResolvedValueOnce(null);
      const unknown = await service.requestPasswordReset('nobody@x.test');
      await flush();

      expect(known).toEqual(unknown);
    });

    it('emails a link only when the account exists', async () => {
      prisma.user.findUnique.mockResolvedValueOnce(user);
      await service.requestPasswordReset(user.email);
      prisma.user.findUnique.mockResolvedValueOnce(null);
      await service.requestPasswordReset('nobody@x.test');
      await flush();

      expect(tokens.issue).toHaveBeenCalledTimes(1);
      expect(tokens.issue).toHaveBeenCalledWith('u1', 'PASSWORD_RESET');
      expect(mail.sendPasswordResetEmail).toHaveBeenCalledTimes(1);
    });

    it('does not surface a delivery failure', async () => {
      prisma.user.findUnique.mockResolvedValue(user);
      tokens.issue.mockRejectedValue(new Error('smtp down'));

      expect(service.requestPasswordReset(user.email)).toBeDefined();
      await flush();
    });
  });

  describe('confirmPasswordReset', () => {
    it.each(['unknown', 'used', 'expired'])(
      'rejects a %s token with one generic message',
      async (status) => {
        tokens.lookup.mockResolvedValue({ status });

        await expect(
          service.confirmPasswordReset({
            token: 't',
            password: 'NewPassword1!',
          }),
        ).rejects.toThrow(BadRequestException);
        expect(prisma.user.update).not.toHaveBeenCalled();
      },
    );

    it('rejects the current password', async () => {
      tokens.lookup.mockResolvedValue({
        status: 'valid',
        token: { id: 'tok', userId: 'u1' },
      });
      prisma.user.findUnique.mockResolvedValue(user);

      await expect(
        service.confirmPasswordReset({
          token: 't',
          password: 'OldPassword1!',
        }),
      ).rejects.toThrow(/different/);
      expect(tokens.consume).not.toHaveBeenCalled();
    });

    it('sets the password, consumes the token, revokes every session and notifies', async () => {
      tokens.lookup.mockResolvedValue({
        status: 'valid',
        token: { id: 'tok', userId: 'u1' },
      });
      prisma.user.findUnique.mockResolvedValue(user);

      await service.confirmPasswordReset({
        token: 't',
        password: 'NewPassword1!',
      });
      await flush();

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: { passwordHash: 'hashed:NewPassword1!' },
      });
      expect(tokens.consume).toHaveBeenCalledWith('tok');
      expect(sessions.revokeAllForUser).toHaveBeenCalledWith('u1');
      expect(mail.sendPasswordChangedEmail).toHaveBeenCalledWith(user.email);
    });
  });

  describe('verifyEmail', () => {
    it('verifies the address and consumes the token', async () => {
      tokens.lookup.mockResolvedValue({
        status: 'valid',
        token: { id: 'tok', userId: 'u1' },
      });
      prisma.user.findUnique.mockResolvedValue(user);

      await service.verifyEmail('t');

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: { isEmailVerified: true, emailVerifiedAt: expect.any(Date) },
      });
      expect(tokens.consume).toHaveBeenCalledWith('tok');
    });

    it('is idempotent when the link is followed twice', async () => {
      tokens.lookup.mockResolvedValue({
        status: 'used',
        token: { id: 'tok', userId: 'u1' },
      });
      prisma.user.findUnique.mockResolvedValue({
        ...user,
        isEmailVerified: true,
      });

      await expect(service.verifyEmail('t')).resolves.toEqual({
        message: 'Your email is confirmed.',
      });
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('rejects a spent link for an unverified address', async () => {
      tokens.lookup.mockResolvedValue({
        status: 'used',
        token: { id: 'tok', userId: 'u1' },
      });
      prisma.user.findUnique.mockResolvedValue(user);

      await expect(service.verifyEmail('t')).rejects.toThrow(
        BadRequestException,
      );
    });

    it.each(['unknown', 'expired'])('rejects a %s token', async (status) => {
      tokens.lookup.mockResolvedValue({ status });

      await expect(service.verifyEmail('t')).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('resendVerification', () => {
    it('sends a new link to an unverified user', async () => {
      await service.resendVerification(user as never);
      await flush();

      expect(tokens.issue).toHaveBeenCalledWith('u1', 'EMAIL_VERIFICATION');
      expect(mail.sendVerificationEmail).toHaveBeenCalledWith(
        user.email,
        'raw',
      );
    });

    it('sends nothing to an already verified user, with the same response', async () => {
      const unverified = await service.resendVerification(user as never);
      const verified = await service.resendVerification({
        ...user,
        isEmailVerified: true,
      } as never);
      await flush();

      expect(verified).toEqual(unverified);
      expect(mail.sendVerificationEmail).toHaveBeenCalledTimes(1);
    });
  });
});
