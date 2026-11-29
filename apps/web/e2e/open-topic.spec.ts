/* eslint-disable no-console */
import { test, expect, type Page } from "@playwright/test";
import {
  getDb,
  users,
  cohorts,
  consentRecords,
  learningSessions,
  events,
  attempts,
  conceptBeliefs,
  studentState,
  hashPin,
  eq,
} from "@gaps/db";

/**
 * The student-facing any-topic entry. It is OFF by default (open topics are in
 * developer preview); this server switches it on with OPEN_TOPIC_STUDENT_ENTRY
 * so the entry form, the player and the per-student consent controls can be
 * exercised. Runs on the development server with the MOCK
 * provider. This checks the entry form, the player, persistence and the
 * consent controls. It does not show that a real model can teach: the mock's
 * text says so itself. Live generation is reported separately in the handoff.
 */

const ORG_ID = "org_01J00000000000000000000001";
const TEACHER_ID = "usr_01J00000000000000000000001";
const COHORT_ID = "coh_e2e_open_topic";
const JOIN_CODE = "AIDEV7";
const STUDENT_ID = "stu_e2e_open_topic";
const USERNAME = "aidev";
const PIN = "246810";

async function ensureAiEnabledLearner() {
  const db = getDb();
  await db
    .insert(cohorts)
    .values({
      id: COHORT_ID,
      orgId: ORG_ID,
      name: "Open topic browser test",
      grade: 7,
      joinCode: JOIN_CODE,
      aiEnabled: true,
    })
    .onConflictDoNothing();
  await db
    .insert(users)
    .values({
      id: STUDENT_ID,
      role: "student",
      orgId: ORG_ID,
      cohortId: COHORT_ID,
      displayName: "Open Topic Tester",
      username: USERNAME,
      pinHash: hashPin(PIN),
      status: "active",
      avatar: { color: "teal", icon: "spark" },
      settings: {},
    })
    .onConflictDoNothing();
  await db
    .insert(studentState)
    .values({
      studentId: STUDENT_ID,
      focusConceptId: "MATH-FRAC-PART",
      learnerLevel: "7",
      onboardedAt: new Date("2026-11-01T00:00:00.000Z"),
    })
    .onConflictDoUpdate({
      target: studentState.studentId,
      set: { onboardedAt: new Date("2026-11-01T00:00:00.000Z") },
    });
  for (const scope of ["core_learning", "ai_free_text"]) {
    await db
      .insert(consentRecords)
      .values({
        id: `con_e2e_open_${scope}`,
        studentId: STUDENT_ID,
        scope,
        method: "school_paper",
        evidenceRef: "E2E-FIXTURE",
        recordedBy: TEACHER_ID,
        grantedAt: new Date(),
      })
      .onConflictDoNothing();
  }
  await db.delete(events).where(eq(events.studentId, STUDENT_ID));
  await db.delete(learningSessions).where(eq(learningSessions.studentId, STUDENT_ID));
}

const signIn = async (page: Page, joinCode: string, username: string, pin: string) => {
  const res = await page.request.post("/api/v1/auth/student-login", {
    data: { joinCode, username, pin },
  });
  expect(res.status()).toBe(200);
};

const openLearn = async (page: Page) => {
  await page.goto("/learn");
  await expect(page.locator("[data-testid='open-topic-card']")).toBeVisible({ timeout: 60000 });
};

/**
 * The development server compiles and hydrates a page on first use, and input
 * typed before hydration is lost. The start button only enables once React has
 * seen the typed topic, so retry until it does.
 */
const startTopic = async (page: Page, topic: string, level: string) => {
  const input = page.locator("[data-testid='open-topic-input']");
  const start = page.locator("[data-testid='open-topic-start']");
  await expect(async () => {
    await input.fill("");
    await input.fill(topic);
    await expect(start).toBeEnabled({ timeout: 1500 });
  }).toPass({ timeout: 90000 });
  await page.locator("[data-testid='open-topic-level']").selectOption(level);
  await start.click();
};

