import { expect, test, type Page, type Route } from "@playwright/test";
import type { ItemViewDto, StepDto } from "@gaps/contracts";
import { getDb, seedDatabase } from "@gaps/db";
import { createAuthSession } from "../server/auth/session";
import {
  buildRulesItemScreenStep,
  buildRulesRetryScreenStep,
  buildRulesSummaryScreenStep,
} from "../server/intel/runtime-helper";

/**
 * Visual regression for the session screens that the one-registry port (I7 follow-up A2)
 * redraws: the lesson item, its feedback and help states, a quest item, a boss item and its
 * inline result, the lit-up celebration, and the session and boss summaries.
 *
 * Every server response the player reads for the session is stubbed with a step built by the
 * server's own builders, so each screen is deterministic. The learner's Home and map responses
 * are real (seeded Meera). Each screen must stay within 1% of its baseline.
 */

const BASE = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3100";
const MEERA_ID = "stu_01J00000000000000000000001";
const CONCEPT = "MATH-FRAC-PART";
const MAX_DIFF = 0.01;

const ITEM: ItemViewDto = {
  id: "itm_0V000000000000000000000001",
  conceptId: CONCEPT,
  prompt: [{ t: "text", v: "What fraction of the bar is shaded?" }],
  visual: { type: "fraction_bar", bars: [{ parts: 4, shaded: 3 }] },
  input: { kind: "fraction" },
};
const NEXT_ITEM: ItemViewDto = {
  ...ITEM,
  id: "itm_0V000000000000000000000002",
  prompt: [{ t: "text", v: "Shade the bar to show the same amount." }],
};

function sessionDto(mode: "learn" | "quest" | "boss", id: string) {
  return {
    id,
    studentId: MEERA_ID,
    worldId: null,
    mode,
    focusConceptId: CONCEPT,
    status: "active" as const,
    budgetS: 900,
    stepSeq: 1,
    startedAt: "2026-12-01T04:00:00.000Z",
    endedAt: null,
  };
}

function attemptResponse(over: Record<string, unknown>) {
  return {
    attemptId: "att_0V000000000000000000000001",
    outcome: "correct",
    misconceptionId: null,
    feedback: "Well done.",
    tryAgain: false,
    teachingAction: "INDEPENDENT_PRACTICE",
    nextStep: null,
    sparksAwarded: 10,
    totalSparks: 120,
    comebackCard: null,
    sessionCompleted: false,
    ...over,
  };
}

const json = (route: Route, body: unknown) =>
  route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });

async function openStubbedSession(
  page: Page,
  opts: {
    mode: "learn" | "quest" | "boss";
    step: StepDto;
    attempt?: unknown;
    help?: unknown;
  },
) {
  const sessionId = `ses_0V00000000000000000000000${{ learn: "1", quest: "2", boss: "3" }[opts.mode]}`;
  await page.route(`**/api/v1/sessions/${sessionId}`, (route) =>
    json(route, { session: sessionDto(opts.mode, sessionId), step: opts.step }),
  );
  await page.route(`**/api/v1/sessions/${sessionId}/attempt`, (route) =>
    json(route, opts.attempt ?? attemptResponse({})),
  );
  await page.route(`**/api/v1/sessions/${sessionId}/help`, (route) =>
    json(route, opts.help ?? { kind: "hint", content: [], assistanceLevel: 1 }),
  );
  await page.goto(`/session?sessionId=${sessionId}&mode=${opts.mode}`);
  await page.getByTestId("answer-pad").waitFor({ state: "visible" });
}

async function typeFraction(page: Page, num: string, den: string) {
  for (const ch of num) await page.getByRole("button", { name: ch, exact: true }).click();
  await page.getByRole("button", { name: "Move to bottom box" }).click();
  for (const ch of den) await page.getByRole("button", { name: ch, exact: true }).click();
  await page.getByRole("button", { name: "Check", exact: true }).click();
}

