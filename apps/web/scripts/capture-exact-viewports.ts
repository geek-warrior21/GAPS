/* eslint-disable no-console */
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "@playwright/test";
import {
  and,
  attempts,
  bossBattles,
  comebackCards,
  conceptBeliefs,
  eq,
  events,
  getDb,
  itemInstances,
  learningSessions,
  not,
  sparksLedger,
} from "@gaps/db";

const PORT = 3199;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const REPO_OUT_DIR = path.resolve(process.cwd(), "docs/screenshots");
const ARTIFACT_OUT_DIR =
  "/Users/gyan/.gemini/antigravity/brain/3a6d9ff9-7c43-4b64-9ba8-abc9e83967ad/screenshots";

fs.mkdirSync(REPO_OUT_DIR, { recursive: true });
fs.mkdirSync(ARTIFACT_OUT_DIR, { recursive: true });

async function saveScreenshot(page: Page, filename: string, caption: string, fullPage = false) {
  const repoPath = path.join(REPO_OUT_DIR, filename);
  const artifactPath = path.join(ARTIFACT_OUT_DIR, filename);

  await page.screenshot({ path: repoPath, fullPage });
  fs.copyFileSync(repoPath, artifactPath);
  console.log(`✓ Saved [${filename}]: ${caption}`);
}

async function loginAs(page: Page, username: string, pin: string, joinCode = "DEMO7A") {
  await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
  await page.fill("#joinCode", joinCode);
  await page.fill("#username", username);
  await page.fill("#pin", pin);
  await page.click("button[type='submit']");
  await page.waitForURL(/\/home/, { timeout: 10000 });
}

async function waitForServer(url: string, timeoutMs = 20000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Server at ${url} did not become ready within ${timeoutMs}ms`);
}

async function captureDevUi() {
  const devPort = 3198;
  const devUrl = `http://localhost:${devPort}`;
  console.log(`Starting Next dev server on port ${devPort} for /dev/ui captures...`);
  const devProcess: ChildProcess = spawn(
    "pnpm",
    ["exec", "next", "dev", "--port", String(devPort)],
    {
      cwd: path.resolve(process.cwd(), "apps/web"),
      env: {
        ...process.env,
        NEXT_DIST_DIR: ".next/capture-dev",
      },
      stdio: "inherit",
    },
  );

  try {
    await waitForServer(`${devUrl}/api/v1/health`, 90000);
    const browser: Browser = await chromium.launch({ headless: true });
    try {
      const desktopContext = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 2,
      });
      const desktopPage = await desktopContext.newPage();
      await desktopPage.goto(`${devUrl}/dev/ui`, { waitUntil: "networkidle", timeout: 90000 });
      await desktopPage.waitForTimeout(800);
      await saveScreenshot(
        desktopPage,
        "dev_ui_1440x900.png",
        "UI Component Catalogue (/dev/ui Desktop 1440px)",
        true,
      );

      const mobileContext = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      });
      const mobilePage = await mobileContext.newPage();
      await mobilePage.goto(`${devUrl}/dev/ui`, { waitUntil: "networkidle", timeout: 90000 });
      await mobilePage.waitForTimeout(800);
      await saveScreenshot(
        mobilePage,
        "dev_ui_390x844.png",
        "UI Component Catalogue (/dev/ui Mobile 390px)",
        true,
      );
    } finally {
      await browser.close();
    }
  } finally {
    devProcess.kill("SIGTERM");
  }
}

