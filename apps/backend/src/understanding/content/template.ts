import { formatDayShort, formatRupees } from '../../common/format';

/**
 * The content template language (Story 7.1).
 *
 *   {{name}}            plain text or an integer
 *   {{name:money}}      integer paise, formatted as rupees
 *   {{name:date}}       YYYY-MM-DD, formatted as a short day
 *   {{name:pct}}        integer, rendered with a percent sign
 *   {{#if name}}A{{else}}B{{/if}}   A when the value is present, otherwise B
 *
 * "Present" means not null, undefined, an empty string or false. Zero is
 * present, because a stated zero is a fact. Conditional blocks do not nest;
 * a derived variable does that job instead.
 *
 * A placeholder with no value never leaves a gap. Authors put personal
 * figures inside {{#if}} blocks with a complete general form in {{else}}. If
 * a bare placeholder still has no value, the sentence containing it is
 * dropped (production) or the render throws (development), so the mistake is
 * seen where it is made and never by a person.
 */

export type TemplateValue = string | number | boolean | null | undefined;
export type TemplateVars = Record<string, TemplateValue>;

export class MissingValueError extends Error {
  constructor(public readonly placeholder: string) {
    super(`Template placeholder "${placeholder}" has no value.`);
  }
}

export interface RenderOptions {
  /** Throw on an unresolved placeholder instead of dropping its sentence. */
  strict?: boolean;
  /** Year dates are shown without; others carry their year. */
  currentYear?: string;
}

const IF_BLOCK =
  /\{\{#if ([A-Za-z0-9_]+)\}\}([\s\S]*?)(?:\{\{else\}\}([\s\S]*?))?\{\{\/if\}\}/g;
const PLACEHOLDER = /\{\{([A-Za-z0-9_]+)(?::([a-z]+))?\}\}/g;

const present = (v: TemplateValue) =>
  v !== null && v !== undefined && v !== '' && v !== false;

function format(
  value: TemplateValue,
  fmt: string | undefined,
  opts: RenderOptions,
): string {
  switch (fmt) {
    case 'money':
      return formatRupees(Number(value));
    case 'date':
      return formatDayShort(String(value), opts.currentYear);
    case 'pct':
      return `${Math.round(Number(value))}%`;
    default:
      return String(value);
  }
}

/** Renders a template into paragraphs (separated by a blank line). */
export function renderTemplate(
  template: string,
  vars: TemplateVars,
  opts: RenderOptions = {},
): string[] {
  const branched = template.replace(
    IF_BLOCK,
    (_m, name: string, yes: string, no?: string) =>
      present(vars[name]) ? yes : (no ?? ''),
  );

  return branched
    .split(/\n\s*\n/)
    .map((paragraph) => resolveParagraph(paragraph.trim(), vars, opts))
    .filter((p) => p.length > 0);
}

function resolveParagraph(
  paragraph: string,
  vars: TemplateVars,
  opts: RenderOptions,
): string {
  const sentences = paragraph.split(/(?<=[.!?])\s+/);
  const kept: string[] = [];
  for (const sentence of sentences) {
    let missing: string | null = null;
    const out = sentence.replace(
      PLACEHOLDER,
      (_m, name: string, fmt?: string) => {
        const value = vars[name];
        if (!present(value) && value !== 0) {
          missing = missing ?? name;
          return '';
        }
        return format(value, fmt, opts);
      },
    );
    if (missing !== null) {
      if (opts.strict) throw new MissingValueError(missing);
      continue;
    }
    kept.push(out.replace(/\s+/g, ' ').trim());
  }
  return kept.join(' ').trim();
}
