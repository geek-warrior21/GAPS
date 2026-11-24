/* eslint-disable no-console */
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "@playwright/test";

const BASE_URL = process.env.APP_BASE_URL || "http://localhost:3000";
const REPO_OUT_DIR = "/Users/gyan/Desktop/GAPS-Gem/docs/screenshots";
const ARTIFACT_OUT_DIR =
  "/Users/gyan/.gemini/antigravity/brain/c5fe92c8-e357-4e4a-b817-3c3e1f52be0f/screenshots";

fs.mkdirSync(REPO_OUT_DIR, { recursive: true });
fs.mkdirSync(ARTIFACT_OUT_DIR, { recursive: true });

async function saveScreenshot(page: Page, filename: string, caption: string) {
  const repoPath = path.join(REPO_OUT_DIR, filename);
  const artifactPath = path.join(ARTIFACT_OUT_DIR, filename);

  await page.screenshot({ path: repoPath, fullPage: false });
  fs.copyFileSync(repoPath, artifactPath);
  console.log(`✓ Captured [${filename}]: ${caption}`);
}

async function loginAs(page: Page, username: string, pin: string, joinCode = "DEMO7A") {
  await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
  await page.fill("#joinCode", joinCode);
  await page.fill("#username", username);
  await page.fill("#pin", pin);
  await page.click("button[type='submit']");
  await page.waitForURL(/\/home/, { timeout: 10000 });
}

