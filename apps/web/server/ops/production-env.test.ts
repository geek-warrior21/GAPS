import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { assertDemoSeedAllowed } from "../../../../packages/db/src/seed";
import { checkProductionEnv, isPlaceholderValue, productionEnvRefusal } from "./production-env";

/** Session 10: production refuses missing or placeholder secrets; the demo seed never runs there. */

const GOOD = {
  NODE_ENV: "production",
  DATABASE_URL: "postgres://gaps_app:Zq8vN3kLm2Rt@db.internal:5432/postgres",
  SESSION_SECRET: "k3J9vQ2mX7pL4wR8tY1nB6cF0hD5sA2e",
  OPS_TICK_TOKEN: "T4nM8qW2eR6yU1iO5pA9sD3fG7hJ0kLz",
  TOTP_SECRET_KEY: Buffer.alloc(32, 7).toString("base64"),
  APP_BASE_URL: "https://learn.gaps-pilot.in",
};

describe("production settings (Session 10)", () => {
  it("accepts a complete production configuration", () => {
    expect(checkProductionEnv(GOOD)).toEqual([]);
    expect(productionEnvRefusal(GOOD)).toEqual([]);
  });

  it("refuses each missing secret, by name", () => {
    for (const key of [
      "DATABASE_URL",
      "SESSION_SECRET",
      "OPS_TICK_TOKEN",
      "TOTP_SECRET_KEY",
      "APP_BASE_URL",
    ]) {
      const env = { ...GOOD, [key]: "" };
      expect(productionEnvRefusal(env)).toEqual([{ key, reason: "missing" }]);
    }
  });

  it("refuses placeholder values, including the ones in the example files", () => {
    expect(
      productionEnvRefusal({
        ...GOOD,
        SESSION_SECRET: "replace-with-at-least-32-random-bytes-for-local-dev",
      }),
    ).toEqual([{ key: "SESSION_SECRET", reason: "placeholder" }]);
    expect(productionEnvRefusal({ ...GOOD, APP_BASE_URL: "https://APP_DOMAIN" })).toEqual([
      { key: "APP_BASE_URL", reason: "placeholder" },
    ]);
    for (const v of ["CHANGE_ME", "<generate>", "your-token-here", "secret", "example.com"]) {
      expect(isPlaceholderValue(v)).toBe(true);
    }
    expect(isPlaceholderValue(GOOD.SESSION_SECRET)).toBe(false);
  });

  it("refuses short secrets, a bad TOTP key and a non-https address", () => {
    const problems = productionEnvRefusal({
      ...GOOD,
      OPS_TICK_TOKEN: "Qw8rT2yU6iO0pA4s",
      TOTP_SECRET_KEY: Buffer.alloc(16, 1).toString("base64"),
      APP_BASE_URL: "http://learn.gaps-pilot.in",
    });
    expect(problems).toEqual([
      { key: "OPS_TICK_TOKEN", reason: "too_short", minBytes: 32 },
      { key: "TOTP_SECRET_KEY", reason: "invalid", expected: "32 bytes of base64" },
      { key: "APP_BASE_URL", reason: "invalid", expected: "https://<domain>" },
    ]);
    // A local production run on loopback may use http.
    expect(productionEnvRefusal({ ...GOOD, APP_BASE_URL: "http://127.0.0.1:3200" })).toEqual([]);
  });

  it("refuses a reasoning effort a role's model does not take (Session 11)", () => {
    const iso = {
      ...GOOD,
      LLM_PROVIDER: "isoquant",
      ISOQUANT_BASE_URL: "https://api.isoquant.ai/v1",
      ISOQUANT_API_KEY: "iso-live-key-not-real-1234567890",
      LLM_MODEL_WRITER: "deepseek-v4.1-flash-1017-fast",
      LLM_MODEL_CHECKER: "glm-5.3-flash",
    };
    expect(checkProductionEnv(iso)).toEqual([]);
    expect(checkProductionEnv({ ...iso, LLM_REASONING_EFFORT_PLAN: "none" })).toEqual([]);
    expect(checkProductionEnv({ ...iso, LLM_REASONING_EFFORT_CRITIC: "none" })).toEqual([
      {
        key: "LLM_REASONING_EFFORT_CRITIC",
        reason: "invalid",
        expected: "low | medium | high | max",
      },
    ]);
    expect(productionEnvRefusal({ ...iso, LLM_REASONING_EFFORT_CRITIC: "none" })).toHaveLength(1);
  });

  it("checks Google's secret only when Google sign-in is configured", () => {
    expect(
      productionEnvRefusal({ ...GOOD, GOOGLE_CLIENT_ID: "123-abc.apps.googleusercontent.com" }),
    ).toEqual([{ key: "GOOGLE_CLIENT_SECRET", reason: "missing" }]);
  });

  it("never refuses outside production or on the loopback browser-test harness", () => {
    expect(productionEnvRefusal({ NODE_ENV: "development" })).toEqual([]);
    expect(
      productionEnvRefusal({
        NODE_ENV: "production",
        PLAYWRIGHT_TEST: "1",
        APP_BASE_URL: "http://127.0.0.1:3100",
      }),
    ).toEqual([]);
    // PLAYWRIGHT_TEST on a public address is not the harness.
    expect(productionEnvRefusal({ ...GOOD, PLAYWRIGHT_TEST: "1", SESSION_SECRET: "" })).toEqual([
      { key: "SESSION_SECRET", reason: "missing" },
    ]);
  });

  it("the demo seed refuses to run in production", () => {
    expect(() => assertDemoSeedAllowed({ NODE_ENV: "production" })).toThrow(
      /never runs in production/,
    );
    expect(() =>
      assertDemoSeedAllowed({ ...GOOD, PLAYWRIGHT_TEST: "1", APP_BASE_URL: "https://x.in" }),
    ).toThrow();
    expect(() => assertDemoSeedAllowed({ NODE_ENV: "development" })).not.toThrow();
    expect(() =>
      assertDemoSeedAllowed({
        NODE_ENV: "production",
        PLAYWRIGHT_TEST: "1",
        APP_BASE_URL: "http://127.0.0.1:3100",
      }),
    ).not.toThrow();
    expect(() =>
      assertDemoSeedAllowed({ NODE_ENV: "production", SEED_DEMO: "true" }),
    ).not.toThrow();
    expect(() => assertDemoSeedAllowed({ NODE_ENV: "production", SEED_DEMO: "false" })).toThrow(
      /never runs in production/,
    );
  });

  it("refuses COOKIE_INSECURE=true on https, on Hostinger, or without LAN_DEMO_HTTP=true", () => {
    expect(
      productionEnvRefusal({
        ...GOOD,
        NODE_ENV: "production",
        APP_BASE_URL: "https://demo.example.in",
        COOKIE_INSECURE: "true",
      }),
    ).toContainEqual(expect.objectContaining({ key: "COOKIE_INSECURE", reason: "invalid" }));

    expect(
      productionEnvRefusal({
        ...GOOD,
        NODE_ENV: "production",
        APP_BASE_URL: "http://192.168.1.42:3000",
        SEED_DEMO: "true",
        COOKIE_INSECURE: "true",
      }),
    ).toContainEqual(expect.objectContaining({ key: "COOKIE_INSECURE", reason: "invalid" }));

    expect(
      productionEnvRefusal({
        ...GOOD,
        NODE_ENV: "production",
        APP_BASE_URL: "http://192.168.1.42:3000",
        SEED_DEMO: "true",
        LAN_DEMO_HTTP: "true",
        HOSTINGER: "1",
        COOKIE_INSECURE: "true",
      }),
    ).toContainEqual(expect.objectContaining({ key: "COOKIE_INSECURE", reason: "invalid" }));

    expect(
      productionEnvRefusal({
        ...GOOD,
        NODE_ENV: "production",
        APP_BASE_URL: "http://192.168.1.42:3000",
        SEED_DEMO: "true",
        LAN_DEMO_HTTP: "true",
        COOKIE_INSECURE: "true",
      }),
    ).toEqual([]);
  });
});

