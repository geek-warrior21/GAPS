import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { checkSourceForSecrets, type SecretFinding } from "./guards/secrets";

/**
 * Scans every tracked file as it is on disk, and every staged file as it is in the index, for
 * credentials. Prints only file, line and rule, never the matched value.
 */
const git = (args: string[]): string =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 });
const list = (args: string[]): string[] => git(args).split("\0").filter(Boolean);

const tracked = list(["ls-files", "-z", "--cached"]);
const staged = list(["diff", "--cached", "--name-only", "-z", "--diff-filter=ACMR"]);

const isText = (buf: Buffer): boolean => !buf.subarray(0, 8000).includes(0);
const findings: SecretFinding[] = [];
const scan = (label: string, buf: Buffer | null): void => {
  if (buf && buf.length <= 5_000_000 && isText(buf)) {
    findings.push(...checkSourceForSecrets(label, buf.toString("utf8")));
  }
};

for (const file of tracked) {
  scan(file, fs.existsSync(file) && fs.statSync(file).isFile() ? fs.readFileSync(file) : null);
}
for (const file of staged) {
  scan(`${file} (staged)`, execFileSync("git", ["show", `:${file}`], { maxBuffer: 1 << 28 }));
}

if (findings.length > 0) {
  for (const f of findings) process.stderr.write(`${f.file}:${f.line} ${f.rule}\n`);
  process.stderr.write(
    `check:secrets failed: ${findings.length} possible credential(s). Remove them; never commit real keys.\n`,
  );
  process.exit(1);
}
process.stdout.write(
  `check:secrets passed: ${tracked.length} tracked and ${staged.length} staged files clean.\n`,
);
