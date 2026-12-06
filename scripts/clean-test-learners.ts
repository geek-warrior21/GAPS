/**
 * Removes learner accounts that tests created in the database DATABASE_URL points at (the dev
 * database, before tests had their own: Session 7). Matches only test markers: the reserved `.test`
 * email domains and the id/username patterns the test files below write. Seed learners
 * (stu_01J000…) are never matched. Erases through eraseLearner (every student-owned row cascades).
 *
 *   pnpm db:clean-test-learners           list what would be removed (counts per marker)
 *   pnpm db:clean-test-learners --apply   remove them
 */
import { closeSqlClients, eraseLearner, getDb, loadRootEnv, sql } from "../packages/db/src/index";

/** Marker -> the test that writes it. */
const MARKERS: ReadonlyArray<{ label: string; where: ReturnType<typeof sql> }> = [
  {
    label: "email @learner.test (learner-auth.routes.test)",
    where: sql`email like '%@learner.test'`,
  },
  {
    label: "email @example.test (class-join, first-run, worlds routes; E2E)",
    where: sql`email like '%@example.test'`,
  },
  { label: "id stu_journey_test_ (journeys.test)", where: sql`id like 'stu\\_journey\\_test\\_%'` },
  { label: "id stu_sparks_iso_ (db repos.test)", where: sql`id like 'stu\\_sparks\\_iso\\_%'` },
  { label: "id stu_test_idemp_ (db schema.test)", where: sql`id like 'stu\\_test\\_idemp\\_%'` },
  { label: "id stu_lock_test_ (auth.test)", where: sql`id like 'stu\\_lock\\_test\\_%'` },
  { label: "id stu_asg_ (class-assignments.test)", where: sql`id like 'stu\\_asg\\_%'` },
  {
    label: "username rohit_<timestamp> (auth.routes.test)",
    where: sql`username ~ '^rohit_[0-9]{10,}'`,
  },
  {
    label: "username scope_/prov_/provb_/pin_/legacy_ (class-join.routes.test)",
    where: sql`username ~ '^(scope|prov|provb|pin|legacy)_[a-z0-9]+$'`,
  },
];

async function main(): Promise<void> {
  loadRootEnv();
  const apply = process.argv.includes("--apply");
  const db = getDb();
  const ids = new Set<string>();
  for (const m of MARKERS) {
    const rows = (await db.execute(sql`
      select id from users
      where role = 'student' and id not like 'stu\\_01J000%' and (${m.where})`)) as unknown as Array<{
      id: string;
    }>;
    process.stdout.write(`  ${String(rows.length).padStart(4)}  ${m.label}\n`);
    for (const r of rows) ids.add(r.id);
  }
  process.stdout.write(
    `${ids.size} test learners ${apply ? "to remove" : "would be removed (dry run)"}\n`,
  );
  if (!apply) return;
  let removed = 0;
  for (const id of ids) if (await eraseLearner(db, id)) removed += 1;
  process.stdout.write(`removed ${removed} test learners\n`);
}

main()
  .catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  })
  .finally(() => closeSqlClients());
