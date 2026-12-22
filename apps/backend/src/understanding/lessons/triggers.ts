/**
 * Story 12.7: the written trigger table. Each row maps an event in the
 * person's own data to an existing, reviewed Learn entry. Plain code, no
 * model. The order is the order in which waiting lessons are shown, one per
 * visit.
 *
 * Not here yet: "first EMI-like series -> concept.obligation". It needs the
 * repeating-payment series of Story 12.2, which waits on Epic 11.
 */
export interface MomentFacts {
  /** At least one live entry in an investing category. */
  hasInvesting: boolean;
  /** At least one live entry in a transfer category. */
  hasTransfer: boolean;
  /** A completed month, not flagged as incomplete, where money spent was more than money in. */
  spentMoreThanCameIn: boolean;
  /** The declaration's health cover answer is Unsure. */
  healthCoverUnsure: boolean;
}

export interface Trigger {
  id: string;
  contentKey: string;
  fires: (f: MomentFacts) => boolean;
}

export const TRIGGERS: readonly Trigger[] = [
  {
    id: 'first_investing_entry',
    contentKey: 'concept.investing',
    fires: (f) => f.hasInvesting,
  },
  {
    id: 'first_transfer',
    contentKey: 'concept.transfers',
    fires: (f) => f.hasTransfer,
  },
  {
    id: 'first_month_spent_more_than_in',
    contentKey: 'concept.surplus',
    fires: (f) => f.spentMoreThanCameIn,
  },
  {
    id: 'health_cover_unsure',
    contentKey: 'essential.health_cover',
    fires: (f) => f.healthCoverUnsure,
  },
];

/**
 * The one lesson to show now, or none. A lesson the person has already been
 * shown (this version) or has asked not to be suggested is not volunteered
 * again; it stays readable in Learn.
 */
export function pickTrigger(
  facts: MomentFacts,
  alreadyHandled: ReadonlySet<string>,
): Trigger | null {
  return (
    TRIGGERS.find((t) => t.fires(facts) && !alreadyHandled.has(t.contentKey)) ??
    null
  );
}
