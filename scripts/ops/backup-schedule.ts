/**
 * Session 10: pnpm ops:backup:schedule [--dry-run] [--env-file ~/.gaps/ops.env]
 *
 * Installs a launchd job on this Mac that runs pnpm ops:backup every BACKUP_INTERVAL_HOURS
 * (default 24: daily), and once at login if a run was missed while the Mac slept. Output goes to
 * BACKUP_DIR/launchd.log. --dry-run prints the job instead of installing it.
 * Remove: launchctl bootout gui/$(id -u) ~/Library/LaunchAgents/in.gaps.backup.plist
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_OPS_ENV, argValue, expandHome, hasFlag, loadOpsEnv } from "./ops-env";

export const LABEL = "in.gaps.backup";

const xml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function launchdPlist(opts: {
  repo: string;
  envFile: string;
  hours: number;
  logFile: string;
  pnpm: string;
  pathEnv: string;
}): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xml(opts.pnpm)}</string>
    <string>--dir</string><string>${xml(opts.repo)}</string>
    <string>-s</string><string>ops:backup</string>
    <string>--env-file</string><string>${xml(opts.envFile)}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>${xml(opts.pathEnv)}</string></dict>
  <key>StartInterval</key><integer>${Math.round(opts.hours * 3600)}</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>${xml(opts.logFile)}</string>
  <key>StandardErrorPath</key><string>${xml(opts.logFile)}</string>
</dict>
</plist>
`;
}

const isEntrypoint = process.argv[1]?.endsWith("backup-schedule.ts") ?? false;
if (isEntrypoint) {
  loadOpsEnv();
  const hours = Number(process.env.BACKUP_INTERVAL_HOURS?.trim() || "24");
  if (!Number.isFinite(hours) || hours < 1 || hours > 168) {
    process.stderr.write("BACKUP_INTERVAL_HOURS must be between 1 and 168\n");
    process.exit(1);
  }
  const envFile = path.resolve(
    expandHome(argValue("--env-file") ?? process.env.GAPS_OPS_ENV ?? DEFAULT_OPS_ENV),
  );
  const backupDir = path.resolve(expandHome(process.env.BACKUP_DIR?.trim() || "~/GapsBackups"));
  const pnpm = spawnSync("which", ["pnpm"], { encoding: "utf8" }).stdout.trim() || "pnpm";
  const plist = launchdPlist({
    repo: path.resolve(import.meta.dirname, "../.."),
    envFile,
    hours,
    logFile: path.join(backupDir, "launchd.log"),
    pnpm,
    pathEnv: [path.dirname(pnpm), "/usr/local/bin", "/opt/homebrew/bin", "/usr/bin", "/bin"].join(
      ":",
    ),
  });
  const target = path.join(os.homedir(), "Library", "LaunchAgents", `${LABEL}.plist`);
  if (hasFlag("--dry-run")) {
    process.stdout.write(plist);
    process.stdout.write(`(dry run: would write ${target}, every ${hours} h)\n`);
  } else {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(target, plist);
    const uid = String(process.getuid?.() ?? "");
    spawnSync("launchctl", ["bootout", `gui/${uid}`, target]);
    const res = spawnSync("launchctl", ["bootstrap", `gui/${uid}`, target], { encoding: "utf8" });
    if (res.status !== 0) {
      process.stderr.write(`launchctl bootstrap failed: ${res.stderr}\n`);
      process.exit(1);
    }
    process.stdout.write(`ops:backup:schedule: installed ${target}; backups every ${hours} h.\n`);
  }
}
