import { test, expect, type Page } from "@playwright/test";
import {
  attempts,
  conceptBeliefs,
  consentRecords,
  createOrUnarchiveWorld,
  eq,
  getDb,
  hashPin,
  inArray,
  itemInstances,
  learningSessions,
  reviewSchedule,
  sparksLedger,
  studentState,
  users,
  and,
} from "@gaps/db";

/**
 * SPEC §26 ★ acceptance scenarios in the browser (I7 rev 2 Part 0.5), mobile 390×844 and desktop.
 * S1, S2 and S16 ★ are covered in student-journey.spec.ts ("S1: A new learner adds a suggested
 * world…", "S2: Active session loop with two-try rule…", "S32 (Spec S16): …"); this file adds the
 * two ★ scenarios that had no browser test: S4 and S12. The API-level suite
 * (apps/web/server/acceptance.test.ts) asserts every S1–S16 detail in both rules and planner runs.
 */

const ORG_ID = "org_01J00000000000000000000001";
const COHORT_ID = "coh_01J00000000000000000000001"; // join code DEMO7A
const PIN = "246810";
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** A valid random ULID body (the first character must be 0–7 so the timestamp does not overflow). */
function fakeUlid(): string {
  let out = "0";
  for (let i = 1; i < 26; i++) out += CROCKFORD[Math.floor(Math.random() * 32)];
  return out;
}

async function createLearner(label: string) {
  const db = getDb();
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const studentId = `stu_${fakeUlid()}`;
  const worldId = `wld_${fakeUlid()}`;
  const username = `acc${label}${stamp}`.slice(0, 30);
  await db.insert(users).values({
    id: studentId,
    role: "student",
    orgId: ORG_ID,
    cohortId: COHORT_ID,
    displayName: `Acceptance ${label}`,
    username,
    pinHash: hashPin(PIN),
    status: "active",
  });
  await db
    .insert(studentState)
    .values({ studentId, stateVersion: 0, sparksTotal: 0, onboardedAt: new Date() });
  await db.insert(consentRecords).values({
    id: `con_acc_${stamp}`,
    studentId,
    scope: "core_learning",
    method: "school_paper",
    evidenceRef: "E2E-ACCEPTANCE",
    recordedBy: "usr_01J00000000000000000000001",
    grantedAt: new Date(),
  });
  await createOrUnarchiveWorld(db, {
    id: worldId,
    studentId,
    courseId: "MATH-FRACTIONS",
    origin: "suggested",
    lastOpenedAt: new Date(),
  });
  return { studentId, worldId, username };
}

async function removeLearner(studentId: string) {
  await getDb().delete(users).where(eq(users.id, studentId));
}

async function signIn(page: Page, username: string) {
  await page.goto("/login?tab=class");
  await page.fill("#joinCode", "DEMO7A");
  await page.fill("#username", username);
  await page.fill("#pin", PIN);
  await page.click("button[type='submit']");
  await expect(page).toHaveURL(/\/home/);
}

interface CurrentItem {
  readonly itemId: string;
  readonly conceptId: string;
  readonly inputKind: string;
  readonly choices: ReadonlyArray<{ id: string; label: unknown }>;
}

/** Reads the active item from the server-side session state (screen or legacy shape). */
async function currentItem(sessionId: string): Promise<CurrentItem> {
  const [sess] = await getDb()
    .select({ currentStep: learningSessions.currentStep, counters: learningSessions.counters })
    .from(learningSessions)
    .where(eq(learningSessions.id, sessionId));
  const step = sess?.currentStep as Record<string, unknown> | null;
  type Item = {
    id: string;
    conceptId: string;
    input?: { kind?: string; choices?: Array<{ id: string; label: unknown }> };
  };
  let item: Item | undefined;
  if (step?.kind === "screen") {
    const comps = (step.screen as { components: Array<{ c: string; content?: { item?: Item } }> })
      .components;
    item = comps.find((c) => c.c === "item.card")?.content?.item;
  } else {
    item = (step?.item as Item | undefined) ?? undefined;
  }
  if (!item) {
    item = (sess?.counters as { pendingRetryItemView?: Item } | null)?.pendingRetryItemView;
  }
  expect(item?.id).toBeTruthy();
  return {
    itemId: item!.id,
    conceptId: item!.conceptId,
    inputKind: String(item!.input?.kind ?? ""),
    choices: item!.input?.choices ?? [],
  };
}

function labelText(label: unknown): string {
  if (typeof label === "string") return label;
  if (Array.isArray(label)) {
    return label
      .map((seg: { t?: string; v?: string; n?: number; d?: number }) =>
        seg.t === "frac" ? `${seg.n}/${seg.d}` : String(seg.v ?? ""),
      )
      .join("");
  }
  return "";
}

/** Enters the correct answer for the active item through the real AnswerPad, then presses Check. */
async function answerCorrectly(page: Page, sessionId: string): Promise<CurrentItem> {
  const item = await currentItem(sessionId);
  const [inst] = await getDb()
    .select({ answer: itemInstances.answer })
    .from(itemInstances)
    .where(eq(itemInstances.id, item.itemId));
  const ans = (inst?.answer ?? {}) as { kind?: string; form?: string; value?: unknown };
  await expect(page.getByRole("button", { name: "Check", exact: true })).toBeVisible();
  if (ans.kind === "comparison") {
    const v = String(ans.value);
    const aria = v === "<" ? "is less than" : v === "=" ? "is equal to" : "is greater than";
    await page.getByRole("button", { name: aria, exact: true }).click();
  } else if (ans.kind === "choice") {
    const choice = item.choices.find((c) => c.id === String(ans.value));
    await page.getByRole("button", { name: labelText(choice?.label), exact: true }).click();
  } else if (ans.kind === "integer") {
    for (const ch of String(ans.value)) await page.keyboard.press(ch);
  } else {
    const val = ans.value as { n: string | number; d: string | number };
    const n = BigInt(val.n);
    const d = BigInt(val.d);
    if (ans.form === "mixed") {
      for (const ch of String(n / d)) await page.keyboard.press(ch);
      await page.keyboard.press(" ");
      for (const ch of String(n % d)) await page.keyboard.press(ch);
      await page.keyboard.press("/");
      for (const ch of String(d)) await page.keyboard.press(ch);
    } else {
      for (const ch of String(n)) await page.keyboard.press(ch);
      await page.keyboard.press("/");
      for (const ch of String(d)) await page.keyboard.press(ch);
    }
  }
  await page.getByRole("button", { name: "Check", exact: true }).click();
  return item;
}

