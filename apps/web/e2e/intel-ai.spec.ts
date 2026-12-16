import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { MockProvider, providerTermsEnv } from "@gaps/ai";
import {
  and,
  consentRecords,
  disputes,
  eq,
  eraseLearner,
  featureFlags,
  getDb,
  inArray,
  isNull,
  packItems,
  sql,
  users,
  worlds,
} from "@gaps/db";
import { planForStudentWorld } from "../server/intel/planner";
import { chooseSomethingElseIfOffered } from "./ready-now";

/**
 * I7 rev 2 Part 1 ★ journeys that need the mock provider live in the app, so they run on the
 * development server (LLM_PROVIDER=mock), at mobile 390×844 and desktop 1280×800:
 *   (2) typed topic → generated world → lesson → AI label → dispute;
 *   (5) a 12-year-old gets rules plans (no planning consent, planner gate `under_13`);
 *       a 15-year-old can opt in to AI lesson planning and gets a model plan.
 * The mock provider proves wiring, not that a real model can teach.
 */

const STAFF_ID = "usr_01J00000000000000000000002";
const createdEmails: string[] = [];
const MOCK_ENV = { LLM_PROVIDER: "mock", ...providerTermsEnv("mock") };
const VIEWPORTS = [
  { name: "desktop", width: 1280, height: 800 },
  { name: "mobile", width: 390, height: 844 },
] as const;

async function expectNoSeriousAxe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical",
  );
  expect(
    serious.map((v) => `${v.id} ${v.nodes.map((n) => n.html.slice(0, 160)).join(" | ")}`),
    label,
  ).toEqual([]);
}

async function signup(page: Page, name: string, age: number): Promise<string> {
  const email = `e2e.intel.${Date.now()}.${Math.random().toString(36).slice(2, 8)}@example.test`;
  createdEmails.push(email);
  await page.goto("/signup");
  await expect(page.getByRole("button", { name: "Continue" })).toBeEnabled({ timeout: 15_000 });
  await page.selectOption("#birthDay", "1");
  await page.selectOption("#birthMonth", "1");
  await page.selectOption("#birthYear", String(new Date().getFullYear() - age));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  await page.locator("#agree").check();
  if (
    await page
      .locator("#parentAck")
      .isVisible()
      .catch(() => false)
  ) {
    await page.locator("#parentAck").check();
  }
  await page.fill("#displayName", name);
  await page.fill("#email", email);
  await page.fill("#password", "password-1234");
  await page.locator("form button[type='submit']").click();
  await expect(page).toHaveURL(/\/welcome/);
  const [row] = await getDb().select({ id: users.id }).from(users).where(eq(users.email, email));
  return row!.id;
}

async function welcomeWithAi(page: Page) {
  await page.getByTestId("welcome-level-option-7").click();
  await page.getByTestId("welcome-level-continue").click();
  await page.getByTestId("welcome-open-ai-step").click();
  await expect(page.getByTestId("welcome-step-ai")).toBeVisible();
}

async function activeScopes(studentId: string): Promise<string[]> {
  const rows = await getDb()
    .select({ scope: consentRecords.scope })
    .from(consentRecords)
    .where(and(eq(consentRecords.studentId, studentId), isNull(consentRecords.revokedAt)));
  return rows.map((r) => r.scope).sort();
}

async function setFlag(key: string, value: unknown) {
  await getDb()
    .insert(featureFlags)
    .values({ key, value, updatedBy: STAFF_ID })
    .onConflictDoUpdate({ target: featureFlags.key, set: { value, updatedBy: STAFF_ID } });
}

