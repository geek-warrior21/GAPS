import { expect, test, type Page } from "@playwright/test";
import {
  consentRecords,
  decisionTraces,
  eq,
  events,
  featureFlags,
  flags,
  getDb,
  inArray,
  learningSessions,
  quests,
  studentState,
  users,
  worlds,
} from "@gaps/db";

const STAFF_ID = "usr_01J00000000000000000000002";
const createdEmails: string[] = [];

async function signupWithAi(page: Page, name: string): Promise<{ email: string; userId: string }> {
  const email = `e2e.worlds.ai.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@example.test`;
  createdEmails.push(email);
  const birthYear = new Date().getFullYear() - 15;

  await page.goto("/signup");
  await expect(page.getByRole("button", { name: "Continue" })).toBeEnabled();
  await page.selectOption("#birthDay", "10");
  await page.selectOption("#birthMonth", "8");
  await page.selectOption("#birthYear", String(birthYear));
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  await page.locator("#agree").check();
  await page.fill("#displayName", name);
  await page.fill("#email", email);
  await page.fill("#password", "password-1234");
  await page.locator("form button[type='submit']").click();
  await expect(page).toHaveURL(/\/welcome/);

  // Complete /welcome: pick Class 7 -> enable AI help -> pick Fractions first
  await page.getByTestId("welcome-level-option-7").click();
  await page.getByTestId("welcome-level-continue").click();
  await page.getByTestId("welcome-open-ai-step").click();
  await page.getByTestId("welcome-ai-yes").click();
  await expect(page.getByTestId("welcome-topic-input")).toBeVisible();
  await page.getByTestId("welcome-suggestion-MATH-FRACTIONS").click();
  await expect(page).toHaveURL(/\/session\?worldId=.*mode=learn/);

  const db = getDb();
  const [row] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (!row) throw new Error("Signed-up AI learner missing");
  return { email, userId: row.id };
}

test.describe("Worlds AI typed open-topic journey (MockProvider, Desktop & Mobile)", () => {
  let prevIndividualAi: unknown;

  test.beforeAll(async () => {
    const db = getDb();
    const [existing] = await db
      .select({ value: featureFlags.value })
      .from(featureFlags)
      .where(eq(featureFlags.key, "individual_ai_enabled"))
      .limit(1);
    prevIndividualAi = existing?.value;

    await db
      .insert(featureFlags)
      .values({ key: "individual_ai_enabled", value: { enabled: true }, updatedBy: STAFF_ID })
      .onConflictDoUpdate({
        target: featureFlags.key,
        set: { value: { enabled: true }, updatedBy: STAFF_ID },
      });
  });

  test.afterAll(async () => {
    const db = getDb();
    if (prevIndividualAi !== undefined) {
      await db
        .update(featureFlags)
        .set({ value: prevIndividualAi, updatedBy: STAFF_ID })
        .where(eq(featureFlags.key, "individual_ai_enabled"));
    }
    if (createdEmails.length === 0) return;
    const rows = await db
      .select({ id: users.id })
      .from(users)
      .where(inArray(users.email, createdEmails));
    const ids = rows.map((r) => r.id);
    if (ids.length === 0) return;

    await db.delete(quests).where(inArray(quests.studentId, ids));
    await db.delete(flags).where(inArray(flags.studentId, ids));
    await db
      .delete(decisionTraces)
      .where(
        inArray(
          decisionTraces.sessionId,
          db
            .select({ id: learningSessions.id })
            .from(learningSessions)
            .where(inArray(learningSessions.studentId, ids)),
        ),
      );
    await db.delete(events).where(inArray(events.studentId, ids));
    await db.delete(learningSessions).where(inArray(learningSessions.studentId, ids));
    await db.delete(worlds).where(inArray(worlds.studentId, ids));
    await db.delete(consentRecords).where(inArray(consentRecords.studentId, ids));
    await db.delete(studentState).where(inArray(studentState.studentId, ids));
    for (const id of ids) {
      await db.delete(users).where(eq(users.id, id));
    }
  });

  for (const vp of [
    { name: "desktop", width: 1280, height: 800 },
    { name: "mobile", width: 390, height: 844 },
  ]) {
    test(`Typed topic world creation, mixed quest, My Map, and inline Home empty-shelf topic entry (${vp.name})`, async ({
      page,
    }) => {
      test.setTimeout(120000);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const db = getDb();
      const learner = await signupWithAi(page, `Maya ${vp.name}`);

      // Visit /worlds/new and verify section order: What do you want to learn? -> Suggested -> Browse
      await page.goto("/worlds/new");
      await expect(page.getByTestId("new-world-topic-input")).toBeVisible();
      const sectionOrder = await page.evaluate(() => {
        const y1 =
          document.getElementById("new-world-typed-heading")?.getBoundingClientRect().top ?? 0;
        const y2 =
          document.getElementById("new-world-suggested-heading")?.getBoundingClientRect().top ?? 0;
        const y3 =
          document.getElementById("new-world-browse-heading")?.getBoundingClientRect().top ?? 0;
        return [y1, y2, y3];
      });
      expect(sectionOrder[0]).toBeLessThan(sectionOrder[1]!);
      expect(sectionOrder[1]).toBeLessThan(sectionOrder[2]!);

      // Type second topic -> creates generated world (no bosses section on generated world)
      await page.fill("[data-testid='new-world-topic-input']", "volcanoes");
      await page.getByTestId("new-world-topic-submit").click();
      await expect(page).toHaveURL(/\/worlds\/wld_/);
      const customWorldId = new URL(page.url()).pathname.split("/").pop()!;
      await expect(page.getByTestId("world-concept-map")).toBeVisible();
      await expect(page.getByTestId("world-bosses-section")).toHaveCount(0);

      // Regenerate mixed daily quest across Fractions + Volcanoes
      await db.delete(quests).where(eq(quests.studentId, learner.userId));
      await page.goto("/home");
      await expect(page.locator("[data-testid^='world-card-']")).toHaveCount(2);
      const questCard = page.getByTestId("home-quest-card");
      await expect(questCard).toBeVisible();
      await expect(questCard.getByText("Fractions", { exact: true }).first()).toBeVisible();
      await expect(questCard.getByText(/Volcan/i).first()).toBeVisible();

      // Pause all worlds -> empty shelf on /home exposes inline "What do you want to learn?" box
      const allWorldIds = (
        await db.select({ id: worlds.id }).from(worlds).where(eq(worlds.studentId, learner.userId))
      ).map((w) => w.id);
      for (const wid of allWorldIds) {
        await page.request.patch(`/api/v1/worlds/${encodeURIComponent(wid)}`, {
          data: { status: "paused" },
        });
      }
      await page.goto("/home");
      await expect(page.getByTestId("home-empty-shelf")).toBeVisible();
      await expect(page.getByTestId("home-topic-form")).toBeVisible();

      // Resume custom world & check My Map still shows it
      await page.request.patch(`/api/v1/worlds/${encodeURIComponent(customWorldId)}`, {
        data: { status: "active" },
      });
      await page.goto("/map");
      await expect(page.getByTestId(`world-island-${customWorldId}`)).toBeVisible();
    });
  }
});
