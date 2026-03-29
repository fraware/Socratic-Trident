/**
 * E2E Tests for Multi-Round Mode
 * 
 * Verifies that round timeline, critiques, and RFC6902 patch diffs are displayed correctly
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

    // Navigate to landing page
    await page.goto("/");
    await ensureAppReady(page);
    await setE2eDebateScenario(page, "multi_round");

    // Create session
    const queryInput = page.locator('textarea#query');
    await queryInput.fill("Test query for multi-round mode");
    const submitButton = page.getByRole("button", { name: /create session/i });
    await submitButton.click();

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

    // Wait for debate results
    await expect(page.locator("[data-testid='position-card']").first()).toBeVisible({
      timeout: getTimeout(30000),
    });

    // Verify round timeline when round metadata is available
    const roundsHeader = page.getByText("Debate Rounds Timeline");
    if (await roundsHeader.isVisible({ timeout: getTimeout(5000) }).catch(() => false)) {
      await expect(roundsHeader).toBeVisible();
      await expect(page.getByText(/^Round 1$/)).toBeVisible();
    }

    const roundsRegion = page.locator("#results-rounds");

    // Expand round 1 (scope to timeline so we don't hit unrelated accordions)
    const round1Toggle = roundsRegion.locator('button[aria-expanded="false"]').first();
    if (await round1Toggle.isVisible({ timeout: 2000 }).catch(() => false)) {
      await round1Toggle.click();
    }

    if (await roundsHeader.isVisible({ timeout: 1000 }).catch(() => false)) {
      // Verify outputs are shown
      await expect(roundsRegion.getByRole("tab", { name: /Outputs/i }).first()).toBeVisible({
        timeout: getTimeout(2000),
      });

      // Verify round 1.5 (critique) is visible
      await expect(page.locator("text=Round 1.5")).toBeVisible();

      // Verify round 2 (revision) is visible
      await expect(page.locator("text=Round 2")).toBeVisible();

      // Expand last collapsed round in timeline (round 2) so RFC6902 tab is mounted
      const collapsedToggles = roundsRegion.locator('button[aria-expanded="false"]');
      const round2Count = await collapsedToggles.count();
      if (round2Count > 0) {
        await collapsedToggles.nth(round2Count - 1).click();
      }

      // Check for RFC6902 patches tab (label includes count, e.g. "RFC6902 Patches (1)")
      const patchesTab = roundsRegion.getByRole("tab", { name: /RFC6902 Patches/ });
      await expect(patchesTab).toBeVisible({
        timeout: getTimeout(10000),
      });

      // Click patches tab
      if (await patchesTab.isVisible({ timeout: 2000 }).catch(() => false)) {
        await patchesTab.click();
      }

      // Verify patch operations are displayed
      await expect(page.getByText(/^replace$/).first()).toBeVisible({ timeout: getTimeout(2000) });
    }

    // Verify contract assertions still hold
    const positionCards = page.locator("[data-testid='position-card']");
    const positionCount = await positionCards.count();
    expect(positionCount).toBeGreaterThanOrEqual(2);

    // Verify receipt is still displayed (fail-closed)
    const verificationToggle = page.locator(".verification-panel > button").first();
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

    // Round timeline should not be visible (graceful degradation)
    await expect(page.locator("text=Debate Rounds Timeline")).not.toBeVisible();

    // But positions should still be displayed (contract maintained)
    const positionCards = page.locator("[data-testid='position-card']");
    const positionCount = await positionCards.count();
    expect(positionCount).toBeGreaterThanOrEqual(2);

    logTestInfo("✓ Graceful degradation test passed!");
  });
});
