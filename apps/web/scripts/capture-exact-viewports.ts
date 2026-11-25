/* eslint-disable no-console */
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "@playwright/test";

const PORT = 3199;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const REPO_OUT_DIR = path.resolve(process.cwd(), "docs/screenshots");
const ARTIFACT_OUT_DIR =
  "/Users/gyan/.gemini/antigravity/brain/3a6d9ff9-7c43-4b64-9ba8-abc9e83967ad/screenshots";

fs.mkdirSync(REPO_OUT_DIR, { recursive: true });
fs.mkdirSync(ARTIFACT_OUT_DIR, { recursive: true });

async function saveScreenshot(page: Page, filename: string, caption: string, fullPage = false) {
  const repoPath = path.join(REPO_OUT_DIR, filename);
  const artifactPath = path.join(ARTIFACT_OUT_DIR, filename);

  await page.screenshot({ path: repoPath, fullPage });
  fs.copyFileSync(repoPath, artifactPath);
  console.log(`✓ Saved [${filename}]: ${caption}`);
}

async function loginAs(page: Page, username: string, pin: string, joinCode = "DEMO7A") {
  await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
  await page.fill("#joinCode", joinCode);
  await page.fill("#username", username);
  await page.fill("#pin", pin);
  await page.click("button[type='submit']");
  await page.waitForURL(/\/home/, { timeout: 10000 });
}

async function waitForServer(url: string, timeoutMs = 20000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Server at ${url} did not become ready within ${timeoutMs}ms`);
}

async function captureDevUi() {
  const devPort = 3198;
  const devUrl = `http://localhost:${devPort}`;
  console.log(`Starting Next dev server on port ${devPort} for /dev/ui captures...`);
  const devProcess: ChildProcess = spawn(
    "pnpm",
    ["exec", "next", "dev", "--port", String(devPort)],
    {
      cwd: path.resolve(process.cwd(), "apps/web"),
      env: {
        ...process.env,
        NEXT_DIST_DIR: ".next/capture-dev",
      },
      stdio: "inherit",
    },
  );

  try {
    await waitForServer(`${devUrl}/api/v1/health`, 90000);
    const browser: Browser = await chromium.launch({ headless: true });
    try {
      const desktopContext = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 2,
      });
      const desktopPage = await desktopContext.newPage();
      await desktopPage.goto(`${devUrl}/dev/ui`, { waitUntil: "networkidle", timeout: 90000 });
      await desktopPage.waitForTimeout(800);
      await saveScreenshot(
        desktopPage,
        "dev_ui_1440x900.png",
        "UI Component Catalogue (/dev/ui Desktop 1440px)",
        true,
      );

      const mobileContext = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      });
      const mobilePage = await mobileContext.newPage();
      await mobilePage.goto(`${devUrl}/dev/ui`, { waitUntil: "networkidle", timeout: 90000 });
      await mobilePage.waitForTimeout(800);
      await saveScreenshot(
        mobilePage,
        "dev_ui_390x844.png",
        "UI Component Catalogue (/dev/ui Mobile 390px)",
        true,
      );
    } finally {
      await browser.close();
    }
  } finally {
    devProcess.kill("SIGTERM");
  }
}

async function main() {
  if (process.argv.includes("--dev-ui")) {
    await captureDevUi();
    return;
  }

  console.log(`Starting standalone server on port ${PORT}...`);
  const serverProcess: ChildProcess = spawn("node", [".next/standalone/apps/web/server.js"], {
    cwd: path.resolve(process.cwd(), "apps/web"),
    env: {
      ...process.env,
      PORT: String(PORT),
      NODE_ENV: "production",
      PLAYWRIGHT_TEST: "1",
    },
    stdio: "inherit",
  });

  try {
    await waitForServer(`${BASE_URL}/api/v1/health`);
    console.log("Server healthy! Launching Playwright browser...");

    const browser: Browser = await chromium.launch({ headless: true });

    try {
      // 1. DESKTOP CAPTURES: 1440 x 900
      console.log("\n--- Capturing Desktop Viewports (1440x900) ---");
      const desktopContext = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 2,
      });
      const desktopPage = await desktopContext.newPage();

      // Home Desktop
      await loginAs(desktopPage, "meera", "333333");
      await desktopPage.waitForTimeout(1000);
      await saveScreenshot(
        desktopPage,
        "home_desktop_1440x900.png",
        "Home Dashboard (Desktop 1440x900)",
      );

      // Lesson Player Desktop
      await desktopPage.goto(`${BASE_URL}/lesson/lesson-maths-frac-part-1`, {
        waitUntil: "networkidle",
      });
      await desktopPage.waitForTimeout(1000);
      const exploreBtn = desktopPage.locator("button:has-text('Let\\'s Explore')").first();
      if (await exploreBtn.isVisible()) {
        await exploreBtn.click();
        await desktopPage.waitForTimeout(1000);
      }
      await saveScreenshot(
        desktopPage,
        "lesson_desktop_1440x900.png",
        "Lesson Player (Desktop 1440x900 - Fractions Interactive)",
      );

      // 2. MOBILE CAPTURES: 390 x 844
      console.log("\n--- Capturing Mobile Viewports (390x844) ---");
      const mobileContext = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      });
      const mobilePage = await mobileContext.newPage();

      // Home Mobile
      await loginAs(mobilePage, "meera", "333333");
      await mobilePage.waitForTimeout(1000);
      await saveScreenshot(
        mobilePage,
        "home_mobile_390x844.png",
        "Home Dashboard (Mobile 390x844)",
      );

      // Lesson Player Mobile
      await mobilePage.goto(`${BASE_URL}/lesson/lesson-maths-frac-part-1`, {
        waitUntil: "networkidle",
      });
      await mobilePage.waitForTimeout(1000);
      const mobileExploreBtn = mobilePage.locator("button:has-text('Let\\'s Explore')").first();
      if (await mobileExploreBtn.isVisible()) {
        await mobileExploreBtn.click();
        await mobilePage.waitForTimeout(1000);
      }
      await saveScreenshot(
        mobilePage,
        "lesson_mobile_390x844.png",
        "Lesson Player (Mobile 390x844 - Fractions Interactive)",
      );

      console.log("\nExact viewport screenshots captured successfully!");
    } finally {
      await browser.close();
    }
  } finally {
    serverProcess.kill("SIGTERM");
  }
}

main().catch((err) => {
  console.error("Error capturing screenshots:", err);
  process.exit(1);
});
