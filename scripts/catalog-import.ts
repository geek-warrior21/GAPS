/**
 * `pnpm catalog:import <file…> | --all | --queued [--checks-later]` (Session 16): checks topic
 * files written by hand, in a chat or by a coding agent (docs/authoring/), and accepts the ones
 * that pass into content/catalog/topics/ (scripts/catalog/import.ts).
 *
 * - `--all`: every file in content/catalog/inbox/.
 * - `--queued`: every file in content/catalog/queue/ (code checks passed, model checks owed).
 * - `--checks-later`: schema, plan, topic and code checks only; the file waits in queue/ and is
 *   never loaded or served until `--queued` runs its model checks. Needs no database.
 */
import fs from "node:fs";
import path from "node:path";
import { closeSqlClients, getDb, loadRootEnv } from "../packages/db/src/index";
import { catalogDir, catalogTopicsDir } from "../apps/web/server/catalog/files";
import { catalogInboxDir, catalogQueueDir, importTopicFiles } from "./catalog/import";

function jsonFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => path.join(dir, f));
}

async function main(): Promise<void> {
  loadRootEnv();
  const args = process.argv.slice(2);
  const flags = new Set(["--all", "--queued", "--checks-later"]);
  const files = args.filter((a) => !flags.has(a));
  for (const f of files) {
    if (f.startsWith("--")) throw new Error(`Unknown option ${f}`);
  }
  const dir = catalogDir();
  const checksLater = args.includes("--checks-later");
  const targets = [
    ...files.map((f) => path.resolve(f)),
    ...(args.includes("--all") ? jsonFiles(catalogInboxDir(dir)) : []),
    ...(args.includes("--queued") ? jsonFiles(catalogQueueDir(dir)) : []),
  ];
  if (targets.length === 0) {
    throw new Error("Name a file, or use --all (the inbox) or --queued (the queue).");
  }
  if (checksLater && args.includes("--queued")) {
    throw new Error("--queued runs the owed model checks; it cannot be used with --checks-later.");
  }
  const print = (line: string) => process.stdout.write(`${line}\n`);
  try {
    const reports = await importTopicFiles(checksLater ? null : getDb(), targets, {
      dir,
      // Mock-provider checks go to topics-mock (git-ignored), never to the committed topics.
      topicsDir: catalogTopicsDir(dir, process.env.LLM_PROVIDER),
      env: process.env,
      checksLater,
      print,
    });
    const count = (o: string) => reports.filter((r) => r.outcome === o).length;
    print(
      `catalog:import: ${count("accepted")} accepted, ${count("queued")} queued, ${count("rejected")} rejected, ${count("stopped")} stopped.`,
    );
    if (count("rejected") + count("stopped") > 0) process.exitCode = 1;
  } finally {
    if (!checksLater) await closeSqlClients();
  }
}

main().catch((err: unknown) => {
  process.stderr.write(
    `catalog:import FAILED: ${err instanceof Error ? err.message : String(err)}\n`,
  );
  process.exitCode = 1;
});
