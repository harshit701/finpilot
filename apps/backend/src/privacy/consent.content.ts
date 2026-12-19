/**
 * The privacy and data-use wording a person agrees to (Story 1.9).
 *
 * Reviewed against Story 7.6 on 19 Dec 2026. It describes only what the app
 * does today; the owner still decides the final wording, including a contact
 * for privacy questions, before real users. Changing the text means changing
 * `version`, which asks everyone to accept again.
 */
export const CONSENT_VERSION = '2026-12-19';

export const CONSENT = {
  version: CONSENT_VERSION,
  title: 'How FinPilot uses your data',
  paragraphs: [
    'FinPilot keeps the entries you record or import, the categories you set up, the answers you choose to give about your situation, and your goals. It uses them for one purpose: to show you your own figures and explain what they mean.',
    'Your email address is used to sign you in and to send messages about your account, such as a link to reset your password.',
    'Your data belongs to your account. It is not shown to other people, it is not sold, and it is not used to point you to financial products.',
    'You can download a copy of everything stored about you, as JSON or CSV, at any time from Settings.',
    'You can delete your account at any time from Settings. Deleting removes your data permanently, and it cannot be brought back. Using FinPilot depends on this agreement, so deleting your account is also how to withdraw it.',
  ],
  acceptLabel: 'I agree',
} as const;
