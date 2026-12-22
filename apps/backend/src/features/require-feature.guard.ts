import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { FeaturesService } from './features.service';
import type { FeatureName } from './features';

export const REQUIRE_FEATURE_KEY = 'requireFeature';

/** Marks a route that exists only while its feature switch is on. */
export const RequireFeature = (name: FeatureName) =>
  SetMetadata(REQUIRE_FEATURE_KEY, name);

/**
 * A route behind a switch that is off answers 404, the same as a route that
 * was never built, so an off feature leaves no trace in the API.
 */
@Injectable()
export class FeatureGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly features: FeaturesService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const name = this.reflector.getAllAndOverride<FeatureName | undefined>(
      REQUIRE_FEATURE_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (name && !this.features.enabled(name)) {
      throw new NotFoundException();
    }
    return true;
  }
}
