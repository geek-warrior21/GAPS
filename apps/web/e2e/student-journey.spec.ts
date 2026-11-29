/* eslint-disable no-console */
import { test, expect, type Page } from "@playwright/test";
import {
  getDb,
  bossBattles,
  comebackCards,
  conceptBeliefs,
  attempts,
  consentRecords,
  itemInstances,
  learningSessions,
  quests,
  reviewSchedule,
  sparksLedger,
  studentState,
  events,
  users,
  worlds,
  and,
  eq,
  inArray,
  not,
} from "@gaps/db";

async function resetStudentEvidence(studentIds: string[]) {
  try {
    const db = getDb();
    await db.delete(comebackCards).where(inArray(comebackCards.studentId, studentIds));
    await db.delete(bossBattles).where(inArray(bossBattles.studentId, studentIds));
    await db.delete(quests).where(inArray(quests.studentId, studentIds));
    await db.delete(reviewSchedule).where(inArray(reviewSchedule.studentId, studentIds));
    await db.delete(conceptBeliefs).where(inArray(conceptBeliefs.studentId, studentIds));
    await db.delete(attempts).where(inArray(attempts.studentId, studentIds));
    await db.delete(learningSessions).where(inArray(learningSessions.studentId, studentIds));
    await db.delete(sparksLedger).where(inArray(sparksLedger.studentId, studentIds));
    await db.delete(events).where(inArray(events.studentId, studentIds));
  } catch (err) {
    console.warn("Could not reset student evidence directly:", err);
  }
}

