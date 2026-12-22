import { pickTrigger, TRIGGERS, type MomentFacts } from './triggers';
import { CATALOG } from '../content/catalog';

const none: MomentFacts = {
  hasInvesting: false,
  hasTransfer: false,
  spentMoreThanCameIn: false,
  healthCoverUnsure: false,
};

describe('lesson trigger table (Story 12.7)', () => {
  it('points every trigger at an existing essentials or concepts entry', () => {
    for (const t of TRIGGERS) {
      const entry = CATALOG.find((c) => c.key === t.contentKey);
      expect(entry && ['essentials', 'concepts'].includes(entry.group)).toBe(
        true,
      );
    }
  });

  it('fires nothing when nothing has happened', () => {
    expect(pickTrigger(none, new Set())).toBeNull();
  });

  it('shows the investing explanation for the first investing entry', () => {
    expect(
      pickTrigger({ ...none, hasInvesting: true }, new Set())?.contentKey,
    ).toBe('concept.investing');
  });

  it('shows one lesson when two triggers fire; the other waits', () => {
    const facts = { ...none, hasInvesting: true, hasTransfer: true };
    const first = pickTrigger(facts, new Set())!;
    expect(first.contentKey).toBe('concept.investing');
    expect(pickTrigger(facts, new Set([first.contentKey]))?.contentKey).toBe(
      'concept.transfers',
    );
  });

  it('does not volunteer a lesson already shown or set aside', () => {
    expect(
      pickTrigger(
        { ...none, hasInvesting: true },
        new Set(['concept.investing']),
      ),
    ).toBeNull();
  });
});
