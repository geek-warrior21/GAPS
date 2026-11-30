// Preflight for `pnpm verify`: stop early when the running Node major version differs from the
// version pinned in .nvmrc, so gate results are never recorded on an unsupported runtime.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const nvmrcPath = fileURLToPath(new URL("../.nvmrc", import.meta.url));
const pinned = readFileSync(nvmrcPath, "utf8").trim().replace(/^v/, "");
const pinnedMajor = pinned.split(".")[0];
const runningMajor = process.versions.node.split(".")[0];

if (runningMajor !== pinnedMajor) {
  console.error(
    `Node ${process.versions.node} is running, but this repo needs Node ${pinned} (.nvmrc). ` +
      `Switch to Node ${pinnedMajor} (for example \`nvm use\`) and run \`pnpm verify\` again.`,
  );
  process.exit(1);
}

console.log(`Node ${process.versions.node} matches .nvmrc (${pinned}).`);
