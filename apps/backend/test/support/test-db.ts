/**
 * Real-Postgres e2e specs (needed for unique indexes, atomic transactions and
 * soft-delete behaviour that an in-memory double cannot prove) run only
 * against a dedicated database. They are skipped unless TEST_DATABASE_URL is
 * set, and refuse to run unless the database name ends in `_test`, so they can
 * never touch the development database.
 */
export function useTestDatabase(): boolean {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return false;

  const dbName = new URL(url).pathname.replace(/^\//, '');
  if (!dbName.endsWith('_test')) {
    throw new Error(
      `Refusing to run: TEST_DATABASE_URL must point at a database whose name ends in "_test" (got "${dbName}").`,
    );
  }

  process.env.DATABASE_URL = url;
  return true;
}
