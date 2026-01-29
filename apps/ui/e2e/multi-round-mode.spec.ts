/**
 * E2E Tests for Multi-Round Mode
 * 
 * Verifies that round timeline, critiques, and RFC6902 patch diffs are displayed correctly
 * while maintaining fail-closed contract enforcement.
 */

import { test, expect } from "@playwright/test";
import { isRealApiMode, getTimeout, logTestInfo, ensureAppReady } from "./test-utils";
import {
  createDebateResponseWithRounds,
} from "../src/mocks/data";

test.describe("Multi-Round Mode", () => {
  test.beforeEach(async ({ page }) => {
    logTestInfo("Starting multi-round mode test");

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        console.log(`Browser console error: ${msg.text()}`);
      }
    });
  });

  test("displays round timeline with critiques and RFC6902 patches", async ({ page }) => {
    // Skip in real API mode for now (requires backend support)
    if (isRealApiMode) {
      test.skip();
    }

    // Mock multi-round response
    await page.route("**/v1/sessions/*/debate/run", async (route) => {
      const url = new URL(route.request().url());
      const sessionId = url.pathname.split("/")[2];
      const response = createDebateResponseWithRounds(sessionId);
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
    await queryInput.fill("Test query for multi-round mode");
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

    // Verify round timeline is displayed
    await expect(page.locator("text=Debate Rounds Timeline")).toBeVisible({
      timeout: getTimeout(5000),
    });

    // Verify round 1 (position generation) is visible
    await expect(page.locator("text=Round 1")).toBeVisible();

    // Expand round 1
    const round1Toggle = page.locator('button[aria-expanded="false"]').first();
    if (await round1Toggle.isVisible({ timeout: 2000 }).catch(() => false)) {
      await round1Toggle.click();
    }

    // Verify outputs are shown
    await expect(page.locator("text=Outputs")).toBeVisible({ timeout: getTimeout(2000) });

    // Verify round 1.5 (critique) is visible
    await expect(page.locator("text=Round 1.5")).toBeVisible();

    // Verify round 2 (revision) is visible
    await expect(page.locator("text=Round 2")).toBeVisible();

    // Expand round 2 and check for patches tab
    const round2Toggles = page.locator('button[aria-expanded="false"]');
    const round2Count = await round2Toggles.count();
    if (round2Count > 0) {
      await round2Toggles.nth(round2Count - 1).click();
    }

    // Check for RFC6902 patches tab
    await expect(page.locator("text=RFC6902 Patches")).toBeVisible({
      timeout: getTimeout(2000),
    });

    // Click patches tab
    const patchesTab = page.locator('button:has-text("RFC6902 Patches")');
    if (await patchesTab.isVisible({ timeout: 2000 }).catch(() => false)) {
      await patchesTab.click();
    }

    // Verify patch operations are displayed
    await expect(page.locator("text=replace").or(page.locator("text=add"))).toBeVisible({
      timeout: getTimeout(2000),
    });

    // Verify contract assertions still hold
    const positionCards = page.locator('[class*="position-card"], .position-card');
    const positionCount = await positionCards.count();
    expect(positionCount).toBeGreaterThanOrEqual(2);

    // Verify receipt is still displayed (fail-closed)
    const verificationToggle = page.locator("text=Verification").first();
    await expect(verificationToggle).toBeVisible();

    logTestInfo("✓ Multi-round mode test passed!");
  });

  test("degrades gracefully when rounds data is missing", async ({ page }) => {
    // Skip in real API mode
    if (isRealApiMode) {
      test.skip();
    }

    // Use default response (no rounds)
    await page.goto("/");
    await ensureAppReady(page);

    const queryInput = page.locator('textarea#query');
    await queryInput.fill("Test query without rounds");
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

    // Round timeline should not be visible (graceful degradation)
    await expect(page.locator("text=Debate Rounds Timeline")).not.toBeVisible();

    // But positions should still be displayed (contract maintained)
    const positionCards = page.locator('[class*="position-card"], .position-card');
    const positionCount = await positionCards.count();
    expect(positionCount).toBeGreaterThanOrEqual(2);

    logTestInfo("✓ Graceful degradation test passed!");
  });
});
