import { expect, test, type Page } from "@playwright/test";
import {
  DEFAULT_PRIVACY_VERSION,
  DEFAULT_TERMS_VERSION,
  formatParentAckConsentRef,
  formatPrivacyConsentRef,
  formatTermsConsentRef,
  todayInKolkata,
} from "@gaps/contracts";
import { consentRecords, eq, featureFlags, getDb, inArray, studentState, users } from "@gaps/db";
import { createAuthSession } from "../server/auth/session";

/**
 * ★ E4.2 / Session 4 answer 4: a 15-year-old without a class who turned on AI help types a
 * question, confirms it, gets a recall hint, makes two attempts, presses "Show me the answer" and
 * sees the verified value. Before the attempts the button is not offered. Production build, mock
 * provider.
 */

const STAFF_ID = "usr_01J00000000000000000000002";
const FLAGS = ["individual_ai_enabled", "solve_enabled_global"] as const;
const created: string[] = [];
const saved = new Map<string, unknown>();

async function setFlag(key: string, value: unknown) {
  await getDb()
    .insert(featureFlags)
    .values({ key, value, updatedBy: STAFF_ID })
    .onConflictDoUpdate({ target: featureFlags.key, set: { value, updatedBy: STAFF_ID } });
}

async function seedTeen(viewport: string): Promise<string> {
  const db = getDb();
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1e4)}`;
  const id = `stu_e2e_solve_${viewport}_${stamp}`.slice(0, 40);
  created.push(id);
  const today = todayInKolkata();
  await db.insert(users).values({
    id,
    role: "student",
    displayName: `Solver ${viewport}`,
    email: `e2e.solve.${stamp}@example.test`,
    passwordHash: "unused",
    status: "active",
    birthYear: today.year - 15,
    birthMonth: 1,
  });
  await db
    .insert(studentState)
    .values({ studentId: id, stateVersion: 0, sparksTotal: 0, onboardedAt: new Date() });
  for (const scope of ["core_learning", "ai_free_text"] as const) {
    await db.insert(consentRecords).values({
      id: `con_e2e_solve_${stamp}_${scope}`.slice(0, 48),
      studentId: id,
      scope,
      method: "self_online",
      evidenceRef: "ai-notice-v1+policy:open",
      recordedBy: id,
      grantedAt: new Date(),
    });
  }
  await db.insert(consentRecords).values([
    {
      id: `con_e2e_solve_${stamp}_priv`.slice(0, 48),
      studentId: id,
      scope: "privacy_notice",
      method: "self_online",
      evidenceRef: formatPrivacyConsentRef(DEFAULT_PRIVACY_VERSION),
      recordedBy: id,
      grantedAt: new Date(),
    },
    {
      id: `con_e2e_solve_${stamp}_term`.slice(0, 48),
      studentId: id,
      scope: "terms_of_use",
      method: "self_online",
      evidenceRef: formatTermsConsentRef(DEFAULT_TERMS_VERSION),
      recordedBy: id,
      grantedAt: new Date(),
    },
    {
      id: `con_e2e_solve_${stamp}_pack`.slice(0, 48),
      studentId: id,
      scope: "parent_ack",
      method: "self_online",
      evidenceRef: formatParentAckConsentRef(DEFAULT_PRIVACY_VERSION),
      recordedBy: id,
      grantedAt: new Date(),
    },
  ]);
  return id;
}

async function signIn(page: Page, userId: string) {
  const { token } = await createAuthSession(userId, "personal", getDb());
  await page
    .context()
    .addCookies([{ name: "gaps_session", value: token, url: test.info().project.use.baseURL! }]);
}

test.beforeAll(async () => {
  const rows = await getDb()
    .select()
    .from(featureFlags)
    .where(inArray(featureFlags.key, [...FLAGS]));
  for (const r of rows) saved.set(r.key, r.value);
  for (const key of FLAGS) await setFlag(key, { enabled: true });
});

test.afterAll(async () => {
  const db = getDb();
  for (const key of FLAGS) {
    if (saved.has(key)) await setFlag(key, saved.get(key));
    else await db.delete(featureFlags).where(eq(featureFlags.key, key));
  }
});

test("★ Solve With Me: recall first, two attempts, then the verified answer", async ({
  page,
}, testInfo) => {
  const id = await seedTeen(testInfo.project.name.includes("Mobile") ? "m" : "d");
  await signIn(page, id);
  await page.goto("/solve");
  await page.fill("#solve-input", "what is 7/13 + 2/13");
  await page.getByRole("button", { name: "Help me start", exact: true }).click();

  await expect(page.getByTestId("solve-restated")).toContainText("7/13 + 2/13");
  await page.getByTestId("solve-confirm").click();

  const transcript = page.getByTestId("solve-transcript");
  await expect(transcript.locator("li").first()).toContainText(
    "Which idea does this question need?",
  );
  // Before the learner has tried, "Show me the answer" is not offered.
  await expect(page.getByTestId("solve-show-answer")).toHaveCount(0);
  await expect(page.getByTestId("solve-answer-later")).toBeVisible();

  await page.fill("#solve-reply", "the bottom stays 13 and I add 7 + 2");
  await page.getByTestId("solve-send").click();
  await expect(transcript.locator("li")).toHaveCount(3);
  await expect(page.getByTestId("solve-show-answer")).toHaveCount(0);

  await page.fill("#solve-reply", "7 + 2 = 9 so it is 9 over 13");
  await page.getByTestId("solve-send").click();
  await expect(transcript.locator("li")).toHaveCount(5);

  await page.getByTestId("solve-show-answer").click();
  await expect(page.getByTestId("solve-revealed")).toContainText("The answer is 9/13.");
  await expect(page.getByRole("button", { name: "Try one like it", exact: true })).toBeVisible();
});
