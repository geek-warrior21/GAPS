/* eslint-disable no-console */
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

/**
 * Developer tools, exercised where they are allowed to exist: a development
 * server (never the production build) started with DEV_TOOLS_ENABLED=true, and
 * only for a signed-in staff admin (the remaining developer page is /dev/ui).
 * The production build's refusal is covered
 * by S24 in student-journey.spec.ts.
 */

test.describe("Developer tools (development server, explicitly enabled)", () => {
  test.beforeEach(async ({ page }) => {
    page.on("pageerror", (err) => console.log("[BROWSER ERROR]:", err.message));
  });

  test("D8: /dev/ui renders all primitives with zero serious/critical axe violations on desktop and mobile", async ({
    page,
  }) => {
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      const res = await page.goto("/dev/ui");
      expect(res?.status()).toBe(200);

      await expect(page.getByRole("heading", { name: "UI component catalogue" })).toBeVisible();
      await expect(page.getByRole("img", { name: "3 over 4" }).first()).toBeVisible();
      await expect(page.getByRole("img", { name: "125 Sparks" })).toBeVisible();

      const audit = await new AxeBuilder({ page }).analyze();
      const seriousOrCritical = audit.violations.filter(
        (v) => v.impact === "serious" || v.impact === "critical",
      );
      expect(
        seriousOrCritical,
        `Axe violations at ${viewport.width}px: ${JSON.stringify(seriousOrCritical)}`,
      ).toEqual([]);
    }

    // Exercise Sheet open, Escape close, 44px close button, and responsive bottom-sheet (<768px) vs right-panel (>=768px) geometry
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTestId("open-sheet-btn").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const desktopSheetBox = await dialog.boundingBox();
    expect(desktopSheetBox?.width).toBe(420);
    expect(desktopSheetBox?.x).toBe(1440 - 420);
    expect(desktopSheetBox?.height).toBe(900);
    const closeBtn = dialog.getByRole("button", { name: "Close", exact: true });
    await expect(closeBtn).toBeVisible();
    const box = await closeBtn.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    const sheetAudit = await new AxeBuilder({ page }).analyze();
    expect(
      sheetAudit.violations.filter((v) => v.impact === "serious" || v.impact === "critical"),
    ).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    // Under 768px, Sheet anchors as a bottom sheet spanning full viewport width
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId("open-sheet-btn").click();
    await expect(dialog).toBeVisible();
    const mobileSheetBox = await dialog.boundingBox();
    expect(mobileSheetBox?.width).toBe(390);
    expect(mobileSheetBox ? Math.round(mobileSheetBox.y + mobileSheetBox.height) : 0).toBe(844);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });
});
