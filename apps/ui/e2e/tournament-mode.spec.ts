/**
 * E2E Tests for Tournament Mode
 * 
 * Verifies that tournament rankings and match log are displayed correctly
 * while maintaining fail-closed contract enforcement.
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

test.describe("Tournament Mode", () => {
  test.beforeEach(async ({ page }) => {
    logTestInfo("Starting tournament mode test");

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        console.log(`Browser console error: ${msg.text()}`);
      }
    });
  });

  test("displays tournament rankings and match log", async ({ page }) => {
    // Skip in real API mode for now (requires backend support)
    if (isRealApiMode) {
      test.skip();
    }

    await page.goto("/");
    await ensureAppReady(page);
    await setE2eDebateScenario(page, "tournament");

    // Create session
    const queryInput = page.locator('textarea#query');
    await queryInput.fill("Test query for tournament mode");
    const submitButton = page.getByRole("button", { name: /create session/i });
    await submitButton.click();

    // Complete inquiry gate
    await expect(page).toHaveURL(/\/s\/[^/]+\/inquiry/, { timeout: getTimeout(10000) });
    await expect(page.locator("h2")).toContainText("Shape your debate");

    await completeInquiryWizard(page);

    await expect(page).toHaveURL(/\/s\/[^/]+\/debate/, { timeout: getTimeout(10000) });
    await expect(page.locator("h2")).toContainText("Structured Debate");

    // Run debate
    const runDebateButton = page.getByRole("button", { name: /run debate/i });
    if (await runDebateButton.isVisible({ timeout: 2000 }).catch(() => false)) {
      await runDebateButton.click();
    }

    await expect(page.locator("[data-testid='position-card']").first()).toBeVisible({
      timeout: getTimeout(30000),
    });

    // Verify tournament panel is displayed
    await expect(page.locator("text=Tournament Rankings")).toBeVisible({
      timeout: getTimeout(5000),
    });

    // Verify rankings tab shows positions
    await expect(page.getByRole("tab", { name: /rankings/i })).toBeVisible();
    await expect(page.getByRole("tab", { name: /match log/i })).toBeVisible();

    // Check that rankings are displayed
    const rankingsTab = page.locator('button:has-text("Rankings")');
    await rankingsTab.click();
    await expect(page.getByText(/\bPROPONENT\b/).first()).toBeVisible();
    await expect(page.getByText(/DEVILS ADVOCATE/i).first()).toBeVisible();
    await expect(page.getByText(/Tie-break order:/i)).toBeVisible();
    await expect(page.getByText(/Only 1 match/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /Export CSV/i })).toBeVisible();

    // Check match log tab
    const matchesTab = page.locator('button:has-text("Match Log")');
    await matchesTab.click();
    await expect(page.getByText(/^vs$/).first()).toBeVisible();
    await expect(page.getByText(/beat/i).first()).toBeVisible();

    // Verify contract assertions still hold
    const positionCards = page.locator("[data-testid='position-card']");
    const positionCount = await positionCards.count();
    expect(positionCount).toBeGreaterThanOrEqual(2);

    // Verify receipt is still displayed (fail-closed)
    const verificationToggle = page.locator(".verification-panel > button").first();
    await expect(verificationToggle).toBeVisible();

    logTestInfo("✓ Tournament mode test passed!");
  });

  test("degrades gracefully when tournament data is missing", async ({ page }) => {
    // Skip in real API mode
    if (isRealApiMode) {
      test.skip();
    }

    // Use default response (no tournament)
    await page.goto("/");
    await ensureAppReady(page);

    const queryInput = page.locator('textarea#query');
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

    // Tournament panel should not be visible (graceful degradation)
    await expect(page.locator("text=Tournament Rankings")).not.toBeVisible();

    // But positions should still be displayed (contract maintained)
    const positionCards = page.locator("[data-testid='position-card']");
    const positionCount = await positionCards.count();
    expect(positionCount).toBeGreaterThanOrEqual(2);

    logTestInfo("✓ Graceful degradation test passed!");
  });
});