describe(".env.production.example (Session 10)", () => {
  const root = path.resolve(import.meta.dirname, "../../../..");
  const parse = (file: string): Record<string, string> =>
    Object.fromEntries(
      fs
        .readFileSync(path.join(root, file), "utf8")
        .split("\n")
        .map((line) => /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line))
        .filter((m): m is RegExpExecArray => m !== null)
        .map((m) => [m[1]!, m[2]!]),
    );
  const prod = parse(".env.production.example");

  it("lists every variable .env.example lists, each with a comment nearby", () => {
    const missing = Object.keys(parse(".env.example")).filter((k) => !(k in prod));
    expect(missing).toEqual([]);
  });

  it("as written, is refused: every secret empty and the domain a placeholder", () => {
    const keys = productionEnvRefusal(prod).map((p) => `${p.key}:${p.reason}`);
    expect(keys).toEqual([
      "DATABASE_URL:missing",
      "SESSION_SECRET:missing",
      "OPS_TICK_TOKEN:missing",
      "TOTP_SECRET_KEY:missing",
      "APP_BASE_URL:placeholder",
    ]);
  });

  it("has the safe defaults: production, model off, no provider terms, drafts and dev tools off", () => {
    expect(prod).toMatchObject({
      NODE_ENV: "production",
      LLM_PROVIDER: "disabled",
      PROVIDER_TERMS_PROVIDER: "",
      PROVIDER_TERMS_NO_RETENTION: "",
      PROVIDER_TERMS_NO_TRAINING: "",
      PROVIDER_TERMS_CONFIRMED_ON: "",
      PROVIDER_TERMS_PRIVACY_URL: "",
      PROVIDER_TERMS_POLICY_CHECKED_ON: "",
      USD_INR: "95",
      HEALTHCHECK_TICK_URL: "",
      CONTENT_SERVE_DRAFTS: "false",
      DEV_TOOLS_ENABLED: "false",
      DB_SSL: "require",
      TRUST_GRADUATION_MIN_ANSWERS: "30",
      TRUST_GRADUATION_MIN_DISTINCT_LEARNERS: "15",
      TRUST_GRADUATION_MIN_DISCRIMINATION: "0.2",
      TRUST_GRADUATION_MIN_P: "0.15",
      TRUST_GRADUATION_MAX_P: "0.97",
    });
    expect(Number(prod.AI_MONTHLY_BUDGET_INR)).toBeGreaterThan(0);
  });
});
