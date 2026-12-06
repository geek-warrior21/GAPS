// Runs a command and keeps the Mac awake while it runs (`caffeinate -i`, which stops when the
// command ends). Elsewhere it just runs the command. Used by `pnpm verify`: a sleeping Mac made
// long runs time out (Session 6).
import { spawnSync } from "node:child_process";
import process from "node:process";

const args = process.argv.slice(2);
if (args.length === 0) {
  process.stderr.write("usage: node scripts/keep-awake.mjs <command> [args...]\n");
  process.exit(2);
}
const [cmd, ...rest] = process.platform === "darwin" ? ["caffeinate", "-i", ...args] : args;
const res = spawnSync(cmd, rest, { stdio: "inherit" });
if (res.error) {
  process.stderr.write(`${res.error.message}\n`);
  process.exit(1);
}
process.exit(res.status ?? 1);
