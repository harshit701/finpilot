import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtStrategy } from './jwt.strategy';
import type { PrismaService } from '../../prisma/prisma.service';

describe('JwtStrategy.validate (QA D1)', () => {
  const payload = { sub: 'user-1', sid: 'session-1', emailVerified: true };
  const user = { id: 'user-1', email: 'a@example.test', isDeleted: false };

  function strategyWith(session: { id: string } | null) {
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(user) },
      session: { findFirst: jest.fn().mockResolvedValue(session) },
    };
    const config = {
      getOrThrow: jest.fn().mockReturnValue('test-secret'),
    } as unknown as ConfigService;
    const strategy = new JwtStrategy(
      config,
      prisma as unknown as PrismaService,
    );
    return { strategy, prisma };
  }

  it('accepts a token whose session is still live', async () => {
    const { strategy, prisma } = strategyWith({ id: 'session-1' });

    await expect(strategy.validate(payload)).resolves.toMatchObject({
      id: 'user-1',
      sid: 'session-1',
    });
    const [[query]] = prisma.session.findFirst.mock.calls as [
      [{ where: Record<string, unknown> }],
    ];
    expect(query.where).toMatchObject({
      id: 'session-1',
      userId: 'user-1',
      revokedAt: null,
    });
  });

  it('rejects a token whose session was revoked or has expired', async () => {
    const { strategy } = strategyWith(null);

    await expect(strategy.validate(payload)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
