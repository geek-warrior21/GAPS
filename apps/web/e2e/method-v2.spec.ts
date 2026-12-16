import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { and, decisionTraces, eq, getDb, syncMethodV2FixturesToDb, users, worlds } from "@gaps/db";

const QA1_SCREENS_DIR = path.resolve(process.cwd(), "../../docs/screens/qa1");
const PHASES = ["PREVIEW", "SHOW", "GUIDE", "SOLO", "REFLECT", "ADVANCE"] as const;

test.describe("Method-1.0 Show-Guide-Solo live E2E journey (390x844)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("dev learner plays procedure fixture through PREVIEW -> SHOW -> GUIDE -> SOLO -> REFLECT -> ADVANCE", async ({
    page,
    baseURL,
  }) => {
    const origin = baseURL ?? "http://localhost:3101";
    mkdirSync(QA1_SCREENS_DIR, { recursive: true });
    const db = getDb();
    const synced = await syncMethodV2FixturesToDb(db, {
      NODE_ENV: "development",
      METHOD_V2_FIXTURE_WORLD: "true",
    });
    const proc = synced.find((s) => s.slug.includes("procedure"));
    expect(proc).toBeDefined();

    const studentId = "stu_01J00000000000000000000007"; // Asha
    await db.update(users).set({ settings: {} }).where(eq(users.id, studentId));
    await db
      .delete(worlds)
      .where(and(eq(worlds.studentId, studentId), eq(worlds.courseId, proc!.courseId)));

    // Sign in as Asha (sets real session cookie in the browser context)
    const loginResp = await page.request.post("/api/v1/auth/student-login", {
      headers: { Origin: origin },
      data: { joinCode: "DEMO7A", username: "asha", pin: "111111" },
    });
    expect(loginResp.ok()).toBe(true);

    // Open the procedure fixture world through the real POST /api/v1/worlds endpoint
    const worldHttp = await page.request.post("/api/v1/worlds", {
      headers: { Origin: origin },
      data: { courseId: proc!.courseId },
    });
    expect(worldHttp.ok(), await worldHttp.text()).toBe(true);
    const worldData = (await worldHttp.json()) as { world: { id: string } };
    const worldId = worldData.world.id;

    // Start live method-1.0 session on the procedure fixture world via real /api/v1/sessions/start
    const startHttp = await page.request.post("/api/v1/sessions/start", {
      headers: { Origin: origin },
      data: { mode: "learn", worldId, budgetS: 900 },
    });
    expect(startHttp.ok(), await startHttp.text()).toBe(true);
    const startData = (await startHttp.json()) as {
      session: { id: string };
      initialStep: { screen?: { phase?: string }; item?: { id: string; itemInstanceId?: string } };
    };
    const sessionId = startData.session.id;

    // Open the live session in the browser at 390x844
    await page.goto(`/session?sessionId=${encodeURIComponent(sessionId)}`);
    await expect(page.getByTestId("session-exit-btn")).toBeVisible({ timeout: 20000 });

    const seenPhases = new Set<string>();
    const capturePhase = async (phase: string) => {
      if (seenPhases.has(phase)) return;
      seenPhases.add(phase);
      const idx = PHASES.indexOf(phase as (typeof PHASES)[number]) + 1;
      const filename = `0${idx}-${phase.toLowerCase()}.png`;
      await page.screenshot({ path: path.join(QA1_SCREENS_DIR, filename) });
    };

    let currentStep = startData.initialStep;
    let usedHint = false;
    let usedPeek = false;
    let usedMisconception = false;

    for (let guard = 0; guard < 35; guard += 1) {
      const phase = currentStep?.screen?.phase ?? "PREVIEW";
      await capturePhase(phase);
      if (phase === "ADVANCE") break;

      const item = currentStep?.item as { id?: string; itemInstanceId?: string } | undefined;
      const instanceId = item?.itemInstanceId ?? item?.id;
      if (item && instanceId && !usedHint && phase === "PREVIEW") {
        // Trigger a hint via real /api/v1/sessions/:id/help
        const hintRes = await page.evaluate(
          async ({ sId }) => {
            const res = await fetch(`/api/v1/sessions/${encodeURIComponent(sId)}/help`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ kind: "hint" }),
            });
            return res.ok;
          },
          { sId: sessionId },
        );
        expect(hintRes).toBe(true);
        usedHint = true;
      }

      if (item && instanceId && !usedMisconception && phase === "PREVIEW") {
        // Submit one misconception answer on the probe item via real /api/v1/sessions/:id/attempt
        const attemptRes = await page.evaluate(
          async ({ sId, instId }) => {
            const res = await fetch(`/api/v1/sessions/${encodeURIComponent(sId)}/attempt`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                clientAttemptId: crypto.randomUUID(),
                itemInstanceId: instId,
                rawAnswer: "b",
                assistanceLevel: 1,
                tryNo: 1,
                latencyMs: 1200,
              }),
            });
            return { ok: res.ok, status: res.status, data: await res.json() };
          },
          { sId: sessionId, instId: instanceId },
        );
        expect(attemptRes.ok, JSON.stringify(attemptRes)).toBe(true);
        usedMisconception = true;
        const nextStep = (attemptRes.data as { nextStep?: typeof currentStep }).nextStep;
        if (nextStep) {
          currentStep = nextStep;
          await page.reload();
          await expect(page.getByTestId("session-exit-btn")).toBeVisible({ timeout: 10000 });
          continue;
        }
      }

      if (item && instanceId && !usedPeek && phase === "GUIDE") {
        // Trigger a peek at the model via real /api/v1/sessions/:id/help
        const peekRes = await page.evaluate(
          async ({ sId }) => {
            const res = await fetch(`/api/v1/sessions/${encodeURIComponent(sId)}/help`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ kind: "worked_example" }),
            });
            return res.ok;
          },
          { sId: sessionId },
        );
        expect(peekRes).toBe(true);
        usedPeek = true;
      }

      // Advance to the next step (clicking the visible Continue button if present, else /advance)
      const continueBtn = page.getByTestId("screen-continue-btn");
      if (await continueBtn.isVisible().catch(() => false)) {
        const [advResp] = await Promise.all([
          page.waitForResponse((r) => r.url().includes(`/api/v1/sessions/${sessionId}/advance`)),
          continueBtn.click(),
        ]);
        const advData = (await advResp.json()) as { step?: typeof currentStep };
        if (advData.step) currentStep = advData.step;
      } else {
        const advRes = await page.evaluate(
          async ({ sId }) => {
            const res = await fetch(`/api/v1/sessions/${encodeURIComponent(sId)}/advance`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({}),
            });
            return { ok: res.ok, data: await res.json() };
          },
          { sId: sessionId },
        );
        expect(advRes.ok).toBe(true);
        const step = (advRes.data as { step?: typeof currentStep }).step;
        if (!step) break;
        currentStep = step;
        await page.reload();
        await expect(page.getByTestId("session-exit-btn")).toBeVisible({ timeout: 10000 });
      }
    }

    expect(usedHint).toBe(true);
    expect(usedPeek).toBe(true);
    expect(usedMisconception).toBe(true);
    for (const p of PHASES) {
      expect(seenPhases.has(p), `Missing phase ${p}`).toBe(true);
    }

    // Verify decision_traces recorded method-1.0 phases in DB
    const traces = await db
      .select()
      .from(decisionTraces)
      .where(eq(decisionTraces.sessionId, sessionId));
    expect(traces.some((t) => t.policyVersion === "method-1.0")).toBe(true);
  });
});
