import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkSourceForTestSwitches, isShippedSource } from "./no-mock-in-prod";
import { checkMessages, checkUiSource, D_I4_ALLOWED_STRINGS } from "./copy";
import {
  checkBundleBudget,
  firstLoadFiles,
  parseClientReferenceManifest,
  STUDENT_ROUTE_BUDGET_BYTES,
  STUDENT_ROUTES,
} from "./bundle";
import { checkSourceForHardcodedContent } from "./no-hardcoded-content";
import {
  isNeverCachePath,
  shouldCacheResponse,
  shouldRegisterServiceWorker,
  SW_NEVER_CACHE_PREFIXES,
} from "../../apps/web/lib/pwa/sw-policy";

const VALID_NAMESPACES = {
  nav: {},
  home: {},
  worlds: {},
  map: {},
  play: {},
  welcome: {},
  profile: {},
};

describe("check:no-hardcoded-content guard (I7 rev 2 Part 0.7)", () => {
  it("fails a generic module that embeds a concept id or a topic word", () => {
    const failing = checkSourceForHardcodedContent(
      "apps/web/server/session/example.ts",
      'export const focus = "MATH-FRAC-EQUIV";\nexport const title = "Adding fractions";\n',
    );
    expect(failing.map((v) => v.kind).sort()).toEqual(["concept-id-literal", "topic-word-literal"]);
    expect(failing.map((v) => v.line).sort()).toEqual([1, 2]);
  });

  it("fails a learner sentence in a server error and passes the en.json key", () => {
    const failing = checkSourceForHardcodedContent(
      "apps/web/server/worlds/example.ts",
      'throw new WorldServiceError(\n  "This world is resting. Come back soon.",\n  409,\n);\n',
    );
    expect(failing).toMatchObject([{ kind: "server-learner-text", line: 1 }]);
    expect(
      checkSourceForHardcodedContent(
        "apps/web/server/worlds/example.ts",
        'throw new WorldServiceError(SERVER_ERRORS.worldResting, 409);\nthrow new EngineError("worldId is required", 400);\n',
      ),
    ).toEqual([]);
  });

  it("fails a learner sentence in a successful response and passes text read from en.json", () => {
    const failing = checkSourceForHardcodedContent(
      "apps/web/app/api/v1/example/route.ts",
      'return NextResponse.json({ notice: "Come back tomorrow for more." });\n',
    );
    expect(failing).toMatchObject([{ kind: "server-response-text", line: 1 }]);
    expect(
      checkSourceForHardcodedContent(
        "apps/web/server/solve/example.ts",
        'return { notice: refText(ref), noticeRef: ref, code: "FEATURE_DISABLED" };\n',
      ),
    ).toEqual([]);
  });

  it("passes the same text in content, tests and comments, and generic code without it", () => {
    expect(
      checkSourceForHardcodedContent(
        "packages/content/src/example.ts",
        'export const title = "Adding fractions";\n',
      ),
    ).toEqual([]);
    expect(
      checkSourceForHardcodedContent("apps/web/server/example.test.ts", 'const id = "MATH-X";\n'),
    ).toEqual([]);
    expect(
      checkSourceForHardcodedContent(
        "apps/web/server/session/example.ts",
        "// e.g. MATH-FRAC-EQUIV or fractions\nexport const focus = conceptIdFromWorld(world);\n",
      ),
    ).toEqual([]);
  });
});

describe("copy:check guard (I7 rev 2 Part 0.7, D-I4)", () => {
  it("fails negative or subject-specific learner copy and a missing namespace", () => {
    const errors = checkMessages({
      ...VALID_NAMESPACES,
      feedback: { miss: "That answer is wrong." },
      worlds: { title: "Your fractions world" },
    });
    expect(errors.map((e) => e.location)).toEqual(
      expect.arrayContaining(["en.json:feedback.miss", "en.json:worlds.title"]),
    );
    const { profile: _omit, ...missing } = VALID_NAMESPACES;
    expect(checkMessages(missing).map((e) => e.location)).toContain("en.json:profile");
    expect(
      checkUiSource("apps/web/app/home/page.tsx", 'const label = "You failed this one";').length,
    ).toBe(1);
  });

  it("passes gentle copy and exactly the two D-I4 AI-made labels, but not a near variant", () => {
    expect(
      checkMessages({ ...VALID_NAMESPACES, feedback: { miss: "Not yet. Try again." } }),
    ).toEqual([]);
    for (const label of D_I4_ALLOWED_STRINGS) {
      expect(checkMessages({ ...VALID_NAMESPACES, label: { aiMade: label } })).toEqual([]);
    }
    // F4: the other AI-made label wording has no forbidden word, so one exception remains.
    expect(D_I4_ALLOWED_STRINGS.size).toBe(1);
    const variant = checkMessages({
      ...VALID_NAMESPACES,
      label: { aiMade: "Made by Gaps AI. Tell us if something is wrong." },
    });
    expect(variant).toHaveLength(1);
    expect(checkUiSource("apps/web/app/home/page.tsx", 'const label = "Not yet";')).toEqual([]);
  });

  it("ignores a forbidden word only when the literal is an === / !== operand (an API enum)", () => {
    const file = "apps/web/components/session/SessionPlayer.tsx";
    expect(checkUiSource(file, 'if (data.outcome === "incorrect") {')).toEqual([]);
    expect(checkUiSource(file, 'if ("incorrect" !== outcome) {')).toEqual([]);
    expect(checkUiSource(file, 'const note = "That is incorrect";')).toHaveLength(1);
    expect(checkUiSource(file, 'return <p>{ok ? "Nice" : "incorrect"}</p>;')).toHaveLength(1);
    expect(checkUiSource(file, 'x === y && setNote("You failed");')).toHaveLength(1);
  });
});

