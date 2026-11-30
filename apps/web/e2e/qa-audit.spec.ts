import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { TEMPLATES, generateItem } from "@gaps/content";
import type { ItemViewDto, RichTextDto, StepDto, VisualSpecDto } from "@gaps/contracts";
import {
  and,
  attempts,
  bossBattles,
  closeSqlClients,
  comebackCards,
  conceptBeliefs,
  createStudentRepo,
  events,
  findOrCreateItemInstance,
  getDb,
  itemInstances,
  learningSessions,
  not,
  seedDatabase,
  sparksLedger,
  eq,
} from "@gaps/db";
import { createRng, makeId, type ConceptId } from "@gaps/domain";

const AARAV_ID = "stu_01J00000000000000000000003";
const RAVI_ID = "stu_01J00000000000000000000008";
const RAVI_SEED_SESSION_ID = "ses_01J00000000000000000000002";

const SEEDED_TEMPLATE_IDS = TEMPLATES.map((t) => t.id);

function gcdBigInt(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

function serializePlain(val: unknown): unknown {
  if (val === undefined) return undefined;
  return JSON.parse(
    JSON.stringify(val, (_key, inner) => (typeof inner === "bigint" ? inner.toString() : inner)),
  );
}

async function signIn(page: Page, username: string, pin: string, joinCode = "DEMO7A") {
  const res = await page.request.post("/api/v1/auth/student-login", {
    data: { joinCode, username, pin },
  });
  expect(res.status(), `Sign in failed for ${username}`).toBe(200);
}

async function resetAarav() {
  const db = getDb();
  await db.delete(comebackCards).where(eq(comebackCards.studentId, AARAV_ID));
  await db.delete(bossBattles).where(eq(bossBattles.studentId, AARAV_ID));
  await db.delete(attempts).where(eq(attempts.studentId, AARAV_ID));
  await db.delete(learningSessions).where(eq(learningSessions.studentId, AARAV_ID));
  await db.delete(conceptBeliefs).where(eq(conceptBeliefs.studentId, AARAV_ID));
  await db.delete(sparksLedger).where(eq(sparksLedger.studentId, AARAV_ID));
  await db.delete(events).where(eq(events.studentId, AARAV_ID));
}

async function restoreRavi() {
  const db = getDb();
  await db.delete(comebackCards).where(eq(comebackCards.studentId, RAVI_ID));
  await db.delete(sparksLedger).where(eq(sparksLedger.studentId, RAVI_ID));
  await db.delete(events).where(eq(events.studentId, RAVI_ID));
  await db
    .delete(attempts)
    .where(and(eq(attempts.studentId, RAVI_ID), not(eq(attempts.sessionId, RAVI_SEED_SESSION_ID))));
  await db
    .delete(learningSessions)
    .where(
      and(
        eq(learningSessions.studentId, RAVI_ID),
        not(eq(learningSessions.id, RAVI_SEED_SESSION_ID)),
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
        eq(conceptBeliefs.studentId, RAVI_ID),
        eq(conceptBeliefs.conceptId, "MATH-FRAC-ADDUNLIKE"),
      ),
    );
}

async function assertNoSeriousOrCriticalAxe(page: Page, contextLabel: string) {
  const results = await new AxeBuilder({ page }).analyze();
  const severe = results.violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical",
  );
  const summary = severe
    .map(
      (v) =>
        `[${v.impact}] ${v.id}: ${v.help}\n` +
        v.nodes.map((n) => `  - target=${JSON.stringify(n.target)} html=${n.html}`).join("\n"),
    )
    .join("\n");
  expect(severe, `Axe serious/critical violations on ${contextLabel}:\n${summary}`).toEqual([]);
}

interface TargetViolation {
  tag: string;
  text: string;
  width: number;
  height: number;
}

async function assertInteractiveTargetsMin44(page: Page, contextLabel: string) {
  const violations = await page.evaluate((): TargetViolation[] => {
    const out: TargetViolation[] = [];
    const selector = [
      "button",
      "a[href]",
      "input:not([type='hidden'])",
      "select",
      "textarea",
      "[role='button']",
      "[role='link']",
      "[role='tab']",
      "[role='radio']",
      "[role='menuitem']",
      "[role='slider']",
    ].join(", ");

    const candidates = Array.from(document.querySelectorAll<HTMLElement>(selector));
    for (const el of candidates) {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
        continue;
      }
      if (el.closest("[aria-hidden='true']")) continue;
      if (el.classList.contains("sr-only")) continue;

      let measureEl: HTMLElement = el;
      if (el.tagName === "INPUT" && (el as HTMLInputElement).type === "checkbox") {
        const enclosingLabel = el.closest("label");
        if (enclosingLabel instanceof HTMLElement) {
          measureEl = enclosingLabel;
        }
      }

      // Skip inline links embedded directly inside body prose paragraphs
      if (el.tagName === "A" && el.closest("p")) {
        continue;
      }

      const rect = measureEl.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;

      // SVG-internal clickable elements cannot be measured like HTML boxes if purely graphical,
      // but GapMap desktop node <g role="button"> still reports accurate getBoundingClientRect().
      if (rect.width < 43.5 || rect.height < 43.5) {
        out.push({
          tag: `${el.tagName.toLowerCase()}${el.dataset.testid ? `[data-testid=${el.dataset.testid}]` : ""}`,
          text: (el.getAttribute("aria-label") || el.innerText || "").trim().slice(0, 60),
          width: Math.round(rect.width * 10) / 10,
          height: Math.round(rect.height * 10) / 10,
        });
      }
    }
    return out;
  });

  expect(
    violations,
    `Interactive target < 44x44 on ${contextLabel}: ${JSON.stringify(violations)}`,
  ).toEqual([]);
}

