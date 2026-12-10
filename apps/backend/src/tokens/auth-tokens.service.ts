import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthToken, AuthTokenType } from '../generated/prisma/client';

const TTL_MS: Record<AuthTokenType, number> = {
  PASSWORD_RESET: 60 * 60 * 1000,
  EMAIL_VERIFICATION: 24 * 60 * 60 * 1000,
};

export type TokenLookup =
  | { status: 'valid'; token: AuthToken }
  | { status: 'used'; token: AuthToken }
  | { status: 'expired'; token: AuthToken }
  | { status: 'unknown' };

/**
 * Single-use, time-limited, hashed tokens shared by password reset and
 * email verification. Only the SHA-256 hash is stored, so a database leak
 * yields no usable links.
 */
@Injectable()
export class AuthTokensService {
  constructor(private readonly prisma: PrismaService) {}

  private hash(rawToken: string): string {
    return createHash('sha256').update(rawToken).digest('hex');
  }

  /** Issues a new token and invalidates any outstanding one of the same type. */
  async issue(userId: string, type: AuthTokenType): Promise<string> {
    const rawToken = randomBytes(32).toString('base64url');

    await this.prisma.authToken.updateMany({
      where: { userId, type, usedAt: null },
      data: { usedAt: new Date() },
    });
    await this.prisma.authToken.create({
      data: {
        userId,
        type,
        tokenHash: this.hash(rawToken),
        expiresAt: new Date(Date.now() + TTL_MS[type]),
      },
    });

    return rawToken;
  }

  async lookup(rawToken: string, type: AuthTokenType): Promise<TokenLookup> {
    const token = await this.prisma.authToken.findUnique({
      where: { tokenHash: this.hash(rawToken) },
    });

    if (!token || token.type !== type) return { status: 'unknown' };
    if (token.usedAt) return { status: 'used', token };
    if (token.expiresAt < new Date()) return { status: 'expired', token };
    return { status: 'valid', token };
  }

  async consume(tokenId: string): Promise<void> {
    await this.prisma.authToken.update({
      where: { id: tokenId },
      data: { usedAt: new Date() },
    });
  }
}
