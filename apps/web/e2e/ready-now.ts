import type { Page } from "@playwright/test";

/**
 * Session 15: a typed topic is matched against the catalog and existing topics first. When an
 * earlier run (or the other viewport) already made a world for this topic, "Ready now" offers it
 * and waits for the learner. Specs that exercise generation choose "Something else", which
 * gates and generates as before. When nothing matches, the page leaves straight away.
 */
export async function chooseSomethingElseIfOffered(page: Page, leaves: RegExp): Promise<void> {
  const offers = page.getByTestId("ready-now-offers");
  const offered = await Promise.race([
    page.waitForURL(leaves, { timeout: 30_000 }).then(() => false),
    offers.waitFor({ state: "visible", timeout: 30_000 }).then(() => true),
  ]);
  if (offered) await page.getByTestId("ready-now-something-else").click();
}