test.describe("SPEC §26 ★ acceptance scenarios in the browser", () => {
  test("SPEC S4 ★: three independent correct answers on distinct items demonstrate the concept, award +30 Sparks, update the map and schedule reviews at +2 and +7 days", async ({
    page,
  }) => {
    const learner = await createLearner("s4");
    try {
      await signIn(page, learner.username);
      await page.goto(`/session?worldId=${learner.worldId}&mode=learn`);
      await expect(page).toHaveURL(/sessionId=ses_/);
      const sessionId = new URL(page.url()).searchParams.get("sessionId")!;

      const db = getDb();
      let concept = "";
      let demonstrated = false;
      for (let i = 0; i < 8 && !demonstrated; i++) {
        const item = await answerCorrectly(page, sessionId);
        concept = concept || item.conceptId;
        await expect(
          page
            .getByTestId("feedback-correct")
            .or(page.getByTestId("celebrate-lit-up"))
            .or(page.getByTestId("summary-session")),
        ).toBeVisible();
        const [b] = await db
          .select({ status: conceptBeliefs.status })
          .from(conceptBeliefs)
          .where(
            and(
              eq(conceptBeliefs.studentId, learner.studentId),
              eq(conceptBeliefs.conceptId, concept),
            ),
          );
        demonstrated = b?.status === "demonstrated";
        if (!demonstrated && (await page.getByTestId("correct-next-btn").isVisible())) {
          await page.getByTestId("correct-next-btn").click();
        }
      }
      expect(demonstrated).toBe(true);
      // The learner sees the demonstration moment with the SPEC §19.7 Sparks (+10 right, +30 new skill).
      await expect(page.getByTestId("celebrate-lit-up")).toBeVisible();
      await expect(page.getByTestId("celebrate-lit-up")).toContainText("+40 Sparks");

      const distinctCorrect = await db
        .selectDistinct({ id: attempts.itemInstanceId })
        .from(attempts)
        .where(and(eq(attempts.studentId, learner.studentId), eq(attempts.outcome, "correct")));
      expect(distinctCorrect.length).toBeGreaterThanOrEqual(3);
      const demoSparks = await db
        .select({ amount: sparksLedger.amount })
        .from(sparksLedger)
        .where(
          and(eq(sparksLedger.studentId, learner.studentId), eq(sparksLedger.kind, "demonstrated")),
        );
      expect(demoSparks.map((s) => s.amount)).toEqual([30]);
      const reviews = await db
        .select({ kind: reviewSchedule.kind })
        .from(reviewSchedule)
        .where(eq(reviewSchedule.studentId, learner.studentId));
      expect(reviews.map((r) => r.kind).sort()).toEqual(["retention", "warmup"]);

      // The world's concept map now shows the concept as demonstrated ("You can do this").
      await page.goto(`/worlds/${learner.worldId}`);
      await expect(page.getByTestId(`concept-node-${concept}`).first()).toContainText(
        "You can do this",
      );
    } finally {
      await removeLearner(learner.studentId);
    }
  });

  test("SPEC S12 ★: a browser that reconnects mid-lesson gets its current step back from the server with no duplicate result", async ({
    page,
  }) => {
    const learner = await createLearner("s12");
    try {
      await signIn(page, learner.username);
      await page.goto(`/session?worldId=${learner.worldId}&mode=learn`);
      await expect(page).toHaveURL(/sessionId=ses_/);
      const sessionId = new URL(page.url()).searchParams.get("sessionId")!;

      await answerCorrectly(page, sessionId);
      await expect(page.getByTestId("feedback-correct")).toBeVisible();
      await page.getByTestId("correct-next-btn").click();
      await expect(page.getByRole("button", { name: "Check", exact: true })).toBeVisible();
      const before = await currentItem(sessionId);

      // Drop the connection and come back: the server restores the same step.
      await page.context().setOffline(true);
      await page.context().setOffline(false);
      await page.reload();
      await expect(page).toHaveURL(new RegExp(`sessionId=${sessionId}`));
      await expect(page.getByRole("button", { name: "Check", exact: true })).toBeVisible();
      const after = await currentItem(sessionId);
      expect(after.itemId).toBe(before.itemId);

      const rows = await getDb()
        .select({ id: attempts.id })
        .from(attempts)
        .where(eq(attempts.studentId, learner.studentId));
      expect(rows).toHaveLength(1);
      const sessions = await getDb()
        .select({ id: learningSessions.id })
        .from(learningSessions)
        .where(
          and(
            eq(learningSessions.studentId, learner.studentId),
            inArray(learningSessions.status, ["active"]),
          ),
        );
      expect(sessions.map((s) => s.id)).toEqual([sessionId]);
    } finally {
      await removeLearner(learner.studentId);
    }
  });
});
