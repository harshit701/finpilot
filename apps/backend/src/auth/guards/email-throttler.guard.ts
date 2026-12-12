import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Rate-limits by the account's email (authenticated user or request body), so a known recipient cannot
 * be mail-bombed from many addresses. Pair it with the default per-address
 * limiter by listing both guards if a per-IP limit is also wanted.
 */
@Injectable()
export class EmailThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    // Authenticated routes (verification resend) key on the account's
    // address; JwtAuthGuard must run before this guard.
    const email =
      (req?.user as { email?: unknown } | undefined)?.email ??
      (req?.body as { email?: unknown } | undefined)?.email;

    if (typeof email === 'string' && email.trim().length > 0) {
      return `email:${email.trim().toLowerCase()}`;
    }

    return super.getTracker(req);
  }
}