test.describe("I7 ★ journeys with the mock provider (dev server)", () => {
  const saved = new Map<string, unknown>();

  test.beforeAll(async () => {
    const rows = await getDb()
      .select()
      .from(featureFlags)
      .where(inArray(featureFlags.key, ["individual_ai_enabled", "individual_intel_mode"]));
    for (const r of rows) saved.set(r.key, r.value);
    await setFlag("individual_ai_enabled", { enabled: true });
    await setFlag("individual_intel_mode", { mode: "on" });
  });

  test.afterAll(async () => {
    const db = getDb();
    for (const key of ["individual_ai_enabled", "individual_intel_mode"]) {
      if (saved.has(key)) await setFlag(key, saved.get(key));
      else await db.delete(featureFlags).where(eq(featureFlags.key, key));
    }
    // Erase like production (learner lock first): a plan job may still be writing for them (F6).
    if (createdEmails.length) {
      const rows = await db
        .select({ id: users.id })
        .from(users)
        .where(inArray(users.email, createdEmails));
      const learnerIds = rows.map((r) => r.id);
      // Journey (2) disputes an item on the shared "volcanoes" course from two viewports, i.e. two
      // learners, which quarantines it. Erasing the learners deletes their disputes, so put back
      // what only these disputes quarantined; otherwise every later run finds nothing to serve.
      const disputed = learnerIds.length
        ? await db
            .selectDistinct({ packItemId: disputes.packItemId })
            .from(disputes)
            .where(inArray(disputes.studentId, learnerIds))
        : [];
      for (const id of learnerIds) await eraseLearner(db, id);
      for (const { packItemId } of disputed) {
        await db
          .update(packItems)
          .set({
            disputesN: sql`(SELECT count(*)::int FROM disputes WHERE pack_item_id = ${packItemId})`,
          })
          .where(eq(packItems.id, packItemId));
        await db
          .update(packItems)
          .set({ status: "active" })
          .where(
            and(
              eq(packItems.id, packItemId),
              eq(packItems.status, "quarantined"),
              isNull(packItems.reviewedBy),
              sql`${packItems.disputesN} < 2`,
            ),
          );
      }
    }
  });

  for (const vp of VIEWPORTS) {
    test(`(2) typed topic → generated world → lesson → AI label → dispute (${vp.name})`, async ({
      page,
    }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const studentId = await signup(page, `Ira ${vp.name}`, 15);
      await welcomeWithAi(page);
      await page.getByTestId("welcome-ai-yes").click();
      await expect(page.getByTestId("welcome-topic-input")).toBeVisible();
      await page.getByTestId("welcome-suggestion-MATH-FRACTIONS").click();
      await page.getByTestId("welcome-start-learning").click();
      await expect(page).toHaveURL(/\/session\?worldId=.*mode=learn/);

      await page.goto("/worlds/new");
      await page.fill("[data-testid='new-world-topic-input']", "volcanoes");
      await page.getByTestId("new-world-topic-submit").click();
      await chooseSomethingElseIfOffered(page, /\/worlds\/wld_/);
      await expect(page).toHaveURL(/\/worlds\/wld_/);
      const worldId = new URL(page.url()).pathname.split("/").pop()!;
      const [world] = await getDb()
        .select({ origin: worlds.origin })
        .from(worlds)
        .where(eq(worlds.id, worldId));
      expect(world?.origin).toBe("typed");
      await expect(page.getByTestId("world-concept-map")).toBeVisible();
      await expectNoSeriousAxe(page, "generated world");

      // Start the lesson from the world page; generated items carry the AI label and dispute.
      await page.goto(`/session?worldId=${worldId}&mode=learn`);
      await expect(page).toHaveURL(/sessionId=ses_/, { timeout: 60_000 });
      await expect(page.getByTestId("label-ai-made")).toBeVisible({ timeout: 60_000 });
      await expect(page.getByTestId("label-ai-made")).toContainText("AI");
      await expectNoSeriousAxe(page, "generated lesson item");

      await page.getByTestId("button-dispute").click();
      await page.getByRole("button", { name: "The answer does not look right" }).click();
      await expect(page.getByTestId("dispute-submitted-note")).toBeVisible();
      await expect
        .poll(async () =>
          (
            await getDb()
              .select({ reason: disputes.reason })
              .from(disputes)
              .where(eq(disputes.studentId, studentId))
          ).map((d) => d.reason),
        )
        .toEqual(["answer_looks_wrong"]);
    });

    test(`(5) a 12-year-old gets no AI opt-in and rules plans; a 15-year-old can opt in to AI planning (${vp.name})`, async ({
      page,
      context,
    }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width: vp.width, height: vp.height });

      // 12-year-old without a class: E3 follow-up (founder, A3) hides the AI-help opt-in
      // entirely, so there is no AI step and no ai_free_text is recorded.
      const youngId = await signup(page, `Dev ${vp.name}`, 12);
      await page.getByTestId("welcome-level-option-7").click();
      await page.getByTestId("welcome-level-continue").click();
      await expect(page.getByTestId("welcome-open-ai-step")).toHaveCount(0);
      await expect(page.getByTestId("welcome-step-ai")).toHaveCount(0);
      await expect(page.getByTestId("welcome-ai-planning-sentence")).toHaveCount(0);
      await expectNoSeriousAxe(page, "welcome without the AI step (12)");
      await page.getByTestId("welcome-suggestion-MATH-FRACTIONS").click();
      await page.getByTestId("welcome-start-learning").click();
      await expect(page).toHaveURL(/\/session\?worldId=.*mode=learn/);
      expect(await activeScopes(youngId)).toEqual([
        "core_learning",
        "parent_ack",
        "privacy_notice",
        "terms_of_use",
      ]);
      const youngWorld = new URL(page.url()).searchParams.get("worldId")!;
      const youngPlan = await planForStudentWorld(getDb(), {
        studentId: youngId,
        worldId: youngWorld,
        conceptId: "MATH-FRAC-PART",
        trigger: "plan_ahead",
        provider: new MockProvider({ tagMock: true }),
        env: MOCK_ENV,
      });
      expect(youngPlan).toMatchObject({ status: "gated", gateReason: "under_13" });
      await page.goto("/home");
      await expect(page.getByTestId("home-ai-notice-v2")).toHaveCount(0);

      // 15-year-old: the notice names planning, Yes records planning consent, model plans run.
      await context.clearCookies();
      const teenId = await signup(page, `Tara ${vp.name}`, 15);
      await welcomeWithAi(page);
      await expect(page.getByTestId("welcome-ai-planning-sentence")).toBeVisible();
      await expectNoSeriousAxe(page, "welcome AI step (15)");
      await page.getByTestId("welcome-ai-yes").click();
      await page.getByTestId("welcome-suggestion-MATH-FRACTIONS").click();
      await page.getByTestId("welcome-start-learning").click();
      await expect(page).toHaveURL(/\/session\?worldId=.*mode=learn/);
      expect(await activeScopes(teenId)).toEqual([
        "ai_free_text",
        "ai_personalization",
        "core_learning",
        "parent_ack",
        "privacy_notice",
        "terms_of_use",
      ]);
      const teenWorld = new URL(page.url()).searchParams.get("worldId")!;
      const teenPlan = await planForStudentWorld(getDb(), {
        studentId: teenId,
        worldId: teenWorld,
        conceptId: "MATH-FRAC-PART",
        trigger: "plan_ahead",
        provider: new MockProvider({ tagMock: true }),
        env: MOCK_ENV,
      });
      expect(teenPlan).toMatchObject({ status: "stored", planStatus: "ready" });
    });
  }
});
