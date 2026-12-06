/**
 * Session 10: turns the Next.js standalone build of apps/web into the folder Hostinger runs.
 *
 *   pnpm --filter @gaps/web build          (writes apps/web/.next/standalone)
 *   pnpm ops:bundle [--out <dir>]          (default: hostinger-bundle/)
 *
 * The folder holds the standalone server, its traced node_modules, the static assets, an entry
 * file server.js at the top (Hostinger: framework "Other", entry server.js) and BUNDLE.json (the
 * commit it came from). It must never hold an .env file or a secret: this script refuses if it
 * finds an .env file, and CI runs `pnpm check:secrets --dir <bundle>` on the result.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const args = process.argv.slice(2);
const outArg = args.indexOf("--out");
const OUT = path.resolve(ROOT, outArg >= 0 ? (args[outArg + 1] ?? "") : "hostinger-bundle");
const STANDALONE = path.join(ROOT, "apps/web/.next/standalone");

function fail(message: string): never {
  process.stderr.write(`ops:bundle: ${message}\n`);
  process.exit(1);
}

if (!fs.existsSync(path.join(STANDALONE, "apps/web/server.js"))) {
  fail("no standalone build: run `pnpm --filter @gaps/web build` first.");
}
if (!fs.existsSync(path.join(STANDALONE, "apps/web/.next/static"))) {
  fail("the standalone build has no static assets (the web build script copies them).");
}
if (OUT === ROOT || !OUT.startsWith(ROOT + path.sep)) fail(`refusing to write to ${OUT}.`);

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(STANDALONE, OUT, { recursive: true, verbatimSymlinks: true });

// Hostinger's entry. The standalone server is an ES module; this file is CommonJS (the bundle's
// package.json says so) and loads it. HOSTNAME is often the machine's name on Linux, which would
// bind the server to one interface, so the entry binds to all of them unless GAPS_BIND_HOST says
// otherwise. Hostinger provides PORT.
fs.writeFileSync(
  path.join(OUT, "server.js"),
  `"use strict";
// Gaps on Hostinger (docs/DEPLOY.md): framework "Other", entry file server.js, Node 22.
process.env.HOSTNAME = process.env.GAPS_BIND_HOST || "0.0.0.0";
import("./apps/web/server.js").catch((err) => {
  console.error(JSON.stringify({ level: "error", event: "server.start_failed", error: String(err && err.message) }));
  process.exit(1);
});
`,
);
fs.writeFileSync(
  path.join(OUT, "package.json"),
  `${JSON.stringify(
    {
      name: "gaps-hostinger-bundle",
      private: true,
      type: "commonjs",
      main: "server.js",
      scripts: { start: "node server.js" },
      engines: { node: ">=22 <23" },
    },
    null,
    2,
  )}\n`,
);

const git = (a: string[]): string => {
  try {
    return execFileSync("git", a, {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "unknown";
  }
};
fs.writeFileSync(
  path.join(OUT, "BUNDLE.json"),
  `${JSON.stringify(
    {
      commit: process.env.GITHUB_SHA ?? git(["rev-parse", "HEAD"]),
      builtAt: new Date().toISOString(),
      node: process.version,
      platform: `${process.platform}-${process.arch}`,
    },
    null,
    2,
  )}\n`,
);

// No .env file may ship: production settings live in Hostinger's environment-variables panel.
const envFiles: string[] = [];
// pnpm's standalone output keeps a few relative symlinks in node_modules; Git (the deploy branch)
// keeps them. Each must point inside the bundle, never at the build machine.
const outsideLinks: string[] = [];
const walk = (dir: string): void => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      const target = path.resolve(path.dirname(full), fs.readlinkSync(full));
      if (!target.startsWith(OUT + path.sep) || !fs.existsSync(target)) {
        outsideLinks.push(path.relative(OUT, full));
      }
    } else if (entry.isDirectory()) walk(full);
    else if (/^\.env(\..*)?$/.test(entry.name)) envFiles.push(path.relative(OUT, full));
  }
};
walk(OUT);
if (envFiles.length > 0) fail(`the bundle contains env files: ${envFiles.join(", ")}`);
if (outsideLinks.length > 0) {
  fail(`symlinks that leave the bundle or dangle: ${outsideLinks.join(", ")}`);
}

let bytes = 0;
let files = 0;
const size = (dir: string): void => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) size(full);
    else {
      bytes += fs.statSync(full).size;
      files += 1;
    }
  }
};
size(OUT);
process.stdout.write(
  `ops:bundle wrote ${path.relative(ROOT, OUT)}/ (${files} files, ${(bytes / 1e6).toFixed(1)} MB) for ${process.platform}-${process.arch}, ${process.version}.\n`,
);
