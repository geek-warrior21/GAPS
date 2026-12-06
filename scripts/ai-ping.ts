/**
 * `pnpm ai:ping` — the founder's key-day check (task E2.5). One harmless "Reply with OK" call per
 * ISOQUANT model, after GET /v1/models confirms both ids; prints availability, model id, latency,
 * JSON-mode support, usage (reasoning and cached tokens), request ids and cost. Run it by hand with the keys
 * set. It refuses in CI and without the keys. Agents never run it.
 */
import { formatModelListing, formatPingRows, runAiPing } from "../packages/ai/src/ping";
import { loadRootEnv } from "../packages/db/src/env";

async function main(): Promise<number> {
  loadRootEnv();
  const outcome = await runAiPing(process.env);
  if (outcome.status === "refused") {
    process.stderr.write(`ai:ping refused: ${outcome.reason}\n`);
    return 1;
  }
  process.stdout.write(`${formatModelListing(outcome.listing, outcome.rows)}\n`);
  for (const line of formatPingRows(outcome.rows)) process.stdout.write(`${line}\n`);
  process.stdout.write(
    "Set ISOQUANT_JSON_MODE_WRITER / ISOQUANT_JSON_MODE_CHECKER to match the JSON mode column.\n",
  );
  return outcome.listing.ok && outcome.rows.every((r) => r.ok && r.listed !== false) ? 0 : 1;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err: unknown) => {
    process.stderr.write(`ai:ping failed: ${err instanceof Error ? err.name : "error"}\n`);
    process.exitCode = 1;
  });
