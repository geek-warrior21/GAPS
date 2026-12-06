/**
 * Session 10: pnpm ops:smoke https://APP_DOMAIN [--allow-http]
 *
 * After a deploy: the address is HTTPS; GET /api/v1/health answers 200 with the database ok;
 * /login loads; the noindex rule is on; POST /api/ops/tick without a token answers 401. Also prints
 * how many curated concepts have practice learners can be served (Session 12: content review).
 * Prints PASS/FAIL per check; exits 1 on any failure. Sends no credentials and writes nothing.
 * (--allow-http is for a local production run only.)
 */
import { hasFlag } from "./ops-env";

const base = process.argv.slice(2).find((a) => !a.startsWith("--"));
const results: Array<[string, boolean, string]> = [];
const notes: string[] = [];

async function check(name: string, fn: () => Promise<[boolean, string]>): Promise<void> {
  try {
    const [ok, detail] = await fn();
    results.push([name, ok, detail]);
  } catch (err) {
    results.push([name, false, err instanceof Error ? err.message : String(err)]);
  }
}

async function main(): Promise<void> {
  if (!base) throw new Error("usage: pnpm ops:smoke https://your-domain");
  const root = new URL(base);
  const get = (p: string, init: RequestInit = {}) =>
    fetch(new URL(p, root), { redirect: "manual", signal: AbortSignal.timeout(20_000), ...init });

  await check("https", async () => [
    root.protocol === "https:" || hasFlag("--allow-http"),
    root.protocol === "https:" ? "https" : `${root.protocol} (allowed by --allow-http)`,
  ]);
  await check("health", async () => {
    const res = await get("/api/v1/health");
    const body = (await res.json().catch(() => ({}))) as {
      db?: string;
      status?: string;
      practice?: { concepts: number; total: number };
    };
    notes.push(
      body.practice
        ? `practice: ${body.practice.concepts} of ${body.practice.total} curated concepts have practice learners can be served` +
            (body.practice.concepts === 0 ? " (approve content in /console/review)" : "")
        : "practice: not reported",
    );
    return [res.status === 200 && body.db === "ok", `${res.status} db=${body.db ?? "?"}`];
  });
  await check("/login", async () => {
    const res = await get("/login");
    const html = await res.text();
    return [res.status === 200 && html.includes("<html"), `${res.status}, ${html.length} bytes`];
  });
  await check("noindex", async () => {
    const html = await (await get("/login")).text();
    const robots = await get("/robots.txt");
    const txt = await robots.text();
    const meta = /<meta[^>]+name="robots"[^>]+noindex/i.test(html);
    return [
      meta && /Disallow:\s*\/\s*$/m.test(txt),
      `meta ${meta ? "noindex" : "missing"}; robots.txt ${robots.status}`,
    ];
  });
  await check("tick refuses without token", async () => {
    const res = await get("/api/ops/tick", { method: "POST" });
    return [res.status === 401, String(res.status)];
  });
}

main()
  .catch((err: unknown) => {
    results.push(["setup", false, err instanceof Error ? err.message : String(err)]);
  })
  .finally(() => {
    for (const [name, ok, detail] of results) {
      process.stdout.write(`${ok ? "PASS" : "FAIL"}  ${name.padEnd(28)} ${detail}\n`);
    }
    for (const note of notes) process.stdout.write(`NOTE  ${note}\n`);
    const failed = results.filter((r) => !r[1]).length;
    process.stdout.write(failed === 0 ? "ops:smoke passed.\n" : `ops:smoke: ${failed} failed.\n`);
    process.exitCode = failed === 0 ? 0 : 1;
  });