async function readPartAnswer(page: Page): Promise<{ num: string; den: string }> {
  const promptText = await page.locator(".paper-on-white").first().innerText();
  const fractionBars = page.locator("div[role='img'][aria-label*='Fraction bar:']");
  const areaModels = page.locator("div[role='img'][aria-label*='Area model grid:']");
  const collectionMatch = /out of (\d+) .*are shaded \(highlighted: (\d+)\)/i.exec(promptText);

  if ((await fractionBars.count()) > 0) {
    const label = (await fractionBars.first().getAttribute("aria-label")) ?? "";
    const match = /(\d+) out of (\d+)/.exec(label);
    if (match) return { num: match[1]!, den: match[2]! };
  }
  if ((await areaModels.count()) > 0) {
    const label = (await areaModels.first().getAttribute("aria-label")) ?? "";
    const match = /(\d+) out of (\d+)/.exec(label);
    if (match) return { num: match[1]!, den: match[2]! };
  }
  if (collectionMatch) {
    return { num: collectionMatch[2]!, den: collectionMatch[1]! };
  }
  const gridMatch = /making (\d+) equal squares.*?(\d+) squares/i.exec(promptText);
  if (gridMatch) {
    return { num: gridMatch[2]!, den: gridMatch[1]! };
  }
  const holdsMatch = /holds (\d+) .*?(\d+) of them/i.exec(promptText);
  if (holdsMatch) {
    return { num: holdsMatch[2]!, den: holdsMatch[1]! };
  }
  const stripMatch = /divided into (\d+) equal parts.*?(\d+) parts are shaded/i.exec(promptText);
  if (stripMatch) {
    return { num: stripMatch[2]!, den: stripMatch[1]! };
  }
  throw new Error(`Could not extract part fraction answer from prompt: ${promptText}`);
}

async function openInteractiveLesson(page: Page, lessonId: string, widgetTestId: string) {
  await page.goto(`/lesson/${lessonId}`);
  const exploreBtn = page.getByRole("button", { name: "Explore", exact: true }).first();
  const widget = page.getByTestId(widgetTestId);
  await exploreBtn.or(widget).first().waitFor({ state: "visible", timeout: 15000 });
  if (await exploreBtn.isVisible().catch(() => false)) {
    await exploreBtn.click();
  }
  await widget.waitFor({ state: "visible", timeout: 15000 });
}

async function enterAndCheckFraction(page: Page, num: string, den: string) {
  for (const ch of num) {
    await page.getByRole("button", { name: ch, exact: true }).click();
  }
  await page.getByTestId("key-to-denom").click();
  for (const ch of den) {
    await page.getByRole("button", { name: ch, exact: true }).click();
  }
  const checkBtn = page.getByRole("button", { name: "Check", exact: true });
  await expect(checkBtn).toBeEnabled();
  await checkBtn.click();
}

async function createDeterministicTemplateSession(
  studentId: string,
  templateId: string,
  seed = 12345,
): Promise<{ sessionId: string; itemInstanceId: string; step: StepDto }> {
  const template = TEMPLATES.find((t) => t.id === templateId);
  if (!template) throw new Error(`Template not found: ${templateId}`);

  const gen = generateItem(template, seed);
  const db = getDb();
  const rng = createRng(seed ^ Date.now());
  const itemInstanceId = makeId("itemInstance", Date.now(), rng);

  const createdItem = await findOrCreateItemInstance(db, {
    id: itemInstanceId,
    templateId: template.id,
    templateVersion: template.version,
    seed,
    conceptId: template.conceptId,
    prompt: serializePlain(gen.prompt),
    answer: serializePlain(gen.answer),
    misconceptionAnswers: serializePlain(gen.misconceptions) as Record<string, unknown>,
    hints: serializePlain(gen.hints),
    workedExample: serializePlain(gen.workedExample),
    visual: serializePlain(gen.visual) ?? null,
  });

  const step: StepDto = {
    kind: "item",
    stepSeq: 1,
    context: "learn",
    item: {
      id: createdItem.id,
      conceptId: template.conceptId as ConceptId,
      prompt: createdItem.prompt as RichTextDto,
      input: serializePlain(gen.input) as ItemViewDto["input"],
      visual: (createdItem.visual as VisualSpecDto) ?? undefined,
    },
    help: ["hint", "explain", "worked_example"],
  };

  const repo = createStudentRepo(studentId, db);
  await repo.abandonActiveSessions();
  const sessionId = makeId("session", Date.now(), rng);
  await repo.createSession({
    id: sessionId,
    mode: "learn",
    focusConceptId: template.conceptId,
    status: "active",
    budgetS: 900,
    stepSeq: 1,
    currentStep: serializePlain(step) as Record<string, unknown>,
    counters: { completedSteps: 0, correctN: 0 },
  });

  return { sessionId, itemInstanceId: createdItem.id, step };
}

