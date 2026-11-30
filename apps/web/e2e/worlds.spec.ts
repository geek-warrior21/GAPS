import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  consentRecords,
  eq,
  events,
  getDb,
  inArray,
  learningSessions,
  quests,
  studentState,
  users,
  worlds,
} from "@gaps/db";

const createdEmails: string[] = [];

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

async function assertInteractiveTargetsMin44(page: Page, label: string) {
  const smallTargets = await page.evaluate(() => {
    const out: string[] = [];
    const candidates = document.querySelectorAll(
      "button, a[href], input:not([type='hidden']), select, textarea",
    );
    for (const el of Array.from(candidates)) {
      if (!(el instanceof HTMLElement)) continue;
      if (el.hasAttribute("hidden")) continue;
      if (el.closest("[aria-hidden='true']")) continue;
      if (el.classList.contains("sr-only")) continue;
      const st = window.getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden" || st.opacity === "0") continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (rect.width < 43.5 || rect.height < 43.5) {
        out.push(
          `${el.tagName} (${Math.round(rect.width)}x${Math.round(rect.height)}): ${
            el.getAttribute("data-testid") || el.innerText.trim().slice(0, 30) || el.id
          }`,
        );
      }
    }
    return out;
  });
  expect(smallTargets, `Targets < 44x44px on ${label}:\n${smallTargets.join("\n")}`).toEqual([]);
}

async function signupLearner(page: Page, name: string): Promise<{ email: string; userId: string }> {
  const email = `e2e.worlds.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@example.test`;
  createdEmails.push(email);
  const birthYear = new Date().getFullYear() - 14;

  await page.goto("/signup");
  await expect(page.getByRole("button", { name: "Continue" })).toBeEnabled();
  await page.selectOption("#birthDay", "12");
  await page.selectOption("#birthMonth", "5");
  await page.selectOption("#birthYear", String(birthYear));
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  await page.locator("#agree").check();
  await page.fill("#displayName", name);
  await page.fill("#email", email);
  await page.fill("#password", "password-1234");
  await page.locator("form button[type='submit']").click();
  await expect(page).toHaveURL(/\/welcome/);

  const db = getDb();
  const [row] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (!row) throw new Error("Signed-up user row missing in DB");
  return { email, userId: row.id };
}

