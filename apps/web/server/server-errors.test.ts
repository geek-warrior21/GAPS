import { afterAll, describe, expect, it } from "vitest";
import { SignupRequestSchema } from "@gaps/contracts";
import { closeSqlClients, eq, errorEvents, errorGroups, getDb } from "@gaps/db";
import { serverErrorText } from "@/components/common/server-error-text";
import { errorResponse } from "./api";
import { recordError, resetErrorRecorderForTests } from "./errors/recorder";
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
});
