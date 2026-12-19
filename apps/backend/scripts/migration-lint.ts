/**
 * R3 Migration safety: the rules, kept free of I/O so they can be tested.
 *
 * A finding is either an error (never allowed) or a risk (allowed once the
 * migration carries a line `-- migration-safety: <reason>` that says why it
 * is safe, so a person has looked at it).
 */

export type Severity = 'error' | 'risk';

export interface Finding {
  severity: Severity;
  rule: string;
  message: string;
  statement: string;
}

/** Tables that can grow with every user's history. */
const LARGE_TABLES = ['transactions', 'import_rows', 'imports', 'sessions'];

export const ACK_RE = /^\s*--\s*migration-safety:\s*\S.+$/im;

/** SQL statements without comments, one per entry. */
export function statements(sql: string): string[] {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .split('\n')
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n')
    .split(';')
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

export function lintMigrationSql(sql: string): Finding[] {
  const out: Finding[] = [];
  // An index on a table created in the same migration blocks nobody.
  const created = new Set(
    [...sql.matchAll(/CREATE TABLE\s+(?:IF NOT EXISTS\s+)?"?(\w+)"?/gi)].map(
      (m) => m[1].toLowerCase(),
    ),
  );
  const add = (
    severity: Severity,
    rule: string,
    message: string,
    statement: string,
  ) => out.push({ severity, rule, message, statement });

  for (const st of statements(sql)) {
    const s = st.toUpperCase();

    if (/^DROP TABLE\b/.test(s)) {
      add('risk', 'drop-table', 'Drops a table and its data.', st);
    }
    if (/\bDROP COLUMN\b/.test(s)) {
      add('risk', 'drop-column', 'Drops a column and its data.', st);
    }
    if (/\bALTER COLUMN\b.*\b(SET DATA )?TYPE\b/.test(s)) {
      add(
        'risk',
        'change-type',
        'Changes a column type: rewrites the table and can lose data.',
        st,
      );
    }
    if (/\bRENAME (COLUMN|TO)\b/.test(s)) {
      add(
        'risk',
        'rename',
        'Renames a table or column: running code that uses the old name breaks during the deploy.',
        st,
      );
    }
    if (/^TRUNCATE\b/.test(s) || /^DELETE FROM\b/.test(s)) {
      add('risk', 'delete-data', 'Deletes rows.', st);
    }
    if (/\bALTER COLUMN\b.*\bSET NOT NULL\b/.test(s)) {
      add(
        'risk',
        'set-not-null',
        'Makes a column NOT NULL: fails on existing nulls unless they are backfilled first.',
        st,
      );
    }
    if (/\bADD COLUMN\b.*\bNOT NULL\b/.test(s) && !/\bDEFAULT\b/.test(s)) {
      add(
        'risk',
        'add-not-null',
        'Adds a NOT NULL column with no default: fails on a table that already has rows.',
        st,
      );
    }
    const index =
      /^CREATE (UNIQUE )?INDEX (?!CONCURRENTLY)\S+ ON "?(\w+)"?/.exec(s);
    if (
      index &&
      LARGE_TABLES.includes(index[2].toLowerCase()) &&
      !created.has(index[2].toLowerCase())
    ) {
      add(
        'risk',
        'blocking-index',
        `Builds an index on ${index[2].toLowerCase()} while blocking writes. Once real data exists, use CREATE INDEX CONCURRENTLY in its own migration.`,
        st,
      );
    }
    if (/^UPDATE\b/.test(s) && !/\bWHERE\b/.test(s)) {
      add(
        'risk',
        'unbounded-update',
        'Updates every row of a table in one statement.',
        st,
      );
    }

    // Money is integer paise at every layer (R1). Never allowed.
    const money =
      /"?(\w*_minor)"?\s+(DOUBLE PRECISION|REAL|NUMERIC|DECIMAL|FLOAT\d*|MONEY|TEXT)\b/i.exec(
        st,
      );
    if (money) {
      add(
        'error',
        'money-not-integer',
        `${money[1].toLowerCase()} must be BIGINT or INTEGER, never ${money[2].toUpperCase()}.`,
        st,
      );
    }
    const moneyType =
      /"?(\w*_minor)"?\s+(SET DATA )?TYPE (DOUBLE PRECISION|REAL|NUMERIC|DECIMAL|FLOAT\d*|MONEY|TEXT)\b/i.exec(
        st,
      );
    if (moneyType && !money) {
      add(
        'error',
        'money-not-integer',
        `${moneyType[1].toLowerCase()} must stay BIGINT or INTEGER.`,
        st,
      );
    }
  }
  return out;
}

/** Findings that still fail once the migration's acknowledgement is taken into account. */
export function blocking(sql: string): Finding[] {
  const acknowledged = ACK_RE.test(sql);
  return lintMigrationSql(sql).filter(
    (f) => f.severity === 'error' || !acknowledged,
  );
}
