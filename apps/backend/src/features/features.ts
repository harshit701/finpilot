/**
 * Epic 12 Phase A feature switches (AI and Learning Plan, rule R10). Each one
 * is an environment variable that is off unless set to exactly "true", so a
 * deployment that sets nothing behaves exactly as it did before Epic 12.
 */
export const FEATURES = {
  /** Story 12.1: merchant keys and merchant memory. */
  merchantMemory: 'FEATURE_MERCHANT_MEMORY',
  /** Story 12.3: what bank statement codes mean. */
  statementDecoder: 'FEATURE_STATEMENT_DECODER',
  /** Story 12.4: bank charges and possible double charges, as facts. */
  moneyLeaks: 'FEATURE_MONEY_LEAKS',
  /** Story 12.5: what-if explorer on the person's own figures. */
  whatIf: 'FEATURE_WHAT_IF',
  /** Story 12.6: goal dates as a range. */
  goalRange: 'FEATURE_GOAL_RANGE',
  /** Story 12.7: one lesson when the person's own data makes it relevant. */
  timelyLessons: 'FEATURE_TIMELY_LESSONS',
  /** Story 12.8: optional two-question checks with spaced review. */
  lessonChecks: 'FEATURE_LESSON_CHECKS',
} as const;

export type FeatureName = keyof typeof FEATURES;

export const FEATURE_NAMES = Object.keys(FEATURES) as FeatureName[];

/** Only the literal "true" switches a feature on; anything else is off. */
export function isOn(raw: string | undefined): boolean {
  return raw?.trim().toLowerCase() === 'true';
}
