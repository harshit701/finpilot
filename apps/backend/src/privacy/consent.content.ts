/**
 * The privacy and data-use wording a person agrees to (Story 1.9).
 *
 * The owner supplies the final wording; this is a plain-language stand-in
 * that describes what the app actually does. Changing the text means
 * changing `version`, which asks everyone to accept again.
 */
export const CONSENT_VERSION = '2026-12-draft';

export const CONSENT = {
  version: CONSENT_VERSION,
  title: 'How FinPilot handles your data',
  paragraphs: [
    'FinPilot stores the entries you record or import, the categories you create, the facts you choose to share about your situation, and your goals. It uses them to show you your own figures and to explain what they mean.',
    'Your data is kept for your account only. It is not shown to other people and it is not sold.',
    'You can download a copy of everything stored about you, as JSON or CSV, at any time from Settings.',
    'You can delete your account at any time from Settings. Deleting removes your data permanently and it cannot be restored.',
  ],
  acceptLabel: 'I agree',
} as const;
