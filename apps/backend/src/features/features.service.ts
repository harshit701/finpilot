import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FEATURES, FEATURE_NAMES, FeatureName, isOn } from './features';

@Injectable()
export class FeaturesService {
  constructor(private readonly config: ConfigService) {}

  /** Read on every call, so a test or a restart with new values takes effect. */
  enabled(name: FeatureName): boolean {
    return isOn(this.config.get<string>(FEATURES[name]));
  }

  /** Every switch and its state, for the frontend to hide what is off. */
  all(): Record<FeatureName, boolean> {
    return Object.fromEntries(
      FEATURE_NAMES.map((n) => [n, this.enabled(n)]),
    ) as Record<FeatureName, boolean>;
  }
}