describe("check:bundle guard (I7 follow-up A3: student routes ≤ 200 KB gzipped first-load JS)", () => {
  const build = {
    rootMainFiles: ["static/chunks/react.js", "static/chunks/router.js"],
    polyfillFiles: ["static/chunks/polyfills.js"],
  };
  const routeManifest = parseClientReferenceManifest(
    "globalThis.__RSC_MANIFEST = globalThis.__RSC_MANIFEST || {};\n" +
      'globalThis.__RSC_MANIFEST["/session/page"] = {"entryJSFiles":{' +
      '"[project]/apps/web/app/layout":["static/chunks/layout.js"],' +
      '"[project]/apps/web/app/session/page":["static/chunks/layout.js","static/chunks/page.js","static/css/page.css"]}};',
  );

  it("counts root main files and the route's entry chunks once each, without polyfills or CSS", () => {
    expect(
      firstLoadFiles(
        { ...build, rootMainFiles: [...build.rootMainFiles, "static/chunks/polyfills.js"] },
        routeManifest,
      ),
    ).toEqual([
      "static/chunks/layout.js",
      "static/chunks/page.js",
      "static/chunks/react.js",
      "static/chunks/router.js",
    ]);
  });

  it("fails a route over 200 KB and passes routes within it", () => {
    const failing = checkBundleBudget([
      { route: "/home", gzipBytes: 150 * 1024 },
      { route: "/session", gzipBytes: 200 * 1024 + 1 },
    ]);
    expect(failing).toEqual([
      { route: "/session", gzipBytes: 200 * 1024 + 1, limitBytes: STUDENT_ROUTE_BUDGET_BYTES },
    ]);
    expect(
      checkBundleBudget([
        { route: "/home", gzipBytes: 150 * 1024 },
        { route: "/session", gzipBytes: 200 * 1024 },
      ]),
    ).toEqual([]);
    expect(STUDENT_ROUTES).toContain("/login");
    expect(STUDENT_ROUTES).toContain("/session");
  });
});

describe("check:no-mock-in-prod guard (class-join follow-up F1)", () => {
  const fixture = (name: string) =>
    readFileSync(`scripts/guards/fixtures/no-mock-in-prod/${name}.txt`, "utf8");
  const route = "apps/web/app/api/v1/example/route.ts";

  it("fails the fixture that reads a switch, builds a mock and resets a limiter", () => {
    expect(
      checkSourceForTestSwitches(route, fixture("failing")).map((f) => [f.line, f.rule]),
    ).toEqual([
      [5, "reads a test switch"],
      [5, "resets a rate limiter"],
      [6, "builds a mock provider"],
    ]);
  });

  it("passes the fixture that uses the guarded helpers", () => {
    expect(checkSourceForTestSwitches(route, fixture("passing"))).toEqual([]);
  });

  it("scans shipped source only, and lets the policy files read switches", () => {
    expect(isShippedSource(route)).toBe(true);
    expect(isShippedSource("packages/ai/src/factory.ts")).toBe(true);
    expect(isShippedSource("apps/web/server/x.test.ts")).toBe(false);
    expect(isShippedSource("apps/web/e2e/x.spec.ts")).toBe(false);
    expect(isShippedSource("apps/web/playwright.config.ts")).toBe(false);
    expect(
      checkSourceForTestSwitches("packages/ai/src/factory.ts", "new MockProvider();\n"),
    ).toEqual([]);
  });
});

describe("PWA service worker cache policy (pilot Part 4)", () => {
  it("never caches /api or authenticated/staff/teacher routes or private/no-store/Set-Cookie responses", () => {
    for (const p of [
      "/api/v1/health",
      "/api/v1/sessions/start",
      "/api/v1/admin/pilot-metrics",
      "/home",
      "/session",
      "/profile",
      "/welcome",
      "/login",
      "/signup",
      "/worlds",
      "/console",
      "/console/pilot",
      "/teacher",
      "/join/DEMO7A",
      "/account/restore",
    ]) {
      expect(isNeverCachePath(p)).toBe(true);
      expect(shouldCacheResponse(p, "public, max-age=3600", false)).toBe(false);
    }
    expect(shouldCacheResponse("/icons/icon-192.png", "private, max-age=60", false)).toBe(false);
    expect(shouldCacheResponse("/icons/icon-192.png", "no-store", false)).toBe(false);
    expect(shouldCacheResponse("/icons/icon-192.png", "public, max-age=3600", true)).toBe(false);
    expect(shouldCacheResponse("/icons/icon-192.png", "public, max-age=3600", false)).toBe(true);
    expect(shouldCacheResponse("/offline", "public, max-age=3600", false)).toBe(true);

    const swSource = readFileSync("apps/web/public/sw.js", "utf8");
    for (const prefix of SW_NEVER_CACHE_PREFIXES) {
      expect(swSource).toContain(`"${prefix}"`);
    }
  });

  it("registers SW only in production over HTTPS or localhost", () => {
    expect(
      shouldRegisterServiceWorker({
        nodeEnv: "development",
        protocol: "https:",
        hostname: "app.gaps.in",
      }),
    ).toBe(false);
    expect(
      shouldRegisterServiceWorker({
        nodeEnv: "production",
        protocol: "http:",
        hostname: "app.gaps.in",
      }),
    ).toBe(false);
    expect(
      shouldRegisterServiceWorker({
        nodeEnv: "production",
        protocol: "http:",
        hostname: "localhost",
      }),
    ).toBe(true);
    expect(
      shouldRegisterServiceWorker({
        nodeEnv: "production",
        protocol: "https:",
        hostname: "app.gaps.in",
      }),
    ).toBe(true);
  });
});
