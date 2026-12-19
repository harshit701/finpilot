import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  blocking,
  lintMigrationSql,
  statements,
} from '../../scripts/migration-lint';

const rules = (sql: string) => lintMigrationSql(sql).map((f) => f.rule);

describe('R3 migration safety: lint rules', () => {
  it('splits statements and ignores comments', () => {
    expect(
      statements('-- DROP TABLE x;\nSELECT 1; /* DROP COLUMN y; */ SELECT 2;'),
    ).toEqual(['SELECT 1', 'SELECT 2']);
  });

  it.each([
    ['DROP TABLE "goals";', 'drop-table'],
    ['ALTER TABLE "goals" DROP COLUMN "name";', 'drop-column'],
    [
      'ALTER TABLE "goals" ALTER COLUMN "name" SET DATA TYPE VARCHAR(10);',
      'change-type',
    ],
    ['ALTER TABLE "goals" RENAME COLUMN "name" TO "title";', 'rename'],
    ['DELETE FROM "sessions";', 'delete-data'],
    ['TRUNCATE "sessions";', 'delete-data'],
    ['ALTER TABLE "goals" ALTER COLUMN "name" SET NOT NULL;', 'set-not-null'],
    ['ALTER TABLE "goals" ADD COLUMN "kind" TEXT NOT NULL;', 'add-not-null'],
    ['CREATE INDEX "t_idx" ON "transactions"("note");', 'blocking-index'],
    ['UPDATE "transactions" SET "note" = NULL;', 'unbounded-update'],
    [
      'ALTER TABLE "goals" ADD COLUMN "saved_minor" DOUBLE PRECISION;',
      'money-not-integer',
    ],
    [
      'ALTER TABLE "goals" ALTER COLUMN "saved_minor" SET DATA TYPE NUMERIC(12,2);',
      'money-not-integer',
    ],
  ])('flags %s', (sql, rule) => {
    expect(rules(sql)).toContain(rule);
  });

  it.each([
    'ALTER TABLE "goals" ADD COLUMN "kind" TEXT NOT NULL DEFAULT \'x\';',
    'ALTER TABLE "goals" ADD COLUMN "note" TEXT;',
    'CREATE INDEX CONCURRENTLY "t_idx" ON "transactions"("note");',
    'CREATE INDEX "g_idx" ON "goals"("name");',
    'UPDATE "transactions" SET "note" = NULL WHERE "id" = \'1\';',
    'ALTER TABLE "goals" ADD COLUMN "saved_minor" BIGINT NOT NULL DEFAULT 0;',
  ])('lets a safe statement through: %s', (sql) => {
    expect(rules(sql)).toEqual([]);
  });

  it('accepts an acknowledged risk but never non-integer money', () => {
    const risky =
      '-- migration-safety: column unused since v0.3, backed up\nALTER TABLE "goals" DROP COLUMN "old";';
    expect(blocking(risky)).toEqual([]);
    const money =
      '-- migration-safety: trust me\nALTER TABLE "goals" ADD COLUMN "x_minor" REAL;';
    expect(blocking(money).map((f) => f.rule)).toEqual(['money-not-integer']);
  });

  it('finds no non-integer money column in any migration already merged', () => {
    const dir = join(__dirname, '..', '..', 'prisma', 'migrations');
    const bad = readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .flatMap((d) =>
        lintMigrationSql(
          readFileSync(join(dir, d.name, 'migration.sql'), 'utf8'),
        )
          .filter((f) => f.severity === 'error')
          .map((f) => `${d.name}: ${f.statement}`),
      );
    expect(bad).toEqual([]);
  });
});
