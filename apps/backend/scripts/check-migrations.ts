/**
 * R3 Migration safety, run in CI on every pull request:
 *
 *   npm run migrations:check -- --base origin/main
 *
 * 1. Migrations are append-only: one already on the base branch may not be
 *    edited, renamed or deleted, because databases that already ran it would
 *    never see the change.
 * 2. Each new migration is linted for statements that lose data, block
 *    writes or break running code (see migration-lint.ts).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACK_RE, lintMigrationSql } from './migration-lint';

const ROOT = join(__dirname, '..');
const MIGRATIONS = join(ROOT, 'prisma', 'migrations');

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const base = arg('--base', 'origin/main');
const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();

const mergeBase = git('merge-base', base, 'HEAD');
const top = git('rev-parse', '--show-toplevel');
// Paths in the output are relative to the repository root.
const changes = git(
  'diff',
  '--name-status',
  '--no-renames',
  mergeBase,
  '--',
  MIGRATIONS,
)
  .split('\n')
  .filter(Boolean)
  .map((line) => {
    const [status, path] = line.split('\t');
    return { status, path };
  });

let failed = false;
const say = (line: string) => process.stdout.write(`${line}\n`);

say(`Migration safety (R3) against ${base} (${mergeBase.slice(0, 7)})`);

for (const c of changes.filter((c) => c.status !== 'A')) {
  failed = true;
  say(
    `FAIL ${c.path}: an existing migration was ${c.status === 'D' ? 'deleted' : 'changed'}. Add a new migration instead.`,
  );
}

const added = changes.filter(
  (c) => c.status === 'A' && c.path.endsWith('.sql'),
);
if (added.length === 0) say('No new migrations.');

for (const c of added) {
  const sql = readFileSync(join(top, c.path), 'utf8');
  const all = lintMigrationSql(sql);
  const acknowledged = ACK_RE.test(sql);
  const stops = all.filter((f) => f.severity === 'error' || !acknowledged);
  if (all.length === 0) {
    say(`OK   ${c.path}`);
    continue;
  }
  for (const f of all) {
    const stop = stops.includes(f);
    if (stop) failed = true;
    say(
      `${stop ? 'FAIL' : 'ACK '} ${c.path} [${f.rule}] ${f.message}\n       ${f.statement.slice(0, 160)}`,
    );
  }
  if (stops.some((f) => f.severity === 'risk')) {
    say(
      '     If this is intended, add a line "-- migration-safety: <why it is safe, and how to roll it back>" to the migration.',
    );
  }
}

process.exit(failed ? 1 : 0);
