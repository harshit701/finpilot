// @ts-check
/**
 * Mutation testing (reliability testing practice). Stryker makes small
 * deliberate bugs in the code below, one at a time, and runs the unit tests.
 * A mutant the tests do not catch is a bug the tests would also miss.
 *
 *   npm run test:mutation
 *
 * Scoped to the money and auth code, where a missed bug costs the most. Run
 * on demand or from the "Mutation testing" workflow; it is too slow for every
 * push. The HTML report lands in reports/mutation/.
 *
 * @type {import('@stryker-mutator/api/core').PartialStrykerOptions}
 */
export default {
  testRunner: 'jest',
  jest: { projectType: 'custom', enableFindRelatedTests: true },
  coverageAnalysis: 'perTest',
  mutate: [
    'src/common/money.ts',
    'src/common/calendar.ts',
    'src/transactions/totals.ts',
    'src/auth/auth.service.ts',
    'src/auth/strategies/jwt.strategy.ts',
    'src/sessions/sessions.service.ts',
  ],
  reporters: ['clear-text', 'progress', 'html'],
  htmlReporter: { fileName: 'reports/mutation/index.html' },
  thresholds: { high: 85, low: 70, break: null },
  concurrency: 4,
  tempDirName: '.stryker-tmp',
};
