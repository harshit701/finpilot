import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Tone lint (Story 7.6) over every sentence the import API can send to a
 * person. Messages describe the file and the options; they never judge the
 * person, never command, and never use alarm words.
 */
const BANNED =
  /\b(should|must|need to|needs to|have to|has to|ought|wrong|bad|invalid|illegal|failed|failure|fails|error|errors|warning|oops|unfortunately|careful|mistake|mistakes|blame|fault|stupid|careless|irresponsible|overspen\w*|wasted?|urgent|immediately)\b/i;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return full.endsWith('.ts') && !full.endsWith('.spec.ts') ? [full] : [];
  });
}

/** Quoted strings that read as sentences: several words, long enough. */
function sentences(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  const out: string[] = [];
  const re = /(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const s = m[2].replace(/\$\{[^}]*\}/g, '').trim();
    const words = s.split(/\s+/);
    if (words.length >= 5 && /[a-z]{3}/.test(s) && !/^[\w./@-]+$/.test(s)) {
      // Skip regular expressions, SQL and code-ish strings.
      if (/[{}<>=;]|SELECT|UPDATE|FROM|WHERE|^\^/.test(s)) continue;
      out.push(s);
    }
  }
  return out;
}

const all = sourceFiles(__dirname).flatMap((f) =>
  sentences(f).map((s) => [f.slice(__dirname.length + 1), s] as const),
);

describe('import API copy tone', () => {
  it('found the copy to check', () => {
    expect(all.length).toBeGreaterThan(30);
  });

  it.each(all.map(([f, s]) => [f, s]))('%s: %s', (_file, text) => {
    expect(text).not.toMatch(BANNED);
    expect(text).not.toMatch(/!/);
  });
});