async function captureStudentRoutesForViewport(
  page: Page,
  viewportTag: "desktop_1440x900" | "mobile_390x844",
  label: string,
) {
  const isMobile = viewportTag === "mobile_390x844";

  await loginAs(page, "meera", "333333");
  await page.waitForTimeout(900);
  await saveScreenshot(page, `home_${viewportTag}.png`, `Home Dashboard Meera (${label})`);
  await saveScreenshot(page, `home_meera_${viewportTag}.png`, `Home Dashboard Meera (${label})`);

  await page.goto(`${BASE_URL}/play`, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  await saveScreenshot(page, `play_${viewportTag}.png`, `Play & Challenges (${label})`);

  await page.goto(`${BASE_URL}/solve`, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);
  await saveScreenshot(page, `solve_${viewportTag}.png`, `Solve With Me Guided (${label})`);
  await page.fill("#solve-input", "How do I add 1/3 and 1/4?");
  await page.getByRole("button", { name: "Help me start", exact: true }).click();
  await page.getByRole("button", { name: "Try one like it", exact: true }).waitFor({
    state: "visible",
    timeout: 10000,
  });
  await page.waitForTimeout(300);
  await saveScreenshot(
    page,
    `solve_guided_${viewportTag}.png`,
    `Solve With Me Walkthrough (${label})`,
  );

  await page.goto(`${BASE_URL}/gapmap`, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  await saveScreenshot(
    page,
    `gapmap_${viewportTag}.png`,
    `GapMap Nothing Selected Meera (${label})`,
  );

  // Learn (collapsed & expanded chapters)
  await page.goto(`${BASE_URL}/learn`, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  const chapterAToggle = page.getByTestId("chapter-toggle-A");
  if ((await chapterAToggle.getAttribute("aria-expanded")) === "true") {
    await chapterAToggle.click();
    await page.waitForTimeout(300);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(250);
  await saveScreenshot(
    page,
    `learn_collapsed_${viewportTag}.png`,
    `Learn Collapsed Chapters (${label})`,
  );
  if ((await chapterAToggle.getAttribute("aria-expanded")) !== "true") {
    await chapterAToggle.click();
    await page.waitForTimeout(300);
  }
  await page.getByTestId("chapter-accordion-A").scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await saveScreenshot(
    page,
    `learn_expanded_${viewportTag}.png`,
    `Learn Expanded Chapter (${label})`,
  );

  // Interactive Maths Lesson: Fraction Slicer
  await page.goto(`${BASE_URL}/lesson/lesson-maths-frac-part-1`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const exploreMathsBtn = page.getByRole("button", { name: "Explore", exact: true }).first();
  if (await exploreMathsBtn.isVisible().catch(() => false)) {
    await exploreMathsBtn.click();
  }
  const fractionSlicer = page.getByTestId("fraction-slicer-widget");
  await fractionSlicer.waitFor({ state: "visible", timeout: 10000 });
  await fractionSlicer.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await saveScreenshot(
    page,
    `lesson_${viewportTag}.png`,
    `Lesson Player (${label} - Fractions Interactive)`,
  );
  await saveScreenshot(
    page,
    `fraction_slicer_${viewportTag}.png`,
    `Fraction Slicer Workbench (${label})`,
  );

  // Interactive Science Lesson: Circuit Workbench (closed & glowing)
  await page.goto(`${BASE_URL}/lesson/lesson-sci-circuits-1`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const exploreSciBtn = page.getByRole("button", { name: "Explore", exact: true }).first();
  if (await exploreSciBtn.isVisible().catch(() => false)) {
    await exploreSciBtn.click();
  }
  const circuitWidget = page.getByTestId("circuit-workbench-widget");
  await circuitWidget.waitFor({ state: "visible", timeout: 10000 });
  const circuitBadge = page.getByTestId("circuit-status-badge");
  if ((await circuitBadge.innerText()).includes("Circuit open")) {
    await page.getByTestId("toggle-circuit-switch").click();
    await page.waitForTimeout(300);
  }
  await circuitWidget.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await saveScreenshot(
    page,
    `circuit_workbench_${viewportTag}.png`,
    `Circuit Workbench (${label})`,
  );

  // Capture Asha (first visit Home + all-grey GapMap)
  await page.goto(`${BASE_URL}/profile`, { waitUntil: "networkidle" });
  await page.getByTestId("profile-sign-out-btn").click();
  await loginAs(page, "asha", "111111");
  await page.waitForTimeout(900);
  await saveScreenshot(page, `home_asha_${viewportTag}.png`, `Home Dashboard Asha (${label})`);

  await page.goto(`${BASE_URL}/gapmap`, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  await saveScreenshot(page, `gapmap_all_grey_${viewportTag}.png`, `GapMap All Grey (${label})`);

  // Capture Ravi (developing Home + GapMap with sheet open)
  await page.goto(`${BASE_URL}/profile`, { waitUntil: "networkidle" });
  await page.getByTestId("profile-sign-out-btn").click();
  await loginAs(page, "ravi", "222222");
  await page.waitForTimeout(900);
  await saveScreenshot(page, `home_ravi_${viewportTag}.png`, `Home Dashboard Ravi (${label})`);

  await page.goto(`${BASE_URL}/gapmap`, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  const nodeSelector = isMobile
    ? "[data-testid='gapmap-node-MATH-FRAC-ADDUNLIKE']"
    : "[data-testid='gapmap-desktop-node-MATH-FRAC-ADDUNLIKE']";
  await page.locator(nodeSelector).click();
  await page.waitForTimeout(600);
  await saveScreenshot(
    page,
    `gapmap_sheet_${viewportTag}.png`,
    `GapMap Sheet Open Ravi (${label})`,
  );

  // Capture Lesson Player (fraction, comparison, boss) as Aarav
  const aaravId = "stu_01J00000000000000000000003";
  const db = getDb();
  const bossConcepts = [
    "MATH-FRAC-PART",
    "MATH-FRAC-NUMLINE",
    "MATH-NUM-HCF",
    "MATH-FRAC-EQUIV",
  ] as const;

  await page.goto(`${BASE_URL}/profile`, { waitUntil: "networkidle" });
  await page.getByTestId("profile-sign-out-btn").click();
  await loginAs(page, "aarav", "121212");

  await page.goto(`${BASE_URL}/session?conceptId=MATH-FRAC-PART&mode=learn`, {
    waitUntil: "networkidle",
  });
  await page.waitForTimeout(700);
  await saveScreenshot(
    page,
    `item_fraction_${viewportTag}.png`,
    `Lesson Player Fraction Item (${label})`,
  );

  await page.goto(`${BASE_URL}/session?conceptId=MATH-FRAC-COMPARE&mode=learn`, {
    waitUntil: "networkidle",
  });
  await page.waitForTimeout(700);
  await saveScreenshot(
    page,
    `item_comparison_${viewportTag}.png`,
    `Lesson Player Comparison Item (${label})`,
  );

  try {
    for (const cid of bossConcepts) {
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

    await page.goto(`${BASE_URL}/session?conceptId=MATH-FRAC-PART&mode=boss`, {
      waitUntil: "networkidle",
    });
    await page.waitForTimeout(700);
    await saveScreenshot(
      page,
      `item_boss_${viewportTag}.png`,
      `Lesson Player Boss Item (${label})`,
    );
    await saveScreenshot(page, `boss_item_${viewportTag}.png`, `Boss Battle Item (${label})`);

    const submitBossFromDb = async (forceWrong: boolean) => {
      await page.waitForURL(/sessionId=ses_/, { timeout: 10000 });
      await page.getByRole("button", { name: "Check", exact: true }).waitFor({
        state: "visible",
        timeout: 10000,
      });
      const sessionId = new URL(page.url()).searchParams.get("sessionId");
      if (!sessionId) throw new Error("Missing boss sessionId");
      const [sess] = await db
        .select({ currentStep: learningSessions.currentStep })
        .from(learningSessions)
        .where(eq(learningSessions.id, sessionId));
      const step = sess?.currentStep as {
        item?: { id: string; input?: { kind?: string } };
      } | null;
      const itemId = step?.item?.id;
      if (!itemId) throw new Error("Missing boss item id");
      const [inst] = await db
        .select({ answer: itemInstances.answer })
        .from(itemInstances)
        .where(eq(itemInstances.id, itemId));
      const ans = (inst?.answer ?? {}) as { kind?: string; form?: string; value?: unknown };
      const inputKind = String(step?.item?.input?.kind ?? ans.kind ?? "");

      const clickDigits = async (digits: string) => {
        for (const ch of digits) {
          if (ch === ".") {
            await page.getByRole("button", { name: "Decimal point", exact: true }).click();
          } else if (ch === "-") {
            await page.getByRole("button", { name: "Minus", exact: true }).click();
          } else {
            await page.getByRole("button", { name: ch, exact: true }).click();
          }
        }
      };

      if (inputKind === "comparison" || ans.kind === "comparison") {
        const val = String(ans.value ?? "<");
        const chosen = forceWrong ? (val === "<" ? ">" : "<") : val;
        const aria =
          chosen === "<" ? "is less than" : chosen === "=" ? "is equal to" : "is greater than";
        await page.getByRole("button", { name: aria, exact: true }).click();
      } else if (inputKind === "number" || ans.kind === "integer") {
        const str = forceWrong ? "999" : String(ans.value ?? "1");
        await clickDigits(str);
      } else if (inputKind === "decimal" || ans.kind === "decimal") {
        if (forceWrong) {
          await clickDigits("99.1");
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
          await clickDigits(str);
        }
      } else {
        const val = (ans.value ?? { n: 1, d: 2 }) as { n: string | number; d: string | number };
        const n = BigInt(val.n);
        const d = BigInt(val.d);
        const mixedBtn = page.getByRole("button", { name: "Mixed number", exact: true });
        const wantMixed = !forceWrong && (ans.form === "mixed" || inputKind === "mixed");

        if (forceWrong) {
          await page
            .getByRole("button", { name: "Fraction", exact: true })
            .click()
            .catch(() => {});
          await clickDigits("99");
          await page.getByTestId("key-to-denom").click();
          await clickDigits("7");
        } else if (wantMixed) {
          if (await mixedBtn.isVisible()) {
            const pressed = await mixedBtn.getAttribute("aria-pressed");
            if (pressed !== "true") await mixedBtn.click();
          }
          const w = n / d;
          const rem = (n < 0n ? -n : n) % d;
          await clickDigits(String(w));
          await page.getByTestId("key-to-denom").click();
          await clickDigits(String(rem));
          await page.getByTestId("key-to-denom").click();
          await clickDigits(String(d));
        } else {
          await clickDigits(String(n));
          await page.getByTestId("key-to-denom").click();
          await clickDigits(String(d));
        }
      }
      const checkBtn = page.getByRole("button", { name: "Check", exact: true });
      try {
        await checkBtn.waitFor({ state: "visible", timeout: 5000 });
        await page.waitForFunction(
          () => {
            const btns = Array.from(document.querySelectorAll("button"));
            const check = btns.find((b) => b.textContent?.trim() === "Check");
            return Boolean(check && !check.hasAttribute("disabled"));
          },
          undefined,
          { timeout: 3000 },
        );
      } catch (err) {
        const preview = await page
          .getByTestId("answer-preview")
          .innerText()
          .catch(() => "none");
        console.error("CHECK DISABLED DEBUG:", {
          itemId,
          inputKind,
          ans,
          preview,
          forceWrong,
          url: page.url(),
        });
        throw err;
      }
      await checkBtn.click();
    };

    // Play screen showing Ready (A), Locked (B), Defeated (C from earlier day)
    await db
      .insert(conceptBeliefs)
      .values({
        studentId: aaravId,
        conceptId: "MATH-FRAC-DEC",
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
    await db
      .delete(bossBattles)
      .where(and(eq(bossBattles.studentId, aaravId), eq(bossBattles.chapterId, "C")));
    await db.insert(bossBattles).values({
      id: `bos_preview_${viewportTag}`,
      studentId: aaravId,
      chapterId: "C",
      sessionId: "ses_01J00000000000000000000001",
      itemIds: ["itm_1", "itm_2", "itm_3", "itm_4", "itm_5", "itm_6", "itm_7", "itm_8"],
      correctN: 7,
      status: "defeated",
      createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
    });
    await page.goto(`${BASE_URL}/play`, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    await saveScreenshot(
      page,
      `play_states_${viewportTag}.png`,
      `Play Ready/Locked/Defeated States (${label})`,
    );

    // Boss Defeated end screen
    await page.getByTestId("boss-battle-btn-A").click();
    await page.waitForURL(/mode=boss/);
    for (let q = 0; q < 8; q++) {
      await submitBossFromDb(q === 2);
      await page
        .getByTestId("boss-inline-result")
        .or(page.getByTestId("summary-boss-defeated"))
        .waitFor({ state: "visible" });
      if (await page.getByTestId("boss-next-btn").isVisible()) {
        await page.getByTestId("boss-next-btn").click();
        await page.getByTestId("boss-inline-result").waitFor({ state: "hidden" });
      }
    }
    await page.getByTestId("summary-boss-defeated").waitFor({ state: "visible" });
    await saveScreenshot(
      page,
      `boss_end_defeated_${viewportTag}.png`,
      `Boss Defeated End Screen (${label})`,
    );

    // Boss Retreated end screen
    await db
      .delete(bossBattles)
      .where(and(eq(bossBattles.studentId, aaravId), eq(bossBattles.chapterId, "A")));
    await page.goto(`${BASE_URL}/session?conceptId=MATH-FRAC-PART&mode=boss`, {
      waitUntil: "networkidle",
    });
    for (let q = 0; q < 8; q++) {
      await submitBossFromDb(true);
      await page
        .getByTestId("boss-inline-result")
        .or(page.getByTestId("summary-boss-retreated"))
        .waitFor({ state: "visible" });
      if (await page.getByTestId("boss-next-btn").isVisible()) {
        await page.getByTestId("boss-next-btn").click();
        await page.getByTestId("boss-inline-result").waitFor({ state: "hidden" });
      }
    }
    await page.getByTestId("summary-boss-retreated").waitFor({ state: "visible" });
    await saveScreenshot(
      page,
      `boss_end_retreated_${viewportTag}.png`,
      `Boss Retreated End Screen (${label})`,
    );
  } finally {
    await db.delete(bossBattles).where(eq(bossBattles.studentId, aaravId));
    await db.delete(learningSessions).where(eq(learningSessions.studentId, aaravId));
    await db.delete(conceptBeliefs).where(eq(conceptBeliefs.studentId, aaravId));
    await db.delete(attempts).where(eq(attempts.studentId, aaravId));
    await db.delete(sparksLedger).where(eq(sparksLedger.studentId, aaravId));
    await db.delete(events).where(eq(events.studentId, aaravId));
  }

  await captureSessionStatesForViewport(page, viewportTag, label);
}

function gcdBigInt(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1n;
}

async function enterAndCheckFraction(page: Page, num: string, den: string) {
  for (const ch of num) {
    await page.getByRole("button", { name: ch, exact: true }).click();
  }
  await page.getByTestId("key-to-denom").click();
  for (const ch of den) {
    await page.getByRole("button", { name: ch, exact: true }).click();
  }
  await page.getByRole("button", { name: "Check", exact: true }).click();
}

async function readPartAnswer(page: Page): Promise<{ num: string; den: string }> {
  const cardText = await page.locator(".paper-on-white").first().innerText();
  const stripMatch = /divided into (\d+) equal parts\.?\s*Exactly (\d+) parts/i.exec(cardText);
  if (stripMatch) return { num: stripMatch[2]!, den: stripMatch[1]! };
  const holdsMatch = /holds (\d+) laddoos?\.?\s*Priya eats (\d+)/i.exec(cardText);
  if (holdsMatch) return { num: holdsMatch[2]!, den: holdsMatch[1]! };
  const gridMatch = /making (\d+) equal squares\.?\s*Exactly (\d+) squares/i.exec(cardText);
  if (gridMatch) return { num: gridMatch[2]!, den: gridMatch[1]! };
  throw new Error(`Could not derive answer from prompt: ${cardText}`);
}

async function captureSessionStatesForViewport(
  page: Page,
  viewportTag: "desktop_1440x900" | "mobile_390x844",
  label: string,
) {
  const aaravId = "stu_01J00000000000000000000003";
  const raviId = "stu_01J00000000000000000000008";
  const raviSeedSessionId = "ses_01J00000000000000000000002";
  const db = getDb();

  // 1. Not yet without misconception (9/1 on MATH-FRAC-PART)
  await page.goto(`${BASE_URL}/session?conceptId=MATH-FRAC-PART&mode=learn`, {
    waitUntil: "networkidle",
  });
  await enterAndCheckFraction(page, "9", "1");
  await page.getByTestId("feedback-not-yet").waitFor({ state: "visible" });
  await saveScreenshot(
    page,
    `state_not_yet_no_mc_${viewportTag}.png`,
    `Not yet without misconception (${label})`,
  );

  // 2. Worked example modal/card
  await page.getByTestId("not-yet-try-again-btn").click();
  await page.getByTestId("help-example-btn").click();
  await page.getByTestId("help-worked-example-card").waitFor({ state: "visible" });
  await saveScreenshot(
    page,
    `state_worked_example_${viewportTag}.png`,
    `Worked example (${label})`,
  );

  // 3. Not yet WITH misconception (MC-PART-RATIO: a / (b - a))
  await page.goto(`${BASE_URL}/session?conceptId=MATH-FRAC-PART&mode=learn`, {
    waitUntil: "networkidle",
  });
  const ansMc = await readPartAnswer(page);
  const mcNumRaw = BigInt(ansMc.num);
  const mcTotalRaw = BigInt(ansMc.den);
  const mcWrongDenRaw =
    mcTotalRaw - mcNumRaw === mcNumRaw ? mcTotalRaw - mcNumRaw + 1n : mcTotalRaw - mcNumRaw;
  const mcGcd = gcdBigInt(mcNumRaw, mcWrongDenRaw);
  await enterAndCheckFraction(page, String(mcNumRaw / mcGcd), String(mcWrongDenRaw / mcGcd));
  await page.getByTestId("feedback-not-yet").waitFor({ state: "visible" });
  await saveScreenshot(
    page,
    `state_not_yet_mc_${viewportTag}.png`,
    `Not yet with misconception (${label})`,
  );

  // 4. Not simplified on MATH-FRAC-SIMPLIFY
  await page.goto(`${BASE_URL}/session?conceptId=MATH-FRAC-SIMPLIFY&mode=learn`, {
    waitUntil: "networkidle",
  });
  const simplifyFrac = page
    .locator(".paper-on-white span[role='img'][aria-label*=' over ']")
    .first();
  const sMatch = /(\d+) over (\d+)/.exec((await simplifyFrac.getAttribute("aria-label")) ?? "");
  if (sMatch) {
    await enterAndCheckFraction(page, sMatch[1]!, sMatch[2]!);
    await page.getByTestId("feedback-not-simplified").waitFor({ state: "visible" });
    await saveScreenshot(
      page,
      `state_not_simplified_${viewportTag}.png`,
      `Not simplified (${label})`,
    );
  }

  // 5. Clarify (unparseable response state above AnswerPad)
  await page.goto(`${BASE_URL}/session?conceptId=MATH-FRAC-PART&mode=learn`, {
    waitUntil: "networkidle",
  });
  await page.route("**/api/v1/sessions/*/attempt", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        attemptId: "att_clarify_preview",
        outcome: "unparseable",
        misconceptionId: null,
        feedback: "I couldn't read that.",
        tryAgain: true,
        teachingAction: "ASK_CLARIFICATION",
        nextStep: null,
        sparksAwarded: 0,
        totalSparks: 10,
        sessionCompleted: false,
      }),
    });
  });
  await enterAndCheckFraction(page, "1", "2");
  await page.getByTestId("feedback-clarify").waitFor({ state: "visible" });
  await saveScreenshot(page, `state_clarify_${viewportTag}.png`, `Clarify unparseable (${label})`);
  await page.unroute("**/api/v1/sessions/*/attempt");

  // 6. Correct banner
  await page.goto(`${BASE_URL}/session?conceptId=MATH-FRAC-PART&mode=learn`, {
    waitUntil: "networkidle",
  });
  const partAnsCorrect = await readPartAnswer(page);
  await enterAndCheckFraction(page, partAnsCorrect.num, partAnsCorrect.den);
  await page.getByTestId("feedback-correct").waitFor({ state: "visible" });
  await saveScreenshot(page, `state_correct_${viewportTag}.png`, `Correct banner (${label})`);

  // 7. Escalation (R8 on MATH-FRAC-COMPARE)
  await page.goto(`${BASE_URL}/session?conceptId=MATH-FRAC-COMPARE&mode=learn`, {
    waitUntil: "networkidle",
  });
  const wrongCompare = async () => {
    const fracs = page.locator(".paper-on-white span[role='img'][aria-label*=' over ']");
    const m1 = /(\d+) over (\d+)/.exec((await fracs.nth(0).getAttribute("aria-label")) ?? "")!;
    const m2 = /(\d+) over (\d+)/.exec((await fracs.nth(1).getAttribute("aria-label")) ?? "")!;
    const left = BigInt(m1[1]!) * BigInt(m2[2]!);
    const right = BigInt(m2[1]!) * BigInt(m1[2]!);
    const wrongName = left < right ? "is greater than" : "is less than";
    await page.getByRole("button", { name: wrongName, exact: true }).click();
    await Promise.all([
      page.waitForResponse((res) => res.url().includes("/attempt") && res.status() === 200),
      page.getByRole("button", { name: "Check", exact: true }).click(),
    ]);
  };
  await wrongCompare();
  await page.getByTestId("feedback-not-yet").waitFor({ state: "visible" });
  await page.getByTestId("not-yet-try-again-btn").click();
  await page.getByTestId("feedback-not-yet").waitFor({ state: "hidden" });
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/attempt") && res.status() === 200),
    page.getByRole("button", { name: "Check", exact: true }).click(),
  ]);
  await page.waitForTimeout(100);
  await wrongCompare();
  await page.getByTestId("feedback-not-yet").waitFor({ state: "visible" });
  await page.getByTestId("not-yet-try-again-btn").click();
  await page.getByTestId("feedback-not-yet").waitFor({ state: "hidden" });
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/attempt") && res.status() === 200),
    page.getByRole("button", { name: "Check", exact: true }).click(),
  ]);
  await page.getByTestId("feedback-escalate").waitFor({ state: "visible" });
  await saveScreenshot(page, `state_escalation_${viewportTag}.png`, `Escalation R8 (${label})`);

  // 8. Session summary (reset Aarav cleanly first so 3-item streak completes cleanly)
  await db.delete(attempts).where(eq(attempts.studentId, aaravId));
  await db.delete(learningSessions).where(eq(learningSessions.studentId, aaravId));
  await db.delete(conceptBeliefs).where(eq(conceptBeliefs.studentId, aaravId));
  await db.delete(sparksLedger).where(eq(sparksLedger.studentId, aaravId));
  await db.delete(events).where(eq(events.studentId, aaravId));

  await page.goto(`${BASE_URL}/session?conceptId=MATH-FRAC-PART&mode=learn`, {
    waitUntil: "networkidle",
  });
  for (let i = 0; i < 8; i++) {
    if (await page.getByTestId("summary-session").isVisible()) break;
    const ans = await readPartAnswer(page);
    await enterAndCheckFraction(page, ans.num, ans.den);
    await page
      .getByTestId("feedback-correct")
      .or(page.getByTestId("celebrate-lit-up"))
      .or(page.getByTestId("summary-session"))
      .waitFor({ state: "visible" });
    if (await page.getByTestId("celebrate-lit-up").isVisible()) {
      await page.getByTestId("lit-up-keep-going-btn").click();
      await page.getByTestId("celebrate-lit-up").waitFor({ state: "hidden" });
    } else if (await page.getByTestId("correct-next-btn").isVisible()) {
      await page.getByTestId("correct-next-btn").click();
      await page.getByTestId("feedback-correct").waitFor({ state: "hidden" });
    }
  }
  await page.getByTestId("summary-session").waitFor({ state: "visible" });
  await saveScreenshot(page, `state_summary_${viewportTag}.png`, `Session Summary (${label})`);

  // 9. Lit up celebration with Comeback card (Ravi)
  try {
    await page.goto(`${BASE_URL}/profile`, { waitUntil: "networkidle" });
    await page.getByTestId("profile-sign-out-btn").click();
    await loginAs(page, "ravi", "222222");
    await page.goto(`${BASE_URL}/session?conceptId=MATH-FRAC-ADDUNLIKE&mode=learn`, {
      waitUntil: "networkidle",
    });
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
    const g = gcdBigInt(rawNum, rawDen);
    await enterAndCheckFraction(page, String(rawNum / g), String(rawDen / g));
    await page.getByTestId("celebrate-lit-up").waitFor({ state: "visible" });
    await page.waitForTimeout(750);
    await saveScreenshot(
      page,
      `state_lit_up_comeback_${viewportTag}.png`,
      `Lit up celebration with Comeback (${label})`,
      true,
    );
  } finally {
    await db.delete(attempts).where(eq(attempts.studentId, aaravId));
    await db.delete(learningSessions).where(eq(learningSessions.studentId, aaravId));
    await db.delete(conceptBeliefs).where(eq(conceptBeliefs.studentId, aaravId));
    await db.delete(sparksLedger).where(eq(sparksLedger.studentId, aaravId));
    await db.delete(events).where(eq(events.studentId, aaravId));
    await db.delete(comebackCards).where(eq(comebackCards.studentId, raviId));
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
}

async function captureAuthStatesForViewport(
  browser: Browser,
  viewport: { width: number; height: number },
  isMobile: boolean,
  viewportTag: "desktop_1440x900" | "mobile_390x844",
  label: string,
) {
  const ctx = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
    isMobile,
    hasTouch: isMobile,
  });
  try {
    const page = await ctx.newPage();

    // 1. Empty login
    await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    await saveScreenshot(page, `login_empty_${viewportTag}.png`, `Login Empty (${label})`);

    // 2. PIN half-entered with focus halo & caret
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "meera");
    await page.locator("#pin").focus();
    await page.keyboard.type("333");
    await page.waitForTimeout(300);
    await saveScreenshot(
      page,
      `login_pin_half_${viewportTag}.png`,
      `Login PIN Half-Entered (${label})`,
    );

    // 3. Wrong details (401 mocked so seed lockout state stays untouched)
    await page.fill("#pin", "999999");
    await page.route("**/api/v1/auth/student-login", async (route) => {
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ error: { code: "INVALID_CREDENTIALS", message: "Invalid" } }),
      });
    });
    await page.click("button[type='submit']");
    await page.waitForTimeout(300);
    await saveScreenshot(
      page,
      `login_wrong_details_${viewportTag}.png`,
      `Login Wrong Details (${label})`,
    );
    await page.unroute("**/api/v1/auth/student-login");

    // 4. Locked state (423 mocked)
    await page.route("**/api/v1/auth/student-login", async (route) => {
      await route.fulfill({
        status: 423,
        contentType: "application/json",
        body: JSON.stringify({ error: { code: "ACCOUNT_LOCKED", message: "Locked" } }),
      });
    });
    await page.click("button[type='submit']");
    await page.waitForTimeout(300);
    await saveScreenshot(page, `login_locked_${viewportTag}.png`, `Login Locked (${label})`);
    await page.unroute("**/api/v1/auth/student-login");

    // 5. Consent-pending screen (Kabir on /session where core consent gates session start)
    await loginAs(page, "kabir", "444444");
    await page.goto(`${BASE_URL}/session`, { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    await saveScreenshot(page, `consent_pending_${viewportTag}.png`, `Consent Pending (${label})`);
  } finally {
    await ctx.close();
  }
}

