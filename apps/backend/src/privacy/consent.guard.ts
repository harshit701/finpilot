import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { REQUIRE_VERIFIED_EMAIL_KEY } from '../auth/decorators/require-verified-email.decorator';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { PrismaService } from '../prisma/prisma.service';
import { CONSENT_VERSION } from './consent.content';

/** Whether the server refuses data routes until the current wording is accepted. Off by default. */
export function isConsentEnforced(configService: ConfigService): boolean {
  return configService.get<string>('ENFORCE_CONSENT') === 'true';
}

export const CONSENT_REQUIRED_MESSAGE =
  'Please read and agree to how FinPilot uses your data to continue.';

/**
 * Story 1.9 on the server, not only in the browser (QA re-test, 19 Dec 2026).
 * Applies to the same data routes as email verification (`@RequireVerifiedEmail()`),
 * so the account, consent, export and deletion routes always stay reachable:
 * someone who would rather not agree can still download or delete their data.
 */
@Injectable()
export class ConsentGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isDataRoute = this.reflector.getAllAndOverride<boolean>(
      REQUIRE_VERIFIED_EMAIL_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!isDataRoute || !isConsentEnforced(this.configService)) return true;

    const request = context
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedUser }>();
    const userId = request.user?.id;
    if (!userId) return true; // JwtAuthGuard runs first and answers 401.

    const record = await this.prisma.consentRecord.findUnique({
      where: { userId_version: { userId, version: CONSENT_VERSION } },
      select: { userId: true },
    });
    if (!record) throw new ForbiddenException(CONSENT_REQUIRED_MESSAGE);
    return true;
  }
}
