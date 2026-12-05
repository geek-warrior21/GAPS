/**
 * `pnpm intel:gate --cohort <id>` / `pnpm intel:gate --individuals`: the go-live gate for
 * intel_mode = on (INTELLIGENCE §A17), one pass/fail line per gate line, computed from the
 * database and the latest simulator report (docs/eval/<date>-both.json). Exit code 0 only when
 * every line passes. Reads data only; it never changes a setting.
 */
import { closeSqlClients, cohorts, eq, getDb, loadRootEnv } from "../packages/db/src/index";
import {
  computeGoLiveGate,
  readLatestEvalSummary,
  type GatePopulation,
} from "../apps/web/server/intel/go-live-gate";

function parseArgs(argv: readonly string[]): GatePopulation {
  const i = argv.indexOf("--cohort");
  if (i >= 0 && argv[i + 1]) return { cohortId: argv[i + 1]! };
  if (argv.includes("--individuals")) return { individuals: true };
  throw new Error("Usage: pnpm intel:gate --cohort <id> | --individuals");
}

async function main(): Promise<number> {
  loadRootEnv();
  const population = parseArgs(process.argv.slice(2));
  const db = getDb();
  let title = "Learners without a class (individual_intel_mode)";
  if ("cohortId" in population) {
    const [row] = await db.select().from(cohorts).where(eq(cohorts.id, population.cohortId));
    if (!row) {
      process.stderr.write(`No cohort ${population.cohortId}\n`);
      return 2;
    }
    title = `Cohort ${row.name} (${row.id}), intel_mode ${row.intelMode}`;
  }
  const gate = await computeGoLiveGate(db, population, readLatestEvalSummary(process.cwd()));
  const out: string[] = [`Go-live gate (INTELLIGENCE §A17): ${title}`, ""];
  for (const l of gate.lines) {
    out.push(`${l.pass ? "PASS" : "FAIL"}  ${l.label}`, `      ${l.actual} (target ${l.target})`);
  }
  out.push("", gate.overallPass ? "Overall: PASS" : "Overall: FAIL (stay in shadow or off)");
  process.stdout.write(out.join("\n") + "\n");
  return gate.overallPass ? 0 : 1;
}

main()
  .then(async (code) => {
    await closeSqlClients();
    process.exit(code);
  })
  .catch(async (err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    await closeSqlClients();
    process.exit(2);
  });