test.describe("Student Learning Journey & Acceptance Scenarios", () => {
  test.beforeEach(async ({ page }) => {
    page.on("console", (msg) => console.log(`[BROWSER ${msg.type()}]:`, msg.text()));
    page.on("pageerror", (err) => console.log("[BROWSER ERROR]:", err.message));
    page.on("response", (res) => {
      if (res.status() >= 400) console.log("[HTTP ERROR]:", res.status(), res.url());
    });
  });

  test("S1: A new learner adds a suggested world and reaches a first item within 60s", async ({
    page,
  }) => {
    const email = `e2e.s1.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@example.test`;
    const startedMs = Date.now();
    const nowYear = new Date().getFullYear();

    try {
      await page.goto("/signup");
      await expect(page.getByRole("button", { name: "Continue" })).toBeEnabled();
      await page.selectOption("#birthDay", "15");
      await page.selectOption("#birthMonth", "6");
      await page.selectOption("#birthYear", String(nowYear - 14));
      await page.getByRole("button", { name: "Continue" }).click();

      await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
      await page.locator("#agree").check();
      await page.fill("#displayName", "S1 Learner");
      await page.fill("#email", email);
      await page.fill("#password", "password-1234");
      await page.locator("form button[type='submit']").click();

      await expect(page).toHaveURL(/\/welcome/);
      await page.getByTestId("welcome-level-option-7").click();
      await page.getByTestId("welcome-level-continue").click();

      await expect(page.getByTestId("welcome-suggestion-MATH-FRACTIONS")).toBeVisible();
      await page.getByTestId("welcome-suggestion-MATH-FRACTIONS").click();

      await expect(page).toHaveURL(/\/session\?worldId=.*mode=learn/);
      await expect(page).toHaveURL(/sessionId=ses_/);
      await expect(page.getByRole("button", { name: "Check", exact: true })).toBeVisible();
      expect(Date.now() - startedMs).toBeLessThan(60_000);
    } finally {
      const db = getDb();
      const [row] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
      if (row) {
        await resetStudentEvidence([row.id]);
        await db.delete(worlds).where(eq(worlds.studentId, row.id));
        await db.delete(consentRecords).where(eq(consentRecords.studentId, row.id));
        await db.delete(studentState).where(eq(studentState.studentId, row.id));
        await db.delete(users).where(eq(users.id, row.id));
      }
    }
  });

  test("S2: Active session loop with two-try rule, gentle copy, and teaching support", async ({
    page,
  }) => {
    // 1. Sign in as Aarav (active student practicing MATH-FRAC-PART)
    await page.goto("/login?tab=class");
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "aarav");
    await page.fill("#pin", "121212");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);

    // 2. Launch learning session
    await page.click("button:has-text('Continue Learning')");
    await expect(page).toHaveURL(/\/session/);

    // 3. Verify question card and AnswerPad render
    await expect(page.getByRole("button", { name: "Check", exact: true })).toBeVisible();

    // 4. Submit an incorrect answer to test two-try rule, AnswerPad collapse, and gentle copy
    // Use AnswerPad buttons: enter 9/1 (proper fraction item < 1)
    await page.getByRole("button", { name: "9", exact: true }).click();
    await page.getByTestId("key-to-denom").click();
    await page.getByRole("button", { name: "1", exact: true }).click();
    await page.getByRole("button", { name: "Check", exact: true }).click();

    // Invariant §9 & §10: Must say "not yet", never "wrong" or "failed"
    const notYetCard = page.getByTestId("feedback-not-yet");
    await expect(notYetCard).toBeVisible();
    const feedbackText = await notYetCard.innerText();
    expect(feedbackText.toLowerCase()).not.toContain("wrong");
    expect(feedbackText.toLowerCase()).not.toContain("failed");
    expect(feedbackText.toLowerCase()).not.toContain("incorrect");

    // "Your answer" row shows previous fraction 9/1 cleanly
    const yourAnswerRow = page.getByTestId("your-answer-row");
    await expect(yourAnswerRow).toBeVisible();
    await expect(yourAnswerRow.getByRole("img", { name: "9 over 1" })).toBeVisible();

    // 5. Progressive hint ladder inside Not yet card: 1 of 3 -> 2 of 3
    const notYetHintBtn = page.getByTestId("not-yet-hint-btn");
    await expect(notYetHintBtn).toHaveText("Show me a hint (1 of 3)");
    await notYetHintBtn.click();
    await expect(notYetHintBtn).toHaveText("Show me a hint (2 of 3)");

    // 6. "Try again" reopens AnswerPad with previous 9/1 answer still loaded, then second miss in a row resolves
    await page.getByTestId("not-yet-try-again-btn").click();
    await expect(page.getByTestId("answer-preview")).toContainText("Top 9, bottom 1");
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByTestId("feedback-not-yet")).toHaveCount(0);
    await expect(page.locator("text=/\\b(wrong|failed|incorrect)\\b/i")).toHaveCount(0);
  });

  test("S3: Consent gating blocks student missing core consent (Kabir)", async ({ page }) => {
    // 1. Sign in as Kabir (pending consent)
    await page.goto("/login?tab=class");
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "kabir");
    await page.fill("#pin", "444444");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);

    // 2. Navigating to session shows calm consent-pending screen for Kabir
    await page.goto("/session");
    await expect(page.getByRole("heading", { name: "Almost ready!" })).toBeVisible();
    await expect(
      page.getByText("Your teacher is still setting things up. Ask them about your Gaps form."),
    ).toBeVisible();
    await page.getByRole("button", { name: "Not you? Switch student" }).click();
    await expect(page).toHaveURL(/\/login/);
  });

  test("S4: First-visit quick check and diagnostic assessment launch, adapt, and present items", async ({
    page,
  }) => {
    await resetStudentEvidence(["stu_01J00000000000000000000007"]);
    // 1. Sign in as Asha (first visit) and start Quick check (3 min)
    await page.goto("/login?tab=class");
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "asha");
    await page.fill("#pin", "111111");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);

    await expect(page.getByText("Let's find your starting point")).toBeVisible();
    const quickCheckBtn = page.getByRole("button", { name: "Quick check (3 min)" });
    await expect(quickCheckBtn).toBeVisible();
    await quickCheckBtn.click();
    await expect(page).toHaveURL(/\/session.*mode=quick_check/);

    // 2. Diagnostic assessment launches directly cleanly as well
    await page.goto("/session?mode=diagnostic");
    await expect(page).toHaveURL(/\/session.*mode=diagnostic/);
    await expect(page.getByText(/diagnostic session/i)).toBeVisible();

    // 3. AnswerPad and Question are rendered
    await expect(page.getByRole("button", { name: "Check", exact: true })).toBeVisible();
  });

  test("S5: Lesson Player Help row provides Hint, Another way menu routes, and Example disclosure", async ({
    page,
  }) => {
    await resetStudentEvidence(["stu_01J00000000000000000000004"]);
    // 1. Sign in as Ananya
    await page.goto("/login?tab=class");
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "ananya");
    await page.fill("#pin", "555555");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);

    // 2. Launch learning session
    await page.click("button:has-text('Continue Learning')");
    await expect(page).toHaveURL(/\/session/);

    // 3. Verify removed old AI Tutor bar is absent and new Help row is present
    await expect(page.getByText("Gaps AI Maths Tutor")).toHaveCount(0);
    await expect(page.getByTestId("help-hint-btn")).toBeVisible();
    await expect(page.getByTestId("help-another-way-btn")).toBeVisible();
    await expect(page.getByTestId("help-example-btn")).toBeVisible();

    // 4. Request Hint -> shows Hint 1
    await page.getByTestId("help-hint-btn").click();
    await expect(page.getByText("Hint 1")).toBeVisible();

    // 5. Open "Another way" menu -> verify Picture, Everyday example, Step by step -> load Everyday example
    await page.getByTestId("help-another-way-btn").click();
    const menu = page.getByRole("menu", { name: "Another way explanations" });
    await expect(menu.getByRole("menuitem", { name: "Picture" })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Everyday example" })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Step by step" })).toBeVisible();
    await menu.getByRole("menuitem", { name: "Everyday example" }).click();
    await expect(page.getByRole("heading", { name: "Another way to see it" })).toBeVisible();

    // 6. Request worked example
    await page.getByTestId("help-example-btn").click();
    const weCard = page.getByTestId("help-worked-example-card");
    await expect(weCard.getByRole("heading", { name: "Here's one worked out" })).toBeVisible();
    await weCard.getByRole("button", { name: "Got it" }).click();

    // 7. Verification: Check button on AnswerPad stays accessible
    await expect(page.getByRole("button", { name: "Check", exact: true })).toBeVisible();
  });

  test("S6: Student navigation across Home, Learn, Play, GapMap, and Solve With Me", async ({
    page,
  }) => {
    // 1. Sign in as Meera
    await page.goto("/login?tab=class");
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "meera");
    await page.fill("#pin", "333333");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);

    // 2. Navigate to Learn
    await page.locator("a[href='/learn']:visible").first().click();
    await expect(page).toHaveURL(/\/learn/);
    await expect(page.locator("h1")).toContainText("Learn");

    // 3. Navigate to Play
    await page.locator("a[href='/play']:visible").first().click();
    await expect(page).toHaveURL(/\/play/);
    await expect(page.locator("h1")).toContainText("Play");

    // 4. Navigate to GapMap
    await page.locator("a[href='/gapmap']:visible").first().click();
    await expect(page).toHaveURL(/\/gapmap/);
    await expect(page.locator("h1")).toContainText("GapMap");

    // 5. Navigate to Solve With Me
    await page.locator("a[href='/solve']:visible").first().click();
    await expect(page).toHaveURL(/\/solve/);
    await expect(page.locator("h1")).toContainText("Solve with me");

    // 6. Return Home
    await page.locator("a[href='/home']:visible").first().click();
    await expect(page).toHaveURL(/\/home/);
  });

  test("S7: Chapter and concept browsing on Learn page and launching concept practice", async ({
    page,
  }) => {
    // Sign in as Meera
    await page.goto("/login?tab=class");
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "meera");
    await page.fill("#pin", "333333");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);

    // Visit Learn page
    await page.goto("/learn");
    await expect(page.locator("h1")).toContainText("Learn");

    // Verify all 3 chapters are listed
    await expect(page.getByText("Chapter A", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Meet the fractions" })).toBeVisible();
    await expect(page.getByText("Chapter B", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Fraction operations" })).toBeVisible();
    await expect(page.getByText("Chapter C", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Fractions in the world" })).toBeVisible();

    // Verify concepts inside Chapter A are visible
    await expect(page.getByText("Parts of a whole").first()).toBeVisible();

    // Start learning/practising on first concept
    const startBtn = page
      .locator(
        "button:has-text('Practise'), button:has-text('Try this'), button:has-text('Review')",
      )
      .first();
    await expect(startBtn).toBeVisible();
    await startBtn.click();

    // Reaches session
    await expect(page).toHaveURL(/\/session.*mode=(learn|review)/);
    await expect(page.getByRole("button", { name: "Check", exact: true })).toBeVisible();
  });

  test("S8: Play page displays Daily Quest and Chapter Boss unlock rules", async ({ page }) => {
    // Sign in as Meera
    await page.goto("/login?tab=class");
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "meera");
    await page.fill("#pin", "333333");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);

    // Visit Play page
    await page.goto("/play");
    await expect(page.locator("h1")).toContainText("Play");

    // Verify Today's quest card & Sparks milestone block
    await expect(page.getByRole("heading", { name: "Today's quest" })).toBeVisible();
    await expect(page.getByText(/questions, about 5 minutes/i)).toBeVisible();
    await expect(page.getByTestId("sparks-milestone-card")).toBeVisible();

    // Verify Boss battles section and chapter cards
    await expect(page.getByRole("heading", { name: "Boss battles" })).toBeVisible();
    await expect(page.getByText("The Equal Splitter")).toBeVisible();
    await expect(page.getByText("The Cross Multiplier")).toBeVisible();
    await expect(page.getByText("The Real-World Riddle")).toBeVisible();

    // Verify unlock requirements text and lock status SVG are displayed (no emoji)
    await expect(page.getByRole("img", { name: "Locked" }).first()).toBeVisible();
    await expect(page.getByText(/Wakes up when \d+ skills in/i).first()).toBeVisible();
  });

  test("S9: AI-off Solve With Me guided mode provides visual models and Try One Like It", async ({
    page,
  }) => {
    // Sign in as Meera
    await page.goto("/login?tab=class");
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "meera");
    await page.fill("#pin", "333333");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);

    // Visit Solve With Me
    await page.goto("/solve");
    await expect(page.locator("h1")).toContainText("Solve with me");

    // Click preset problem for Adding unlike fractions
    const presetBtn = page.locator(
      "button:has-text('Adding unlike fractions: Common denominator')",
    );
    await expect(presetBtn).toBeVisible();
    await presetBtn.click();

    // Verify Visual Explanation and Target Concept are rendered
    await expect(page.getByText("Visual Explanation")).toBeVisible();
    await expect(page.getByText("Target Concept")).toBeVisible();

    // Verify "Try one like it" button navigates to session
    const tryBtn = page.locator("button:has-text('Try one like it')");
    await expect(tryBtn).toBeVisible();
    await tryBtn.click();

    await expect(page).toHaveURL(/\/session.*conceptId=MATH-FRAC-ADDUNLIKE/);
    await expect(page.getByRole("button", { name: "Check", exact: true })).toBeVisible();
  });

  test("S10: Home page resumes unfinished session directly from Continue card without separate dark banner", async ({
    page,
  }) => {
    // Sign in as Aarav (starts a session)
    await page.goto("/login?tab=class");
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "aarav");
    await page.fill("#pin", "121212");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);

    // Launch session via sole Continue primary button
    await page.getByRole("button", { name: "Continue learning" }).click();
    await expect(page).toHaveURL(/\/session.*sessionId=ses_/);
    const activeSessionId = new URL(page.url()).searchParams.get("sessionId");
    expect(activeSessionId).toBeTruthy();

    // Navigate back to home: no separate dark Active Session or Review Ready banners
    await page.goto("/home");
    await expect(page.getByText("Session in Progress")).toHaveCount(0);
    await expect(page.getByText("Review Ready:")).toHaveCount(0);

    // Same Continue button resumes the active session directly
    const continueBtn = page.getByRole("button", { name: "Continue learning" });
    await expect(continueBtn).toBeVisible();
    await continueBtn.click();

    // Reaches exact same session
    await expect(page).toHaveURL(new RegExp(`sessionId=${activeSessionId}`));
    await expect(page.getByRole("button", { name: "Check", exact: true })).toBeVisible();
  });

  test("S11: Science dynamic lesson with interactive circuit simulator, prediction, and Sparks", async ({
    page,
  }) => {
    // 1. Sign in as Meera
    await page.goto("/login?tab=class");
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "meera");
    await page.fill("#pin", "333333");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);

    // Learn now opens the engine-driven lesson for this topic. This journey covers
    // the fixed authored lesson, which stays available at its own URL.
    await page.goto("/lesson/lesson-sci-circuits-1");
    await expect(page).toHaveURL(/\/lesson\/lesson-sci-circuits-1/);

    // Step 1: Intro activity
    await expect(page.getByText("New idea", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Explore", exact: true }).click();

    // Step 2: Interactive Circuit Manipulation
    await expect(page.getByText("Try it out", { exact: true })).toBeVisible();
    // Toggle the switch
    const switchToggle = page.getByTestId("toggle-circuit-switch");
    await expect(switchToggle).toBeVisible();
    await switchToggle.click();
    // Proceed
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Step 3: Predict & Observe
    await expect(page.getByText("Predict and observe", { exact: true })).toBeVisible();
    const predictChoice = page.locator("button:has-text('The bulb stays dark')");
    await expect(predictChoice).toBeVisible();
    await predictChoice.click();
    await page.getByRole("button", { name: "Check prediction", exact: true }).click();

    // Verify observation revealed
    await expect(page.getByText("What happened", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Step 4: Guided Practice
    await expect(page.getByText("Guided challenge", { exact: true })).toBeVisible();
    // Flip switch to closed
    const guidedSwitch = page.getByTestId("toggle-circuit-switch");
    await expect(guidedSwitch).toBeVisible();
    await guidedSwitch.click();
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByText("Got it!", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Step 5: Independent Check
    await expect(page.getByText("Check your understanding", { exact: true })).toBeVisible();
    const independentChoice = page.locator("button:has-text('A complete, closed conducting loop')");
    await expect(independentChoice).toBeVisible();
    await independentChoice.click();
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByText("Got it!", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Finish lesson", exact: true }).click();

    // Verify Completion Screen
    await expect(page.getByText("Lesson complete")).toBeVisible();
    await expect(page.getByText("Well done!")).toBeVisible();
    await expect(page.getByText("+15 Sparks earned")).toBeVisible();
  });

  test("S12: Mathematics dynamic lesson with fraction strip manipulation, reload resume, and verification", async ({
    page,
  }) => {
    // 1. Sign in as Aarav
    await page.goto("/login?tab=class");
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "aarav");
    await page.fill("#pin", "121212");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);

    // Learn now opens the engine-driven lesson for this topic. This journey covers
    // the fixed authored lesson, which stays available at its own URL.
    await page.goto("/lesson/lesson-maths-frac-part-1");
    await expect(page).toHaveURL(/\/lesson\/lesson-maths-frac-part-1/);

    // Step 1: Intro
    await expect(page.getByText("New idea", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Explore", exact: true }).click();

    // Step 2: Interactive Manipulation
    await expect(page.getByText("Try it out", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Wait until Activity 3 has loaded
    await expect(page.getByText("Activity 3 of 5")).toBeVisible();
    await expect(page.getByText("Predict and observe", { exact: true })).toBeVisible();

    // Step 3: Test Reload & Resume Progress
    await page.reload();
    await expect(page.getByText("Activity 3 of 5")).toBeVisible();
    await expect(page.getByText("Predict and observe", { exact: true })).toBeVisible();

    // Learn offers exactly one way into this topic. With a fixed lesson in
    // progress it continues that lesson rather than starting a second one.
    await page.goto("/learn");
    const continueBtn = page.locator("[data-testid='start-maths-lesson-button']");
    await expect(continueBtn).toHaveText(/Continue lesson/);
    await expect(continueBtn).toHaveAttribute("href", "/lesson/lesson-maths-frac-part-1");
    // Every link into this topic (entry button and any recommendation banner)
    // leads to that same lesson: no second, competing lesson is offered.
    const topicLinks = await page
      .locator("a[href^='/lesson/lesson-maths-frac-part']")
      .evaluateAll((links) => links.map((a) => a.getAttribute("href")));
    expect(new Set(topicLinks)).toEqual(new Set(["/lesson/lesson-maths-frac-part-1"]));
    await continueBtn.click();
    await expect(page).toHaveURL(/\/lesson\/lesson-maths-frac-part-1/);
    await expect(page.getByText("Activity 3 of 5")).toBeVisible();
    await expect(page.getByText("Predict and observe", { exact: true })).toBeVisible();

    // Make prediction
    const choice34 = page.locator("button:has-text('3/4 (three-fourths)')");
    await expect(choice34).toBeVisible();
    await choice34.click();
    await page.getByRole("button", { name: "Check prediction", exact: true }).click();
    await expect(page.getByText("What happened", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Step 4: Guided Challenge (model 2/5: initialParts=3, initialShaded=1)
    await expect(page.getByText("Guided challenge", { exact: true })).toBeVisible();
    // Increase parts twice to 5
    const plusParts = page.locator("button[aria-label='Increase parts']");
    await plusParts.click();
    await plusParts.click();
    // Increase shaded once to 2
    const plusShaded = page.locator("button[aria-label='Increase shaded parts']");
    await plusShaded.click();

    // Check solution
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByText("Got it!", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Step 5: Independent Check (Kabir eats 5 squares of 6 -> 5/6)
    await expect(page.getByText("Check your understanding", { exact: true })).toBeVisible();
    const choice56 = page.locator("button:has-text('5/6')");
    await expect(choice56).toBeVisible();
    await choice56.click();
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByText("Got it!", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Finish lesson", exact: true }).click();

    // Verify Completion Screen
    await expect(page.getByText("Lesson complete")).toBeVisible();
    await expect(page.getByText("+15 Sparks earned")).toBeVisible();
  });

  test("S13: Purely configured topic (Conductors & Insulators) runs through shared activity renderer", async ({
    page,
  }) => {
    // 1. Sign in as Meera
    await page.goto("/login?tab=class");
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "meera");
    await page.fill("#pin", "333333");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);

    // 2. Navigate to Learn -> Science
    await page.goto("/learn");
    await expect(page).toHaveURL(/\/learn/);

    const scienceTab = page.locator("[data-testid='tab-subject-science']");
    await expect(scienceTab).toBeVisible();
    await scienceTab.click();

    // 3. Launch Conductors Lesson
    const conductorsBtn = page.locator("[data-testid='start-conductors-lesson-button']");
    await expect(conductorsBtn).toBeVisible();
    await conductorsBtn.click();
    await expect(page).toHaveURL(/\/lesson\/lesson-sci-conductors-1/);

    // Step 1: Intro
    await expect(page.getByText("The Metal Core and the Plastic Skin")).toBeVisible();
    await page.getByRole("button", { name: "Explore", exact: true }).click();

    // Step 2: Predict testing copper key
    await expect(page.getByText("Predict and observe", { exact: true })).toBeVisible();
    const copperChoice = page.locator(
      "button:has-text('Yes, copper is a metal conductor and will complete the loop')",
    );
    await expect(copperChoice).toBeVisible();
    await copperChoice.click();
    await page.getByRole("button", { name: "Check prediction", exact: true }).click();
    await expect(page.getByText("What happened", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Step 3: Independent Check (Which object is an insulator -> rubber eraser)
    await expect(page.getByText("Check your understanding", { exact: true })).toBeVisible();
    const eraserChoice = page.locator("button:has-text('A rubber eraser')");
    await expect(eraserChoice).toBeVisible();
    await eraserChoice.click();
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByText("Got it!", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Finish lesson", exact: true }).click();

    // Verify Completion Screen
    await expect(page.getByText("Lesson complete")).toBeVisible();
    await expect(page.getByText("+15 Sparks earned")).toBeVisible();
  });

  test("S14: Mathematics adaptive loop: struggling student triggers remediation, fresh check, stopping point, and refresh recovery", async ({
    page,
  }) => {
    // 1. Sign in as Aarav
    await page.goto("/login?tab=class");
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "aarav");
    await page.fill("#pin", "121212");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);

    // Learn now opens the engine-driven lesson for this topic. This journey covers
    // the fixed authored lesson, which stays available at its own URL.
    await page.goto("/lesson/lesson-maths-frac-part-1");
    await expect(page).toHaveURL(/\/lesson\/lesson-maths-frac-part-1/);

    // Step 1: Intro
    await expect(page.getByText("New idea", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Explore", exact: true }).click();

    // Step 2: Interactive Exploration
    await expect(page.getByText("Try it out", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Wait until Activity 3 Predict & Observe has loaded
    await expect(page.getByText("Activity 3 of 5")).toBeVisible();
    await expect(page.getByText("Predict and observe", { exact: true })).toBeVisible();

    // Student makes INCORRECT prediction (4/3 instead of 3/4)
    const incorrectChoice = page.locator("button:has-text('4/3 (four-thirds)')");
    await expect(incorrectChoice).toBeVisible();
    await incorrectChoice.click();
    await page.getByRole("button", { name: "Check prediction", exact: true }).click();
    await expect(page.getByText("What happened", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // ADAPTIVE TRIGGER 1: Remediation simulation is displayed
    await expect(page.getByText("Extra support")).toBeVisible();
    await expect(
      page.getByText("Let's take a closer look together", { exact: false }),
    ).toBeVisible();
    await expect(page.getByText("Guided Investigation: Denominator as Equal Parts")).toBeVisible();

    // REFRESH RECOVERY 1: Mid-remediation simulation
    await page.reload();
    await expect(page.getByText("Extra support")).toBeVisible();
    await expect(page.getByText("Guided Investigation: Denominator as Equal Parts")).toBeVisible();

    // Complete remediation simulation
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // ADAPTIVE TRIGGER 2: Fresh Follow-Up Check
    await expect(page.getByText("Fresh Question: Parts of a Whole")).toBeVisible();
    await expect(
      page.getByText("A round roti is divided into 4 equal quarters", { exact: false }),
    ).toBeVisible();

    // REFRESH RECOVERY 2: Mid-follow-up check
    await page.reload();
    await expect(page.getByText("Fresh Question: Parts of a Whole")).toBeVisible();

    // Student answers fresh question INCORRECTLY (4/1 four rotis)
    const wrongFreshChoice = page.locator("button:has-text('4/1 (four rotis)')");
    await expect(wrongFreshChoice).toBeVisible();
    await wrongFreshChoice.click();
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByText("Not yet", { exact: true })).toBeVisible();
    // The check was graded by the server on "Check"; this moves on.
    await page.click("[data-testid='check-continue-button']");

    // ADAPTIVE TRIGGER 3: Stopping Point reached for continued difficulty
    await expect(page.getByText("Pause and review")).toBeVisible();
    await expect(page.getByText("Let's Pause & Review Key Ideas")).toBeVisible();
    await expect(
      page.getByText("Always count the total equal parts first", { exact: false }),
    ).toBeVisible();

    // REFRESH RECOVERY 3: Mid-stopping point
    await page.reload();
    await expect(page.getByText("Pause and review")).toBeVisible();
    await expect(page.getByText("Let's Pause & Review Key Ideas")).toBeVisible();

    // Acknowledge stopping point and proceed
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Successfully resumes mainstream at Step 4 Guided Challenge
    await expect(page.getByText("Guided challenge", { exact: true })).toBeVisible();
    const plusParts = page.locator("button[aria-label='Increase parts']");
    await plusParts.click();
    await plusParts.click();
    const plusShaded = page.locator("button[aria-label='Increase shaded parts']");
    await plusShaded.click();
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByText("Got it!", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Step 5: Final Independent Check
    await expect(page.getByText("Check your understanding", { exact: true })).toBeVisible();
    const choice56 = page.locator("button:has-text('5/6')");
    await expect(choice56).toBeVisible();
    await choice56.click();
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByText("Got it!", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Finish lesson", exact: true }).click();

    // Verify Completion Screen
    await expect(page.getByText("Lesson complete")).toBeVisible();
    await expect(page.getByText("+15 Sparks earned")).toBeVisible();
  });

  test("S15: Science adaptive loop: circuit remediation and successful fresh check progression", async ({
    page,
  }) => {
    // 1. Sign in as Ananya
    await page.goto("/login?tab=class");
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "ananya");
    await page.fill("#pin", "555555");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);

    // Learn now opens the engine-driven lesson for this topic. This journey covers
    // the fixed authored lesson, which stays available at its own URL.
    await page.goto("/lesson/lesson-sci-circuits-1");
    await expect(page).toHaveURL(/\/lesson\/lesson-sci-circuits-1/);

    // Step 1: Intro & Step 2: Interactive Sandbox
    await expect(page.getByText("New idea", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Explore", exact: true }).click();

    await expect(page.getByText("Try it out", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Step 3: Predict & Observe: Make INCORRECT prediction
    await expect(page.getByText("Predict and observe", { exact: true })).toBeVisible();
    const wrongPredict = page.locator(
      "button:has-text('Yes, the bulb will glow because the battery is still attached.')",
    );
    await expect(wrongPredict).toBeVisible();
    await wrongPredict.click();
    await page.getByRole("button", { name: "Check prediction", exact: true }).click();
    await expect(page.getByText("What happened", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Remediation Branch: Air gap simulator
    await expect(page.getByText("Extra support")).toBeVisible();
    await expect(
      page.getByText("Guided Investigation: The Air Gap in an Open Circuit"),
    ).toBeVisible();

    // Complete remediation simulation
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Fresh Check: Student answers CORRECTLY
    await expect(page.getByText("Fresh Check: Circuit Continuity")).toBeVisible();
    const correctFresh = page.locator(
      "button:has-text('Current stops flowing and the bulb stays dark')",
    );
    await expect(correctFresh).toBeVisible();
    await correctFresh.click();
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByText("Got it!", { exact: true })).toBeVisible();
    // The check was graded by the server on "Check"; this moves on.
    await page.click("[data-testid='check-continue-button']");

    // Advances to Guided Challenge
    await expect(page.getByText("Guided challenge", { exact: true })).toBeVisible();
    const guidedSwitch = page.getByTestId("toggle-circuit-switch");
    await expect(guidedSwitch).toBeVisible();
    await guidedSwitch.click();
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByText("Got it!", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Final Independent Check
    await expect(page.getByText("Check your understanding", { exact: true })).toBeVisible();
    const finalChoice = page.locator("button:has-text('A complete, closed conducting loop')");
    await expect(finalChoice).toBeVisible();
    await finalChoice.click();
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByText("Got it!", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Finish lesson", exact: true }).click();

    // Verify Completion Screen
    await expect(page.getByText("Lesson complete")).toBeVisible();
    await expect(page.getByText("+15 Sparks earned")).toBeVisible();
  });

  test("S16: Stopping point 'Save and finish for now' preserves state and shows next action banner on Learn", async ({
    page,
  }) => {
    // Isolate Desktop and Mobile runs for shared demo student Ananya: now that R5
    // is fixed, S5's practice session no longer silently abandons S16's saved lesson.
    await resetStudentEvidence(["stu_01J00000000000000000000004"]);

    // 1. Sign in as Ananya (has active status & consent)
    await page.goto("/login?tab=class");
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "ananya");
    await page.fill("#pin", "555555");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);

    // Learn now opens the engine-driven lesson for this topic. This journey covers
    // the fixed authored lesson, which stays available at its own URL.
    await page.goto("/lesson/lesson-maths-frac-part-1");
    await expect(page).toHaveURL(/\/lesson\/lesson-maths-frac-part-1/);

    // Step 1: Intro
    await expect(page.getByText("New idea", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Explore", exact: true }).click();

    // Step 2: Interactive Exploration
    await expect(page.getByText("Try it out", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Activity 3: Predict & Observe -> Student makes incorrect choice
    await expect(page.getByText("Activity 3 of 5")).toBeVisible();
    await expect(page.getByText("Predict and observe", { exact: true })).toBeVisible();
    const incorrectChoice = page.locator("button:has-text('4/3 (four-thirds)')");
    await expect(incorrectChoice).toBeVisible();
    await incorrectChoice.click();
    await page.getByRole("button", { name: "Check prediction", exact: true }).click();
    await expect(page.getByText("What happened", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Adaptive remediation simulation
    await expect(page.getByText("Extra support")).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Follow-up check -> Incorrect answer
    await expect(page.getByText("Fresh Question: Parts of a Whole")).toBeVisible();
    const wrongFreshChoice = page.locator("button:has-text('4/1 (four rotis)')");
    await expect(wrongFreshChoice).toBeVisible();
    await wrongFreshChoice.click();
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByText("Not yet", { exact: true })).toBeVisible();
    // The check was graded by the server on "Check"; this moves on.
    await page.click("[data-testid='check-continue-button']");

    // Stopping Point reached
    await expect(page.getByText("Pause and review")).toBeVisible();
    const saveAndFinishBtn = page.getByRole("button", {
      name: "Save and finish for now",
      exact: true,
    });
    await expect(saveAndFinishBtn).toBeVisible();
    await saveAndFinishBtn.click();

    // Verify redirected to Learn page
    await expect(page).toHaveURL(/\/learn/);

    // Verify Next Action recommendation banner on Learn
    const nextActionCard = page.locator("[data-testid='next-action-card']");
    await expect(nextActionCard).toBeVisible();
    await expect(nextActionCard.getByText("Pick up where you left off")).toBeVisible();

    // Click Next Action button to resume
    const resumeBtn = page.locator("[data-testid='next-action-button']");
    await expect(resumeBtn).toBeVisible();
    await resumeBtn.click();
    await expect(page).toHaveURL(/\/lesson\/lesson-maths-frac-part-1/);

    // Resumed back at stopping point with practice options
    await expect(page.getByText("Pause and review")).toBeVisible();
    await expect(page.getByText("Let's Pause & Review Key Ideas")).toBeVisible();
  });

  test("S17: Science student completes the fixed circuits lesson, follows the fresh-check recommendation into the engine-driven lesson, and demonstrates mastery across 2 templates", async ({
    page,
  }, testInfo) => {
    const isMobile = testInfo.project.name.includes("Mobile");
    const username = isMobile ? "priya" : "rohan";
    const pin = isMobile ? "888888" : "777777";
    const studentId = isMobile
      ? "stu_01J00000000000000000000006"
      : "stu_01J00000000000000000000005";
    await resetStudentEvidence([studentId]);

    // 1. Login
    await page.goto("/login?tab=class");
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", username);
    await page.fill("#pin", pin);
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);

    // 2. Start with the fixed circuits lesson at its own URL. It yields one
    // independent correct answer, which is not enough to demonstrate the objective.
    await page.goto("/lesson/lesson-sci-circuits-1");
    await expect(page).toHaveURL(/\/lesson\/lesson-sci-circuits-1/);

    // Activity 1: Intro -> click Explore
    await expect(page.getByRole("heading", { name: "The Torch Switch Mystery" })).toBeVisible();
    await page.getByRole("button", { name: "Explore", exact: true }).click();

    // Activity 2: Interactive Simulation -> click Continue
    await expect(page.getByText("Try it out", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Activity 3: Predict & Observe (Correct choice: choice_dark)
    await expect(page.getByText("Predict and observe", { exact: true })).toBeVisible();
    const correctPrediction = page.locator("button:has-text('No, the bulb stays dark')");
    await expect(correctPrediction).toBeVisible();
    await correctPrediction.click();
    await page.getByRole("button", { name: "Check prediction", exact: true }).click();
    await expect(page.getByText("What happened", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Activity 4: Guided Practice
    await expect(page.getByText("Guided challenge", { exact: true })).toBeVisible();
    const toggleSwitchBtn = page.locator("[data-testid='toggle-circuit-switch']");
    await expect(toggleSwitchBtn).toBeVisible();
    await toggleSwitchBtn.click();
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByText("Got it!", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Activity 5: Independent Check 1 (Template 1: Continuity, Item 1)
    await expect(
      page.getByRole("heading", { name: "Independent Check: Check Your Understanding" }),
    ).toBeVisible();
    const check1Choice = page.locator("button:has-text('A complete, closed conducting loop')");
    await expect(check1Choice).toBeVisible();
    await check1Choice.click();
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByText("Got it!", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Finish lesson", exact: true }).click();

    // Lesson 1 Completed screen -> Back to Learn
    await expect(page.getByText("Well done!")).toBeVisible();
    await page.getByRole("button", { name: "Back to Learn", exact: true }).click();
    await expect(page).toHaveURL(/\/learn/);

    // 4. Return to Learn -> Switch to Science tab
    await page.locator("[data-testid='tab-subject-science']").click();

    // Verify Next Action banner surfaces Fresh Check
    const nextActionCard = page.locator("[data-testid='next-action-card']");
    await expect(nextActionCard).toBeVisible();
    await expect(nextActionCard.getByText("Quick check")).toBeVisible();

    // The fresh check opens the topic's primary, engine-driven lesson
    const nextActionBtn = page.locator("[data-testid='next-action-button']");
    await expect(nextActionBtn).toBeVisible();
    await nextActionBtn.click();
    await expect(page).toHaveURL(/\/lesson\/lesson-sci-circuits-adaptive/);
    await expect(page.locator("[data-testid='adaptive-step-label']")).toHaveText("Step 1");
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Independent check 2 (a different item, same template family)
    await page
      .locator(
        "button:has-text('It goes dark, because the open switch leaves a gap the current cannot cross')",
      )
      .click();
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByText("Got it!", { exact: true })).toBeVisible();
    await page.click("[data-testid='check-continue-button']");

    // Still not demonstrated: two independent correct answers so far
    await expect(page.locator("[data-testid='adaptive-step-label']")).toHaveText("Step 3");
    await expect(page.getByText("Mastery Demonstrated")).toHaveCount(0);

    // Independent check 3 (second template). With the fixed lesson's answer this
    // makes three distinct items across two templates, all unassisted.
    await page.locator("button:has-text('The bulb goes off, because the loop is broken')").click();
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByText("Got it!", { exact: true })).toBeVisible();
    await page.click("[data-testid='check-continue-button']");

    // The belief reducer reports demonstrated -> milestone, then completion
    await expect(page.getByText("Mastery Demonstrated: Electric Circuits!")).toBeVisible();
    await page.getByRole("button", { name: "Finish lesson", exact: true }).click();
    await expect(page.getByText("Well done!")).toBeVisible();
    await page.getByRole("button", { name: "Back to Learn", exact: true }).click();
    await expect(page).toHaveURL(/\/learn/);

    // Switch to Science tab -> Next Action advances to Topic 2: Conductors & Insulators
    await page.locator("[data-testid='tab-subject-science']").click();
    await expect(
      page.locator("[data-testid='next-action-card']").getByText("Up next", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Up next: Conductors and insulators" }),
    ).toBeVisible();
  });

  // ===========================================================================
  // Engine-driven lessons in real, persisted student sessions
  // ===========================================================================

  const adaptiveLearner = (projectName: string) => {
    const isMobile = projectName.includes("Mobile");
    return {
      username: isMobile ? "priya" : "rohan",
      pin: isMobile ? "888888" : "777777",
      studentId: isMobile ? "stu_01J00000000000000000000006" : "stu_01J00000000000000000000005",
    };
  };

  const signIn = async (page: Page, username: string, pin: string) => {
    await page.goto("/login?tab=class");
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", username);
    await page.fill("#pin", pin);
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);
  };

  /** Records every lesson API payload so a test can prove no answer reached the browser. */
  const recordLessonPayloads = (page: Page) => {
    const bodies: string[] = [];
    page.on("response", async (res) => {
      if (!res.url().includes("/api/v1/lessons/")) return;
      try {
        bodies.push(await res.text());
      } catch {
        // Response body unavailable after navigation; nothing to record.
      }
    });
    return bodies;
  };

  const expectNoAnswersInPayloads = (bodies: string[]) => {
    expect(bodies.length).toBeGreaterThan(0);
    for (const body of bodies) {
      expect(body).not.toMatch(/"correctAnswer":"[^"]+"/);
      expect(body).not.toContain("adaptiveState");
      expect(body).not.toContain("rationale");
    }
  };

  /** Answers the check on screen, waits for the server's verdict, and continues. */
  const answerCheck = async (page: Page, choiceText: string, verdict: "correct" | "not yet") => {
    const choice = page.locator(`button:has-text("${choiceText}")`);
    await expect(choice).toBeVisible();
    await choice.click();
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(
      page.getByText(verdict === "correct" ? "Got it!" : "Not yet", { exact: true }),
    ).toBeVisible();
    await page.click("[data-testid='check-continue-button']");
  };

  const stepLabel = (page: Page) => page.locator("[data-testid='adaptive-step-label']");

  test("S20: Fractions step-by-step lesson, succeeding learner: reload keeps the question, two correct answers do not advance, three demonstrate", async ({
    page,
  }, testInfo) => {
    const learner = adaptiveLearner(testInfo.project.name);
    await resetStudentEvidence([learner.studentId]);
    const payloads = recordLessonPayloads(page);
    await signIn(page, learner.username, learner.pin);

    // Learn offers one lesson for this topic and it is the engine-driven one
    await page.goto("/learn");
    const startBtn = page.locator("[data-testid='start-maths-lesson-button']");
    await expect(startBtn).toHaveText(/Start lesson/);
    const mathsLinks = await page
      .locator("a[href^='/lesson/lesson-maths-frac-part']")
      .evaluateAll((links) => links.map((a) => a.getAttribute("href")));
    expect(new Set(mathsLinks)).toEqual(new Set(["/lesson/lesson-maths-frac-part-adaptive"]));
    await expect(page.locator("[data-testid='link-dev-planner']")).toHaveCount(0);
    await startBtn.click();
    await expect(page).toHaveURL(/\/lesson\/lesson-maths-frac-part-adaptive/);

    // Step 1: opening exploration chosen by the engine
    await expect(stepLabel(page)).toHaveText("Step 1");
    await expect(page.getByText("Try it out", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Step 2: first check. Reloading shows the same stored question.
    await expect(stepLabel(page)).toHaveText("Step 2");
    const firstQuestion = "A paper strip is divided into 5 equal parts. 2 parts are shaded.";
    await expect(page.getByText(firstQuestion)).toBeVisible();
    await page.reload();
    await expect(stepLabel(page)).toHaveText("Step 2");
    await expect(page.getByText(firstQuestion)).toBeVisible();
    await answerCheck(page, "2/5 (two-fifths)", "correct");

    // Step 3: a different question
    await expect(stepLabel(page)).toHaveText("Step 3");
    await expect(page.getByText("Which statement describes the fraction 3/7?")).toBeVisible();
    await answerCheck(page, "3 parts chosen out of 7 equal parts in the whole", "correct");

    // Step 4: two correct answers moved the lesson on, but did NOT advance the
    // objective: another independent check is shown, not the milestone.
    await expect(stepLabel(page)).toHaveText("Step 4");
    await expect(page.getByText("Check your understanding", { exact: true })).toBeVisible();
    await expect(page.getByText("Mastery Demonstrated")).toHaveCount(0);
    await answerCheck(page, "3/8 (three-eighths)", "correct");

    // Step 5: the belief reducer now reports demonstrated -> milestone
    await expect(stepLabel(page)).toHaveText("Step 5");
    await expect(page.getByText("Mastery Demonstrated: Parts of a Whole!")).toBeVisible();
    await page.getByRole("button", { name: "Finish lesson", exact: true }).click();

    await expect(page.getByText("Well done!")).toBeVisible();
    await page.getByRole("button", { name: "Back to Learn", exact: true }).click();
    await expect(page).toHaveURL(/\/learn/);
    await expect(
      page.locator("[data-testid='next-action-card']").getByText("Up next", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Up next: Equal pieces & equivalence" }),
    ).toBeVisible();

    expectNoAnswersInPayloads(payloads);
  });

  test("S21: Circuits step-by-step lesson, struggling learner: experiment, guided task, diagnostic probe, new explanation, pause, save and resume", async ({
    page,
  }, testInfo) => {
    const learner = adaptiveLearner(testInfo.project.name);
    await resetStudentEvidence([learner.studentId]);
    const payloads = recordLessonPayloads(page);
    await signIn(page, learner.username, learner.pin);

    await page.goto("/learn");
    await page.locator("[data-testid='tab-subject-science']").click();
    const startBtn = page.locator("[data-testid='start-circuits-lesson-button']");
    await expect(startBtn).toHaveText(/Start lesson/);
    const circuitLinks = await page
      .locator("a[href^='/lesson/lesson-sci-circuits']")
      .evaluateAll((links) => links.map((a) => a.getAttribute("href")));
    expect(new Set(circuitLinks)).toEqual(new Set(["/lesson/lesson-sci-circuits-adaptive"]));
    await startBtn.click();
    await expect(page).toHaveURL(/\/lesson\/lesson-sci-circuits-adaptive/);

    // Step 1: opening exploration
    await expect(stepLabel(page)).toHaveText("Step 1");
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Step 2: first check answered with the air-gap misconception
    await expect(page.getByText("The switch in a simple circuit is opened.")).toBeVisible();
    await answerCheck(
      page,
      "It keeps glowing, because current jumps across the small gap",
      "not yet",
    );

    // Step 3: targeted circuit experiment for that misconception
    await expect(stepLabel(page)).toHaveText("Step 3");
    await expect(
      page.getByRole("heading", { name: "Targeted Lab: Testing the Open Switch Air Gap" }),
    ).toBeVisible();
    await page.getByTestId("toggle-circuit-switch").click();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Step 4: guided task
    await expect(page.getByText("Guided challenge", { exact: true })).toBeVisible();
    await page.getByTestId("toggle-circuit-switch").click();
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByText("Got it!", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Step 5: supported check, reloaded first, then answered with an
    // unclassified distractor
    await expect(stepLabel(page)).toHaveText("Step 5");
    await expect(page.getByText("One wire slips off the battery terminal.")).toBeVisible();
    await page.reload();
    await expect(stepLabel(page)).toHaveText("Step 5");
    await expect(page.getByText("One wire slips off the battery terminal.")).toBeVisible();
    await answerCheck(page, "The bulb glows brighter, because less wire is in use", "not yet");

    // Step 6: ambiguous error -> diagnostic probe rather than an assumed misconception
    await expect(
      page.getByRole("heading", { name: "Diagnostic Check: Circuit Path Requirement" }),
    ).toBeVisible();
    await answerCheck(page, "Just one wire touching the bulb, with no way back", "not yet");

    // Step 7: a different explanation
    await expect(stepLabel(page)).toHaveText("Step 7");
    await expect(page.getByText("Electricity is Like a Closed Train Track")).toBeVisible();
    await page.getByRole("button", { name: "Explore", exact: true }).click();

    // Step 8: supported check, missed again -> the server requires a pause
    await expect(
      page.getByText("Which condition is needed for a bulb in a circuit to glow?"),
    ).toBeVisible();
    await answerCheck(page, "One wire from the battery to the bulb, with no path back", "not yet");

    await expect(stepLabel(page)).toHaveText("Step 9");
    await expect(page.getByText("Pause and review", { exact: true })).toBeVisible();
    await expect(page.getByText("Let's Pause & Review Circuit Fundamentals")).toBeVisible();
    await page.getByRole("button", { name: "Save and finish for now", exact: true }).click();

    // Saved: Learn recommends revisiting, and links back to this same lesson
    await expect(page).toHaveURL(/\/learn/);
    await page.locator("[data-testid='tab-subject-science']").click();
    await expect(
      page
        .locator("[data-testid='next-action-card']")
        .getByText("Pick up where you left off", { exact: true }),
    ).toBeVisible();
    await page.locator("[data-testid='next-action-button']").click();
    await expect(page).toHaveURL(/\/lesson\/lesson-sci-circuits-adaptive/);

    // Resumed at the stored stopping point, also after a reload
    await expect(stepLabel(page)).toHaveText("Step 9");
    await expect(page.getByText("Let's Pause & Review Circuit Fundamentals")).toBeVisible();
    await page.reload();
    await expect(stepLabel(page)).toHaveText("Step 9");
    await expect(page.getByText("Let's Pause & Review Circuit Fundamentals")).toBeVisible();

    // The struggling path never showed a milestone or student-facing "wrong"/"failed"
    await expect(page.getByText("Mastery Demonstrated")).toHaveCount(0);
    await expect(page.getByText(/\b(wrong|failed)\b/i)).toHaveCount(0);

    expectNoAnswersInPayloads(payloads);
  });

  test("S22: Circuits step-by-step lesson, succeeding learner demonstrates the objective through three distinct checks", async ({
    page,
  }, testInfo) => {
    const learner = adaptiveLearner(testInfo.project.name);
    await resetStudentEvidence([learner.studentId]);
    await signIn(page, learner.username, learner.pin);

    await page.goto("/learn");
    await page.locator("[data-testid='tab-subject-science']").click();
    await page.locator("[data-testid='start-circuits-lesson-button']").click();
    await expect(page).toHaveURL(/\/lesson\/lesson-sci-circuits-adaptive/);
    await expect(stepLabel(page)).toHaveText("Step 1");
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    await answerCheck(
      page,
      "It goes dark, because the open switch leaves a gap the current cannot cross",
      "correct",
    );
    await answerCheck(page, "The bulb goes off, because the loop is broken", "correct");

    // Two correct answers: still a check, no milestone yet
    await expect(stepLabel(page)).toHaveText("Step 4");
    await expect(page.getByText("Mastery Demonstrated")).toHaveCount(0);
    await answerCheck(
      page,
      "A complete loop from one battery terminal, through the bulb, back to the other terminal",
      "correct",
    );

    await expect(page.getByText("Mastery Demonstrated: Electric Circuits!")).toBeVisible();
    await page.getByRole("button", { name: "Finish lesson", exact: true }).click();
    await expect(page.getByText("Well done!")).toBeVisible();
    await page.getByRole("button", { name: "Back to Learn", exact: true }).click();
    await page.locator("[data-testid='tab-subject-science']").click();
    await expect(
      page.getByRole("heading", { name: "Up next: Conductors and insulators" }),
    ).toBeVisible();
  });

  test("S23: Fractions step-by-step lesson, struggling learner: reversal leads to a targeted strip lab and guided task, and a supported answer does not finish the objective", async ({
    page,
  }, testInfo) => {
    const learner = adaptiveLearner(testInfo.project.name);
    await resetStudentEvidence([learner.studentId]);
    await signIn(page, learner.username, learner.pin);

    await page.goto("/learn");
    await page.locator("[data-testid='start-maths-lesson-button']").click();
    await expect(page).toHaveURL(/\/lesson\/lesson-maths-frac-part-adaptive/);
    await expect(stepLabel(page)).toHaveText("Step 1");
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Numerator/denominator reversal on the first check
    await answerCheck(page, "5/2 (five-halves)", "not yet");

    // Targeted fraction manipulation, then a guided task (build 3/4)
    await expect(
      page.getByRole("heading", { name: "Targeted Lab: Denominator Controls the Slices" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByText("Guided challenge", { exact: true })).toBeVisible();
    const plusShaded = page.locator("button[aria-label='Increase shaded parts']");
    await plusShaded.click();
    await plusShaded.click();
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByText("Got it!", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Supported check answered correctly: the lesson continues with a fresh
    // independent check rather than a milestone.
    await expect(stepLabel(page)).toHaveText("Step 5");
    await answerCheck(page, "3 parts chosen out of 7 equal parts in the whole", "correct");
    await expect(stepLabel(page)).toHaveText("Step 6");
    await expect(page.getByText("Check your understanding", { exact: true })).toBeVisible();
    await expect(page.getByText("Mastery Demonstrated")).toHaveCount(0);

    // Leaving and returning through Learn resumes the same step
    await page.goto("/learn");
    const continueBtn = page.locator("[data-testid='start-maths-lesson-button']");
    await expect(continueBtn).toHaveText(/Continue lesson/);
    await continueBtn.click();
    await expect(page).toHaveURL(/\/lesson\/lesson-maths-frac-part-adaptive/);
    await expect(stepLabel(page)).toHaveText("Step 6");
    await expect(page.getByText("A chocolate bar has 8 equal pieces.")).toBeVisible();
  });

  test("S25: Open topics are in developer preview: students see no any-topic entry and the API refuses them", async ({
    page,
  }, testInfo) => {
    const learner = adaptiveLearner(testInfo.project.name);
    await signIn(page, learner.username, learner.pin);
    await page.goto("/learn");
    await expect(page.locator("[data-testid='start-maths-lesson-button']")).toBeVisible();
    await expect(page.locator("[data-testid='open-topic-card']")).toHaveCount(0);

    for (const topic of ["photosynthesis", "fractions"]) {
      const res = await page.request.post("/api/v1/open-lessons", { data: { topic, level: 7 } });
      expect(res.status()).toBe(200);
      expect(await res.json()).toMatchObject({
        status: "unavailable",
        reason: "preview_not_allowed",
      });
    }
  });

  test("S24: Developer tools do not exist in the production build for anyone, and Learn does not link to them", async ({
    page,
  }, testInfo) => {
    const devApis: Array<[string, unknown]> = [
      [
        "/api/v1/dev/lesson-planner/generate",
        {
          subject: "maths",
          level: 6,
          topicId: "maths-frac-part",
          objectiveId: "MATH-FRAC-PART",
          learnerProfile: { profileType: "struggling", namedMisconception: "REVERSAL" },
        },
      ],
      ["/api/v1/dev/teaching-engine/step", { objectiveId: "MATH-FRAC-PART", subject: "maths" }],
      ["/api/v1/dev/teaching-engine/compare", { subject: "maths", objectiveId: "MATH-FRAC-PART" }],
      ["/api/v1/dev/open-topic", { topic: "photosynthesis", level: 7 }],
      ["/api/v1/dev/open-topic/open-ses_none/start", {}],
      ["/api/v1/dev/open-topic/open-ses_none/respond", { activityId: "x", response: {} }],
      ["/api/v1/dev/open-topic/open-ses_none/autoplay", { profile: "succeeding" }],
    ];

    const expectNoDevTools = async (who: string) => {
      for (const devPage of ["/dev/open-topic", "/dev/lesson-planner", "/dev/ui"]) {
        const pageRes = await page.goto(devPage);
        expect(pageRes?.status(), `${who}: ${devPage}`).toBe(404);
      }
      await expect(page.getByText("Model-Planned Teaching Engine")).toHaveCount(0);
      await expect(page.locator("[data-testid='run-comparison-button']")).toHaveCount(0);

      for (const [url, data] of devApis) {
        const res = await page.request.post(url, { data });
        expect(res.status(), `${who}: ${url}`).toBe(404);
        const body = await res.text();
        expect(body).not.toContain("correctAnswer");
        expect(body).not.toContain("eligibleActions");
      }
    };

    // Unauthenticated
    await expectNoDevTools("anonymous");

    // Student
    const learner = adaptiveLearner(testInfo.project.name);
    await signIn(page, learner.username, learner.pin);
    await expectNoDevTools("student");
    await page.goto("/learn");
    await expect(page.locator("[data-testid='link-dev-planner']")).toHaveCount(0);
    await expect(page.locator("a[href^='/dev']")).toHaveCount(0);

    // Staff admin: still nothing in production
    await page.context().clearCookies();
    const login = await page.request.post("/api/v1/auth/staff-login", {
      data: { email: "admin@demo.gaps", password: "AdminDemo2026!" },
    });
    expect(login.status()).toBe(200);
    await expectNoDevTools("staff admin");
  });

  test("S26: Student app shell chrome, active tab states, keyboard navigation, Profile sign-out, and focused session bar hiding", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, "meera", "333333");

    // Desktop header: mascot + "gaps" wordmark, 4 nav items, Solve with me, SparksStar, Avatar; NO Sign out; NO bottom bar
    const header = page.locator("header");
    await expect(header).toContainText("gaps");
    await expect(header.getByRole("link", { name: "Home", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(header.getByRole("link", { name: "Solve with me", exact: true })).toBeVisible();
    await expect(header.getByRole("button", { name: "Sign out" })).toHaveCount(0);
    await expect(page.getByTestId("mobile-bottom-nav")).toBeHidden();

    // Keyboard Tab walks desktop header nav items cleanly in order
    const brandLink = header.locator("a[href='/home']:visible").first();
    await brandLink.focus();
    const expectedHrefs = ["/home", "/home", "/learn", "/play", "/gapmap", "/solve", "/profile"];
    for (let i = 0; i < expectedHrefs.length; i += 1) {
      const activeHref = await page.evaluate(() => document.activeElement?.getAttribute("href"));
      expect(activeHref).toBe(expectedHrefs[i]);
      if (i < expectedHrefs.length - 1) {
        await page.keyboard.press("Tab");
      }
    }

    // Active aria-current follows Learn, Play, GapMap, Solve
    await page.goto("/play");
    await expect(header.getByRole("link", { name: "Play", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await page.goto("/gapmap");
    await expect(header.getByRole("link", { name: "GapMap", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );

    // Mobile (<768px): top bar shows Avatar link + "Hi Meera" + Solve; fixed bottom bar shows 4 tabs with active route & content bottom padding
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/home");
    await expect(header).toContainText("Hi Meera");
    await expect(header.getByRole("link", { name: "Solve", exact: true })).toBeVisible();
    const bottomNav = page.getByTestId("mobile-bottom-nav");
    await expect(bottomNav).toBeVisible();
    await expect(bottomNav.getByRole("link", { name: "Home", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );

    await page.getByTestId("student-scroll-container").evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    const tabBarBox = await bottomNav.boundingBox();
    const lastContentBox = await page.locator("main > div").last().boundingBox();
    expect(tabBarBox).not.toBeNull();
    expect(lastContentBox).not.toBeNull();
    if (tabBarBox && lastContentBox) {
      expect(Math.round(lastContentBox.y + lastContentBox.height)).toBeLessThanOrEqual(
        Math.round(tabBarBox.y),
      );
    }

    await bottomNav.getByRole("link", { name: "Learn", exact: true }).click();
    await expect(page).toHaveURL(/\/learn/);
    await expect(bottomNav.getByRole("link", { name: "Learn", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );

    // Quest route hides mobile top bar and bottom tab bar cleanly (uses its own Exit bar)
    await page.goto("/session?mode=quest");
    await expect(page.getByText(/quest session/i)).toBeVisible();
    await expect(page.locator("header")).toHaveCount(0);
    await expect(page.getByTestId("mobile-bottom-nav")).toHaveCount(0);

    // Navigate to Profile via Avatar and sign out cleanly on shared device
    await page.goto("/home");
    await header.locator("a[href='/profile']:visible").click();
    await expect(page).toHaveURL(/\/profile/);
    await expect(page.getByRole("heading", { name: "Profile" })).toBeVisible();
    await expect(page.getByText("Not you? Switch student")).toBeVisible();
    await page.getByTestId("profile-sign-out-btn").click();
    await expect(page).toHaveURL(/\/login/);
  });

  test("S27: Login supports keyboard-only entry, PIN paste/backspace, 320px fit, and error/locked/offline states", async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto("/login?tab=class");

    // Zero horizontal overflow on 320px narrow screen and stacked fields (<360px)
    const noOverflow320 = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(noOverflow320).toBe(true);
    const joinBox = await page.locator("#joinCode").boundingBox();
    const userBox = await page.locator("#username").boundingBox();
    expect(joinBox).not.toBeNull();
    expect(userBox).not.toBeNull();
    if (joinBox && userBox) {
      expect(userBox.y).toBeGreaterThan(joinBox.y + joinBox.height - 2);
    }

    // Wrong details (401) shows generic feedback copy without field hints
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "meera");
    await page.fill("#pin", "999999");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(
      page.getByText("That didn't match. Check your class code, name and PIN, then try again."),
    ).toBeVisible();

    // Locked state (423 mocked so DB lockout is not mutated for other tests)
    await page.route("**/api/v1/auth/student-login", async (route) => {
      await route.fulfill({
        status: 423,
        contentType: "application/json",
        body: JSON.stringify({ error: { code: "ACCOUNT_LOCKED", message: "Locked" } }),
      });
    });
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(
      page.getByText(
        "Let's take a short break. You can try again in 15 minutes, or ask your teacher.",
      ),
    ).toBeVisible();
    await page.unroute("**/api/v1/auth/student-login");

    // Offline notice
    await context.setOffline(true);
    await expect(
      page.getByText("You're offline. Connect to the internet to sign in."),
    ).toBeVisible();
    await context.setOffline(false);

    // Keyboard-only flow with paste & backspace into masked 6-digit PIN input
    await page.goto("/login?tab=class");
    await page.locator("#joinCode").focus();
    await page.keyboard.type("demo7a");
    await expect(page.locator("#joinCode")).toHaveValue("DEMO7A");

    await page.keyboard.press("Tab");
    await expect(page.locator("#username")).toBeFocused();
    await page.keyboard.type("meera");

    await page.keyboard.press("Tab");
    await expect(page.getByLabel("6-digit PIN")).toBeFocused();
    await page.keyboard.insertText("333339");
    await expect(page.locator("#pin")).toHaveValue("333339");
    await page.keyboard.press("Backspace");
    await expect(page.locator("#pin")).toHaveValue("33333");
    await page.keyboard.type("3");
    await expect(page.locator("#pin")).toHaveValue("333333");

    await page.keyboard.press("Tab");
    await expect(page.locator("#personalDevice")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Sign in" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/home/);
  });

  test("S28: Home screen renders Asha (first visit), Ravi (developing), and Meera (review due) with single primary button", async ({
    page,
  }) => {
    await resetStudentEvidence(["stu_01J00000000000000000000007"]);
    // 1. Asha: first visit
    await page.goto("/login?tab=class");
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "asha");
    await page.fill("#pin", "111111");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);

    await expect(page.getByText("This week")).toBeVisible();
    await expect(page.getByText("Let's find your starting point")).toBeVisible();
    await expect(page.getByRole("button", { name: "Quick check (3 min)" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Just start" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Today's quest" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Your GapMap preview" })).toBeVisible();
    await expect(page.locator("button.ui-btn-primary")).toHaveCount(1);

    // 2. Ravi: developing (ADDUNLIKE)
    await page.goto("/profile");
    await page.getByTestId("profile-sign-out-btn").click();
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "ravi");
    await page.fill("#pin", "222222");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);

    await expect(
      page.getByRole("heading", { name: "Adding and subtracting unlike fractions" }),
    ).toBeVisible();
    await expect(page.getByText("You're getting there. Keep going.")).toBeVisible();
    await expect(page.locator("button.ui-btn-primary")).toHaveCount(1);

    // 3. Meera: review due
    await page.goto("/profile");
    await page.getByTestId("profile-sign-out-btn").click();
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "meera");
    await page.fill("#pin", "333333");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);

    await expect(
      page.getByText("We'll start with a quick check on Equivalent fractions."),
    ).toBeVisible();
    await expect(page.locator("button.ui-btn-primary")).toHaveCount(1);
  });

  test("S29: GapMap renders all-grey Asha state, Ravi and Meera sheet details, prerequisite focus transfer, and Esc focus return", async ({
    page,
  }, testInfo) => {
    const isMobile = testInfo.project.name.toLowerCase().includes("mobile");
    const nodeSelector = (conceptId: string) =>
      isMobile
        ? `[data-testid='gapmap-node-${conceptId}']`
        : `[data-testid='gapmap-desktop-node-${conceptId}']`;

    await resetStudentEvidence(["stu_01J00000000000000000000007"]);

    // 1. Asha: all grey state
    await page.goto("/login?tab=class");
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "asha");
    await page.fill("#pin", "111111");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);
    await page.goto("/gapmap");
    await expect(page.getByRole("heading", { name: "Your GapMap" })).toBeVisible();
    await expect(page.getByText("Every dot is a place to explore. Start anywhere!")).toBeVisible();

    const firstNode = page.locator(nodeSelector("MATH-FRAC-PART"));
    await firstNode.focus();
    await page.keyboard.press("Enter");

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Why "Not explored yet"?')).toBeVisible();
    await expect(dialog.getByText("You haven't tried this one yet.")).toBeVisible();
    await expect(dialog.getByText("We need a few more answers to be sure.")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Try this" })).toBeVisible();
    await expect(dialog).not.toContainText(/\b(reliability|evidence|rule|wrong|failed)\b/i);

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(firstNode).toBeFocused();

    // 2. Ravi: Adding and subtracting unlike fractions = Getting there + recent tries + Builds on
    await page.goto("/profile");
    await page.getByTestId("profile-sign-out-btn").click();
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "ravi");
    await page.fill("#pin", "222222");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);
    await page.goto("/gapmap");

    const raviNode = page.locator(nodeSelector("MATH-FRAC-ADDUNLIKE"));
    await raviNode.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Why "Getting there"?')).toBeVisible();
    await expect(
      dialog.getByText(
        "You've started this. A few more right answers on your own, on different questions, will light it up.",
      ),
    ).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Your recent tries" })).toBeVisible();
    await expect(dialog.getByText("Got it").first()).toBeVisible();
    await expect(dialog.getByText("Not yet").first()).toBeVisible();
    await expect(dialog.getByText("Builds on")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Practice this" })).toBeVisible();

    // Tapping a prerequisite in "Builds on" moves selection to it cleanly
    await dialog.getByRole("button", { name: /Equivalent fractions/i }).click();
    await expect(dialog.getByRole("heading", { name: "Equivalent fractions" })).toBeVisible();

    // 3. Meera: Equivalent fractions = You can do this
    await page.goto("/profile");
    await page.getByTestId("profile-sign-out-btn").click();
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "meera");
    await page.fill("#pin", "333333");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);
    await page.goto("/gapmap");

    const meeraNode = page.locator(nodeSelector("MATH-FRAC-EQUIV"));
    await meeraNode.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Why "You can do this"?')).toBeVisible();
    await expect(
      dialog.getByText("You got 3 of your last 4 right on your own, on different questions."),
    ).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Practice this" })).toBeVisible();
  });

  test("S30: Lesson Player rebuild renders fraction, comparison, and boss item flows cleanly across viewports", async ({
    page,
  }) => {
    const aaravId = "stu_01J00000000000000000000003";
    await resetStudentEvidence([aaravId]);

    await page.goto("/login?tab=class");
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "aarav");
    await page.fill("#pin", "121212");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);

    // 1. Fraction item on /session: no <header>, visible Exit, centered concept title, Help row, AnswerPad + Check visible without scrolling
    await page.goto("/session?conceptId=MATH-FRAC-PART&mode=learn");
    const checkBtn = page.getByRole("button", { name: "Check", exact: true });
    await expect(checkBtn).toBeVisible();
    await expect(checkBtn).toBeDisabled();
    await expect(page.locator("header")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Exit" })).toBeVisible();
    await expect(page.getByText("Parts of a whole")).toBeVisible();
    await expect(page.getByTestId("help-row")).toBeVisible();

    const viewportSize = page.viewportSize();
    const checkBox = await checkBtn.boundingBox();
    expect(checkBox).toBeTruthy();
    if (viewportSize && checkBox) {
      expect(checkBox.y + checkBox.height).toBeLessThanOrEqual(viewportSize.height);
    }

    // Physical keyboard typing ("1", "/", "2") updates live preview & Mixed toggle toggles aria-pressed
    const fracToggle = page.getByRole("button", { name: "Fraction", exact: true });
    const mixedToggle = page.getByRole("button", { name: "Mixed number", exact: true });
    await expect(fracToggle).toHaveAttribute("aria-pressed", "true");
    await expect(mixedToggle).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("1");
    await page.keyboard.press("/");
    await page.keyboard.press("2");
    await expect(page.getByTestId("answer-preview")).toContainText("Top 1, bottom 2");
    await expect(checkBtn).toBeEnabled();

    // 2. Comparison item renders <, =, > with accessible labels
    await page.goto("/session?conceptId=MATH-FRAC-COMPARE&mode=learn");
    const ltBtn = page.getByRole("button", { name: "is less than", exact: true });
    const eqBtn = page.getByRole("button", { name: "is equal to", exact: true });
    const gtBtn = page.getByRole("button", { name: "is greater than", exact: true });
    await expect(ltBtn).toBeVisible();
    await expect(eqBtn).toBeVisible();
    await expect(gtBtn).toBeVisible();
    await ltBtn.click();
    await expect(ltBtn).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Check", exact: true })).toBeEnabled();

    // 3. Boss battle item hides Help row, shows 8 progress dots, and keeps 0 <header> elements
    const db = getDb();
    const chAConcepts = [
      "MATH-FRAC-PART",
      "MATH-FRAC-NUMLINE",
      "MATH-NUM-HCF",
      "MATH-FRAC-EQUIV",
    ] as const;
    try {
      for (const cid of chAConcepts) {
        await db
          .insert(conceptBeliefs)
          .values({
            studentId: aaravId,
            conceptId: cid,
            status: "developing",
            estimate: "0.7000",
            reliability: "early",
            independentN: 2,
            independentCorrectN: 2,
            lastEvidenceAt: new Date(),
            activeMisconceptionIds: [],
            policyVersion: "rules-1.0",
            version: 1,
          })
          .onConflictDoUpdate({
            target: [conceptBeliefs.studentId, conceptBeliefs.conceptId],
            set: { status: "developing", independentN: 2, independentCorrectN: 2 },
          });
      }

      await page.goto("/session?conceptId=MATH-FRAC-PART&mode=boss");
      await expect(page.getByText("The Equal Splitter")).toBeVisible();
      await expect(page.getByRole("img", { name: /Boss HP: 6 of 6 left/ })).toBeVisible();
      await expect(page.getByTestId("help-row")).toHaveCount(0);
      await expect(page.locator("header")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Check", exact: true })).toBeVisible();

      // Exit in Boss battle asks once without nagging
      await page.getByRole("button", { name: "Exit" }).click();
      await expect(
        page.getByText("Leave the battle? Your answers so far still count."),
      ).toBeVisible();
      await page.getByRole("button", { name: "Stay" }).click();
      await expect(page.getByTestId("boss-exit-confirm")).toHaveCount(0);
    } finally {
      await db.delete(bossBattles).where(eq(bossBattles.studentId, aaravId));
      await resetStudentEvidence([aaravId]);
    }
  });

  test("S31: Lesson feedback states (correct with hints, escalation, lit-up celebration with comeback, and reduced motion)", async ({
    page,
  }) => {
    const aaravId = "stu_01J00000000000000000000003";
    const raviId = "stu_01J00000000000000000000008";
    const raviSeedSessionId = "ses_01J00000000000000000000002";

    async function readFracAnswerFromPartPrompt(): Promise<{ num: string; den: string }> {
      const cardText = await page.locator(".paper-on-white").first().innerText();
      const stripMatch = /divided into (\d+) equal parts\.?\s*Exactly (\d+) parts/i.exec(cardText);
      if (stripMatch) {
        return { num: stripMatch[2]!, den: stripMatch[1]! };
      }
      const holdsMatch = /holds (\d+) laddoos?\.?\s*Priya eats (\d+)/i.exec(cardText);
      if (holdsMatch) {
        return { num: holdsMatch[2]!, den: holdsMatch[1]! };
      }
      const gridMatch = /making (\d+) equal squares\.?\s*Exactly (\d+) squares/i.exec(cardText);
      if (gridMatch) {
        return { num: gridMatch[2]!, den: gridMatch[1]! };
      }
      throw new Error(`Could not derive answer from prompt: ${cardText}`);
    }

    async function enterFractionViaPad(num: string, den: string) {
      for (const ch of num) {
        await page.keyboard.press(ch);
      }
      await page.keyboard.press("/");
      for (const ch of den) {
        await page.keyboard.press(ch);
      }
      await page.getByRole("button", { name: "Check", exact: true }).click();
    }

    // 1. Correct with hints ("Got it. Now try one without help.")
    await resetStudentEvidence([aaravId]);
    await page.goto("/login?tab=class");
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "aarav");
    await page.fill("#pin", "121212");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);

    await page.goto("/session?conceptId=MATH-FRAC-PART&mode=learn");
    await page.getByTestId("help-hint-btn").click();
    await expect(page.getByText("Hint 1")).toBeVisible();
    const partAns = await readFracAnswerFromPartPrompt();
    await enterFractionViaPad(partAns.num, partAns.den);
    await expect(page.getByTestId("feedback-correct")).toContainText(
      "Got it. Now try one without help.",
    );

    // 2. Escalation (R8): 2 consecutive resolved misses on MATH-FRAC-COMPARE (prereq MATH-FRAC-EQUIV weak)
    await page.goto("/session?conceptId=MATH-FRAC-COMPARE&mode=learn");
    const submitWrongCompare = async () => {
      const fracs = page.locator(".paper-on-white span[role='img'][aria-label*=' over ']");
      const label1 = (await fracs.nth(0).getAttribute("aria-label")) ?? "";
      const label2 = (await fracs.nth(1).getAttribute("aria-label")) ?? "";
      const m1 = /(\d+) over (\d+)/.exec(label1)!;
      const m2 = /(\d+) over (\d+)/.exec(label2)!;
      const left = BigInt(m1[1]!) * BigInt(m2[2]!);
      const right = BigInt(m2[1]!) * BigInt(m1[2]!);
      const wrongSymbolName = left < right ? "is greater than" : "is less than";
      await page.getByRole("button", { name: wrongSymbolName, exact: true }).click();
      await page.getByRole("button", { name: "Check", exact: true }).click();
    };
    await submitWrongCompare();
    await expect(page.getByTestId("feedback-not-yet")).toBeVisible();
    await page.getByTestId("not-yet-try-again-btn").click();
    await expect(page.getByTestId("feedback-not-yet")).toHaveCount(0);
    await page.getByRole("button", { name: "Check", exact: true }).click();
    // Wait until Step 2 loads before answering the second compare item
    await expect(page.getByRole("img", { name: "Step 2 of 5" })).toBeVisible();
    await submitWrongCompare();
    await expect(page.getByTestId("feedback-not-yet")).toBeVisible();
    await page.getByTestId("not-yet-try-again-btn").click();
    await expect(page.getByTestId("feedback-not-yet")).toHaveCount(0);
    await page.getByRole("button", { name: "Check", exact: true }).click();
    const escalateCard = page.getByTestId("feedback-escalate");
    await expect(escalateCard).toBeVisible();
    await expect(escalateCard).toContainText("let your teacher know you might like some help");
    await escalateCard.getByRole("button", { name: "Try an easier one" }).click();
    await expect(page.getByTestId("feedback-escalate")).toHaveCount(0);

    // 3. Three independent correct answers from cold-start promote mastery, show independent banner, lit-up celebration, and summary
    await resetStudentEvidence([aaravId]);
    await page.goto("/session?conceptId=MATH-FRAC-PART&mode=learn");
    let sawIndependentBanner = false;
    let sawLitUp = false;
    for (let i = 0; i < 6; i++) {
      if (await page.getByTestId("summary-session").isVisible()) break;
      const ans = await readFracAnswerFromPartPrompt();
      await enterFractionViaPad(ans.num, ans.den);
      const outcomeBanner = page
        .getByTestId("feedback-correct")
        .or(page.getByTestId("celebrate-lit-up"));
      await expect(outcomeBanner).toBeVisible();

      if (await page.getByTestId("celebrate-lit-up").isVisible()) {
        sawLitUp = true;
        await page.getByTestId("lit-up-keep-going-btn").click();
        await expect(page.getByTestId("celebrate-lit-up")).toHaveCount(0);
        continue;
      }

      const correctBanner = page.getByTestId("feedback-correct");
      await expect(correctBanner).toContainText("Yes! You did that on your own.");
      sawIndependentBanner = true;
      await page.getByTestId("correct-next-btn").click();
      await expect(correctBanner).toHaveCount(0);
    }
    expect(sawIndependentBanner).toBe(true);
    expect(sawLitUp).toBe(true);
    await expect(page.getByTestId("summary-session")).toBeVisible();
    await expect(page.getByTestId("summary-session")).toContainText("Nice work today!");

    // 4. Lit up celebration with Comeback card + reduced motion zero running animations (Ravi)
    const db = getDb();
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/profile");
      await page.getByTestId("profile-sign-out-btn").click();
      await page.fill("#joinCode", "DEMO7A");
      await page.fill("#username", "ravi");
      await page.fill("#pin", "222222");
      await page.click("button[type='submit']");
      await expect(page).toHaveURL(/\/home/);

      await page.goto("/session?conceptId=MATH-FRAC-ADDUNLIKE&mode=learn");
      const cardText = await page.locator(".paper-on-white").first().innerText();
      const fracs = page.locator(".paper-on-white span[role='img'][aria-label*=' over ']");
      const f1 = /(\d+) over (\d+)/.exec((await fracs.nth(0).getAttribute("aria-label")) ?? "")!;
      const f2 = /(\d+) over (\d+)/.exec((await fracs.nth(1).getAttribute("aria-label")) ?? "")!;
      const a = BigInt(f1[1]!);
      const b = BigInt(f1[2]!);
      const c = BigInt(f2[1]!);
      const d = BigInt(f2[2]!);
      const isSub = cardText.toLowerCase().includes("subtract") || cardText.includes(" - ");
      const rawNum = isSub ? a * d - c * b : a * d + c * b;
      const rawDen = b * d;
      const absGcd = (x: bigint, y: bigint): bigint => {
        let u = x < 0n ? -x : x;
        let v = y < 0n ? -y : y;
        while (v !== 0n) {
          const t = u % v;
          u = v;
          v = t;
        }
        return u || 1n;
      };
      const g = absGcd(rawNum, rawDen);
      await enterFractionViaPad(String(rawNum / g), String(rawDen / g));

      const litUp = page.getByTestId("celebrate-lit-up");
      await expect(litUp).toBeVisible();
      await expect(litUp.getByRole("heading", { name: "You can do this now!" })).toBeVisible();
      await expect(litUp).toContainText(
        "Adding and subtracting unlike fractions lit up on your GapMap.",
      );
      await expect(litUp.getByTestId("card-comeback")).toContainText("That's a comeback!");
      await expect(litUp.getByTestId("lit-up-sparks-pill")).toContainText("+22 Sparks");

      // Reduced motion: verify zero running CSS animations inside celebration
      const runningAnimationsCount = await page.evaluate(() => {
        return document.getAnimations().filter((anim) => anim.playState === "running").length;
      });
      expect(runningAnimationsCount).toBe(0);
    } finally {
      await resetStudentEvidence([aaravId]);
      await db.delete(comebackCards).where(eq(comebackCards.studentId, raviId));
      await db.delete(reviewSchedule).where(eq(reviewSchedule.studentId, raviId));
      await db.delete(sparksLedger).where(eq(sparksLedger.studentId, raviId));
      await db.delete(events).where(eq(events.studentId, raviId));
      await db
        .delete(attempts)
        .where(and(eq(attempts.studentId, raviId), not(eq(attempts.sessionId, raviSeedSessionId))));
      await db
        .delete(learningSessions)
        .where(
          and(
            eq(learningSessions.studentId, raviId),
            not(eq(learningSessions.id, raviSeedSessionId)),
          ),
        );
      await db
        .update(conceptBeliefs)
        .set({
          status: "developing",
          estimate: "0.7500",
          reliability: "early",
          independentN: 2,
          independentCorrectN: 2,
          demonstratedAt: null,
        })
        .where(
          and(
            eq(conceptBeliefs.studentId, raviId),
            eq(conceptBeliefs.conceptId, "MATH-FRAC-ADDUNLIKE"),
          ),
        );
    }
  });

  test("S32 (Spec S16): Play shows locked/ready/defeated boss states and Boss Battle completes both defeated and retreated flows cleanly", async ({
    page,
  }) => {
    const aaravId = "stu_01J00000000000000000000003";
    const db = getDb();

    const submitItemUsingServerLookup = async (forceWrong: boolean) => {
      await expect(page).toHaveURL(/sessionId=ses_/);
      await expect(page.getByRole("button", { name: "Check", exact: true })).toBeVisible();
      const sessionId = new URL(page.url()).searchParams.get("sessionId");
      expect(sessionId).toBeTruthy();
      const [sess] = await db
        .select({ currentStep: learningSessions.currentStep })
        .from(learningSessions)
        .where(eq(learningSessions.id, sessionId!));
      const step = sess?.currentStep as {
        item?: { id: string; input?: { kind?: string } };
      } | null;
      const itemId = step?.item?.id;
      expect(itemId).toBeTruthy();
      const [inst] = await db
        .select({ answer: itemInstances.answer })
        .from(itemInstances)
        .where(eq(itemInstances.id, itemId!));
      const ans = (inst?.answer ?? {}) as {
        kind?: string;
        form?: string;
        value?: unknown;
      };
      const inputKind = String(step?.item?.input?.kind ?? ans.kind ?? "");

      if (inputKind === "comparison" || ans.kind === "comparison") {
        const val = String(ans.value ?? "<");
        const chosen = forceWrong ? (val === "<" ? ">" : "<") : val;
        const aria =
          chosen === "<" ? "is less than" : chosen === "=" ? "is equal to" : "is greater than";
        await page.getByRole("button", { name: aria, exact: true }).click();
      } else if (inputKind === "number" || ans.kind === "integer") {
        const str = forceWrong ? "999" : String(ans.value ?? "1");
        for (const ch of str) {
          await page.keyboard.press(ch);
        }
      } else if (inputKind === "decimal" || ans.kind === "decimal") {
        if (forceWrong) {
          for (const ch of "99.1") await page.keyboard.press(ch);
        } else {
          const val = (ans.value ?? { n: 1, d: 10 }) as { n: string | number; d: string | number };
          const n = BigInt(val.n);
          const d = BigInt(val.d);
          const whole = n / d;
          const rem = (n < 0n ? -n : n) % d;
          let str = String(whole);
          if (rem !== 0n) {
            let scale = 0;
            let tmp = d;
            while (tmp > 1n && tmp % 10n === 0n) {
              tmp /= 10n;
              scale += 1;
            }
            const fracDigits =
              scale > 0
                ? String(rem).padStart(scale, "0").replace(/0+$/, "")
                : String(Number(rem) / Number(d)).replace(/^0\./, "");
            str = `${whole}.${fracDigits}`;
          }
          for (const ch of str) await page.keyboard.press(ch);
        }
      } else {
        const val = (ans.value ?? { n: 1, d: 2 }) as { n: string | number; d: string | number };
        const n = BigInt(val.n);
        const d = BigInt(val.d);
        if (forceWrong) {
          if (inputKind === "mixed" || ans.form === "mixed") {
            for (const ch of "9 1/7") await page.keyboard.press(ch);
          } else {
            for (const ch of "99/7") await page.keyboard.press(ch);
          }
        } else if (ans.form === "mixed" || inputKind === "mixed") {
          const w = n / d;
          const rem = (n < 0n ? -n : n) % d;
          for (const ch of String(w)) await page.keyboard.press(ch);
          await page.keyboard.press(" ");
          for (const ch of String(rem)) await page.keyboard.press(ch);
          await page.keyboard.press("/");
          for (const ch of String(d)) await page.keyboard.press(ch);
        } else {
          for (const ch of String(n)) await page.keyboard.press(ch);
          await page.keyboard.press("/");
          for (const ch of String(d)) await page.keyboard.press(ch);
        }
      }
      await page.getByRole("button", { name: "Check", exact: true }).click();
    };

    try {
      await resetStudentEvidence([aaravId]);
      await db.delete(bossBattles).where(eq(bossBattles.studentId, aaravId));

      // Seed Aarav: Ch A ready (4 developing), Ch B locked (0), Ch C defeated 3 days ago (1 developing + defeated battle)
      const chABeliefs = [
        "MATH-FRAC-PART",
        "MATH-FRAC-NUMLINE",
        "MATH-NUM-HCF",
        "MATH-FRAC-EQUIV",
        "MATH-FRAC-DEC",
      ] as const;
      for (const cid of chABeliefs) {
        await db.insert(conceptBeliefs).values({
          studentId: aaravId,
          conceptId: cid,
          status: "developing",
          estimate: "0.7000",
          reliability: "early",
          independentN: 2,
          independentCorrectN: 2,
          lastEvidenceAt: new Date(),
          activeMisconceptionIds: [],
          policyVersion: "rules-1.0",
          version: 1,
        });
      }

      await db.insert(bossBattles).values({
        id: "bos_01TESTC0000000000000000001",
        studentId: aaravId,
        unitId: "C",
        sessionId: "ses_01J00000000000000000000001",
        itemIds: ["itm_1", "itm_2", "itm_3", "itm_4", "itm_5", "itm_6", "itm_7", "itm_8"],
        correctN: 7,
        status: "defeated",
        createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
      });

      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/login?tab=class");
      await page.fill("#joinCode", "DEMO7A");
      await page.fill("#username", "aarav");
      await page.fill("#pin", "121212");
      await page.click("button[type='submit']");
      await expect(page).toHaveURL(/\/home/);

      // 1. Verify Play renders ready (Ch A), locked (Ch B), defeated/replayable (Ch C) simultaneously
      await page.goto("/play");
      await expect(page.getByTestId("boss-battle-btn-A")).toHaveText("Battle");
      await expect(
        page.getByTestId("boss-card-B").getByRole("img", { name: "Locked" }),
      ).toBeVisible();
      await expect(page.getByTestId("boss-defeated-pill-C")).toHaveText("Beaten 7 of 8");
      await expect(page.getByTestId("boss-card-C")).toContainText("Play again");

      // 2. Battle Chapter A: 7 right + 1 wrong -> Hit! + Not yet + HP drains + Defeated (+50 Sparks)
      await page.getByTestId("boss-battle-btn-A").click();
      await expect(page).toHaveURL(/mode=boss/);
      await expect(page).toHaveURL(/sessionId=ses_/);
      await expect(page.getByRole("button", { name: "Check", exact: true })).toBeVisible();
      await expect(page.getByTestId("help-row")).toHaveCount(0);

      for (let q = 0; q < 8; q++) {
        await submitItemUsingServerLookup(q === 2);
        const inlineOrEnd = page
          .getByTestId("boss-inline-result")
          .or(page.getByTestId("summary-boss-defeated"));
        await expect(inlineOrEnd).toBeVisible();

        if (q === 2) {
          await expect(page.getByTestId("boss-inline-result")).toContainText("Not yet");
        } else if (await page.getByTestId("boss-inline-result").isVisible()) {
          await expect(page.getByTestId("boss-inline-result")).toContainText("Hit!");
        }

        if (await page.getByTestId("boss-next-btn").isVisible()) {
          await page.getByTestId("boss-next-btn").click();
          await expect(page.getByTestId("boss-inline-result")).toHaveCount(0);
        }
      }

      const defeatedCard = page.getByTestId("summary-boss-defeated");
      await expect(defeatedCard).toBeVisible();
      await expect(defeatedCard).toContainText("You beat The Equal Splitter!");
      await expect(defeatedCard.getByTestId("boss-sparks-pill")).toContainText("+50 Sparks");

      // Verify Play shows Beaten 7 of 8 + Back tomorrow for Chapter A today
      await defeatedCard.getByRole("button", { name: "Back to Play" }).click();
      await expect(page).toHaveURL(/\/play/);
      await expect(page.getByTestId("boss-defeated-pill-A")).toHaveText("Beaten 7 of 8");
      await expect(page.getByTestId("boss-card-A")).toContainText("Back tomorrow");

      // 3. Clear Ch A boss & run Retreated scenario (0/8 right -> Good try + 2 StatusChips + Practise)
      await db
        .delete(bossBattles)
        .where(and(eq(bossBattles.studentId, aaravId), eq(bossBattles.unitId, "A")));
      await page.goto("/session?conceptId=MATH-FRAC-PART&mode=boss");
      for (let q = 0; q < 8; q++) {
        await submitItemUsingServerLookup(true);
        const inlineOrEnd = page
          .getByTestId("boss-inline-result")
          .or(page.getByTestId("summary-boss-retreated"));
        await expect(inlineOrEnd).toBeVisible();
        if (await page.getByTestId("boss-next-btn").isVisible()) {
          await page.getByTestId("boss-next-btn").click();
          await expect(page.getByTestId("boss-inline-result")).toHaveCount(0);
        }
      }

      const retreatedCard = page.getByTestId("summary-boss-retreated");
      await expect(retreatedCard).toBeVisible();
      await expect(retreatedCard).toContainText("Good try! Practise these two, then come back:");
      const cardText = await retreatedCard.innerText();
      expect(cardText.toLowerCase()).not.toContain("lost");
      expect(cardText.toLowerCase()).not.toContain("failed");
      await expect(retreatedCard.getByRole("button", { name: /^Practise / })).toBeVisible();
    } finally {
      await db.delete(bossBattles).where(eq(bossBattles.studentId, aaravId));
      await resetStudentEvidence([aaravId]);
    }
  });
});