const stepLabel = (page: Page) => page.locator("[data-testid='adaptive-step-label']");

const answerCheck = async (page: Page, choiceText: string, verdict: "correct" | "not yet") => {
  await page.locator(`button:has-text("${choiceText}")`).click();
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(
    page.getByText(verdict === "correct" ? "Got it!" : "Not yet", { exact: true }),
  ).toBeVisible();
  // Marked as practice feedback, not a verified result.
  await expect(page.locator("[data-testid='feedback-note']")).toBeVisible();
  await page.click("[data-testid='check-continue-button']");
};

test.describe("Open-topic lessons (development server, mock provider)", () => {
  test.beforeEach(async ({ page }) => {
    page.on("pageerror", (err) => console.log("[BROWSER ERROR]:", err.message));
    await ensureAiEnabledLearner();
  });

  test("O1: A learner types a topic, gets a labelled generated preview, and the lesson changes direction after a missed answer", async ({
    page,
  }) => {
    const payloads: string[] = [];
    page.on("response", async (res) => {
      if (!/\/api\/v1\/(lessons|open-lessons)/.test(res.url())) return;
      try {
        payloads.push(await res.text());
      } catch {
        // Body unavailable after navigation.
      }
    });

    await signIn(page, JOIN_CODE, USERNAME, PIN);
    await openLearn(page);
    await startTopic(page, "photosynthesis", "7");

    // A session exists for a topic that has no file, enum entry or page of its own.
    await expect(page).toHaveURL(/\/lesson\/open-ses_/);
    const banner = page.locator("[data-testid='generated-preview-banner']");
    await expect(banner).toContainText("Generated preview");
    await expect(banner).toContainText("not yet checked by a teacher");
    await expect(page.locator("[data-testid='generated-preview-sources']")).toContainText(
      "No approved source was available",
    );

    // Step 1: explanation card
    await expect(stepLabel(page)).toHaveText("Step 1");
    await page.getByRole("button", { name: "Explore", exact: true }).click();

    // Step 2: prediction without a simulation (none exists for this topic)
    await expect(stepLabel(page)).toHaveText("Step 2");
    await page.locator("button:has-text('The expected outcome')").click();
    await page.getByRole("button", { name: "Check prediction", exact: true }).click();
    await expect(page.getByText("What happened", { exact: true })).toBeVisible();
    await expect(page.getByText("Verify hands-on in the simulator")).toHaveCount(0);
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Step 3: first question, missed -> offers "Let me try again" vs "Show me another way";
    // trying again and missing a second time resolves Step 3 into a diagnostic probe.
    await expect(stepLabel(page)).toHaveText("Step 3");
    await page.locator('button:has-text("Other option 3")').click();
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByText("Not yet", { exact: true })).toBeVisible();
    await expect(page.locator("[data-testid='feedback-note']")).toBeVisible();
    await expect(page.locator("[data-testid='miss-choice-try-again']")).toBeVisible();
    await expect(page.locator("[data-testid='miss-choice-another-way']")).toBeVisible();
    await page.click("[data-testid='miss-choice-try-again']");
    await answerCheck(page, "Other option 3", "not yet");

    // Step 4: the lesson changes direction: a diagnostic probe, not the next question
    await expect(stepLabel(page)).toHaveText("Step 4");
    await expect(page.getByRole("heading", { name: "Mock probe 4" })).toBeVisible();

    // Reload: same stored step, banner still shown
    await page.reload();
    await expect(stepLabel(page)).toHaveText("Step 4");
    await expect(page.getByRole("heading", { name: "Mock probe 4" })).toBeVisible();
    await expect(banner).toBeVisible();

    // Probe answered correctly, then three unassisted practice answers
    await answerCheck(page, "Key option 4", "correct");
    for (const n of [5, 6, 7]) {
      await expect(stepLabel(page)).toHaveText(`Step ${n}`);
      await answerCheck(page, `Key option ${n}`, "correct");
    }

    // Closing step written by the server, then a practice-only completion screen
    await expect(page.getByRole("heading", { name: "Practice Round Complete" })).toBeVisible();
    await page.click("[data-testid='finish-for-today-button']");
    const done = page.locator("[data-testid='practice-complete']");
    await expect(done).toContainText("practice only");
    await expect(page.getByText("Sparks")).toHaveCount(0);
    await expect(page.getByText("Mastery Demonstrated")).toHaveCount(0);

    // No answer key reached the browser, and nothing became evidence.
    expect(payloads.length).toBeGreaterThan(5);
    for (const body of payloads) {
      expect(body).not.toMatch(/"correctAnswer":"[^"]+"/);
      expect(body).not.toContain("openTopicState");
    }
    const db = getDb();
    expect(await db.select().from(attempts).where(eq(attempts.studentId, STUDENT_ID))).toHaveLength(
      0,
    );
    expect(
      await db.select().from(conceptBeliefs).where(eq(conceptBeliefs.studentId, STUDENT_ID)),
    ).toHaveLength(0);
  });

  test("O2: An ambiguous request gets one short clarification, then the lesson starts", async ({
    page,
  }) => {
    await signIn(page, JOIN_CODE, USERNAME, PIN);
    await openLearn(page);
    await startTopic(page, "cells", "8");

    const clarify = page.locator("[data-testid='open-topic-clarify']");
    await expect(clarify).toContainText("Which kind of cells do you mean?");
    await expect(page).toHaveURL(/\/learn/);
    await clarify.locator("button:has-text('Cells in living things')").click();

    await expect(page).toHaveURL(/\/lesson\/open-ses_/);
    await expect(page.locator("[data-testid='generated-preview-banner']")).toBeVisible();
    await expect(stepLabel(page)).toHaveText("Step 1");
  });

  test("O3: A learner without AI consent gets a plain refusal for a new topic, and no session", async ({
    page,
  }) => {
    // Meera is in the demo class, where AI is off and no AI consent is recorded.
    await signIn(page, "DEMO7A", "meera", "333333");
    await openLearn(page);
    await startTopic(page, "states of matter", "6");

    await expect(page.locator("[data-testid='open-topic-message']")).toContainText("AI features");
    await expect(page).toHaveURL(/\/learn/);
    await expect(page.locator("[data-testid='generated-preview-banner']")).toHaveCount(0);
  });

  test("O4: Contextual 'Ask a question' flow during an explanation, persists across refresh, and allows continuing", async ({
    page,
  }) => {
    await signIn(page, JOIN_CODE, USERNAME, PIN);
    await openLearn(page);
    await startTopic(page, "Moving right from -3", "7");

    await expect(page).toHaveURL(/\/lesson\/open-ses_/);
    await expect(stepLabel(page)).toHaveText("Step 1");

    // Ask a question card is present on Step 1
    const askCard = page.locator("[data-testid='ask-question-card']");
    await expect(askCard).toBeVisible();

    const input = page.locator("[data-testid='ask-question-input']");
    const submit = page.locator("[data-testid='ask-question-submit']");

    await input.fill("Why do we cross zero?");
    await expect(submit).toBeEnabled();
    await submit.click();

    // Verify answer is rendered in context
    const qaThread = page.locator("[data-testid='qa-thread']");
    await expect(qaThread).toBeVisible();
    await expect(page.locator("[data-testid='qa-question']")).toHaveText("Why do we cross zero?");
    const answer = page.locator("[data-testid='qa-answer']");
    await expect(answer).toBeVisible();
    await expect(answer).toContainText("Zero sits right between");

    // Refresh page: Q&A thread persists
    await page.reload();
    await expect(stepLabel(page)).toHaveText("Step 1");
    await expect(qaThread).toBeVisible();
    await expect(page.locator("[data-testid='qa-question']")).toHaveText("Why do we cross zero?");
    await expect(page.locator("[data-testid='qa-answer']")).toContainText(
      "Zero sits right between",
    );

    // Continue to Step 2
    await page.getByRole("button", { name: "Explore", exact: true }).click();
    await expect(stepLabel(page)).toHaveText("Step 2");
  });

  test("O5: Reusable interactive number-line activity (-3 + 5 and 2 - 6) with button, keyboard, mouse/touch, and zero-crossing persistence", async ({
    page,
  }) => {
    await signIn(page, JOIN_CODE, USERNAME, PIN);
    await openLearn(page);
    await startTopic(page, "Moving right from -3", "7");

    await expect(page).toHaveURL(/\/lesson\/open-ses_/);
    await expect(stepLabel(page)).toHaveText("Step 1");

    // Advance to Step 2 (Number Line activity)
    await page.getByRole("button", { name: "Explore", exact: true }).click();
    await expect(stepLabel(page)).toHaveText("Step 2");
    await expect(page.getByRole("heading", { name: "Start at -3, Move 5 Right" })).toBeVisible();

    // Verify initial number line state at -3
    const positionBadge = page.locator("[data-testid='number-line-current-position']");
    await expect(positionBadge).toHaveText("-3");
    const thumb = page.locator("[data-testid='number-line-thumb']");
    await expect(thumb).toHaveText("-3");

    const stepRightBtn = page.locator("[data-testid='number-line-step-right']");
    const stepLeftBtn = page.locator("[data-testid='number-line-step-left']");
    const resetBtn = page.locator("[data-testid='number-line-reset']");

    // Left movement is disabled when allowedMovement is "right_only"
    await expect(stepLeftBtn).toBeDisabled();
    await expect(stepRightBtn).toBeEnabled();

    // Step 3 units right: -3 -> -2 -> -1 -> 0
    await stepRightBtn.click();
    await expect(positionBadge).toHaveText("-2");
    await stepRightBtn.click();
    await expect(positionBadge).toHaveText("-1");
    await stepRightBtn.click();
    await expect(positionBadge).toHaveText("0");

    // Zero-crossing / At zero banner appears
    const zeroBanner = page.locator("[data-testid='number-line-zero-banner']");
    await expect(zeroBanner).toBeVisible();
    await expect(zeroBanner).toContainText("At zero (0)");

    // Test keyboard movement: focus container and press ArrowRight twice -> +1, +2
    const slider = page.locator("[role='slider'][aria-label='Interactive Number Line']");
    await slider.focus();
    await page.keyboard.press("ArrowRight");
    await expect(positionBadge).toHaveText("+1");
    await page.keyboard.press("ArrowRight");
    await expect(positionBadge).toHaveText("+2");
    await expect(zeroBanner).toContainText("Crossed 0 into positive numbers");

    // Test reset button
    await resetBtn.click();
    await expect(positionBadge).toHaveText("-3");

    // Move back to +2 using 5 clicks
    for (let i = 0; i < 5; i++) {
      await stepRightBtn.click();
    }
    await expect(positionBadge).toHaveText("+2");

    // Reload page before submitting to verify persistence of Step 2
    await page.reload();
    await expect(stepLabel(page)).toHaveText("Step 2");
    await expect(page.getByRole("heading", { name: "Start at -3, Move 5 Right" })).toBeVisible();

    // Use "Use 2" quick fill button (or move and fill)
    for (let i = 0; i < 5; i++) {
      await page.locator("[data-testid='number-line-step-right']").click();
    }
    await page.locator("[data-testid='number-line-use-position-button']").click();
    await expect(page.locator("[data-testid='number-line-answer-input']")).toHaveValue("2");

    // Submit answer
    await page.locator("[data-testid='number-line-submit']").click();
    await expect(page.getByText("Got it!", { exact: true })).toBeVisible();
    await expect(
      page.getByText("reaches 0, and moving 2 more units right lands on +2"),
    ).toBeVisible();

    // Continue to Step 3
    await page.click("[data-testid='check-continue-button']");
    await expect(stepLabel(page)).toHaveText("Step 3");

    // Now test second number line example (2 - 6 = -4, moving left)
    await openLearn(page);
    await startTopic(page, "Subtracting on a number line", "7");

    await expect(page).toHaveURL(/\/lesson\/open-ses_/);
    await expect(stepLabel(page)).toHaveText("Step 1");
    await page.getByRole("button", { name: "Explore", exact: true }).click();

    await expect(stepLabel(page)).toHaveText("Step 2");
    await expect(page.getByRole("heading", { name: "Start at 2, Move 6 Left" })).toBeVisible();

    const pos2Badge = page.locator("[data-testid='number-line-current-position']");
    await expect(pos2Badge).toHaveText("+2");

    const leftBtn2 = page.locator("[data-testid='number-line-step-left']");
    const rightBtn2 = page.locator("[data-testid='number-line-step-right']");
    await expect(rightBtn2).toBeDisabled(); // left_only movement
    await expect(leftBtn2).toBeEnabled();

    // Step 6 units left: 2 -> 1 -> 0 -> -1 -> -2 -> -3 -> -4
    for (let i = 0; i < 6; i++) {
      await leftBtn2.click();
    }
    await expect(pos2Badge).toHaveText("-4");
    await expect(page.locator("[data-testid='number-line-zero-banner']")).toContainText(
      "Crossed 0 into negative numbers",
    );

    const input2 = page.locator("[data-testid='number-line-answer-input']");
    await input2.fill("-4");
    await page.locator("[data-testid='number-line-submit']").click();
    await expect(page.getByText("Got it!", { exact: true })).toBeVisible();
    await expect(page.getByText("lands on -4")).toBeVisible();
  });

  test("O6: Interactive sorting activity (states of matter: ice, water, steam; and integers: positive, zero, negative) with keyboard access, refresh persistence, and reconsideration", async ({
    page,
  }) => {
    await signIn(page, JOIN_CODE, USERNAME, PIN);
    await openLearn(page);
    await startTopic(page, "Sorting states of matter", "6");

    await expect(page).toHaveURL(/\/lesson\/open-ses_/);
    await expect(stepLabel(page)).toHaveText("Step 1");
    await expect(page.getByRole("heading", { name: "Sort the States of Water" })).toBeVisible();

    const widget = page.locator("[data-testid='sorting-widget']");
    await expect(widget).toBeVisible();

    // Verify initial state: 0 / 3 items placed
    const placedCount = page.locator("[data-testid='sorting-placed-count']");
    await expect(placedCount).toHaveText("0 / 3 items placed");

    const submitBtn = page.locator("[data-testid='sorting-submit-button']");
    await expect(submitBtn).toBeDisabled();

    // 1. Keyboard placement: focus Liquid Water in tray and press '2' (Liquid)
    const liquidWaterItem = page.locator("[data-testid='sorting-item-liquid_water']");
    await liquidWaterItem.focus();
    await page.keyboard.press("2");
    await expect(placedCount).toHaveText("1 / 3 items placed");

    // 2. Mouse/touch placement: use quick pill to place Water Vapour into Gas
    await page.locator("[data-testid='sorting-place-water_vapour-gas']").click();
    await expect(placedCount).toHaveText("2 / 3 items placed");

    // 3. Test refresh persistence: reload page and verify placed arrangement is preserved!
    await page.reload();
    await expect(stepLabel(page)).toHaveText("Step 1");
    await expect(page.getByRole("heading", { name: "Sort the States of Water" })).toBeVisible();
    await expect(placedCount).toHaveText("2 / 3 items placed");
    // Verify Liquid Water is in Liquid group and Water Vapour is in Gas group
    await expect(page.locator("[data-testid='sorting-placed-item-liquid_water']")).toBeVisible();
    await expect(page.locator("[data-testid='sorting-placed-item-water_vapour']")).toBeVisible();

    // 4. Misplace Ice into Liquid (to test reconsideration feedback)
    await page.locator("[data-testid='sorting-place-ice-liquid']").click();
    await expect(placedCount).toHaveText("3 / 3 items placed");
    await expect(submitBtn).toBeEnabled();

    // 5. Submit misclassified placement
    await submitBtn.click();

    // Verify targeted reconsidering feedback appears
    const resultBanner = page.locator("[data-testid='sorting-result-banner']");
    await expect(resultBanner).toBeVisible();
    await expect(resultBanner.getByText("Not yet", { exact: true })).toBeVisible();
    await expect(
      page.getByText("Ice has a fixed shape and does not flow like a liquid"),
    ).toBeVisible();

    // 6. Choose "Let me try again"
    const tryAgainBtn = page.locator("[data-testid='miss-choice-try-again']");
    await expect(tryAgainBtn).toBeVisible();
    await tryAgainBtn.click();

    // 7. Reconsider placements: Ice is in Liquid; move Ice directly to Solid using quick-move button on placed item!
    const placedIce = page.locator("[data-testid='sorting-placed-item-ice']");
    await expect(placedIce).toBeVisible();
    await page.locator("[data-testid='sorting-place-ice-solid']").click();
    await expect(placedCount).toHaveText("3 / 3 items placed");

    // 8. Submit correct placements
    await submitBtn.click();

    // Verify success banner and explanation connecting all three
    await expect(resultBanner.getByText("Got it!", { exact: true })).toBeVisible();
    await expect(
      page.getByText("All three are water in different states: ice is water as a solid"),
    ).toBeVisible();

    // 9. Continue to Step 2
    await page.locator("[data-testid='check-continue-button']").click();
    await expect(stepLabel(page)).toHaveText("Step 2");
    await expect(page.getByRole("heading", { name: "State Changes Check" })).toBeVisible();

    // 10. Second configuration: Classifying Integers (Positive, Negative, Zero) through same component
    await openLearn(page);
    await startTopic(page, "Sorting integers: positive, negative, zero", "6");

    await expect(page).toHaveURL(/\/lesson\/open-ses_/);
    await expect(stepLabel(page)).toHaveText("Step 1");
    await expect(
      page.getByRole("heading", { name: "Sort Integers: Positive, Negative, or Zero" }),
    ).toBeVisible();

    const intPlacedCount = page.locator("[data-testid='sorting-placed-count']");
    await expect(intPlacedCount).toHaveText("0 / 5 items placed");

    // Place items into Positive (1), Zero (2), Negative (3) using keyboard and quick buttons
    // +7 -> Positive
    await page.locator("[data-testid='sorting-place-num_pos_7-positive']").click();
    // -4 -> Negative
    await page.locator("[data-testid='sorting-place-num_neg_4-negative']").click();
    // 0 -> Zero (using keyboard: focus and press '2')
    const zeroItem = page.locator("[data-testid='sorting-item-num_zero']");
    await zeroItem.focus();
    await page.keyboard.press("2");
    // +15 -> Positive
    await page.locator("[data-testid='sorting-place-num_pos_15-positive']").click();
    // -9 -> Negative
    await page.locator("[data-testid='sorting-place-num_neg_9-negative']").click();

    await expect(intPlacedCount).toHaveText("5 / 5 items placed");

    // Submit integer sorting
    await page.locator("[data-testid='sorting-submit-button']").click();

    // Verify correct classification and learning goal connection (zero as neutral boundary)
    await expect(
      page.locator("[data-testid='sorting-result-banner']").getByText("Got it!", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("neutral origin separating positive and negative")).toBeVisible();

    // Continue to Step 2
    await page.locator("[data-testid='check-continue-button']").click();
    await expect(stepLabel(page)).toHaveText("Step 2");
    await expect(page.getByRole("heading", { name: "Properties of Zero Check" })).toBeVisible();
  });
});
