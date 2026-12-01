// Preflight for `pnpm verify`: stop early when the running Node major version differs from the
// version pinned in .nvmrc, so gate results are never recorded on an unsupported runtime.
/* global process, URL */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const nvmrcPath = fileURLToPath(new URL("../.nvmrc", import.meta.url));
const pinned = readFileSync(nvmrcPath, "utf8").trim().replace(/^v/, "");
const pinnedMajor = pinned.split(".")[0];
const runningMajor = process.versions.node.split(".")[0];

if (runningMajor !== pinnedMajor) {
  process.stderr.write(
    `Node ${process.versions.node} is running, but this repo needs Node ${pinned} (.nvmrc). ` +
      `Switch to Node ${pinnedMajor} (for example \`nvm use\`) and run \`pnpm verify\` again.\n`,
  );
  process.exit(1);
}

process.stdout.write(`Node ${process.versions.node} matches .nvmrc (${pinned}).\n`);
