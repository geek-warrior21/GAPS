import { reasoningEffortProblems } from "@gaps/ai";
import { isLocalBrowserTestHarness, type SwitchEnv } from "@gaps/contracts/runtime-switches";
import { log } from "../log";

/**
 * Session 10: a production server refuses to start with a missing or placeholder secret
 * (instrumentation.ts). Every problem names the setting, never its value.
 *
 * The browser-test harness (a production build on loopback, PLAYWRIGHT_TEST=1) uses fixed dummy
 * values and is exempt, like the other test switches.
 */
export type ProductionEnvProblem =
  | { readonly key: string; readonly reason: "missing" }
  | { readonly key: string; readonly reason: "placeholder" }
  | { readonly key: string; readonly reason: "too_short"; readonly minBytes: number }
  | { readonly key: string; readonly reason: "invalid"; readonly expected: string };

/** Values copied from an example file, or obviously not chosen by a person. */
const PLACEHOLDER_RE =
  /replace|change[-_ ]?me|placeholder|your[-_]|example|dummy|\bxxx|<[^>]*>|APP_DOMAIN|todo|^(secret|password|test|dev|gaps)$/i;

export function isPlaceholderValue(value: string): boolean {
  return PLACEHOLDER_RE.test(value.trim());
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function checkProductionEnv(env: SwitchEnv): ProductionEnvProblem[] {
  const problems: ProductionEnvProblem[] = [];
  const read = (key: string): string | null => {
    const value = env[key]?.trim();
    if (!value) {
      problems.push({ key, reason: "missing" });
      return null;
    }
    if (isPlaceholderValue(value)) {
      problems.push({ key, reason: "placeholder" });
      return null;
    }
    return value;
  };
  const secret = (key: string, minBytes: number): void => {
    const value = read(key);
    if (value !== null && Buffer.byteLength(value, "utf8") < minBytes) {
      problems.push({ key, reason: "too_short", minBytes });
    }
  };

  const dbUrl = read("DATABASE_URL");
  if (dbUrl !== null && !/^postgres(ql)?:\/\//.test(dbUrl)) {
    problems.push({ key: "DATABASE_URL", reason: "invalid", expected: "postgres://..." });
  }
  secret("SESSION_SECRET", 32);
  secret("OPS_TICK_TOKEN", 32);

  const totp = read("TOTP_SECRET_KEY");
  if (totp !== null && Buffer.from(totp, "base64").length !== 32) {
    problems.push({ key: "TOTP_SECRET_KEY", reason: "invalid", expected: "32 bytes of base64" });
  }

  const base = read("APP_BASE_URL");
  let parsedBase: URL | null = null;
  let isPrivateLanDemo = false;
  if (base !== null) {
    try {
      parsedBase = new URL(base);
    } catch {
      parsedBase = null;
    }
    // https, except a loopback address (or RFC1918 LAN address when SEED_DEMO=true for laptop demo).
    isPrivateLanDemo =
      env.SEED_DEMO === "true" &&
      parsedBase !== null &&
      parsedBase.protocol === "http:" &&
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(parsedBase.hostname);
    const ok =
      parsedBase !== null &&
      (parsedBase.protocol === "https:" ||
        (parsedBase.protocol === "http:" && LOOPBACK_HOSTS.has(parsedBase.hostname)) ||
        isPrivateLanDemo);
    if (!ok)
      problems.push({ key: "APP_BASE_URL", reason: "invalid", expected: "https://<domain>" });
  }

  // COOKIE_INSECURE=true is refused in production unless running a laptop-over-Wi-Fi demo with
  // the explicit LAN_DEMO_HTTP=true marker, a non-https private LAN/loopback URL, and not on Hostinger.
  if (env.COOKIE_INSECURE === "true") {
    const onHostinger = Boolean(
      env.HOSTINGER || env.H_PANEL || env.LSWS_EDITION || env.OPENLITESPEED,
    );
    const isHttpsBase = parsedBase?.protocol === "https:";
    const hasExplicitLanMarker = env.LAN_DEMO_HTTP === "true";
    const isLoopbackHttp =
      parsedBase !== null &&
      parsedBase.protocol === "http:" &&
      LOOPBACK_HOSTS.has(parsedBase.hostname);
    if (
      onHostinger ||
      isHttpsBase ||
      !hasExplicitLanMarker ||
      !(isPrivateLanDemo || isLoopbackHttp)
    ) {
      problems.push({
        key: "COOKIE_INSECURE",
        reason: "invalid",
        expected: "unset in production (only allowed with LAN_DEMO_HTTP=true on private LAN HTTP)",
      });
    }
  }

  // Session 11: each role's reasoning effort must be one its model takes (GLM never "none").
  for (const p of reasoningEffortProblems(env)) {
    problems.push({ key: p.key, reason: "invalid", expected: p.allowed.join(" | ") });
  }

  // Google sign-in is optional; when its client id is set the secret must be real too.
  if (env.GOOGLE_CLIENT_ID?.trim()) {
    read("GOOGLE_CLIENT_ID");
    read("GOOGLE_CLIENT_SECRET");
  }
  return problems;
}

/** Whether start-up must refuse: production, not the test harness, and any problem. */
export function productionEnvRefusal(env: SwitchEnv): ProductionEnvProblem[] {
  if (env.NODE_ENV !== "production" || isLocalBrowserTestHarness(env)) return [];
  return checkProductionEnv(env);
}

/** Logs and exits non-zero when production startup env fails validation. */
export function enforceProductionEnv(env: SwitchEnv): void {
  const problems = productionEnvRefusal(env);
  if (problems.length === 0) return;
  log.error("runtime.production_env_refused", { problems });
  process.stderr.write(
    `Gaps will not start: ${problems.map((p) => `${p.key} ${p.reason}`).join(", ")}. See .env.production.example.\n`,
  );
  process.exit(1);
}
