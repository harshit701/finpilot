/**
 * Story 12.1: a merchant key is the stable name of who an entry was paid to
 * or received from, taken from its note or merchant text with the payment
 * rail's noise removed. It is the unit merchant memory, money leaks and
 * (later) repeating payments work on.
 *
 * Person-to-person narrations get no key at all (rule R5), so they are never
 * grouped, remembered or sent anywhere. The person-to-person test is a
 * written starting rule and errs towards "no key" when a rail narration
 * names an individual.
 */

/** Payment rails and the direction or channel markers they carry. */
const RAIL_TOKENS = new Set([
  'upi',
  'neft',
  'imps',
  'rtgs',
  'ach',
  'nach',
  'ecs',
  'pos',
  'dr',
  'cr',
  'p2m',
  'p2a',
  'mmt',
  'inb',
  'ib',
  'mb',
  'billpay',
  'bil',
  'ecom',
  'vps',
  'vin',
  'txn',
]);

/** Common IFSC bank prefixes that rail narrations carry as a segment. */
const BANK_CODES = new Set([
  'hdfc',
  'icic',
  'sbin',
  'utib',
  'yesb',
  'kkbk',
  'punb',
  'barb',
  'cnrb',
  'idib',
  'indb',
  'fdrl',
  'ubin',
  'mahb',
  'ioba',
  'cbin',
  'ucba',
  'idfb',
  'aubl',
  'ratn',
  'sibl',
  'kvbl',
  'tmbl',
  'csbk',
  'dbss',
  'hsbc',
  'scbl',
  'citi',
  'pytm',
  'airp',
  'jiop',
  'esfb',
  'ujvn',
]);

/** Words that mark a business rather than an individual. */
const BUSINESS_WORDS =
  /\b(pvt|private|ltd|limited|llp|inc|corp|corporation|company|co|bank|services|technologies|tech|solutions|enterprises|industries|insurance|finance|retail|stores?|mart|foods?|restaurant|hotel|hospital|pharmacy|medical|school|college|university|electricity|power|gas|telecom|broadband|airtel|jio|vodafone|bsnl)\b/i;

/** An IFSC code, a masked card number, or a run of digits used as a reference. */
const isNoiseSegment = (seg: string, wholeSegment = true): boolean => {
  const s = seg.trim();
  if (s === '') return true;
  if (/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(s)) return true; // IFSC
  if (wholeSegment && BANK_CODES.has(s.toLowerCase())) return true;
  if (RAIL_TOKENS.has(s.toLowerCase())) return true;
  if (/[x*]{3,}/i.test(s) && /\d/.test(s)) return true; // masked card
  if (/^[\d\s:.-]+$/.test(s)) return true; // numbers and dates
  if (/\d{6,}/.test(s.replace(/\s/g, ''))) return true; // reference numbers
  return false;
};

const VPA = /[\w.]+@[a-zA-Z]+/g;

/** The local part of a UPI ID looks like a phone number: a person's handle. */
const vpas = (text: string): string[] =>
  Array.from(text.matchAll(VPA), (m) => m[0]);

const phoneHandle = (text: string): boolean =>
  vpas(text).some((vpa) => /^(91)?[6-9]\d{9}$/.test(vpa.split('@')[0]));

/** Lower case, letters and digits only, single spaces. */
const clean = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');

/** Trailing words that differ between narrations of the same merchant. */
const stripTail = (s: string): string =>
  s
    .replace(
      /\b(pvt|private|ltd|limited|llp|inc|india|in|com|order|payment|online)\b/g,
      ' ',
    )
    .trim()
    .replace(/\s+/g, ' ');

const MAX_KEY = 40;

/** UPI handles that personal accounts use (Google Pay, PhonePe and the like). */
const PERSONAL_HANDLES = new Set([
  'okaxis',
  'okhdfcbank',
  'okicici',
  'oksbi',
  'ybl',
  'ibl',
  'axl',
  'upi',
]);

const vpaHandles = (text: string): string[] =>
  vpas(text).map((v) => v.split('@')[1].toLowerCase());

function railKey(text: string): string | null {
  const head = text
    .trim()
    .split(/[\s/:-]/)[0]
    ?.toLowerCase();
  const isUpi = head === 'upi';
  const isBankRail = head === 'neft' || head === 'imps' || head === 'rtgs';

  if (/\bp2p\b|\bp2a\b/i.test(text)) return null;
  if (isUpi && phoneHandle(text)) return null;

  const stripped = text.replace(VPA, ' ');
  const parts = stripped.split(stripped.includes('/') ? /[/|]+/ : /[/|-]+/);
  const name = parts
    .map((seg) =>
      clean(
        seg
          .split(/\s+/)
          .filter((w) => !isNoiseSegment(w, false))
          .join(' '),
      ),
    )
    .find((s) => s !== '');
  if (!name) return null;

  // A bank transfer or UPI payment that names a person, not a business, is
  // person to person. Businesses on these rails almost always carry a word
  // that marks them as one, or a merchant UPI handle.
  if (looksLikePerson(name, text)) {
    if (isBankRail) return null;
    if (isUpi) {
      const handles = vpaHandles(text);
      if (handles.length === 0 || handles.some((h) => PERSONAL_HANDLES.has(h)))
        return null;
    }
  }
  return name;
}

/**
 * Two to four alphabetic words with no business marker read as a person's
 * name ("rahul sharma"). A single word ("swiggy") reads as a brand.
 */
function looksLikePerson(name: string, original: string): boolean {
  if (BUSINESS_WORDS.test(name) || BUSINESS_WORDS.test(original)) return false;
  const words = name.split(' ');
  if (!words.every((w) => /^\p{L}+$/u.test(w))) return false;
  return words.length >= 2 && words.length <= 4;
}

function plainKey(text: string): string | null {
  const tokens = clean(text)
    .split(' ')
    .filter((t) => t !== '' && !isNoiseSegment(t) && !/\d{3,}/.test(t));
  if (tokens.length === 0) return null;
  return tokens.join(' ');
}

/**
 * The merchant key for an entry, or null when there is none: no text, only
 * noise, or a person-to-person narration.
 */
export function merchantKey(text: string | null | undefined): string | null {
  if (!text) return null;
  const trimmed = text.trim();
  if (trimmed === '') return null;

  const head = trimmed.split(/[\s/:-]/)[0]?.toLowerCase() ?? '';
  const raw =
    RAIL_TOKENS.has(head) || trimmed.includes('/')
      ? railKey(trimmed)
      : plainKey(trimmed);
  if (!raw) return null;
  const key = stripTail(raw) || raw;
  return key.slice(0, MAX_KEY).trim() || null;
}