async function main() {
  if (process.argv.includes("--dev-ui")) {
    await captureDevUi();
    return;
  }

  console.log(`Starting standalone server on port ${PORT}...`);
  const serverProcess: ChildProcess = spawn("node", [".next/standalone/apps/web/server.js"], {
    cwd: path.resolve(process.cwd(), "apps/web"),
    env: {
      ...process.env,
      PORT: String(PORT),
      NODE_ENV: "production",
      PLAYWRIGHT_TEST: "1",
    },
    stdio: "inherit",
  });

  try {
    await waitForServer(`${BASE_URL}/api/v1/health`);
    console.log("Server healthy! Launching Playwright browser...");

    const browser: Browser = await chromium.launch({ headless: true });

    try {
      console.log("\n--- Capturing Desktop Viewports (1440x900) ---");
      const desktopContext = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 2,
      });
      const desktopPage = await desktopContext.newPage();
      await captureStudentRoutesForViewport(desktopPage, "desktop_1440x900", "Desktop 1440x900");
      await desktopContext.close();

      await captureAuthStatesForViewport(
        browser,
        { width: 1440, height: 900 },
        false,
        "desktop_1440x900",
        "Desktop 1440x900",
      );

      console.log("\n--- Capturing Mobile Viewports (390x844) ---");
      const mobileContext = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      });
      const mobilePage = await mobileContext.newPage();
      await captureStudentRoutesForViewport(mobilePage, "mobile_390x844", "Mobile 390x844");
      await mobileContext.close();

      await captureAuthStatesForViewport(
        browser,
        { width: 390, height: 844 },
        true,
        "mobile_390x844",
        "Mobile 390x844",
      );

      console.log("\nExact viewport screenshots captured successfully!");
    } finally {
      await browser.close();
    }
  } finally {
    serverProcess.kill("SIGTERM");
  }
}

main().catch((err) => {
  console.error("Error capturing screenshots:", err);
  process.exit(1);
});
