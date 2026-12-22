import { ConfigService } from '@nestjs/config';
import { FeaturesService } from './features.service';
import { FEATURE_NAMES, isOn } from './features';

describe('feature switches (R10)', () => {
  // A stub, so the switches set in the shell running the tests do not leak in.
  const make = (env: Record<string, string>) =>
    new FeaturesService({
      get: (key: string) => env[key],
    } as unknown as ConfigService);

  it('are all off when nothing is set', () => {
    const all = make({}).all();
    expect(FEATURE_NAMES.every((n) => all[n] === false)).toBe(true);
  });

  it('turn on only for the literal true', () => {
    expect(isOn('true')).toBe(true);
    expect(isOn(' TRUE ')).toBe(true);
    for (const v of ['1', 'yes', 'on', '', undefined, 'false']) {
      expect(isOn(v)).toBe(false);
    }
  });

  it('read each switch on its own', () => {
    const s = make({ FEATURE_MERCHANT_MEMORY: 'true' });
    expect(s.enabled('merchantMemory')).toBe(true);
    expect(s.enabled('whatIf')).toBe(false);
  });
});
