import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MockProvider, setProviderTermsEnv } from "@gaps/ai";
import { todayInKolkata } from "@gaps/contracts";
import {
  attempts,
  consentRecords,
  decisionTraces,
  eq,
  events,
  featureFlags,
  getDb,
  inArray,
  learningSessions,
  studentState,
  users,
  worlds,
} from "@gaps/db";
import { POST as signupHandler } from "@/app/api/v1/auth/signup/route";
import { POST as aiConsentHandler } from "@/app/api/v1/auth/ai-consent/route";
import { GET as welcomeHandler } from "@/app/api/v1/welcome/route";
import { GET as searchHandler } from "@/app/api/v1/catalog/search/route";
import { GET as suggestionsHandler } from "@/app/api/v1/catalog/suggestions/route";
import { POST as worldsPostHandler } from "@/app/api/v1/worlds/route";
import { POST as startSessionHandler } from "@/app/api/v1/sessions/start/route";
import { POST as helpHandler } from "@/app/api/v1/sessions/[sessionId]/help/route";
import { POST as tutorHandler } from "@/app/api/v1/sessions/[sessionId]/tutor/route";
import { checkStudentAiPermission } from "./ai/gateway";
import { signupLimiter } from "./auth/rate-limit";

/**
 * Founder decision A3 (E3.3): a learner under 13 without a class never has typed text reach a
 * model. Provider spy across sign-up, saying Yes to AI help, a typed topic, catalog search, a
 * lesson, help and a tutor message: zero model calls.
 */

const STAFF_ID = "usr_01J00000000000000000000002";
const ENV_KEYS = [
  "LLM_PROVIDER",
  "PROVIDER_TERMS_PROVIDER",
  "PROVIDER_TERMS_NO_RETENTION",
  "PROVIDER_TERMS_NO_TRAINING",
  "PROVIDER_TERMS_CONFIRMED_ON",
  "LEARNER_AGE_POLICY",
] as const;

