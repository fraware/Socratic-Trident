import { test, expect } from "@playwright/test";
import { isRealApiMode, getTimeout, logTestInfo, completeInquiryWizard } from "./test-utils";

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
    
    await expect(page.locator("h2")).toContainText("Shape your debate");

    await expect(page.locator(".bg-card").first()).toBeVisible({
      timeout: getTimeout(10000),
    });

    await completeInquiryWizard(page);

    await expect(page.getByRole("heading", { name: /Structured Debate/i })).toBeVisible({
      timeout: getTimeout(15000),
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

    const runDebateButton = page.getByRole("button", { name: /run.*debate/i });
    await expect(runDebateButton).toBeVisible({ timeout: 15000 });
    await runDebateButton.click();

    await expect(page.locator("[data-testid='position-card']").first()).toBeVisible({
      timeout: getTimeout(30000),
    });

    // ====================================
    // Assert: Default Dissent - ≥2 positions
    // ====================================
    const positionCards = page.locator("[data-testid='position-card']");
    const positionCount = await positionCards.count();
    expect(positionCount).toBeGreaterThanOrEqual(2);
    logTestInfo(`Found ${positionCount} positions (contract: ≥2)`);

    // Mock stance labels use mock position titles (stable vs. free-text "pro" matches).
    const mainDebate = page.locator("main");
    await expect(mainDebate.getByText("Evidence supports the claim").first()).toBeVisible();
    await expect(mainDebate.getByText("Significant concerns warrant skepticism").first()).toBeVisible();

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

      // Best-effort close test: drawer implementation may be popover or non-dialog container.
      await page.keyboard.press("Escape");
    }

    // ====================================
    // Step 5: Open Verification Drawer
    // ====================================
    
    // Find and click the Verification panel toggle
    const verificationToggle = page.locator(".verification-panel > button").first();
    await expect(verificationToggle).toBeVisible();
    await verificationToggle.click();

    // Verification details should expand
    await expect(
      page.locator(".verification-panel").getByText(/Commit ID/i).first()
    ).toBeVisible({ timeout: getTimeout(5000) });

    // Verify receipt information is displayed
    // In mock mode: expect mock commit ID
    // In real mode: expect any commit ID format
    if (isRealApiMode) {
      // Real API should return a commit ID (format may vary)
      await expect(
        page.locator(".verification-panel").getByText(/Commit ID/i).first()
      ).toBeVisible();
      logTestInfo("Receipt verification drawer opened with real data");
    } else {
      // Mock API returns deterministic mock commit ID
      await expect(
        page.locator(".verification-panel").getByText(/commit-mock/i).first()
      ).toBeVisible();
    }

    // ====================================
    // Step 6: Test Print/Export functionality
    // ====================================
    
    const printButton = page.getByRole("button", { name: /print/i });
    await expect(printButton).toBeVisible();

    // Export control label varies by build/config (Export HTML vs Export Bundle).
    const exportHtmlButton = page.getByRole("button", { name: /export html/i });
    const exportBundleButton = page.getByRole("button", { name: /export bundle/i });
    const hasExportHtml = await exportHtmlButton.isVisible().catch(() => false);
    const hasExportBundle = await exportBundleButton.isVisible().catch(() => false);
    expect(hasExportHtml || hasExportBundle).toBeTruthy();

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
    await expect(page.locator("h2")).toContainText("Shape your debate");

    // Wait for questions to load
    await page.waitForTimeout(500);

    // Chunked flow: "Next" stays disabled until the current step's required fields are answered
    const nextButton = page.getByRole("button", { name: /^next$/i });
    await expect(nextButton).toBeDisabled();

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

    await page.waitForTimeout(500);

    await completeInquiryWizard(page);

    await expect(page.getByRole("heading", { name: /Structured Debate/i })).toBeVisible({
      timeout: getTimeout(15000),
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

    await expect(
      page.locator("main").getByRole("heading", { name: /^Synthesis$/ }).first()
    ).toBeVisible({ timeout: getTimeout(30000) });

    // Print/export duplicates some headings; scope to main for the live debate view.
    const main = page.locator("main");
    await expect(main.getByText("Minimal Answer").first()).toBeVisible();
    await expect(main.getByText("Common Ground").first()).toBeVisible();
    await expect(
      main.getByRole("heading", { name: /Key Cruxes/i }).first()
    ).toBeVisible();
    await expect(main.getByText("Decision Surface").first()).toBeVisible();
    await expect(main.getByText("Questions for Further Inquiry").first()).toBeVisible();

    logTestInfo("✓ Synthesis structure test passed!");
  });
});