async function main() {
  console.log(`Starting comprehensive UI screenshot capture targeting ${BASE_URL}...`);
  const browser: Browser = await chromium.launch({ headless: true });

  try {
    // ==========================================
    // 1. DESKTOP CAPTURES (1440 x 900, Retina 2x)
    // ==========================================
    console.log("\n--- Starting Desktop Flows ---");
    const desktopContext = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
    });
    const desktopPage = await desktopContext.newPage();

    // 01. Login Page
    await desktopPage.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
    await desktopPage.waitForTimeout(500);
    await saveScreenshot(desktopPage, "01_login_desktop.png", "Student Sign-in Screen");

    // 02. Home Dashboard (Meera)
    await loginAs(desktopPage, "meera", "333333");
    await desktopPage.waitForTimeout(1000);
    await saveScreenshot(
      desktopPage,
      "02_home_dashboard_desktop.png",
      "Student Home Dashboard (Daily Quest, Continue Learning, GapMap)",
    );

    // 03. GapMap Evidence Drawer
    const conceptBtn = desktopPage.locator("button:has-text('Parts of a whole')").first();
    if (await conceptBtn.isVisible()) {
      await conceptBtn.click();
      await desktopPage.waitForTimeout(600);
      await saveScreenshot(
        desktopPage,
        "03_gapmap_evidence_drawer_desktop.png",
        "GapMap Evidence Drawer (Measurement Reliability & History)",
      );
      // Close drawer
      const closeBtn = desktopPage.locator("button:has-text('Close')").first();
      if (await closeBtn.isVisible()) await closeBtn.click();
      await desktopPage.waitForTimeout(300);
    }

    // 04a. Learn Page - Maths Curriculum
    await desktopPage.goto(`${BASE_URL}/learn`, { waitUntil: "networkidle" });
    await desktopPage.waitForTimeout(1000);
    await saveScreenshot(
      desktopPage,
      "04a_learn_maths_desktop.png",
      "Learn Curriculum: Fractions & Interactive Teaching Slices",
    );

    // 04b. Learn Page - Science Curriculum
    const scienceTab = desktopPage.locator("button:has-text('Science')").first();
    if (await scienceTab.isVisible()) {
      await scienceTab.click();
      await desktopPage.waitForTimeout(800);
      await saveScreenshot(
        desktopPage,
        "04b_learn_science_desktop.png",
        "Learn Curriculum: Science Units (Circuits, Conductors)",
      );
    }

    // 05. Play Hub & Challenges Page
    await desktopPage.goto(`${BASE_URL}/play`, { waitUntil: "networkidle" });
    await desktopPage.waitForTimeout(1000);
    await saveScreenshot(
      desktopPage,
      "05_play_challenges_desktop.png",
      "Play Hub: Daily Quests and Chapter Boss Battles",
    );

    // 06. Solve With Me Guided Mode
    await desktopPage.goto(`${BASE_URL}/solve`, { waitUntil: "networkidle" });
    await desktopPage.waitForTimeout(1000);
    await saveScreenshot(
      desktopPage,
      "06_solve_with_me_desktop.png",
      "Solve With Me Guided Walkthrough",
    );

    // 07. Active Practice Session (Aarav)
    console.log("\n--- Capturing Practice Session & Feedback Loop ---");
    const practiceContext = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
    });
    const practicePage = await practiceContext.newPage();
    await loginAs(practicePage, "aarav", "121212");

    // Launch practice session
    const continueBtn = practicePage.locator("button:has-text('Continue Learning')").first();
    if (await continueBtn.isVisible()) {
      await continueBtn.click();
    } else {
      await practicePage.goto(`${BASE_URL}/session?mode=learn`, { waitUntil: "networkidle" });
    }
    await practicePage.waitForURL(/\/session/, { timeout: 10000 });
    await practicePage.waitForTimeout(1200);
    await saveScreenshot(
      practicePage,
      "07_practice_session_desktop.png",
      "Active Practice Session (Question, Visual Model, AnswerPad)",
    );

    // 08. Practice Hint Ladder
    const hintBtn = practicePage.locator("button:has-text('Need a hint?')").first();
    if (await hintBtn.isVisible()) {
      await hintBtn.click();
      await practicePage.waitForTimeout(600);
      await saveScreenshot(
        practicePage,
        "08_practice_hint_ladder_desktop.png",
        "Pedagogical Hint Ladder (Nudge / Strategy)",
      );
    }

    // 09. Gentle Feedback Loop ("Not yet!")
    const numPadBtn = practicePage.locator("button:has-text('9')").first();
    const checkBtn = practicePage.locator("button:has-text('Check Answer')").first();
    if ((await numPadBtn.isVisible()) && (await checkBtn.isVisible())) {
      await numPadBtn.click();
      await practicePage.waitForTimeout(200);
      await checkBtn.click();
      await practicePage.waitForTimeout(800);
      await saveScreenshot(
        practicePage,
        "09_practice_feedback_not_yet_desktop.png",
        "Gentle Non-Punitive Feedback ('Not yet!' with Try Again)",
      );
    }

    // 10. AI Tutor Panel (Ananya)
    console.log("\n--- Capturing AI Tutor Panel ---");
    const tutorContext = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
    });
    const tutorPage = await tutorContext.newPage();
    await loginAs(tutorPage, "ananya", "555555");
    await tutorPage.goto(`${BASE_URL}/session?mode=learn`, { waitUntil: "networkidle" });
    await tutorPage.waitForTimeout(1000);
    const tutorToggleBtn = tutorPage.getByTestId("toggle-tutor-btn");
    if (await tutorToggleBtn.isVisible()) {
      await tutorToggleBtn.click();
      await tutorPage.waitForTimeout(600);
      const tutorHint = tutorPage.getByTestId("tutor-quick-hint");
      if (await tutorHint.isVisible()) {
        await tutorHint.click();
        await tutorPage.waitForTimeout(1000);
      }
      await saveScreenshot(
        tutorPage,
        "10_practice_ai_tutor_desktop.png",
        "AI Maths Tutor Conversation Drawer",
      );
    }

    // 11. Interactive Lesson: Mission Goal & Intro
    console.log("\n--- Capturing Interactive Lesson Views ---");
    const lessonContext = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
    });
    const lessonPage = await lessonContext.newPage();
    await loginAs(lessonPage, "meera", "333333");

    // Fraction Lesson Intro
    await lessonPage.goto(`${BASE_URL}/lesson/lesson-maths-frac-part-1`, {
      waitUntil: "networkidle",
    });
    await lessonPage.waitForTimeout(1200);
    await saveScreenshot(
      lessonPage,
      "11a_lesson_mission_intro_desktop.png",
      "Interactive Lesson: Mission Goal & Real-world Context",
    );

    // Fraction Strip Simulator (Step 2)
    const exploreBtn = lessonPage.locator("button:has-text('Let\\'s Explore')").first();
    if (await exploreBtn.isVisible()) {
      await exploreBtn.click();
      await lessonPage.waitForTimeout(1200);
      await saveScreenshot(
        lessonPage,
        "11b_lesson_fraction_strip_interactive_desktop.png",
        "Interactive Lesson: Fraction Strip Partition Simulator Tool",
      );
    }

    // Circuit Simulator Lesson
    await lessonPage.goto(`${BASE_URL}/lesson/lesson-sci-circuits-1`, { waitUntil: "networkidle" });
    await lessonPage.waitForTimeout(1200);
    const exploreCircuitBtn = lessonPage.locator("button:has-text('Let\\'s Explore')").first();
    if (await exploreCircuitBtn.isVisible()) {
      await exploreCircuitBtn.click();
      await lessonPage.waitForTimeout(1200);
      await saveScreenshot(
        lessonPage,
        "12_lesson_circuit_simulator_interactive_desktop.png",
        "Interactive Lesson: Electric Circuit Simulator (Battery, Bulb, Switch)",
      );
    }

    // Conductors & Insulators Activity
    await lessonPage.goto(`${BASE_URL}/lesson/lesson-sci-conductors-1`, {
      waitUntil: "networkidle",
    });
    await lessonPage.waitForTimeout(1200);
    const exploreConductorsBtn = lessonPage.locator("button:has-text('Let\\'s Explore')").first();
    if (await exploreConductorsBtn.isVisible()) {
      await exploreConductorsBtn.click();
      await lessonPage.waitForTimeout(1200);
      await saveScreenshot(
        lessonPage,
        "13_lesson_conductors_interactive_desktop.png",
        "Interactive Lesson: Conductors & Insulators Exploration",
      );
    }

    // ==========================================
    // 2. MOBILE CAPTURES (Pixel 7 / 393 x 852)
    // ==========================================
    console.log("\n--- Starting Mobile Responsive Flows ---");
    const mobileContext = await browser.newContext({
      viewport: { width: 393, height: 852 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    const mobilePage = await mobileContext.newPage();

    // 14. Mobile Login
    await mobilePage.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
    await mobilePage.waitForTimeout(500);
    await saveScreenshot(mobilePage, "14_mobile_login.png", "Mobile Sign-in Screen");

    // 15. Mobile Home Dashboard
    await loginAs(mobilePage, "meera", "333333");
    await mobilePage.waitForTimeout(1000);
    await saveScreenshot(
      mobilePage,
      "15_mobile_home_dashboard.png",
      "Mobile Home Dashboard with Bottom Navigation",
    );

    // 16. Mobile Practice Session
    await mobilePage.goto(`${BASE_URL}/session?mode=learn`, { waitUntil: "networkidle" });
    await mobilePage.waitForTimeout(1200);
    await saveScreenshot(
      mobilePage,
      "16_mobile_practice_session.png",
      "Mobile Practice Session with Touch AnswerPad",
    );

    // 17. Mobile Circuit Simulator Lesson
    await mobilePage.goto(`${BASE_URL}/lesson/lesson-sci-circuits-1`, { waitUntil: "networkidle" });
    await mobilePage.waitForTimeout(1200);
    const exploreCircuitMobBtn = mobilePage.locator("button:has-text('Let\\'s Explore')").first();
    if (await exploreCircuitMobBtn.isVisible()) {
      await exploreCircuitMobBtn.click();
      await mobilePage.waitForTimeout(1200);
    }
    await saveScreenshot(
      mobilePage,
      "17_mobile_lesson_circuit.png",
      "Mobile Circuit Simulator Interactive View",
    );

    console.log("\nAll UI screenshots captured and synced successfully!");
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("Fatal error capturing UI screenshots:", err);
  process.exit(1);
});
