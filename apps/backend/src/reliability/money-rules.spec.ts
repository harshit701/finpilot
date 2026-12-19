import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * R1 Money invariants: static checks. Money is integer paise at every layer
 * (Story 3.6). These checks read the schema and the source, so a float
 * column or a float conversion fails CI before it reaches a database.
 */

const ROOT = join(__dirname, '..', '..');
const SRC = join(ROOT, 'src');
const schema = readFileSync(join(ROOT, 'prisma', 'schema.prisma'), 'utf8');

interface Field {
  model: string;
  name: string;
  type: string;
}

function fields(): Field[] {
  const out: Field[] = [];
  let model: string | null = null;
  for (const raw of schema.split('\n')) {
    const line = raw.trim();
    const open = /^model\s+(\w+)\s*\{/.exec(line);
    if (open) {
      model = open[1];
      continue;
    }
    if (line === '}') {
      model = null;
      continue;
    }
    if (!model || !line || line.startsWith('//') || line.startsWith('@@')) {
      continue;
    }
    const m = /^(\w+)\s+([\w[\]?]+)/.exec(line);
    if (m) out.push({ model, name: m[1], type: m[2].replace(/[?[\]]/g, '') });
  }
  return out;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === 'generated' || name === 'node_modules') return [];
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return name.endsWith('.ts') && !name.endsWith('.spec.ts') ? [path] : [];
  });
}

describe('R1 money invariants: schema and source rules', () => {
  const all = fields();

  it('reads the schema (guards against a parser that silently finds nothing)', () => {
    expect(all.length).toBeGreaterThan(50);
    expect(all.some((f) => f.name === 'amountMinor')).toBe(true);
  });

  it('stores every money field as an integer type', () => {
    const money = all.filter((f) => /Minor$/.test(f.name));
    expect(money.length).toBeGreaterThan(0);
    const bad = money.filter((f) => f.type !== 'BigInt' && f.type !== 'Int');
    expect(bad).toEqual([]);
  });

  it('has no Float or Decimal column anywhere', () => {
    const bad = all.filter((f) => f.type === 'Float' || f.type === 'Decimal');
    expect(bad).toEqual([]);
  });

  /**
   * Display formatters divide by 100 to split rupees from paise for text.
   * They are the only place that may, and they never feed a calculation.
   */
  const DISPLAY_ONLY = new Set([
    'common/format.ts',
    'privacy/csv.ts',
    'completeness/completeness.copy.ts',
  ]);

  it('never converts money through floating point outside the display formatters', () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(SRC)) {
      const rel = relative(SRC, file).split('\\').join('/');
      if (DISPLAY_ONLY.has(rel)) continue;
      readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          const code = line.replace(/\/\/.*$/, '');
          if (
            /\bparseFloat\(|\.toFixed\(|Number\.parseFloat\(/.test(code) ||
            /Minor\w*\s*\/\s*100\b/.test(code)
          ) {
            offenders.push(`${rel}:${i + 1}: ${line.trim()}`);
          }
        });
    }
    expect(offenders).toEqual([]);
  });
});