test.describe("Session screens visual regression (≤ 1%)", () => {
  let suffix = "desktop";

  test.beforeAll(async () => {
    await seedDatabase();
  });

  test.beforeEach(async ({ page, context }, testInfo) => {
    const isDesktop = testInfo.project.name === "Desktop Chrome";
    suffix = isDesktop ? "desktop" : "mobile";
    await page.setViewportSize(
      isDesktop ? { width: 1440, height: 900 } : { width: 390, height: 844 },
    );
    await page.emulateMedia({ reducedMotion: "reduce" });
    // Feedback banners auto-advance on a timer; a paused clock keeps each state on screen
    // until the test advances it.
    await page.clock.install({ time: new Date("2026-12-01T05:00:00.000Z") });
    await page.clock.pauseAt(new Date("2026-12-01T05:00:00.000Z"));
    const { token } = await createAuthSession(MEERA_ID, "personal", getDb());
    await context.addCookies([{ name: "gaps_session", value: token, url: BASE }]);
  });

  const snap = async (page: Page, name: string) => {
    await page.waitForLoadState("networkidle");
    // Components and visuals are code-split; on the paused clock their loaders settle only when
    // time moves. Step the clock until nothing is loading (well below the 1 s feedback timers).
    const loading = page.locator(
      "[data-testid='screen-visual-loading'], [data-testid='screen-component-loading']",
    );
    for (let i = 0; i < 8 && (await loading.count()) > 0; i++) {
      await page.clock.runFor(100);
    }
    await expect(loading).toHaveCount(0);
    await expect(page).toHaveScreenshot(`${name}-${suffix}.png`, {
      maxDiffPixelRatio: MAX_DIFF,
      animations: "disabled",
    });
  };

  const learnStep = (item: ItemViewDto, stepSeq = 1) =>
    buildRulesItemScreenStep({ stepSeq, context: "learn", item, currentProgress: 1 });

  test("lesson: item, not-yet, correct and next item", async ({ page }) => {
    const retry = buildRulesRetryScreenStep({
      stepSeq: 2,
      context: "learn",
      item: ITEM,
      variant: "not_yet",
      feedbackText: "Not yet. Count the equal parts first.",
      previousAnswer: "1/4",
    });
    await openStubbedSession(page, {
      mode: "learn",
      step: learnStep(ITEM),
      attempt: attemptResponse({
        outcome: "incorrect",
        tryAgain: true,
        feedback: "Not yet. Count the equal parts first.",
        teachingAction: "GIVE_HINT",
        nextStep: retry,
        sparksAwarded: 0,
      }),
    });
    await snap(page, "reg-lesson-item");

    await typeFraction(page, "1", "4");
    await page.getByTestId("feedback-not-yet").waitFor({ state: "visible" });
    await snap(page, "reg-lesson-not-yet");

    await page.unroute("**/attempt");
    await page.route("**/api/v1/sessions/*/attempt", (route) =>
      json(
        route,
        attemptResponse({
          outcome: "correct",
          nextStep: learnStep(NEXT_ITEM, 3),
          sparksAwarded: 10,
        }),
      ),
    );
    await page.getByTestId("not-yet-try-again-btn").click();
    await typeFraction(page, "3", "4");
    await page.getByTestId("feedback-correct").waitFor({ state: "visible" });
    await snap(page, "reg-lesson-correct");
  });

  test("lesson: inline hint, another way and worked example", async ({ page }) => {
    await openStubbedSession(page, {
      mode: "learn",
      step: learnStep(ITEM),
      help: {
        kind: "explanation",
        content: [{ t: "text", v: "Picture a chocolate bar broken into four equal pieces." }],
        assistanceLevel: 2,
      },
    });
    await page.getByTestId("help-another-way-btn").click();
    await snap(page, "reg-lesson-another-way-menu");
    await page.getByRole("menuitem").first().click();
    await page.getByText("Picture a chocolate bar").waitFor({ state: "visible" });
    await snap(page, "reg-lesson-explanation");

    await page.unroute("**/help");
    await page.route("**/api/v1/sessions/*/help", (route) =>
      json(route, {
        kind: "worked_example",
        content: {
          steps: [
            [{ t: "text", v: "Count all the equal parts: 4." }],
            [{ t: "text", v: "Count the shaded parts: 3." }],
          ],
          result: [{ t: "text", v: "So the fraction is three quarters." }],
        },
        assistanceLevel: 3,
      }),
    );
    await page.getByTestId("help-example-btn").click();
    await page.getByText("So the fraction is three quarters.").waitFor({ state: "visible" });
    await snap(page, "reg-lesson-worked-example");
  });

  test("lesson: concept lit up and session summary", async ({ page }) => {
    const summary = buildRulesSummaryScreenStep({
      stepSeq: 3,
      context: "learn",
      line: "You worked carefully today.",
      itemsDone: 5,
      sparksEarned: 60,
      changedSkills: [{ conceptId: CONCEPT, title: "Parts of a whole", status: "demonstrated" }],
      note: "You worked carefully today.",
    });
    await openStubbedSession(page, {
      mode: "learn",
      step: learnStep(ITEM),
      attempt: attemptResponse({
        outcome: "correct",
        belief: {
          conceptId: CONCEPT,
          status: "demonstrated",
          estimate: 0.9,
          reliability: "high",
          independentN: 3,
          independentCorrectN: 3,
        },
        sparksAwarded: 40,
        nextStep: summary,
      }),
    });
    await typeFraction(page, "3", "4");
    await page.getByTestId("celebrate-lit-up").waitFor({ state: "visible" });
    await snap(page, "reg-lit-up");
    await page.getByTestId("lit-up-keep-going-btn").click();
    await page.getByTestId("summary-session").waitFor({ state: "visible" });
    await snap(page, "reg-session-summary");
  });

  test("quest: item screen", async ({ page }) => {
    await openStubbedSession(page, {
      mode: "quest",
      step: buildRulesItemScreenStep({
        stepSeq: 2,
        context: "quest",
        item: ITEM,
        currentProgress: 2,
      }),
    });
    await snap(page, "reg-quest-item");
  });

  test("boss: item, inline result and summary", async ({ page }) => {
    const bossSummary = buildRulesSummaryScreenStep({
      stepSeq: 9,
      context: "boss",
      line: "Victory! You beat the boss.",
      itemsDone: 8,
      sparksEarned: 90,
      changedSkills: [],
      note: "Victory! You beat the boss.",
      boss: {
        chapterId: "fractions",
        bossName: "The Fraction Golem",
        defeated: true,
        weakConcepts: [{ conceptId: CONCEPT, status: "developing" }],
      },
    });
    await openStubbedSession(page, {
      mode: "boss",
      step: buildRulesItemScreenStep({
        stepSeq: 1,
        context: "boss",
        item: ITEM,
        currentProgress: 1,
        bossHp: 6,
      }),
      attempt: attemptResponse({ outcome: "correct", nextStep: bossSummary, sparksAwarded: 15 }),
    });
    await snap(page, "reg-boss-item");
    await typeFraction(page, "3", "4");
    await page.getByTestId("boss-inline-result").waitFor({ state: "visible" });
    await snap(page, "reg-boss-result");
    await page.clock.runFor(1500);
    await page.getByTestId("summary-boss-defeated").waitFor({ state: "visible" });
    await snap(page, "reg-boss-summary");
  });
});
