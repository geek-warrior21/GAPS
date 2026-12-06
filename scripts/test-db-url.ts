/**
 * The test database URL: TEST_DATABASE_URL, or DATABASE_URL with `_test` appended to the database
 * name (a DATABASE_URL already ending in `_test` is the test database). Pure (no imports), so the
 * Vitest and Playwright configs can use it. Playwright evaluates its config again in each worker,
 * after DATABASE_URL already points at the test database, so the function is idempotent.
 */
export function testDatabaseUrl(env: Record<string, string | undefined>): string {
  const explicit = env.TEST_DATABASE_URL?.trim();
  if (explicit) return explicit;
  const dev = env.DATABASE_URL;
  if (!dev) throw new Error("DATABASE_URL is not configured (needed to derive the test database)");
  const u = new URL(dev);
  const name = decodeURIComponent(u.pathname.replace(/^\//, ""));
  if (!name) throw new Error("DATABASE_URL has no database name");
  if (name.endsWith("_test")) return dev;
  u.pathname = `/${name}_test`;
  return u.toString();
}
