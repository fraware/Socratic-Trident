/**
 * E2E Tests for Tournament Mode
 * 
 * Verifies that tournament rankings and match log are displayed correctly
 * while maintaining fail-closed contract enforcement.
 */

import { test, expect } from "@playwright/test";
import { isRealApiMode, getTimeout, logTestInfo, ensureAppReady } from "./test-utils";
import {
  createDebateResponseWithTournament,
  generateSessionId,
} from "../src/mocks/data";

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

    // Mock tournament response
    await page.route("**/v1/sessions/*/debate/run", async (route) => {
      const url = new URL(route.request().url());
      const sessionId = url.pathname.split("/")[2];
      const response = createDebateResponseWithTournament(sessionId);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(response),
      });
    });

    // Navigate to landing page
    await page.goto("/");
    await ensureAppReady(page);

    // Create session
    const queryInput = page.locator('textarea#query');
    await queryInput.fill("Test query for tournament mode");
    const submitButton = page.getByRole("button", { name: /create session/i });
    await submitButton.click();

    // Complete inquiry gate
    await expect(page).toHaveURL(/\/s\/[^/]+\/inquiry/, { timeout: getTimeout(10000) });
    await expect(page.locator("h2")).toContainText("Inquiry Gate");

    const firstInput = page.locator('input[id*="q-scope"], input[type="text"]').first();
    if (await firstInput.isVisible({ timeout: 2000 }).catch(() => false)) {
      await firstInput.fill("Test scope");
    }

    const proceedButton = page.getByRole("button", { name: /proceed|submit|continue/i });
    await expect(proceedButton).toBeEnabled({ timeout: getTimeout(5000) });
    await proceedButton.click();

    // Navigate to debate page
    await expect(page).toHaveURL(/\/s\/[^/]+\/debate/, { timeout: getTimeout(10000) });
    await expect(page.locator("h2")).toContainText("Structured Debate");

    // Run debate
    const runDebateButton = page.getByRole("button", { name: /run debate/i });
    if (await runDebateButton.isVisible({ timeout: 2000 }).catch(() => false)) {
      await runDebateButton.click();
    }

    // Wait for debate results
    await expect(page.locator("text=PROPONENT").or(page.locator("text=pro"))).toBeVisible({
      timeout: getTimeout(30000),
    });

    // Verify tournament panel is displayed
    await expect(page.locator("text=Tournament Rankings")).toBeVisible({
      timeout: getTimeout(5000),
    });

    // Verify rankings tab shows positions
    await expect(page.locator("text=Rankings")).toBeVisible();
    await expect(page.locator("text=Match Log")).toBeVisible();

    // Check that rankings are displayed
    const rankingsTab = page.locator('button:has-text("Rankings")');
    await rankingsTab.click();
    await expect(page.locator("text=PROPONENT").or(page.locator("text=pro"))).toBeVisible();
    await expect(page.locator("text=DEVILS_ADVOCATE").or(page.locator("text=con"))).toBeVisible();

    // Check match log tab
    const matchesTab = page.locator('button:has-text("Match Log")');
    await matchesTab.click();
    await expect(page.locator("text=vs")).toBeVisible();

    // Verify contract assertions still hold
    const positionCards = page.locator('[class*="position-card"], .position-card');
    const positionCount = await positionCards.count();
    expect(positionCount).toBeGreaterThanOrEqual(2);

    // Verify receipt is still displayed (fail-closed)
    const verificationToggle = page.locator("text=Verification").first();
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

    // Complete inquiry and run debate
    await expect(page).toHaveURL(/\/s\/[^/]+\/inquiry/, { timeout: getTimeout(10000) });
    const proceedButton = page.getByRole("button", { name: /proceed|submit|continue/i });
    await expect(proceedButton).toBeEnabled({ timeout: getTimeout(5000) });
    await proceedButton.click();

    await expect(page).toHaveURL(/\/s\/[^/]+\/debate/, { timeout: getTimeout(10000) });
    const runDebateButton = page.getByRole("button", { name: /run debate/i });
    if (await runDebateButton.isVisible({ timeout: 2000 }).catch(() => false)) {
      await runDebateButton.click();
    }

    await expect(page.locator("text=PROPONENT").or(page.locator("text=pro"))).toBeVisible({
      timeout: getTimeout(30000),
    });

    // Tournament panel should not be visible (graceful degradation)
    await expect(page.locator("text=Tournament Rankings")).not.toBeVisible();

    // But positions should still be displayed (contract maintained)
    const positionCards = page.locator('[class*="position-card"], .position-card');
    const positionCount = await positionCards.count();
    expect(positionCount).toBeGreaterThanOrEqual(2);

    logTestInfo("✓ Graceful degradation test passed!");
  });
});