test.describe("QA, Accessibility, Performance & Visual Regression Audit", () => {
  test.beforeAll(async () => {
    await seedDatabase();
  });

  test.afterAll(async () => {
    await resetAarav();
    await restoreRavi();
    await seedDatabase();
    await closeSqlClients();
  });

  test("QA1a: Axe serious/critical = 0 across login, consent pending, Home x3, Learn, Widgets, GapMap+Sheet, Play, and Solve", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120000);
    const isDesktop = testInfo.project.name === "Desktop Chrome";
    await page.setViewportSize(
      isDesktop ? { width: 1440, height: 900 } : { width: 390, height: 844 },
    );

    // 1. Login: empty, PIN half-entered, wrong credentials, locked
    await page.goto("/login?tab=class");
    await page.locator("#joinCode").waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "Login empty");

    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "meera");
    await page.locator("#pin").focus();
    await page.keyboard.type("333");
    await assertNoSeriousOrCriticalAxe(page, "Login PIN half-entered");

    await page.fill("#pin", "999999");
    await page.route("**/api/v1/auth/student-login", async (route) => {
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ error: { code: "INVALID_CREDENTIALS", message: "Invalid" } }),
      });
    });
    await page.click("button[type='submit']");
    await page.locator("[role='alert']").first().waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "Login wrong credentials");
    await page.unroute("**/api/v1/auth/student-login");

    await page.route("**/api/v1/auth/student-login", async (route) => {
      await route.fulfill({
        status: 423,
        contentType: "application/json",
        body: JSON.stringify({ error: { code: "ACCOUNT_LOCKED", message: "Locked" } }),
      });
    });
    await page.click("button[type='submit']");
    await page.waitForTimeout(200);
    await assertNoSeriousOrCriticalAxe(page, "Login locked");
    await page.unroute("**/api/v1/auth/student-login");

    // 2. Consent pending screen (Kabir)
    await signIn(page, "kabir", "444444");
    await page.goto("/session");
    await page.getByRole("heading", { name: "Almost ready!" }).waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "Consent pending screen (Kabir)");

    // 3. Home x3 demo students (Asha, Ravi, Meera)
    await signIn(page, "asha", "111111");
    await page.goto("/home");
    await page
      .getByText(/This week/i)
      .first()
      .waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "Home Asha (first visit)");

    await signIn(page, "ravi", "222222");
    await page.goto("/home");
    await page
      .getByText(/This week/i)
      .first()
      .waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "Home Ravi (developing)");

    // 4. World ConceptMap + Sheet open (Ravi)
    await page.goto("/worlds");
    await page.locator("[data-testid^='world-card-'] a").first().click();
    await page.getByTestId("world-concept-map").waitFor({ state: "visible" });
    const nodeSelector = "[data-testid='concept-node-MATH-FRAC-ADDUNLIKE']:visible";
    await page.locator(nodeSelector).first().waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "World ConceptMap (no sheet)");
    await page.locator(nodeSelector).first().click();
    await page.getByRole("dialog").waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "World ConceptMap with Sheet open");

    // 5. Meera: Home, Worlds, Worlds/New, My Map, Interactive lessons, Play, Solve
    await signIn(page, "meera", "333333");
    await page.goto("/home");
    await page
      .getByText(/This week/i)
      .first()
      .waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "Home Meera (experienced)");

    await page.goto("/worlds");
    await page.locator("[data-testid^='world-card-']").first().waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "Worlds list");

    await page.goto("/worlds/new");
    await page.getByTestId("new-world-browse").waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "Worlds new catalog");

    await page.goto("/map");
    await page.getByTestId("my-map-canvas").waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "My Map");

    await openInteractiveLesson(page, "lesson-maths-frac-part-1", "fraction-slicer-widget");
    await assertNoSeriousOrCriticalAxe(page, "Interactive Lesson Fraction Slicer");

    await openInteractiveLesson(page, "lesson-sci-circuits-1", "circuit-workbench-widget");
    await assertNoSeriousOrCriticalAxe(page, "Interactive Lesson Circuit Workbench");

    await page.goto("/play");
    await page.getByTestId("play-quest-card").waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "Play screen");

    await page.goto("/solve");
    await page.locator("#solve-input").waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "Solve guided empty");
    await page.fill("#solve-input", "How do I add 1/3 and 1/4?");
    await page.getByRole("button", { name: "Help me start", exact: true }).click();
    await page
      .getByRole("button", { name: "Try one like it", exact: true })
      .waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "Solve guided result");
  });

  test("QA1b: Axe serious/critical = 0 across Session item, all feedback states, help cards, lit up, summary, and Boss states", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120000);
    const isDesktop = testInfo.project.name === "Desktop Chrome";
    await page.setViewportSize(
      isDesktop ? { width: 1440, height: 900 } : { width: 390, height: 844 },
    );

    await resetAarav();
    await signIn(page, "aarav", "121212");

    // 1. Item + Another way explanation + Worked example + Not yet (no MC)
    await page.goto("/session?conceptId=MATH-FRAC-PART&mode=learn");
    await page.getByRole("button", { name: "Check", exact: true }).waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "Session item MATH-FRAC-PART");

    await page.getByTestId("help-another-way-btn").click();
    const firstMenuItem = page.locator("[role='menuitem']").first();
    await firstMenuItem.waitFor({ state: "visible" });
    await firstMenuItem.click();
    await page.getByTestId("help-explanation-card").waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "Session help.explanation");

    await page.getByTestId("help-example-btn").click();
    await page.getByTestId("help-worked-example-card").waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "Session help.worked_example");

    await enterAndCheckFraction(page, "9", "1");
    await page.getByTestId("feedback-not-yet").waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "Session feedback.not_yet (no misconception)");

    // 2. Not yet WITH misconception (MC-PART-RATIO: a / (b - a))
    await page.goto("/session?conceptId=MATH-FRAC-PART&mode=learn");
    const partAns = await readPartAnswer(page);
    const mcNumRaw = BigInt(partAns.num);
    const mcDenRaw = BigInt(partAns.den);
    let mcWrongDenRaw =
      mcDenRaw - mcNumRaw === mcNumRaw ? mcDenRaw - mcNumRaw + 1n : mcDenRaw - mcNumRaw;
    if (mcWrongDenRaw <= 0n || mcWrongDenRaw === mcDenRaw) {
      mcWrongDenRaw = mcDenRaw + 1n;
    }
    const mcGcd = gcdBigInt(mcNumRaw, mcWrongDenRaw);
    await enterAndCheckFraction(page, String(mcNumRaw / mcGcd), String(mcWrongDenRaw / mcGcd));
    await page.getByTestId("feedback-not-yet").waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "Session feedback.not_yet (misconception)");

    // 3. Not simplified
    await page.goto("/session?conceptId=MATH-FRAC-SIMPLIFY&mode=learn");
    const simplifyFrac = page
      .locator(".paper-on-white span[role='img'][aria-label*=' over ']")
      .first();
    const sMatch = /(\d+) over (\d+)/.exec((await simplifyFrac.getAttribute("aria-label")) ?? "");
    if (sMatch) {
      await enterAndCheckFraction(page, sMatch[1]!, sMatch[2]!);
      await page.getByTestId("feedback-not-simplified").waitFor({ state: "visible" });
      await assertNoSeriousOrCriticalAxe(page, "Session feedback.not_simplified");
    }

    // 4. Clarify (unparseable mock response matching client/contract)
    await page.goto("/session?conceptId=MATH-FRAC-PART&mode=learn");
    await page.route("**/api/v1/sessions/*/attempt", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          attemptId: "att_qa_clarify",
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
    await assertNoSeriousOrCriticalAxe(page, "Session feedback.clarify");
    await page.unroute("**/api/v1/sessions/*/attempt");

    // 5. Correct banner
    await page.goto("/session?conceptId=MATH-FRAC-PART&mode=learn");
    const correctAns = await readPartAnswer(page);
    await enterAndCheckFraction(page, correctAns.num, correctAns.den);
    await page.getByTestId("feedback-correct").waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "Session feedback.correct");

    // 6. Escalate (R8 after repeated incorrect attempts on MATH-FRAC-COMPARE with demonstrated prereq)
    await getDb()
      .insert(conceptBeliefs)
      .values({
        studentId: AARAV_ID,
        conceptId: "MATH-FRAC-EQUIV",
        status: "demonstrated",
        estimate: "0.9000",
        reliability: "supported",
        independentN: 3,
        independentCorrectN: 3,
        demonstratedAt: new Date(),
        lastEvidenceAt: new Date(),
        activeMisconceptionIds: [],
        policyVersion: "rules-1.0",
        version: 1,
      })
      .onConflictDoUpdate({
        target: [conceptBeliefs.studentId, conceptBeliefs.conceptId],
        set: {
          status: "demonstrated",
          estimate: "0.9000",
          reliability: "supported",
          independentN: 3,
          independentCorrectN: 3,
          demonstratedAt: new Date(),
          lastEvidenceAt: new Date(),
        },
      });
    await page.goto("/session?conceptId=MATH-FRAC-COMPARE&mode=learn");
    const submitWrongCompare = async () => {
      const fracs = page.locator(".paper-on-white span[role='img'][aria-label*=' over ']");
      const m1 = /(\d+) over (\d+)/.exec((await fracs.nth(0).getAttribute("aria-label")) ?? "")!;
      const m2 = /(\d+) over (\d+)/.exec((await fracs.nth(1).getAttribute("aria-label")) ?? "")!;
      const left = BigInt(m1[1]!) * BigInt(m2[2]!);
      const right = BigInt(m2[1]!) * BigInt(m1[2]!);
      const wrongLabel = left < right ? "is greater than" : "is less than";
      await page.getByRole("button", { name: wrongLabel, exact: true }).click();
      await Promise.all([
        page.waitForResponse((res) => res.url().includes("/attempt") && res.status() === 200),
        page.getByRole("button", { name: "Check", exact: true }).click(),
      ]);
    };
    await submitWrongCompare();
    await page.getByTestId("feedback-not-yet").waitFor({ state: "visible" });
    await page.getByTestId("not-yet-try-again-btn").click();
    await page.getByTestId("feedback-not-yet").waitFor({ state: "hidden" });
    await Promise.all([
      page.waitForResponse((res) => res.url().includes("/attempt") && res.status() === 200),
      page.getByRole("button", { name: "Check", exact: true }).click(),
    ]);
    await page.getByTestId("help-worked-example-card").waitFor({ state: "visible" });
    await page.getByRole("button", { name: "Got it — try one", exact: true }).click();
    await page.getByRole("button", { name: "Check", exact: true }).waitFor({ state: "visible" });
    await submitWrongCompare();
    await page.getByTestId("feedback-not-yet").waitFor({ state: "visible" });
    await page.getByTestId("not-yet-try-again-btn").click();
    await page.getByTestId("feedback-not-yet").waitFor({ state: "hidden" });
    await Promise.all([
      page.waitForResponse((res) => res.url().includes("/attempt") && res.status() === 200),
      page.getByRole("button", { name: "Check", exact: true }).click(),
    ]);
    await page.getByTestId("feedback-escalate").waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "Session feedback.escalate");

    // 7. Session summary (Aarav fresh 3-item streak)
    await resetAarav();
    await signIn(page, "aarav", "121212");
    await page.goto("/session?conceptId=MATH-FRAC-PART&mode=learn");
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
        await assertNoSeriousOrCriticalAxe(page, "Session celebrate.lit_up");
        await page.getByTestId("lit-up-keep-going-btn").click();
        await page.getByTestId("celebrate-lit-up").waitFor({ state: "hidden" });
      } else if (await page.getByTestId("correct-next-btn").isVisible()) {
        await page.getByTestId("correct-next-btn").click();
        await page.getByTestId("feedback-correct").waitFor({ state: "hidden" });
      }
    }
    await page.getByTestId("summary-session").waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "Session summary.session");

    // 8. Comeback card inside celebrate.lit_up (Ravi completing developing -> demonstrated)
    await restoreRavi();
    try {
      await signIn(page, "ravi", "222222");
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
      const g = gcdBigInt(rawNum, rawDen);
      await enterAndCheckFraction(page, String(rawNum / g), String(rawDen / g));
      await page.getByTestId("celebrate-lit-up").waitFor({ state: "visible" });
      await page.getByTestId("card-comeback").waitFor({ state: "visible" });
      await assertNoSeriousOrCriticalAxe(page, "Session celebrate.lit_up with comebackCard");
    } finally {
      await restoreRavi();
    }

    // 9. Boss item + Boss exit modal + Boss defeated + Boss retreated
    const db = getDb();
    await resetAarav();
    for (const cid of ["MATH-FRAC-PART", "MATH-FRAC-NUMLINE", "MATH-NUM-HCF", "MATH-FRAC-EQUIV"]) {
      await db.insert(conceptBeliefs).values({
        studentId: AARAV_ID,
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
    await signIn(page, "aarav", "121212");
    await page.goto("/session?conceptId=MATH-FRAC-PART&mode=boss");
    await page.getByTestId("boss-hp-bar").waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "Boss item");

    // Boss exit confirmation modal
    await page.getByRole("button", { name: "Exit", exact: true }).click();
    await page.getByTestId("boss-exit-confirm").waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "Boss exit confirmation modal");
    await page.getByRole("button", { name: "Stay", exact: true }).click();
    await page.getByTestId("boss-exit-confirm").waitFor({ state: "hidden" });

    const submitBossFromDb = async (forceWrong: boolean) => {
      await page.waitForURL(/sessionId=ses_/, { timeout: 10000 });
      await page.getByRole("button", { name: "Check", exact: true }).waitFor({ state: "visible" });
      const sessionId = new URL(page.url()).searchParams.get("sessionId")!;
      const [sess] = await db
        .select({ currentStep: learningSessions.currentStep })
        .from(learningSessions)
        .where(eq(learningSessions.id, sessionId));
      const step = sess?.currentStep as { item?: { id: string; input?: { kind?: string } } } | null;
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
        await clickDigits(forceWrong ? "999" : String(ans.value ?? "1"));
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
        if (forceWrong) {
          await clickDigits("99");
          await page.getByTestId("key-to-denom").click();
          await clickDigits("7");
        } else if (ans.form === "mixed" || inputKind === "mixed") {
          const mixedBtn = page.getByRole("button", { name: "Mixed number", exact: true });
          if (await mixedBtn.isVisible()) {
            if ((await mixedBtn.getAttribute("aria-pressed")) !== "true") await mixedBtn.click();
          }
          await clickDigits(String(n / d));
          await page.getByTestId("key-to-denom").click();
          await clickDigits(String((n < 0n ? -n : n) % d));
          await page.getByTestId("key-to-denom").click();
          await clickDigits(String(d));
        } else {
          await clickDigits(String(n));
          await page.getByTestId("key-to-denom").click();
          await clickDigits(String(d));
        }
      }
      await page.getByRole("button", { name: "Check", exact: true }).click();
    };

    for (let q = 0; q < 8; q++) {
      await submitBossFromDb(false);
      await page
        .getByTestId("boss-inline-result")
        .or(page.getByTestId("summary-boss-defeated"))
        .waitFor({ state: "visible" });
      if (await page.getByTestId("summary-boss-defeated").isVisible()) break;
      await page.getByTestId("boss-next-btn").click();
    }
    await page.getByTestId("summary-boss-defeated").waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "Boss defeated end screen");

    await db
      .delete(bossBattles)
      .where(and(eq(bossBattles.studentId, AARAV_ID), eq(bossBattles.unitId, "A")));
    await page.goto("/session?conceptId=MATH-FRAC-PART&mode=boss");
    for (let q = 0; q < 8; q++) {
      await submitBossFromDb(q >= 3);
      await page
        .getByTestId("boss-inline-result")
        .or(page.getByTestId("summary-boss-retreated"))
        .waitFor({ state: "visible" });
      if (await page.getByTestId("summary-boss-retreated").isVisible()) break;
      await page.getByTestId("boss-next-btn").click();
    }
    await page.getByTestId("summary-boss-retreated").waitFor({ state: "visible" });
    await assertNoSeriousOrCriticalAxe(page, "Boss retreated end screen");

    await resetAarav();
  });

  test("QA2a: Targets >= 44x44px, 320px zero horizontal scroll, 200% text zoom, and safe-area insets", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120000);
    const isDesktop = testInfo.project.name === "Desktop Chrome";
    await page.setViewportSize(
      isDesktop ? { width: 1440, height: 900 } : { width: 390, height: 844 },
    );

    // Check interactive targets across main screens
    await page.goto("/login?tab=class");
    await page.locator("#joinCode").waitFor({ state: "visible" });
    await assertInteractiveTargetsMin44(page, "Login");

    await signIn(page, "meera", "333333");
    await page.goto("/home");
    await page
      .getByText(/This week/i)
      .first()
      .waitFor({ state: "visible" });
    await assertInteractiveTargetsMin44(page, "/home");

    for (const route of ["/worlds", "/worlds/new", "/map", "/play", "/solve", "/profile"]) {
      await page.goto(route);
      await page.getByRole("heading", { level: 1 }).waitFor({ state: "visible" });
      await assertInteractiveTargetsMin44(page, route);
    }

    await page.goto("/worlds");
    await page.locator("[data-testid^='world-card-'] a").first().click();
    await page.getByTestId("world-concept-map").waitFor({ state: "visible" });
    const meeraWorldUrl = new URL(page.url()).pathname;
    await assertInteractiveTargetsMin44(page, "/worlds/[worldId]");

    await openInteractiveLesson(page, "lesson-maths-frac-part-1", "fraction-slicer-widget");
    await assertInteractiveTargetsMin44(page, "Fraction Slicer lesson");

    await openInteractiveLesson(page, "lesson-sci-circuits-1", "circuit-workbench-widget");
    await assertInteractiveTargetsMin44(page, "Circuit Workbench lesson");

    await resetAarav();
    await signIn(page, "aarav", "121212");
    await page.goto("/session?conceptId=MATH-FRAC-PART&mode=learn");
    await page.getByRole("button", { name: "Check", exact: true }).waitFor({ state: "visible" });
    await assertInteractiveTargetsMin44(page, "Session item");

    // Verify Safe Area viewport-fit=cover + env(safe-area-inset-bottom) in loaded stylesheets
    if (!isDesktop) {
      await page.goto("/home");
      await page.getByTestId("mobile-bottom-nav").waitFor({ state: "visible" });
      const safeAreaSupport = await page.evaluate(() => {
        const meta = document.querySelector("meta[name='viewport']")?.getAttribute("content") ?? "";
        const hasViewportFitCover = meta.includes("viewport-fit=cover");
        let cssHasSafeArea = false;
        for (const sheet of Array.from(document.styleSheets)) {
          try {
            for (const rule of Array.from(sheet.cssRules)) {
              if (rule.cssText.includes("safe-area-inset-bottom")) {
                cssHasSafeArea = true;
                break;
              }
            }
          } catch {
            // Cross-origin stylesheet ignored
          }
          if (cssHasSafeArea) break;
        }
        return { hasViewportFitCover, cssHasSafeArea };
      });
      expect(safeAreaSupport.hasViewportFitCover).toBe(true);
      expect(safeAreaSupport.cssHasSafeArea).toBe(true);
    }

    // Verify 320px width has zero horizontal scroll on all student screens
    await page.setViewportSize({ width: 320, height: 640 });
    await signIn(page, "meera", "333333");
    for (const route of [
      "/login",
      "/home",
      "/worlds",
      "/worlds/new",
      meeraWorldUrl,
      "/map",
      "/play",
      "/solve",
      "/profile",
      "/lesson/lesson-maths-frac-part-1",
    ]) {
      await page.goto(route);
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(
        overflow.scrollWidth,
        `Horizontal overflow at 320px on ${route}: scrollWidth=${overflow.scrollWidth} > ${overflow.innerWidth}`,
      ).toBeLessThanOrEqual(overflow.innerWidth);
    }

    await signIn(page, "aarav", "121212");
    await page.goto("/session?conceptId=MATH-FRAC-PART&mode=learn");
    await page.getByRole("button", { name: "Check", exact: true }).waitFor({ state: "visible" });
    const sessionOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(sessionOverflow.scrollWidth).toBeLessThanOrEqual(sessionOverflow.innerWidth);

    // Verify 200% text zoom loses no buttons/headings and does not overflow horizontally
    await page.setViewportSize(
      isDesktop ? { width: 1440, height: 900 } : { width: 390, height: 844 },
    );
    await signIn(page, "meera", "333333");
    for (const route of ["/home", "/worlds", "/map", "/play", "/solve"]) {
      await page.goto(route);
      await page.waitForLoadState("networkidle");
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "200%";
      });
      await page.waitForTimeout(100);
      const zoomAudit = await page.evaluate(() => {
        const heading = document.querySelector("main h1, main h2");
        const rect = heading?.getBoundingClientRect();
        return {
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          headingVisible: Boolean(rect && rect.width > 0 && rect.height > 0),
        };
      });
      expect(zoomAudit.headingVisible, `Heading disappeared at 200% zoom on ${route}`).toBe(true);
      expect(
        zoomAudit.scrollWidth,
        `200% text zoom overflow on ${route}: ${zoomAudit.scrollWidth} > ${zoomAudit.innerWidth}`,
      ).toBeLessThanOrEqual(zoomAudit.innerWidth);
    }
    await resetAarav();
  });

  test("QA2b: Check button visible without scrolling at 390x844 on EVERY seeded template", async ({
    page,
  }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width: 390, height: 844 });
    await resetAarav();
    await signIn(page, "aarav", "121212");

    const failures: string[] = [];
    for (const templateId of SEEDED_TEMPLATE_IDS) {
      const { sessionId } = await createDeterministicTemplateSession(AARAV_ID, templateId, 12345);
      await page.goto(`/session?sessionId=${sessionId}`);
      const checkBtn = page.getByRole("button", { name: "Check", exact: true });
      await checkBtn.waitFor({ state: "visible", timeout: 10000 });
      await page.evaluate(() => window.scrollTo(0, 0));
      const box = await checkBtn.boundingBox();
      if (!box || box.y < 0 || box.y + box.height > 844) {
        failures.push(
          `${templateId}: Check box=${box ? `${Math.round(box.y)}+${Math.round(box.height)}=${Math.round(box.y + box.height)}` : "null"} > 844`,
        );
      }
    }

    await resetAarav();
    expect(
      failures,
      `Seeded templates where Check is not visible at 390x844 without scrolling:\n${failures.join("\n")}`,
    ).toEqual([]);
  });

  test("QA3: Focus ring, focus trap + restore (GapMap Sheet & Boss Exit modal), SR semantics, aria-live, reduced motion", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120000);
    const isDesktop = testInfo.project.name === "Desktop Chrome";
    await page.setViewportSize(
      isDesktop ? { width: 1440, height: 900 } : { width: 390, height: 844 },
    );

    // 1. Focus ring visibility check on /login
    await page.goto("/login?tab=class");
    await page.locator("#joinCode").waitFor({ state: "visible" });
    await page.keyboard.press("Tab");
    const focusedRing = await page.evaluate(() => {
      const el = document.activeElement;
      if (!(el instanceof HTMLElement)) return null;
      const st = window.getComputedStyle(el);
      return {
        tag: el.tagName,
        outlineStyle: st.outlineStyle,
        outlineWidth: st.outlineWidth,
        boxShadow: st.boxShadow,
      };
    });
    expect(focusedRing).not.toBeNull();
    expect(focusedRing!.outlineStyle).not.toBe("none");

    // 2. World ConceptMap Sheet focus trap & focus return
    await signIn(page, "ravi", "222222");
    await page.goto("/worlds");
    await page.locator("[data-testid^='world-card-'] a").first().click();
    await page.getByTestId("world-concept-map").waitFor({ state: "visible" });
    const triggerNode = page
      .locator("[data-testid='concept-node-MATH-FRAC-ADDUNLIKE']:visible")
      .first();
    await triggerNode.waitFor({ state: "visible" });
    await triggerNode.focus();
    await triggerNode.press("Enter");
    const dialog = page.getByRole("dialog");
    await dialog.waitFor({ state: "visible" });

    // Tab several times inside sheet and ensure focus stays within dialog
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("Tab");
      const inDialog = await page.evaluate(() =>
        Boolean(document.activeElement?.closest("[role='dialog']")),
      );
      expect(inDialog, `Tab ${i} escaped GapMap Sheet dialog`).toBe(true);
    }
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await expect(triggerNode).toBeFocused();

    // 3. Boss Exit modal focus trap & focus return
    await resetAarav();
    const db = getDb();
    for (const cid of ["MATH-FRAC-PART", "MATH-FRAC-NUMLINE", "MATH-NUM-HCF", "MATH-FRAC-EQUIV"]) {
      await db.insert(conceptBeliefs).values({
        studentId: AARAV_ID,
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
    await signIn(page, "aarav", "121212");
    await page.goto("/session?conceptId=MATH-FRAC-PART&mode=boss");
    await page.getByTestId("boss-hp-bar").waitFor({ state: "visible" });
    const exitBtn = page.getByRole("button", { name: "Exit", exact: true });
    await exitBtn.focus();
    await exitBtn.click();
    const exitModal = page.getByTestId("boss-exit-confirm");
    await exitModal.waitFor({ state: "visible" });
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press("Tab");
      const inModal = await page.evaluate(() =>
        Boolean(document.activeElement?.closest("[data-testid='boss-exit-confirm']")),
      );
      expect(inModal, `Tab ${i} escaped Boss Exit modal`).toBe(true);
    }
    await page.keyboard.press("Escape");
    await exitModal.waitFor({ state: "hidden" });
    await expect(exitBtn).toBeFocused();

    // 4. Screen reader semantics: Frac "n over d", standalone StatusIcon label, decorative SVG aria-hidden, AnswerPad aria-live across modes
    const { sessionId: equivSesId } = await createDeterministicTemplateSession(
      AARAV_ID,
      "MATH-FRAC-COMPARE/like-denominators",
      12345,
    );
    await page.goto(`/session?sessionId=${equivSesId}`);
    await page.getByTestId("answer-pad").waitFor({ state: "visible" });
    const srChecks = await page.evaluate(() => {
      const fracEls = Array.from(
        document.querySelectorAll("span[role='img'][aria-label*=' over ']"),
      );
      const liveRegions = Array.from(document.querySelectorAll("[aria-live='polite']"));
      const svgsWithoutHiddenOrRole = Array.from(document.querySelectorAll("svg")).filter((svg) => {
        if (svg.getAttribute("aria-hidden") === "true") return false;
        if (svg.closest("[aria-hidden='true']")) return false;
        if (svg.getAttribute("role") === "img" && svg.getAttribute("aria-label")) return false;
        return true;
      });
      return {
        fracCount: fracEls.length,
        liveCount: liveRegions.length,
        unlabeledSvgs: svgsWithoutHiddenOrRole.length,
      };
    });
    expect(srChecks.fracCount).toBeGreaterThanOrEqual(2);
    expect(srChecks.liveCount).toBeGreaterThanOrEqual(1);
    expect(srChecks.unlabeledSvgs).toBe(0);

    // 5. prefers-reduced-motion: reduce stops animations & opens sheets/celebrations without transition delay
    await page.emulateMedia({ reducedMotion: "reduce" });
    await restoreRavi();
    await signIn(page, "ravi", "222222");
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
    const g = gcdBigInt(rawNum, rawDen);
    await enterAndCheckFraction(page, String(rawNum / g), String(rawDen / g));
    const celebrate = page.getByTestId("celebrate-lit-up");
    await celebrate.waitFor({ state: "visible" });
    const motionStats = await page.evaluate(() => {
      const cel = document.querySelector("[data-testid='celebrate-lit-up']");
      const anim = cel ? window.getComputedStyle(cel).animationName : "";
      const trans = cel ? window.getComputedStyle(cel).transitionDuration : "";
      return { animationName: anim, transitionDuration: trans };
    });
    expect(motionStats.animationName).toBe("none");
    expect(motionStats.transitionDuration).toBe("0s");

    await restoreRavi();
    await resetAarav();
  });

  test("QA4: Mobile 4x CPU throttling keypad response < 100ms and Fraction Slicer controls >= 44px", async ({
    page,
    context,
  }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width: 390, height: 844 });
    await resetAarav();
    await signIn(page, "aarav", "121212");

    const client = await context.newCDPSession(page);
    await client.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    try {
      await page.goto("/session?conceptId=MATH-FRAC-PART&mode=learn");
      await page.getByTestId("answer-pad").waitFor({ state: "visible" });

      const key3 = page.getByRole("button", { name: "3", exact: true });
      const latencyMs = await key3.evaluate((btn) => {
        return new Promise<number>((resolve) => {
          const t0 = performance.now();
          (btn as HTMLButtonElement).click();
          requestAnimationFrame(() => resolve(performance.now() - t0));
        });
      });
      await expect(page.getByTestId("answer-preview")).toContainText("3");
      expect(
        latencyMs,
        `Keypad response under 4x CPU throttling took ${latencyMs.toFixed(1)}ms`,
      ).toBeLessThan(100);

      // Verify Fraction Slicer controls stay >= 44px under 4x CPU throttling
      await signIn(page, "meera", "333333");
      await openInteractiveLesson(page, "lesson-maths-frac-part-1", "fraction-slicer-widget");
      await assertInteractiveTargetsMin44(page, "Fraction Slicer under 4x CPU throttling");
    } finally {
      await client.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      await resetAarav();
      await seedDatabase();
    }
  });

  test("QA5: Visual regression snapshots at 1440x900 (Desktop Chrome) and 390x844 (Mobile Chrome)", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120000);
    await seedDatabase();
    const isDesktop = testInfo.project.name === "Desktop Chrome";
    await page.setViewportSize(
      isDesktop ? { width: 1440, height: 900 } : { width: 390, height: 844 },
    );
    const suffix = isDesktop ? "desktop" : "mobile";
    const externalFontRequests: string[] = [];
    page.on("request", (req) => {
      const url = req.url();
      if (url.includes("fonts.googleapis.com") || url.includes("fonts.gstatic.com")) {
        externalFontRequests.push(url);
      }
    });

    const snap = async (name: string, maxDiffPixelRatio = 0.02) => {
      await page.waitForLoadState("networkidle");
      await expect(page).toHaveScreenshot(`${name}-${suffix}.png`, {
        maxDiffPixelRatio,
        animations: "disabled",
      });
    };

    await page.goto("/login?tab=class");
    await page.locator("#joinCode").waitFor({ state: "visible" });
    await snap("login");

    await signIn(page, "meera", "333333");
    await page.goto("/home");
    await page
      .getByText(/This week/i)
      .first()
      .waitFor({ state: "visible" });
    await snap("home-meera");

    await page.goto("/worlds");
    await page.locator("[data-testid^='world-card-']").first().waitFor({ state: "visible" });
    await snap("worlds");

    await page.locator("[data-testid^='world-card-'] a").first().click();
    await page.getByTestId("world-concept-map").waitFor({ state: "visible" });
    await snap("world-detail");

    await page.goto("/map");
    await page.getByTestId("my-map-canvas").waitFor({ state: "visible" });
    await snap("map");

    await page.goto("/play");
    await page.getByTestId("play-quest-card").waitFor({ state: "visible" });
    await snap("play");

    await page.goto("/solve");
    await page.locator("#solve-input").waitFor({ state: "visible" });
    await snap("solve");

    await page.goto("/lesson/lesson-maths-frac-part-1");
    await page.getByRole("heading").first().waitFor({ state: "visible" });
    await snap("lesson-frac", 0.01);

    // Deterministic seeded item for session screen visual regression
    await resetAarav();
    await signIn(page, "aarav", "121212");
    const { sessionId } = await createDeterministicTemplateSession(
      AARAV_ID,
      "MATH-FRAC-PART/identify-shape",
      12345,
    );
    await page.goto(`/session?sessionId=${sessionId}`);
    await page.getByTestId("answer-pad").waitFor({ state: "visible" });
    await snap("session-frac");
    await resetAarav();
    expect(externalFontRequests).toEqual([]);
  });
});