const req = (path: string, method: "GET" | "POST", cookie: string, body?: unknown) =>
  new Request(`http://localhost:3000${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      origin: "http://localhost:3000",
      cookie,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

describe("A3: under-13s without a class get catalog search and no model call", () => {
  const db = getDb();
  const saved: Record<string, string | undefined> = {};
  let userId = "";

  beforeAll(async () => {
    for (const k of ENV_KEYS) saved[k] = process.env[k];
    signupLimiter.reset();
    process.env.LLM_PROVIDER = "mock";
    setProviderTermsEnv(process.env, "mock", true);
    process.env.LEARNER_AGE_POLICY = "open";
    await db
      .insert(featureFlags)
      .values({ key: "individual_ai_enabled", value: { enabled: true }, updatedBy: STAFF_ID })
      .onConflictDoUpdate({
        target: featureFlags.key,
        set: { value: { enabled: true }, updatedBy: STAFF_ID },
      });
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    if (userId) {
      const sessions = db
        .select({ id: learningSessions.id })
        .from(learningSessions)
        .where(eq(learningSessions.studentId, userId));
      await db.delete(decisionTraces).where(inArray(decisionTraces.sessionId, sessions));
      await db.delete(attempts).where(eq(attempts.studentId, userId));
      await db.delete(events).where(eq(events.studentId, userId));
      await db.delete(learningSessions).where(eq(learningSessions.studentId, userId));
      await db.delete(worlds).where(eq(worlds.studentId, userId));
      await db.delete(consentRecords).where(eq(consentRecords.studentId, userId));
      await db.delete(studentState).where(eq(studentState.studentId, userId));
      await db.delete(users).where(eq(users.id, userId));
    }
  });

  it("provider spy: zero model calls across sign-up, search, a lesson and help requests", async () => {
    const generateSpy = vi.spyOn(MockProvider.prototype, "generate");
    const moderateSpy = vi.spyOn(MockProvider.prototype, "moderate");
    const today = todayInKolkata();

    // Sign-up (age 11, no class).
    const signup = await signupHandler(
      new Request("http://localhost:3000/api/v1/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({
          displayName: "Asha",
          email: `u13_${Date.now()}@example.test`,
          password: "password-1234",
          birthYear: today.year - 11,
          birthMonth: 1,
          birthDay: 1,
          agreeToTerms: true,
          deviceKind: "personal",
        }),
      }),
    );
    expect(signup.status).toBe(201);
    userId = ((await signup.json()) as { user: { id: string } }).user.id;
    const cookie = (signup.headers.getSetCookie?.() ?? [])
      .find((c) => c.startsWith("gaps_session="))!
      .split(";")[0]!;

    // Worst case: they say Yes to AI help. Every AI control is on, and still no model call.
    expect(
      (await aiConsentHandler(req("/api/v1/auth/ai-consent", "POST", cookie, { enabled: true })))
        .status,
    ).toBeLessThan(300);
    expect(await checkStudentAiPermission(userId, db)).toEqual({
      allowed: false,
      reason: "under_13",
    });

    const welcome = (await (
      await welcomeHandler(req("/api/v1/welcome", "GET", cookie))
    ).json()) as {
      student?: { ai: { catalogSearchOnly?: boolean; allowed: boolean } };
      ai?: { catalogSearchOnly?: boolean; allowed: boolean };
    };
    const ai = welcome.student?.ai ?? welcome.ai;
    expect(ai).toMatchObject({ allowed: false, catalogSearchOnly: true });

    const sug = (await (
      await suggestionsHandler(req("/api/v1/catalog/suggestions", "GET", cookie))
    ).json()) as { aiAllowed: boolean; catalogSearchOnly: boolean };
    expect(sug).toMatchObject({ aiAllowed: false, catalogSearchOnly: true });

    // The box is a catalog search: ready catalog courses, no model.
    const search = await searchHandler(req("/api/v1/catalog/search?q=circuits", "GET", cookie));
    expect(search.status).toBe(200);
    const { results } = (await search.json()) as { results: Array<{ courseId: string }> };
    expect(results.length).toBeGreaterThan(0);

    // Typing a topic anyway (e.g. an old client) is refused before any model call.
    const typed = await worldsPostHandler(
      req("/api/v1/worlds", "POST", cookie, { topicText: "how volcanoes erupt", origin: "typed" }),
    );
    expect(typed.status).toBeGreaterThanOrEqual(400);

    // A lesson from a search result, then help and a tutor message.
    const opened = await worldsPostHandler(
      req("/api/v1/worlds", "POST", cookie, { courseId: results[0]!.courseId, origin: "browsed" }),
    );
    if (opened.status >= 300) throw new Error(await opened.text());
    const worldId = ((await opened.json()) as { world: { id: string } }).world.id;
    const started = await startSessionHandler(
      req("/api/v1/sessions/start", "POST", cookie, { mode: "learn", worldId }),
    );
    if (started.status !== 201) throw new Error(await started.text());
    expect(started.status).toBe(201);
    const startedJson = (await started.json()) as { session?: { id: string }; sessionId?: string };
    const sessionId = startedJson.session?.id ?? startedJson.sessionId!;
    const params = { params: Promise.resolve({ sessionId }) };
    for (const body of [
      { kind: "hint", rung: 1 },
      { kind: "explanation", route: "picture" },
      { kind: "worked_example" },
    ]) {
      await helpHandler(req(`/api/v1/sessions/${sessionId}/help`, "POST", cookie, body), params);
    }
    const tutor = await tutorHandler(
      req(`/api/v1/sessions/${sessionId}/tutor`, "POST", cookie, {
        message: "Can you explain this another way? I am Asha from Pune.",
        clientMessageId: crypto.randomUUID(),
        intent: "explain",
      }),
      params,
    );
    if (tutor.status >= 300) throw new Error(await tutor.text());

    expect(generateSpy).not.toHaveBeenCalled();
    expect(moderateSpy).not.toHaveBeenCalled();
  });
});
