/**
 * Tournament data may still appear in bundles; the structured debate page no longer
 * surfaces the tournament rankings panel.
 */

import { test, expect } from "@playwright/test";
import {
  isRealApiMode,
  getTimeout,
  logTestInfo,
  ensureAppReady,
  completeInquiryWizard,
} from "./test-utils";
import { setE2eDebateScenario } from "./test-utils";

test.describe("Tournament (not shown on debate page)", () => {
  test.beforeEach(async ({ page }) => {
    logTestInfo("Starting tournament visibility test");

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        console.log(`Browser console error: ${msg.text()}`);
      }
    });
  });

  test("tournament payload does not show rankings panel on structured debate", async ({ page }) => {
    if (isRealApiMode) {
      test.skip();
    }

    await page.goto("/");
    await ensureAppReady(page);
    await setE2eDebateScenario(page, "tournament");

    const queryInput = page.locator("textarea#query");
    await queryInput.fill("Test query for tournament mode");
    const submitButton = page.getByRole("button", { name: /create session/i });
    await submitButton.click();

    await expect(page).toHaveURL(/\/s\/[^/]+\/inquiry/, { timeout: getTimeout(10000) });
    await expect(page.locator("h2")).toContainText("Shape your debate");

    await completeInquiryWizard(page);

    await expect(page).toHaveURL(/\/s\/[^/]+\/debate/, { timeout: getTimeout(10000) });
    await expect(page.locator("h2")).toContainText("Structured Debate");

    const runDebateButton = page.getByRole("button", { name: /run debate/i });
    if (await runDebateButton.isVisible({ timeout: 2000 }).catch(() => false)) {
      await runDebateButton.click();
    }

    await expect(page.locator("[data-testid='position-card']").first()).toBeVisible({
      timeout: getTimeout(30000),
    });

    await expect(page.locator("text=Tournament Rankings")).not.toBeVisible();

    const positionCards = page.locator("[data-testid='position-card']");
    const positionCount = await positionCards.count();
    expect(positionCount).toBeGreaterThanOrEqual(2);

    logTestInfo("Tournament panel correctly hidden; positions visible.");
  });

  test("degrades gracefully when tournament data is missing", async ({ page }) => {
    if (isRealApiMode) {
      test.skip();
    }

    await page.goto("/");
    await ensureAppReady(page);

    const queryInput = page.locator("textarea#query");
    await queryInput.fill("Test query without tournament");
    const submitButton = page.getByRole("button", { name: /create session/i });
    await submitButton.click();

    await expect(page).toHaveURL(/\/s\/[^/]+\/inquiry/, { timeout: getTimeout(10000) });
    await completeInquiryWizard(page);

    await expect(page).toHaveURL(/\/s\/[^/]+\/debate/, { timeout: getTimeout(10000) });
    const runDebateButton = page.getByRole("button", { name: /run debate/i });
    if (await runDebateButton.isVisible({ timeout: 2000 }).catch(() => false)) {
      await runDebateButton.click();
    }

    await expect(page.locator("[data-testid='position-card']").first()).toBeVisible({
      timeout: getTimeout(30000),
    });

    await expect(page.locator("text=Tournament Rankings")).not.toBeVisible();

    const positionCards = page.locator("[data-testid='position-card']");
    const positionCount = await positionCards.count();
    expect(positionCount).toBeGreaterThanOrEqual(2);

    logTestInfo("Graceful degradation test passed!");
  });
});
