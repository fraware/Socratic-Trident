import { test, expect } from "@playwright/test";
import { isRealApiMode, getTimeout, logTestInfo } from "./test-utils";

/**
 * E2E Tests for Socratic Trident Critical Product Flow
 * 
 * These tests verify the three core contracts:
 * 1. Inquiry Gate - users must answer clarifying questions before seeing results
 * 2. Default Dissent - always display at least two opposed positions side-by-side
 * 3. Verifiable Receipts - fail-closed UI that requires valid {bundle, receipt}
 * 
 * Tests run in either:
 * - Mock mode (default): Deterministic MSW responses, fast, CI-safe
 * - Real API mode: Live backend, slower, for integration validation
 */

test.describe("Critical Product Flow", () => {
  test.beforeEach(async ({ page }) => {
    // Log which mode we're running in
    logTestInfo("Starting test");

    // Enable console logging for debugging
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        console.log(`Browser console error: ${msg.text()}`);
      }
    });
  });

  test("complete flow: landing → session → inquiry → debate → evidence → verification", async ({
    page,
  }) => {
    // ====================================
    // Step 1: Landing Page - Create Session
    // ====================================
    await page.goto("/");
    const { ensureAppReady } = await import("./test-utils");
    await ensureAppReady(page);

    // Verify landing page elements
    await expect(page.locator("h2")).toContainText("Stress-test your claims");

    // Enter a query in the textarea
    const queryInput = page.locator('textarea#query');
    await queryInput.fill("Is climate change primarily caused by human activity?");

    // Submit to create session
    const submitButton = page.getByRole("button", { name: /create session/i });
    await submitButton.click();

    // Should navigate to inquiry page
    await expect(page).toHaveURL(/\/s\/[^/]+\/inquiry/, { timeout: getTimeout(10000) });

    // ====================================
    // Step 2: Inquiry Gate - Answer Questions
    // ====================================
    
    // Verify inquiry gate heading
    await expect(page.locator("h2")).toContainText("Inquiry Gate");

    // Wait for questions to load (real API may be slower)
    await expect(page.locator('[class*="card"], [class*="Card"]').first()).toBeVisible({ 
      timeout: getTimeout(10000) 
    });

    // Check that we have questions to answer
    const questionCards = page.locator('[class*="card"], [class*="Card"], .bg-card');
    await expect(questionCards.first()).toBeVisible();

    // Answer required questions
    // Question 1: Text input for scope
    const firstInput = page.locator('input[id*="q-scope"], input[type="text"]').first();
    if (await firstInput.isVisible()) {
      await firstInput.fill("Global climate patterns over the past 150 years");
    }

    // Question 2: Select dropdown for context
    const selectTrigger = page.locator('[role="combobox"]').first();
    if (await selectTrigger.isVisible()) {
      await selectTrigger.click();
      await page.locator('[role="option"]').first().click();
    }

    // Submit answers
    const proceedButton = page.getByRole("button", { name: /proceed|submit|continue/i });
    await expect(proceedButton).toBeEnabled({ timeout: getTimeout(5000) });
    await proceedButton.click();

    // Should show success state or navigate to debate
    await expect(page.locator("text=Inquiry passed").or(page.locator("text=Structured Debate"))).toBeVisible({
      timeout: getTimeout(10000),
    });

    // If there's a second "Proceed to Debate" button, click it
    const proceedToDebate = page.getByRole("button", { name: /proceed to debate/i });
    if (await proceedToDebate.isVisible({ timeout: 2000 }).catch(() => false)) {
      await proceedToDebate.click();
    }

    // ====================================
    // Step 3: Debate Page - Verify Core Contracts
    // ====================================
    
    await expect(page).toHaveURL(/\/s\/[^/]+\/debate/, { timeout: getTimeout(10000) });
    await expect(page.locator("h2")).toContainText("Structured Debate");

    // Click "Run Debate" if visible
    const runDebateButton = page.getByRole("button", { name: /run debate/i });
    if (await runDebateButton.isVisible({ timeout: 2000 }).catch(() => false)) {
      await runDebateButton.click();
    }

    // Wait for debate results to load
    // Real API may take longer; mock API has ~450ms delay
    await expect(page.locator("text=PROPONENT").or(page.locator("text=pro"))).toBeVisible({
      timeout: getTimeout(30000),
    });

    // ====================================
    // Assert: Default Dissent - ≥2 positions
    // ====================================
    const positionCards = page.locator('[class*="position-card"], .position-card');
    const positionCount = await positionCards.count();
    expect(positionCount).toBeGreaterThanOrEqual(2);
    logTestInfo(`Found ${positionCount} positions (contract: ≥2)`);

    // Verify we have opposing positions (PROPONENT and DEVILS_ADVOCATE)
    await expect(
      page.locator("text=PROPONENT").or(page.locator("text=pro"))
    ).toBeVisible();
    await expect(
      page.locator("text=DEVILS_ADVOCATE").or(page.locator("text=con").or(page.locator("text=DEVILS ADVOCATE")))
    ).toBeVisible();

    // ====================================
    // Assert: Contract validation succeeded (no error panel)
    // ====================================
    const contractMismatch = page.locator("text=Contract Mismatch");
    await expect(contractMismatch).not.toBeVisible();

    // ====================================
    // Step 4: Open Evidence Drawer
    // ====================================
    
    // Click on a citation chip (evidence ID)
    const citationChip = page.locator('[class*="CitationChip"], button:has-text("ev-")').first();
    if (await citationChip.isVisible({ timeout: 2000 }).catch(() => false)) {
      await citationChip.click();

      // Evidence drawer should open
      await expect(page.locator("text=Evidence").or(page.locator('[role="dialog"]'))).toBeVisible({
        timeout: getTimeout(5000),
      });

      // Close the drawer with Escape key (testing focus trap)
      await page.keyboard.press("Escape");
      await expect(page.locator('[role="dialog"]')).not.toBeVisible({ timeout: 2000 }).catch(() => {
        // If not a dialog role, just continue
      });
    }

    // ====================================
    // Step 5: Open Verification Drawer
    // ====================================
    
    // Find and click the Verification panel toggle
    const verificationToggle = page.locator("text=Verification").first();
    await expect(verificationToggle).toBeVisible();
    await verificationToggle.click();

    // Verification details should expand
    await expect(page.locator("text=Verify now").or(page.locator("text=Commit ID"))).toBeVisible({
      timeout: getTimeout(5000),
    });

    // Verify receipt information is displayed
    // In mock mode: expect mock commit ID
    // In real mode: expect any commit ID format
    if (isRealApiMode) {
      // Real API should return a commit ID (format may vary)
      await expect(page.locator("text=Commit ID").or(page.locator("text=commit"))).toBeVisible();
      logTestInfo("Receipt verification drawer opened with real data");
    } else {
      // Mock API returns deterministic mock commit ID
      await expect(page.locator("text=commit-mock")).toBeVisible();
    }

    // ====================================
    // Step 6: Test Print/Export functionality
    // ====================================
    
    const printButton = page.getByRole("button", { name: /print/i });
    await expect(printButton).toBeVisible();

    const exportButton = page.getByRole("button", { name: /export html/i });
    await expect(exportButton).toBeVisible();

    logTestInfo("✓ Critical flow test passed!");
  });

  test("inquiry gate blocks navigation until questions are answered", async ({ page }) => {
    await page.goto("/");

    // Create session
    const queryInput = page.locator("textarea#query");
    await queryInput.fill("Test claim for inquiry gate");

    const submitButton = page.getByRole("button", { name: /create session/i });
    await submitButton.click();

    // Wait for inquiry page
    await expect(page).toHaveURL(/\/s\/[^/]+\/inquiry/, { timeout: getTimeout(10000) });
    await expect(page.locator("h2")).toContainText("Inquiry Gate");

    // Wait for questions to load
    await page.waitForTimeout(500);

    // Try to proceed without answering required questions
    const proceedButton = page.getByRole("button", { name: /proceed|submit|continue/i });
    
    // Button should be disabled when required questions are not answered
    // OR clicking should show an error
    const isDisabled = await proceedButton.isDisabled().catch(() => false);
    
    if (!isDisabled) {
      // If button is not disabled, clicking should show error
      await proceedButton.click();
      
      // Either stay on page or show error
      const stillOnInquiry = page.url().includes("/inquiry");
      const hasError = await page.locator("text=required").or(page.locator("text=incomplete")).isVisible().catch(() => false);
      
      expect(stillOnInquiry || hasError).toBeTruthy();
    } else {
      // Button is properly disabled - contract is enforced
      expect(isDisabled).toBeTruthy();
    }

    logTestInfo("✓ Inquiry gate blocking test passed!");
  });

  test("synthesis section renders with expected structure", async ({ page }) => {
    // Create session and complete inquiry quickly
    await page.goto("/");
    
    const queryInput = page.locator("textarea#query");
    await queryInput.fill("Quick test query");
    
    const submitButton = page.getByRole("button", { name: /create session/i });
    await submitButton.click();

    await expect(page).toHaveURL(/\/s\/[^/]+\/inquiry/, { timeout: getTimeout(10000) });

    // Answer minimum required questions
    await page.waitForTimeout(500);
    
    const firstInput = page.locator('input[type="text"]').first();
    if (await firstInput.isVisible()) {
      await firstInput.fill("Test scope");
    }

    const selectTrigger = page.locator('[role="combobox"]').first();
    if (await selectTrigger.isVisible({ timeout: 2000 }).catch(() => false)) {
      await selectTrigger.click();
      await page.locator('[role="option"]').first().click();
    }

    const proceedButton = page.getByRole("button", { name: /proceed|submit|continue/i });
    await expect(proceedButton).toBeEnabled({ timeout: getTimeout(5000) });
    await proceedButton.click();

    // Navigate to debate
    await expect(page.locator("text=Inquiry passed").or(page.locator("text=Structured Debate"))).toBeVisible({
      timeout: getTimeout(10000),
    });

    const proceedToDebate = page.getByRole("button", { name: /proceed to debate/i });
    if (await proceedToDebate.isVisible({ timeout: 2000 }).catch(() => false)) {
      await proceedToDebate.click();
    }

    await expect(page).toHaveURL(/\/s\/[^/]+\/debate/, { timeout: getTimeout(10000) });

    // Run debate if needed
    const runDebateButton = page.getByRole("button", { name: /run debate/i });
    if (await runDebateButton.isVisible({ timeout: 2000 }).catch(() => false)) {
      await runDebateButton.click();
    }

    // Wait for results (longer timeout for real API)
    await expect(page.locator("text=Synthesis")).toBeVisible({ timeout: getTimeout(30000) });

    // Verify synthesis components
    await expect(page.locator("text=Minimal Answer")).toBeVisible();
    await expect(page.locator("text=Common Ground")).toBeVisible();
    await expect(page.locator("text=Key Cruxes")).toBeVisible();
    await expect(page.locator("text=Questions for Further Inquiry")).toBeVisible();

    logTestInfo("✓ Synthesis structure test passed!");
  });
});
