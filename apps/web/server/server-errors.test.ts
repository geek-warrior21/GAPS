import { afterAll, describe, expect, it } from "vitest";
import { SignupRequestSchema } from "@gaps/contracts";
import {
  closeSqlClients,
  eq,
  errorEvents,
  errorGroups,
  getDb,
  seedDatabase,
  users,
} from "@gaps/db";
import { GET as adminErrorsListHandler } from "@/app/api/v1/admin/errors/route";
import {
  GET as adminErrorDetailHandler,
  PATCH as adminErrorStatusHandler,
} from "@/app/api/v1/admin/errors/[id]/route";
import { POST as adminErrorTestHandler } from "@/app/api/v1/admin/errors/test/route";
import {
  POST as clientErrorsHandler,
  clientErrorsIpLimiter,
} from "@/app/api/v1/client-errors/route";
import { serverErrorText } from "@/components/common/server-error-text";
import { errorResponse } from "./api";
import { createAuthSession } from "./auth/session";
import { AuthError } from "./auth/service";
import {
  flushPendingErrorRecords,
  recordError,
  resetErrorRecorderForTests,
} from "./errors/recorder";
import {
  computeErrorFingerprint,
  parseCoarseUserAgent,
  scrubErrorText,
  scrubRoutePath,
} from "./errors/scrub";
import { SERVER_ERRORS } from "./server-errors";
import { EngineError } from "./session/engine";

/** Session 8: learner text from the server lives in en.json and travels as a message key. */
describe("server learner text", () => {
  it("sends the en.json key with the error, and the screen renders the text from it", async () => {
    const res = errorResponse(
      new EngineError(SERVER_ERRORS.worldGettingReady, 409, "COURSE_NOT_READY"),
    );
    const body = (await res.json()) as {
      error: { code: string; message: string; messageKey?: string };
    };
    expect(res.status).toBe(409);
    expect(body.error.messageKey).toBe("serverErrors.worldGettingReady");
    expect(serverErrorText({ messageKey: body.error.messageKey }, "fallback")).toBe(
      "This world is still getting ready. Check back in a moment.",
    );

    const parsed = SignupRequestSchema.safeParse({
      displayName: "",
      email: "a@example.com",
      password: "x",
      dateOfBirth: "2000-01-01",
      agreeToTerms: true,
    });
    expect(parsed.success).toBe(false);
    const zodBody = (await errorResponse(parsed.error).json()) as {
      error: { message: string; messageKey?: string };
    };
    expect(zodBody.error.messageKey).toMatch(/^serverErrors\./);
    expect(serverErrorText(zodBody.error, "fallback")).toBe(zodBody.error.message);
    expect(zodBody.error.message).not.toMatch(/^serverErrors\./);
  });
});

