import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerStorage,
  ThrottlerException,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import type { Request } from 'express';

export interface IpRateLimit {
  /** Keeps each route's count separate. */
  name: string;
  /** Config key that can override the limit; read on every request. */
  limitKey: string;
  defaultLimit: number;
  ttlMs: number;
}

const IP_RATE_LIMIT = 'finpilot:ip-rate-limit';

/** Limits how often one client address may call the route (Stories 1.1, 1.2). */
export const IpRateLimited = (limit: IpRateLimit) =>
  SetMetadata(IP_RATE_LIMIT, limit);

/**
 * A per-address limit that sits beside the per-email ones. Registration has
 * no email worth keying on (anyone can make up addresses), and a login limit
 * keyed only on email lets one address try a password against many
 * accounts. Behind a proxy, set TRUST_PROXY so `req.ip` is the person's
 * address rather than the proxy's.
 */
@Injectable()
export class IpRateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly config: ConfigService,
    @InjectThrottlerStorage() private readonly storage: ThrottlerStorage,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const limit = this.reflector.get<IpRateLimit | undefined>(
      IP_RATE_LIMIT,
      context.getHandler(),
    );
    if (!limit) return true;

    const max = Number(
      this.config.get<string>(limit.limitKey) ?? limit.defaultLimit,
    );
    if (!Number.isFinite(max) || max <= 0) return true;

    const req = context.switchToHttp().getRequest<Request>();
    const address = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    const record = await this.storage.increment(
      `ip:${limit.name}:${address}`,
      limit.ttlMs,
      max,
      limit.ttlMs,
      `ip-${limit.name}`,
    );
    if (record.isBlocked) throw new ThrottlerException();
    return true;
  }
}
