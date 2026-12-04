import { test, expect, type Page } from "@playwright/test";
import { DEMO_ADMIN, demoAdminTotp, ownAddressHeaders } from "./staff-auth";
import AxeBuilder from "@axe-core/playwright";
import { ALL_COMPONENT_IDS } from "@gaps/contracts/intel";

async function assertNoSeriousOrCriticalAxe(page: Page, label: string) {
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
  expect(severe, `Axe serious/critical violations on ${label}:\n${summary}`).toEqual([]);
}

test.describe("Pilot Console: /console/components", () => {
  test("denies unauthenticated and student callers with 404", async ({ page }) => {
    const anonRes = await page.goto("/console/components");
    expect(anonRes?.status()).toBe(404);
    await expect(page.getByText("Component Registry Catalogue")).toHaveCount(0);

    const studentLogin = await page.request.post("/api/v1/auth/student-login", {
      data: { joinCode: "DEMO7A", username: "meera", pin: "333333" },
    });
    expect(studentLogin.status()).toBe(200);

    const studentRes = await page.goto("/console/components");
    expect(studentRes?.status()).toBe(404);
    await expect(page.getByText("Component Registry Catalogue")).toHaveCount(0);
  });

  test("renders every registered component across every fixture with zero fallbacks and zero axe violations", async ({
    page,
  }) => {
    const staffLogin = await page.request.post("/api/v1/auth/staff-login", {
      data: { ...DEMO_ADMIN, totp: await demoAdminTotp() },
      headers: ownAddressHeaders(),
    });
    expect(staffLogin.status()).toBe(200);

    const res = await page.goto("/console/components");
    expect(res?.status()).toBe(200);

    await expect(page.getByRole("heading", { name: "Component Registry Catalogue" })).toBeVisible();
    await expect(page.getByTestId("console-component-count")).toContainText(
      `${ALL_COMPONENT_IDS.length} components`,
    );

    // Every registered component card should be present, with zero error boundaries / fallbacks.
    for (const id of ALL_COMPONENT_IDS) {
      await expect(page.getByTestId(`console-entry-${id}`)).toBeVisible();
    }
    await expect(page.getByTestId("screen-fallback")).toHaveCount(0);

    // Accessibility toggles should apply live to rendered Screen instances.
    await page.getByTestId("console-toggle-reduced-motion").click();
    const screenReaderBtn = page.getByTestId("console-toggle-screen-reader");
    await screenReaderBtn.click();
    await expect(
      page.locator("[data-testid='screen-root'][data-reduced-motion='true']").first(),
    ).toBeVisible();
    await expect(
      page.locator("[data-testid='screen-root'][data-screen-reader='true']").first(),
    ).toBeVisible();
    await expect(page.getByTestId("screen-visual-alt-visible").first()).toBeVisible();
    // Wait for the button's 100ms CSS variant transition to settle on --primary (#2563eb)
    await expect(screenReaderBtn).toHaveCSS("background-color", "rgb(37, 99, 235)");

    await assertNoSeriousOrCriticalAxe(page, "/console/components");
  });
});