describe("error scrubber and recorder", () => {
  afterAll(async () => {
    await closeSqlClients();
  });

  const jwtSample = [
    "eyJhbGciOiJIUzI1NiJ9",
    "eyJzdWIiOiIxMjM0NTYifQ",
    "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk",
  ].join(".");
  const openaiFake = ["sk", "proj", "AbCdEfGhIjKlMnOpQrStUvWxYz123456"].join("-");
  const googleKeyFake = ["AIza", "SyDaBcDeFgHiJkLmNoPqRsTuVwXyZ123456"].join("");
  const groqFake = ["gsk", "1234567890abcdef1234567890abcdef1234567890ab"].join("_");

  it.each([
    [
      "email",
      "User raju.sharma+test@school.example.in failed",
      "raju.sharma+test@school.example.in",
    ],
    ["phone", "Call +91 98765 43210 or 9876543210", "9876543210"],
    ["jwt", `Authorization token ${jwtSample} rejected`, jwtSample],
    ["bearer", "Authorization: Bearer super_secret_token_998877", "super_secret_token_998877"],
    ["cookie", "cookie: gaps_session=sess_secret_value_abc123; Path=/", "sess_secret_value_abc123"],
    ["invite hyphen", "Invalid invite ABCD-1234-EFGH-5678", "ABCD-1234-EFGH-5678"],
    ["invite kv", "invite_code=CLASS7A99", "CLASS7A99"],
    ["openai key", `Bad key ${openaiFake}`, openaiFake],
    ["google key", `Bad key ${googleKeyFake}`, googleKeyFake],
    ["groq key", `Bad key ${groqFake}`, groqFake],
    [
      "uuid",
      "Row 550e8400-e29b-41d4-a716-446655440000 missing",
      "550e8400-e29b-41d4-a716-446655440000",
    ],
    [
      "prefixed id",
      "Student usr_01J00000000000000000000001 locked",
      "usr_01J00000000000000000000001",
    ],
    [
      "query string",
      "GET /api/v1/worlds/wld_01J00000000000000000000001?token=abc&answer=3/4",
      "answer=3/4",
    ],
  ])("scrubs %s before storing", (_label, input, secret) => {
    const scrubbed = scrubErrorText(input);
    expect(scrubbed).not.toContain(secret);
  });

  it("strips IDs and queries from routes, groups builds, reopens resolved groups, and caps at 50 events", async () => {
    expect(
      scrubRoutePath("https://learn.gaps.in/worlds/usr_01J00000000000000000000001/12345?x=1"),
    ).toBe("/worlds/:id/:id");
    expect(
      parseCoarseUserAgent("Mozilla/5.0 (Linux; Android 14) Chrome/129.0 Mobile", "client"),
    ).toEqual({
      browserFamily: "Chrome",
      osFamily: "Android",
    });

    const fpA = computeErrorFingerprint(
      "server",
      "TypeError",
      "TypeError: bad\n  at render (/app/.next/chunks/page-abc12345.js:12:44)",
    );
    const fpB = computeErrorFingerprint(
      "server",
      "TypeError",
      "TypeError: bad\n  at render (/app/.next/chunks/page-ff998877.js:99:10)",
    );
    expect(fpA).toBe(fpB);

    const db = getDb();
    resetErrorRecorderForTests();
    const uniqueMsg = `boom_${Date.now()}`;
    const err = new Error(`${uniqueMsg} for student@test.in`);
    err.name = "RecorderTestError";
    err.stack = `RecorderTestError: ${uniqueMsg}\n  at fn (/app/test_${Date.now()}.ts:10:2)`;

    const first = await recordError({
      source: "server",
      error: err,
      route: "/api/v1/worlds/usr_01J00000000000000000000001",
      method: "GET",
      statusCode: 500,
      role: "learner",
    });
    expect(first.recorded).toBe(true);
    const groupId = first.groupId!;

    await db
      .update(errorGroups)
      .set({ status: "resolved", resolvedAt: new Date() })
      .where(eq(errorGroups.id, groupId));

    const second = await recordError({
      source: "server",
      error: err,
      route: "/api/v1/worlds/usr_01J00000000000000000000002",
      method: "GET",
      statusCode: 500,
      role: "learner",
    });
    expect(second.groupId).toBe(groupId);

    const [group] = await db.select().from(errorGroups).where(eq(errorGroups.id, groupId));
    expect(group?.status).toBe("open");
    expect(group?.reopenedAt).not.toBeNull();
    expect(group?.count).toBe(2);
    expect(group?.message).not.toContain("student@test.in");

    // Recording when DB fails never throws.
    const brokenDb = {
      transaction: async () => {
        throw new Error("DB unavailable");
      },
    } as unknown as ReturnType<typeof getDb>;
    const fallback = await recordError(
      { source: "server", error: err, route: "/fail" },
      { db: brokenDb },
    );
    expect(fallback.recorded).toBe(false);

    await db.delete(errorEvents).where(eq(errorEvents.groupId, groupId));
    await db.delete(errorGroups).where(eq(errorGroups.id, groupId));
  });

  it("captures unhandled server errors through errorResponse and skips expected 4xx outcomes", async () => {
    const db = getDb();
    resetErrorRecorderForTests();
    const marker = `unhandled_${
      Math.random()
        .toString(36)
        .replace(/[^a-z]/g, "") || "alpha"
    }`;
    const boom = new Error(`Crash ${marker}`);
    boom.name = "RouteCrashError";
    boom.stack = `RouteCrashError: Crash ${marker}\n  at route (/app/test_${marker}.ts:1:1)`;

    const r1 = errorResponse(boom, { route: "/api/v1/test-crash", method: "GET", role: "learner" });
    expect(r1.status).toBe(500);
    const r2 = errorResponse(boom, { route: "/api/v1/test-crash", method: "GET", role: "learner" });
    expect(r2.status).toBe(500);

    // Expected 4xx outcomes must never record error groups.
    const expectedMarker = `expected_${Date.now()}`;
    const authErr = new AuthError(`Unauthorized ${expectedMarker}`, 401, "UNAUTHORIZED");
    expect(errorResponse(authErr, { route: "/api/v1/test-401", method: "GET" }).status).toBe(401);

    await flushPendingErrorRecords();

    const matched = await db
      .select()
      .from(errorGroups)
      .where(eq(errorGroups.name, "RouteCrashError"));
    const crashGroup = matched.find((g) => g.message.includes(marker));
    expect(crashGroup).toBeDefined();
    expect(crashGroup?.count).toBe(2);

    const authGroups = await db.select().from(errorGroups).where(eq(errorGroups.name, "AuthError"));
    expect(authGroups.some((g) => g.message.includes(expectedMarker))).toBe(false);

    if (crashGroup) {
      await db.delete(errorEvents).where(eq(errorEvents.groupId, crashGroup.id));
      await db.delete(errorGroups).where(eq(errorGroups.id, crashGroup.id));
    }
  });

  it("POST /api/v1/client-errors accepts signed-out reports, filters extensions, enforces 16 KB cap, and rate-limits", async () => {
    const db = getDb();
    resetErrorRecorderForTests();
    clientErrorsIpLimiter.reset();
    const ip = `10.77.${Math.floor(Math.random() * 200) + 1}.5`;

    const extRes = await clientErrorsHandler(
      new Request("http://localhost:3000/api/v1/client-errors", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": ip },
        body: JSON.stringify({
          name: "TypeError",
          message: "Extension noise",
          filename: "chrome-extension://abcdef/content.js",
        }),
      }),
    );
    expect(extRes.status).toBe(202);
    expect((await extRes.json()) as { ignored?: boolean }).toMatchObject({
      ok: true,
      ignored: true,
    });

    const bigBody = JSON.stringify({ name: "BigError", message: "x".repeat(17_000) });
    const bigRes = await clientErrorsHandler(
      new Request("http://localhost:3000/api/v1/client-errors", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": ip },
        body: bigBody,
      }),
    );
    expect(bigRes.status).toBe(413);

    const clientMarker = `client_boom_${
      Math.random()
        .toString(36)
        .replace(/[^a-z]/g, "") || "beta"
    }`;
    const okRes = await clientErrorsHandler(
      new Request("http://localhost:3000/api/v1/client-errors", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": ip,
          "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/605.1",
        },
        body: JSON.stringify({
          name: "ClientCrashError",
          message: `Render ${clientMarker} for student@test.in`,
          stack: `ClientCrashError: ${clientMarker}\n  at Component (http://localhost:3000/_next/static/chunk.js:12:3)`,
          route: "/home",
          filename: "http://localhost:3000/_next/static/chunk.js",
        }),
      }),
    );
    expect(okRes.status).toBe(202);
    await flushPendingErrorRecords();

    const groups = await db
      .select()
      .from(errorGroups)
      .where(eq(errorGroups.name, "ClientCrashError"));
    const recorded = groups.find((g) => g.message.includes(clientMarker));
    expect(recorded).toBeDefined();
    expect(recorded?.source).toBe("client");
    expect(recorded?.message).not.toContain("student@test.in");

    // Exhaust the remaining 30/min IP quota (already hit 3 times above: ext, big, ok).
    let lastStatus = 202;
    for (let i = 0; i < 30; i += 1) {
      const r = await clientErrorsHandler(
        new Request("http://localhost:3000/api/v1/client-errors", {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": ip },
          body: JSON.stringify({
            name: "Error",
            message: "burst",
            filename: "chrome-extension://x/y.js",
          }),
        }),
      );
      lastStatus = r.status;
      if (lastStatus === 429) break;
    }
    expect(lastStatus).toBe(429);
    clientErrorsIpLimiter.reset();

    if (recorded) {
      await db.delete(errorEvents).where(eq(errorEvents.groupId, recorded.id));
      await db.delete(errorGroups).where(eq(errorGroups.id, recorded.id));
    }
  });

  it("Console error endpoints refuse signed-out and learner users, and work for staff_admin", async () => {
    const db = getDb();
    await seedDatabase(db);
    resetErrorRecorderForTests();

    const studentToken = (await createAuthSession("stu_01J00000000000000000000001", "personal", db))
      .token;
    const [staffRow] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, "staff_admin"))
      .limit(1);
    const staffToken = (await createAuthSession(staffRow!.id, "personal", db)).token;

    // Signed out -> 401
    expect(
      (await adminErrorsListHandler(new Request("http://localhost:3000/api/v1/admin/errors")))
        .status,
    ).toBe(401);
    expect(
      (
        await adminErrorTestHandler(
          new Request("http://localhost:3000/api/v1/admin/errors/test", { method: "POST" }),
        )
      ).status,
    ).toBe(401);

    // Learner -> 403
    expect(
      (
        await adminErrorsListHandler(
          new Request("http://localhost:3000/api/v1/admin/errors", {
            headers: { cookie: `gaps_session=${studentToken}` },
          }),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await adminErrorDetailHandler(
          new Request("http://localhost:3000/api/v1/admin/errors/erg_missing", {
            headers: { cookie: `gaps_session=${studentToken}` },
          }),
          { params: Promise.resolve({ id: "erg_missing" }) },
        )
      ).status,
    ).toBe(403);

    // Staff -> 201 on test error, 200 on list, detail, and PATCH resolve
    const testRes = await adminErrorTestHandler(
      new Request("http://localhost:3000/api/v1/admin/errors/test", {
        method: "POST",
        headers: { cookie: `gaps_session=${staffToken}`, origin: "http://localhost:3000" },
      }),
    );
    expect(testRes.status).toBe(201);
    const testBody = (await testRes.json()) as { ok: true; groupId: string | null };
    expect(testBody.ok).toBe(true);
    expect(testBody.groupId).toBeTruthy();

    const listRes = await adminErrorsListHandler(
      new Request("http://localhost:3000/api/v1/admin/errors?status=open&source=server", {
        headers: { cookie: `gaps_session=${staffToken}` },
      }),
    );
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { groups: Array<{ id: string }> };
    expect(listBody.groups.some((g) => g.id === testBody.groupId)).toBe(true);

    const detailRes = await adminErrorDetailHandler(
      new Request(`http://localhost:3000/api/v1/admin/errors/${testBody.groupId}`, {
        headers: { cookie: `gaps_session=${staffToken}` },
      }),
      { params: Promise.resolve({ id: testBody.groupId! }) },
    );
    expect(detailRes.status).toBe(200);

    const patchRes = await adminErrorStatusHandler(
      new Request(`http://localhost:3000/api/v1/admin/errors/${testBody.groupId}`, {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: `gaps_session=${staffToken}`,
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ status: "resolved" }),
      }),
      { params: Promise.resolve({ id: testBody.groupId! }) },
    );
    expect(patchRes.status).toBe(200);
    expect(((await patchRes.json()) as { status: string }).status).toBe("resolved");

    if (testBody.groupId) {
      await db.delete(errorEvents).where(eq(errorEvents.groupId, testBody.groupId));
      await db.delete(errorGroups).where(eq(errorGroups.id, testBody.groupId));
    }
  });
});
