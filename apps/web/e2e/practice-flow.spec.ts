import { test, expect, type Page } from "@playwright/test";
import {
  and,
  attempts,
  conceptBeliefs,
  eq,
  getDb,
  gte,
  inArray,
  learningSessions,
  llmCalls,
  quests,
  sparksLedger,
} from "@gaps/db";

const AARAV_ID = "stu_01J00000000000000000000003";

async function clearAaravSessionsAndQuest() {
  const db = getDb();
  await db.delete(quests).where(eq(quests.studentId, AARAV_ID));
  await db.delete(learningSessions).where(eq(learningSessions.studentId, AARAV_ID));
}

async function signInAsAarav(page: Page) {
  await page.goto("/login?tab=class");
  await page.fill("#joinCode", "DEMO7A");
  await page.fill("#username", "aarav");
  await page.fill("#pin", "121212");
  await page.click("button[type='submit']");
  await expect(page).toHaveURL(/\/home/);
}

test.describe("Practice Flow Browser Regressions (R18, R19, R21)", () => {
  test.beforeEach(async () => {
    await clearAaravSessionsAndQuest();
  });

  test.afterAll(async () => {
    await clearAaravSessionsAndQuest();
  });

  test("R18: typing digits, slash, and Enter in AI Tutor input does not modify or submit AnswerPad", async ({
    page,
  }) => {
    await signInAsAarav(page);
    await page.goto("/session?conceptId=MATH-FRAC-PART&mode=learn");

    const checkBtn = page.getByRole("button", { name: "Check", exact: true });
    await expect(checkBtn).toBeVisible();
    await expect(checkBtn).toBeDisabled();

    let attemptRequests = 0;
    await page.route("**/api/v1/sessions/*/attempt", async (route) => {
      attemptRequests += 1;
      await route.continue();
    });

    // Focus an unrelated editable input on the page and type math characters + Enter;
    // isEditableKeyboardTarget must prevent AnswerPad from capturing digits, slash, or Enter.
    await page.evaluate(() => {
      const input = document.createElement("input");
      input.type = "text";
      input.setAttribute("data-testid", "isolated-text-input");
      document.body.appendChild(input);
      input.focus();
    });

    const isolatedInput = page.getByTestId("isolated-text-input");
    await expect(isolatedInput).toBeFocused();
    await isolatedInput.pressSequentially("1/2");
    await expect(isolatedInput).toHaveValue("1/2");
    await page.keyboard.press("Enter");

    // AnswerPad MUST remain untouched (Check still disabled, 0 attempts sent)
    await expect(checkBtn).toBeDisabled();
    expect(attemptRequests).toBe(0);

    // Removing focus restores normal keyboard AnswerPad shortcuts
    await page.evaluate(() => {
      document.querySelector('[data-testid="isolated-text-input"]')?.remove();
    });
    await page.keyboard.press("1");
    await page.keyboard.press("/");
    await page.keyboard.press("2");
    await expect(checkBtn).toBeEnabled();
  });

  test("R19: retrying Check after a network failure reuses the same clientAttemptId", async ({
    page,
  }) => {
    await signInAsAarav(page);
    await page.goto("/session?conceptId=MATH-FRAC-PART&mode=learn");

    const checkBtn = page.getByRole("button", { name: "Check", exact: true });
    await expect(checkBtn).toBeVisible();

    const capturedAttemptIds: string[] = [];
    let abortedOnce = false;

    await page.route("**/api/v1/sessions/*/attempt", async (route) => {
      const body = route.request().postDataJSON() as { clientAttemptId?: string } | null;
      if (body?.clientAttemptId) {
        capturedAttemptIds.push(body.clientAttemptId);
      }
      if (!abortedOnce) {
        abortedOnce = true;
        await route.abort("failed");
        return;
      }
      await route.continue();
    });

    // Enter a fraction using the keypad ("1/2")
    await page.getByRole("button", { name: "1", exact: true }).click();
    await page.getByRole("button", { name: "Move to bottom box", exact: true }).click();
    await page.getByRole("button", { name: "2", exact: true }).click();
    await expect(checkBtn).toBeEnabled();

    // First attempt hits simulated network failure
    await checkBtn.click();
    await expect(page.getByText(/Network error/i)).toBeVisible();
    expect(capturedAttemptIds).toHaveLength(1);

    // Retry clicking Check -> must reuse exact same clientAttemptId
    await checkBtn.click();
    await expect(page.getByText(/Network error/i)).toHaveCount(0);
    await expect.poll(() => capturedAttemptIds.length).toBe(2);
    expect(capturedAttemptIds[1]).toBe(capturedAttemptIds[0]);
  });

  test("R19: retrying after a committed 200 response whose body fails to read reuses clientAttemptId without extra try, evidence, or rewards", async ({
    page,
  }) => {
    const db = getDb();
    const sparksBefore = await db
      .select({ id: sparksLedger.id })
      .from(sparksLedger)
      .where(eq(sparksLedger.studentId, AARAV_ID));
    const beliefBefore = await db
      .select()
      .from(conceptBeliefs)
      .where(
        and(eq(conceptBeliefs.studentId, AARAV_ID), eq(conceptBeliefs.conceptId, "MATH-FRAC-PART")),
      );

    await signInAsAarav(page);
    await page.goto("/session?conceptId=MATH-FRAC-PART&mode=learn");

    const checkBtn = page.getByRole("button", { name: "Check", exact: true });
    await expect(checkBtn).toBeVisible();

    type AttemptPayload = {
      clientAttemptId: string;
      itemInstanceId: string;
      rawAnswer: string;
      assistanceLevel: number;
      tryNo: number;
      latencyMs: number;
    };

    type RetryResponse = {
      attemptId?: string;
      outcome?: string;
      tryAgain?: boolean;
      sparksAwarded?: number;
      nextStep?: {
        kind?: string;
        stepSeq?: number;
        item?: { id?: string };
        screen?: {
          components?: Array<{
            c?: string;
            content?: { item?: { id?: string } };
          }>;
        };
      } | null;
    };

    const capturedPayloads: AttemptPayload[] = [];
    const retryResponses: RetryResponse[] = [];
    let capturedSessionId: string | null = null;
    let firstServerStatus = 0;

    await page.route("**/api/v1/sessions/*/attempt", async (route) => {
      const urlMatch = route
        .request()
        .url()
        .match(/\/api\/v1\/sessions\/([^/]+)\/attempt/);
      if (urlMatch?.[1]) {
        capturedSessionId = urlMatch[1];
      }

      const body = route.request().postDataJSON() as AttemptPayload;
      capturedPayloads.push(body);

      if (capturedPayloads.length === 1) {
        // 1. Let the incorrect first answer reach the real server and commit.
        const realRes = await route.fetch();
        firstServerStatus = realRes.status();
        // 2. Return HTTP 200 headers with a corrupted/truncated body so res.json() fails.
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: '{"attemptId":',
        });
        return;
      }

      // 3. On browser retry, forward to the real server and pass through the real response.
      const realRes = await route.fetch();
      retryResponses.push((await realRes.json()) as RetryResponse);
      await route.fulfill({ response: realRes });
    });

    // Enter a guaranteed-incorrect fraction ("9/1") for MATH-FRAC-PART (proper fraction 0 < a/b < 1)
    await page.getByRole("button", { name: "9", exact: true }).click();
    await page.getByRole("button", { name: "Move to bottom box", exact: true }).click();
    await page.getByRole("button", { name: "1", exact: true }).click();
    await expect(checkBtn).toBeEnabled();

    // First click: server commits 200, but client fails to read corrupted body
    await checkBtn.click();
    await expect(page.getByText(/Network error/i)).toBeVisible();
    expect(capturedPayloads).toHaveLength(1);
    expect(firstServerStatus).toBe(200);
    expect(capturedSessionId).toBeTruthy();

    // Confirm the server already committed the first attempt before the browser retries
    const committedBeforeRetry = await db
      .select()
      .from(attempts)
      .where(eq(attempts.sessionId, capturedSessionId!));
    expect(committedBeforeRetry).toHaveLength(1);
    expect(committedBeforeRetry[0]?.outcome).toBe("incorrect");
    expect(committedBeforeRetry[0]?.tryNo).toBe(1);
    expect(committedBeforeRetry[0]?.clientAttemptId).toBe(capturedPayloads[0]!.clientAttemptId);

    // Input and Check Answer remain intact so the learner can retry directly
    await expect(checkBtn).toBeEnabled();

    // Retry through the browser -> must reuse exact clientAttemptId and payload
    await checkBtn.click();
    await expect(page.getByText(/Network error/i)).toHaveCount(0);
    await expect(page.getByText(/Not yet\./i)).toBeVisible();
    await expect.poll(() => capturedPayloads.length).toBe(2);

    // 4. Confirm the exact same clientAttemptId and submitted payload were reused
    expect(capturedPayloads[1]!.clientAttemptId).toBe(capturedPayloads[0]!.clientAttemptId);
    expect(capturedPayloads[1]).toEqual(capturedPayloads[0]);

    // 5. Confirm one recorded attempt, no extra consumed try, and no duplicate evidence or rewards
    const retryResponseJson = retryResponses[0];
    expect(retryResponseJson?.outcome).toBe("incorrect");
    expect(retryResponseJson?.tryAgain).toBe(true);
    expect(retryResponseJson?.sparksAwarded).toBe(0);
    expect(retryResponseJson?.nextStep?.kind).toBe("screen");
    expect(retryResponseJson?.nextStep?.stepSeq).toBe(2);
    const retryScreenComps = retryResponseJson?.nextStep?.screen?.components ?? [];
    expect(retryScreenComps.some((c) => c.c === "feedback.panel")).toBe(true);
    const retryItemCard = retryScreenComps.find((c) => c.c === "item.card");
    expect(retryItemCard?.content?.item?.id).toBe(capturedPayloads[0]!.itemInstanceId);

    const attemptsAfterRetry = await db
      .select()
      .from(attempts)
      .where(eq(attempts.sessionId, capturedSessionId!));
    expect(attemptsAfterRetry).toHaveLength(1);
    expect(attemptsAfterRetry[0]?.id).toBe(committedBeforeRetry[0]?.id);
    expect(attemptsAfterRetry[0]?.tryNo).toBe(1);

    const [sessionRow] = await db
      .select()
      .from(learningSessions)
      .where(eq(learningSessions.id, capturedSessionId!));
    expect(sessionRow?.status).toBe("active");
    expect(sessionRow?.stepSeq).toBe(2);
    const counters = (sessionRow?.counters as Record<string, unknown> | null) ?? {};
    expect(counters.completedSteps ?? 0).toBe(0);
    const currentStep = sessionRow?.currentStep as {
      kind?: string;
      item?: { id?: string };
      screen?: {
        components?: Array<{ c?: string; content?: { item?: { id?: string } } }>;
      };
    } | null;
    expect(currentStep?.kind).toBe("screen");
    const dbItemCard = currentStep?.screen?.components?.find((c) => c.c === "item.card");
    expect(dbItemCard?.content?.item?.id).toBe(capturedPayloads[0]!.itemInstanceId);

    const sparksAfter = await db
      .select({ id: sparksLedger.id })
      .from(sparksLedger)
      .where(eq(sparksLedger.studentId, AARAV_ID));
    expect(sparksAfter).toHaveLength(sparksBefore.length);

    const beliefAfter = await db
      .select()
      .from(conceptBeliefs)
      .where(
        and(eq(conceptBeliefs.studentId, AARAV_ID), eq(conceptBeliefs.conceptId, "MATH-FRAC-PART")),
      );
    expect(beliefAfter).toEqual(beliefBefore);
  });

  test("R21: Home Daily Quest button launches a quest session (mode=quest), not learn", async ({
    page,
  }) => {
    await signInAsAarav(page);

    const startQuestBtn = page.locator("button:has-text('Start Quest')");
    await expect(startQuestBtn).toBeVisible();
    await startQuestBtn.click();

    await expect(page).toHaveURL(/\/session\?mode=quest/);
    await expect(page.getByText(/quest session/i)).toBeVisible();
  });

  test("I10: live browser attempt and help endpoints trigger zero planner/repair model calls", async ({
    page,
  }) => {
    const db = getDb();
    await signInAsAarav(page);
    await page.goto("/session?conceptId=MATH-FRAC-PART&mode=learn");
    await expect(page.getByRole("button", { name: "Check", exact: true })).toBeVisible();

    const startedWindow = new Date();

    // Submit an answer via AnswerPad UI (fraction keypad: numerator -> Move to bottom box -> denominator)
    await page.getByRole("button", { name: "9", exact: true }).click();
    await page.getByRole("button", { name: "Move to bottom box", exact: true }).click();
    await page.getByRole("button", { name: "1", exact: true }).click();
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByText(/Not yet|Nice/i)).toBeVisible();

    // Request help
    const hintBtn = page.getByRole("button", { name: /hint/i }).first();
    if (await hintBtn.isVisible()) {
      await hintBtn.click();
    }

    const plannerCallsDuringAttemptHelp = await db
      .select({ id: llmCalls.id })
      .from(llmCalls)
      .where(
        and(
          inArray(llmCalls.purpose, ["plan", "plan_repair"]),
          gte(llmCalls.createdAt, startedWindow),
        ),
      );
    expect(plannerCallsDuringAttemptHelp).toHaveLength(0);
  });
});
