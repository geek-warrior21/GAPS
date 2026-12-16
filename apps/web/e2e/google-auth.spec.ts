import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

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

function assertGoogleAuthUrlParams(authUrlString: string) {
  const url = new URL(authUrlString);
  expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
  expect(url.searchParams.get("client_id")).toBe("e2e-dummy-client-id.apps.googleusercontent.com");
  expect(url.searchParams.get("redirect_uri")).toMatch(/\/api\/v1\/auth\/google\/callback$/);
  expect(url.searchParams.get("response_type")).toBe("code");
  expect(url.searchParams.get("scope")).toBe("openid email profile");
  expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  expect(url.searchParams.get("code_challenge")).toBeTruthy();
  expect(url.searchParams.get("state")).toBeTruthy();
  expect(url.searchParams.get("nonce")).toBeTruthy();
  expect(url.searchParams.get("prompt")).toBe("select_account");
  expect(url.searchParams.has("access_type")).toBe(false);
  expect(url.searchParams.has("login_hint")).toBe(false);
  expect(url.searchParams.has("hd")).toBe(false);
}

test.describe("Sign in with Google (adult learners)", () => {
  test("login Email tab renders Google button with accessible UI and navigates to Google auth URL", async ({
    page,
  }, testInfo) => {
    const isDesktop = testInfo.project.name === "Desktop Chrome";
    await page.setViewportSize(
      isDesktop ? { width: 1440, height: 900 } : { width: 390, height: 844 },
    );

    await page.goto("/login");
    const googleBtn = page.getByTestId("google-signin-button");
    await expect(googleBtn).toBeVisible();
    await expect(googleBtn).toContainText("Continue with Google");
    await expect(page.getByText("Signed up with Google? Use Continue with Google.")).toBeVisible();

    const box = await googleBtn.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(44);

    await assertNoSeriousOrCriticalAxe(page, "Login Email tab with Google enabled");

    // Class code tab must remain unchanged with no Google button
    await page.getByTestId("login-tab-class").click();
    await expect(page.locator("#joinCode")).toBeVisible();
    await expect(page.getByTestId("google-signin-button")).toHaveCount(0);
    await assertNoSeriousOrCriticalAxe(page, "Login Class code tab with Google enabled");

    // Switch back to Email tab and stub Google's authorization endpoint
    await page.getByTestId("login-tab-email").click();
    await expect(googleBtn).toBeVisible();

    let capturedAuthUrl = "";
    await page.route("https://accounts.google.com/o/oauth2/v2/auth**", async (route) => {
      capturedAuthUrl = route.request().url();
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: "<!doctype html><html><body><h1>Stub Google Sign-In</h1></body></html>",
      });
    });

    await googleBtn.click();
    await expect(page.getByRole("heading", { name: "Stub Google Sign-In" })).toBeVisible();
    assertGoogleAuthUrlParams(capturedAuthUrl);
  });

  test("/login?google=cancelled displays message and removes the query parameter", async ({
    page,
  }, testInfo) => {
    const isDesktop = testInfo.project.name === "Desktop Chrome";
    await page.setViewportSize(
      isDesktop ? { width: 1440, height: 900 } : { width: 390, height: 844 },
    );

    await page.goto("/login?google=cancelled");
    await expect(page.getByTestId("google-signin-button")).toBeVisible();
    await expect(page.locator("main [role='alert']")).toContainText(
      "Google sign-in was cancelled. You can try again or use your email.",
    );

    await expect.poll(() => new URL(page.url()).searchParams.has("google")).toBe(false);
    await assertNoSeriousOrCriticalAxe(page, "Login after Google cancelled");
  });

  test("/signup shows no_account notice, enforces notice agreement before Google, and passes axe across steps", async ({
    page,
  }, testInfo) => {
    const isDesktop = testInfo.project.name === "Desktop Chrome";
    await page.setViewportSize(
      isDesktop ? { width: 1440, height: 900 } : { width: 390, height: 844 },
    );

    await page.goto("/signup?google=no_account");
    await expect(page.locator("main [role='alert']")).toContainText(
      "There's no Gaps account for that Google account yet. Let's create one.",
    );
    await expect.poll(() => new URL(page.url()).searchParams.has("google")).toBe(false);
    await assertNoSeriousOrCriticalAxe(page, "Signup birth step with no_account banner");

    const nowYear = new Date().getFullYear();

    // Under-18 under adult_only policy routes to the grown-up message and passes axe
    await page.route("**/api/v1/auth/signup/policy", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ policy: "adult_only" }),
      });
    });
    await page.goto("/signup");
    await expect(page.getByRole("button", { name: "Continue" })).toBeEnabled();
    await page.selectOption("#birthDay", "15");
    await page.selectOption("#birthMonth", "6");
    await page.selectOption("#birthYear", String(nowYear - 14));
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { name: "Let's bring in a grown-up" })).toBeVisible();
    await assertNoSeriousOrCriticalAxe(page, "Signup under-18 step");
    await page.unroute("**/api/v1/auth/signup/policy");

    // Under default open policy, a 14-year-old proceeds to account creation with the open notice
    await page.goto("/signup");
    await expect(page.getByRole("button", { name: "Continue" })).toBeEnabled();
    await page.selectOption("#birthDay", "15");
    await page.selectOption("#birthMonth", "6");
    await page.selectOption("#birthYear", String(nowYear - 14));
    await page.getByRole("button", { name: "Continue" }).click();

    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
    await expect(page.getByText(/ask a parent, teacher, or write to Gaps support/i)).toBeVisible();

    const signupGoogleBtn = page.getByTestId("google-signup-button");
    await expect(signupGoogleBtn).toBeVisible();
    const box = await signupGoogleBtn.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(44);

    // Notice checkbox sits above the Google button and email fields
    const agreeBox = await page.locator("#agree").boundingBox();
    const emailBox = await page.locator("#email").boundingBox();
    expect(agreeBox!.y).toBeLessThan(box!.y);
    expect(box!.y).toBeLessThan(emailBox!.y);

    await assertNoSeriousOrCriticalAxe(page, "Signup details step with Google enabled");

    // Clicking Google without agreeing shows agreeMissing and never starts OAuth
    let startCalled = false;
    await page.route("**/api/v1/auth/google/start", async (route) => {
      startCalled = true;
      await route.continue();
    });
    await signupGoogleBtn.click();
    await expect(page.locator("main [role='alert']")).toContainText(
      "Tick the box to agree before creating your account.",
    );
    expect(startCalled).toBe(false);
    await page.unroute("**/api/v1/auth/google/start");

    // Now tick agreement and stub Google consent redirect
    await page.locator("#agree").check();
    if (
      await page
        .locator("#parentAck")
        .isVisible()
        .catch(() => false)
    ) {
      await page.locator("#parentAck").check();
    }
    let capturedAuthUrl = "";
    await page.route("https://accounts.google.com/o/oauth2/v2/auth**", async (route) => {
      capturedAuthUrl = route.request().url();
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: "<!doctype html><html><body><h1>Stub Google Sign-Up</h1></body></html>",
      });
    });

    await signupGoogleBtn.click();
    await expect(page.getByRole("heading", { name: "Stub Google Sign-Up" })).toBeVisible();
    assertGoogleAuthUrlParams(capturedAuthUrl);
  });
});
