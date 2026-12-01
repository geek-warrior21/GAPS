import { describe, expect, it } from "vitest";
import { checkMessages, checkUiSource, D_I4_ALLOWED_STRINGS } from "./copy";
import {
  checkBundleBudget,
  firstLoadFiles,
  parseClientReferenceManifest,
  STUDENT_ROUTE_BUDGET_BYTES,
  STUDENT_ROUTES,
} from "./bundle";
import { checkSourceForHardcodedContent } from "./no-hardcoded-content";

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
    expect(D_I4_ALLOWED_STRINGS.size).toBe(2);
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