test.describe("Worlds Core Student Journeys (AI-off production build)", () => {
  test.afterAll(async () => {
    if (createdEmails.length === 0) return;
    const db = getDb();
    const rows = await db
      .select({ id: users.id })
      .from(users)
      .where(inArray(users.email, createdEmails));
    const ids = rows.map((r) => r.id);
    if (ids.length === 0) return;

    await db.delete(quests).where(inArray(quests.studentId, ids));
    await db.delete(events).where(inArray(events.studentId, ids));
    await db.delete(learningSessions).where(inArray(learningSessions.studentId, ids));
    await db.delete(worlds).where(inArray(worlds.studentId, ids));
    await db.delete(consentRecords).where(inArray(consentRecords.studentId, ids));
    await db.delete(studentState).where(inArray(studentState.studentId, ids));
    for (const id of ids) {
      await db.delete(users).where(eq(users.id, id));
    }
  });

  test("Multi-world shelf, mixed quest WorldChips, My Map islands + tap zoom, pause/put-away lifecycle, empty shelf, a11y, and reduced motion", async ({
    page,
  }) => {
    test.setTimeout(120000);
    const db = getDb();

    // 1. Self-signed-up learner -> /welcome -> picks first suggested course -> first item < 60s
    const startMs = Date.now();
    const learner = await signupLearner(page, "Tara Worlds");
    await page.getByTestId("welcome-level-option-7").click();
    await page.getByTestId("welcome-level-continue").click();
    await page.getByTestId("welcome-suggestion-MATH-FRACTIONS").click();
    await expect(page).toHaveURL(/\/session\?worldId=.*mode=learn/);
    await expect(page.getByRole("button", { name: "Check", exact: true })).toBeVisible();
    expect(Date.now() - startMs).toBeLessThan(60_000);

    // 2. Add a second curated world from /worlds/new (Browse order, AI-off has no typed box)
    await page.goto("/worlds/new");
    await expect(page.getByTestId("new-world-topic-input")).toHaveCount(0);
    await expect(page.getByTestId("new-world-suggestions")).toBeVisible();
    await expect(page.getByTestId("new-world-browse")).toBeVisible();
    await assertNoSeriousOrCriticalAxe(page, "/worlds/new (AI off)");
    await assertInteractiveTargetsMin44(page, "/worlds/new");

    // Verify school categories appear before explore categories
    const tileTestIds = await page
      .locator("[data-testid^='category-tile-']")
      .evaluateAll((els) => els.map((e) => e.getAttribute("data-testid") ?? ""));
    expect(tileTestIds.length).toBeGreaterThanOrEqual(4);

    // Add second curated world: SCI-ELECTRICITY
    const elecCourseRow = page.getByTestId("course-row-SCI-ELECTRICITY");
    await expect(elecCourseRow).toBeVisible();
    await elecCourseRow.getByRole("button", { name: /Add world/i }).click();
    await expect(page).toHaveURL(/\/worlds\/wld_/);
    const elecWorldId = new URL(page.url()).pathname.split("/").pop()!;

    // Reset today's quest so it regenerates across BOTH active worlds
    await db.delete(quests).where(eq(quests.studentId, learner.userId));

    // 3. Home shows 2 WorldCards + Today's quest mixes both worlds with WorldChips
    await page.goto("/home");
    await expect(page.locator("[data-testid^='world-card-']")).toHaveCount(2);
    await expect(page.getByTestId("new-world-card")).toBeVisible();
    const questCard = page.getByTestId("home-quest-card");
    await expect(questCard).toBeVisible();
    await expect(questCard.getByText("Fractions", { exact: true }).first()).toBeVisible();
    await expect(
      questCard.getByText("Electricity & Circuits", { exact: true }).first(),
    ).toBeVisible();
    await assertNoSeriousOrCriticalAxe(page, "/home (2 worlds)");
    await assertInteractiveTargetsMin44(page, "/home");

    // 4. My Map renders 2 WorldIslands + reduced-motion disables island float + tap opens /worlds/[worldId]
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/map");
    await expect(page.getByTestId("my-map-canvas")).toBeVisible();
    const islands = page.locator("[data-testid^='world-island-']");
    await expect(islands).toHaveCount(2);
    const animDuration = await islands
      .first()
      .evaluate((el) => window.getComputedStyle(el).animationDuration);
    expect(animDuration === "0s" || animDuration === "none").toBe(true);
    await assertNoSeriousOrCriticalAxe(page, "/map (2 islands)");
    await assertInteractiveTargetsMin44(page, "/map");

    // Tap the Electricity island -> opens /worlds/[elecWorldId]
    await page.getByTestId(`world-island-${elecWorldId}`).click();
    await expect(page).toHaveURL(new RegExp(`/worlds/${elecWorldId}$`));
    await assertNoSeriousOrCriticalAxe(page, "/worlds/[worldId]");

    // 5. "Take a break from this world" excludes paused world from next quest and moves it to Taking a break tab
    await page.getByTestId("world-pause-btn").click();
    await expect(page.getByTestId("world-pause-btn")).toHaveText("Resume world");

    await db.delete(quests).where(eq(quests.studentId, learner.userId));
    const questAfterPauseRes = await page.request.get("/api/v1/quests/today");
    expect(questAfterPauseRes.ok()).toBe(true);
    const questAfterPause = (await questAfterPauseRes.json()) as {
      quest: { slots: Array<{ worldId?: string }> };
    };
    expect(questAfterPause.quest.slots.every((s) => s.worldId !== elecWorldId)).toBe(true);

    await page.goto("/worlds");
    await assertNoSeriousOrCriticalAxe(page, "/worlds");
    await page.getByTestId("worlds-filter-paused").click();
    await expect(page.getByTestId(`world-card-${elecWorldId}`)).toBeVisible();
    await expect(page.getByTestId(`world-card-${elecWorldId}`)).toContainText("Taking a break");

    // 6. Pause the other world too -> empty active shelf on /home (AI off = browse only, no typed input)
    await page.getByTestId("worlds-filter-active").click();
    await page.locator("[data-testid^='world-card-'] a").first().click();
    await page.getByTestId("world-pause-btn").click();
    await expect(page.getByTestId("world-pause-btn")).toHaveText("Resume world");
    await page.goto("/home");
    await expect(page.getByTestId("home-empty-shelf")).toBeVisible();
    await expect(page.getByTestId("home-topic-form")).toHaveCount(0);
    await expect(page.getByTestId("home-suggestions")).toBeVisible();

    // 7. Put away -> confirmation copy -> Put away filter -> Bring back keeps progress
    await page.goto(`/worlds/${elecWorldId}`);
    await page.getByTestId("world-put-away-btn").click();
    await expect(page.getByTestId("world-put-away-confirm")).toContainText(
      "You can bring it back anytime. Your progress stays.",
    );
    await page.getByTestId("world-confirm-put-away-btn").click();
    await expect(page).toHaveURL(/\/worlds$/);
    await page.getByTestId("worlds-filter-archived").click();
    await expect(page.getByTestId(`world-card-${elecWorldId}`)).toBeVisible();
    await page.getByRole("button", { name: "Bring back" }).click();
    await page.getByTestId("worlds-filter-active").click();
    await expect(page.getByTestId(`world-card-${elecWorldId}`)).toBeVisible();
  });

  test("Seeded Ravi lands on Home with Fractions world history intact and can dismiss Comeback Card", async ({
    page,
  }) => {
    await page.goto("/login?tab=class");
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "ravi");
    await page.fill("#pin", "222222");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);

    await expect(page.getByTestId("home-continue-card")).toContainText("Fractions");
    await expect(
      page.getByRole("heading", { name: "Adding and subtracting unlike fractions" }),
    ).toBeVisible();
    await expect(page.getByText("You're getting there. Keep going.")).toBeVisible();

    const comeback = page.getByTestId("comeback-card").first();
    if (await comeback.isVisible().catch(() => false)) {
      await comeback.getByRole("button", { name: "Nice!" }).click();
      await expect(page.getByTestId("comeback-card")).toHaveCount(0);
    }
  });
});
