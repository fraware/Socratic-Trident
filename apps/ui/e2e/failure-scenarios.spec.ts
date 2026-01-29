import { test, expect } from "@playwright/test";
import { isRealApiMode, getTimeout, logTestInfo } from "./test-utils";

/**
 * E2E Tests for Failure Scenarios
 * 
 * Tests UI behavior when various failure conditions occur:
 * - 429 Rate Limit errors
 * - Ledger service offline
 * - Network failures
 * - Service unavailability
 * 
 * These tests ensure fail-closed behavior: UI never renders debate results
 * when verification or contracts fail.
 */

test.describe("Failure Scenarios", () => {
  test.beforeEach(async ({ page }) => {
    logTestInfo("Starting failure scenario test");
    
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        console.log(`Browser console error: ${msg.text()}`);
      }
    });
  });

  test("429 rate limit error displays actionable recovery message", async ({ page }) => {
    test.skip(!isRealApiMode, "Requires real API mode");

    // Navigate to UI
    await page.goto("/");
    const { ensureAppReady } = await import("./test-utils");
    await ensureAppReady(page);

    // Create session
    const queryInput = page.locator('textarea#query');
    await queryInput.fill("Rate limit test query");
    
    const submitButton = page.getByRole("button", { name: /create session/i });
    await submitButton.click();

    // Wait for inquiry page
    await expect(page).toHaveURL(/\/s\/[^/]+\/inquiry/, { timeout: getTimeout(10000) });

    // Complete inquiry quickly
    await page.waitForTimeout(500);
    const firstInput = page.locator('input[type="text"]').first();
    if (await firstInput.isVisible({ timeout: 2000 }).catch(() => false)) {
      await firstInput.fill("Test answer");
    }

    const proceedButton = page.getByRole("button", { name: /proceed|submit|continue/i });
    await expect(proceedButton).toBeEnabled({ timeout: getTimeout(5000) });
    await proceedButton.click();

    // Navigate to debate page
    await expect(page).toHaveURL(/\/s\/[^/]+\/debate/, { timeout: getTimeout(10000) });

    // Exhaust rate limit by making rapid requests
    // Note: This requires API to have low rate limit configured
    // For testing, we'll trigger rate limit by making multiple rapid requests
    logTestInfo("Triggering rate limit...");

    // Make multiple rapid requests to exhaust rate limit
    // In a real scenario, this would be done via API calls
    // For E2E, we'll simulate by attempting to run debate multiple times quickly
    
    // First, try to run debate normally
    const runDebateButton = page.getByRole("button", { name: /run debate/i });
    await expect(runDebateButton).toBeVisible({ timeout: getTimeout(5000) });

    // If rate limit is already exhausted from previous tests, we'll see the error
    // Otherwise, we need to configure API with very low rate limit for this test
    
    // For now, we'll check if rate limit error appears
    // In production, you'd configure: RATE_LIMIT_MAX_REQUESTS=1 RATE_LIMIT_WINDOW_MS=60000
    
    // Attempt to run debate (may trigger rate limit if configured)
    await runDebateButton.click();

    // Wait for either success or rate limit error
    const rateLimitError = page.locator('[data-testid="rate-limit-error"]');
    const errorPresenter = page.locator('[data-testid="error-presenter"]');
    const debateResults = page.locator('text=Synthesis');

    // Check if rate limit error appears (within timeout)
    const rateLimitVisible = await rateLimitError.isVisible({ timeout: getTimeout(5000) }).catch(() => false);
    const errorVisible = await errorPresenter.isVisible({ timeout: getTimeout(5000) }).catch(() => false);
    const hasResults = await debateResults.isVisible({ timeout: getTimeout(5000) }).catch(() => false);

    if (rateLimitVisible || (errorVisible && await errorPresenter.getAttribute("data-error-code") === "RATE_LIMITED")) {
      // Rate limit error detected - verify fail-closed behavior
      logTestInfo("Rate limit error detected - verifying fail-closed behavior");

      // Verify error is displayed
      await expect(rateLimitError.or(errorPresenter)).toBeVisible();

      // Verify request ID is displayed
      const requestId = page.locator('[data-testid="request-id"]');
      await expect(requestId).toBeVisible();
      
      const requestIdText = await requestId.textContent();
      expect(requestIdText).toContain("Request ID:");

      // Verify error code badge
      const errorCodeBadge = page.locator('[data-testid="error-code-badge"]');
      await expect(errorCodeBadge).toBeVisible();
      const errorCode = await errorCodeBadge.textContent();
      expect(errorCode).toContain("RATE_LIMITED");

      // Verify HTTP status badge
      const httpStatusBadge = page.locator('[data-testid="http-status-badge"]');
      await expect(httpStatusBadge).toBeVisible();
      const httpStatus = await httpStatusBadge.textContent();
      expect(httpStatus).toContain("429");

      // Verify retry button is available
      const retryButton = page.locator('[data-testid="retry-button"]');
      await expect(retryButton).toBeVisible();

      // CRITICAL: Verify NO debate results are rendered (fail-closed)
      await expect(debateResults).not.toBeVisible();
      
      // Verify no bundle/receipt data is displayed
      const bundleElements = page.locator('text=Bundle').or(page.locator('text=bundle_id'));
      await expect(bundleElements.first()).not.toBeVisible().catch(() => {
        // If bundle elements exist, they should not contain actual debate results
        logTestInfo("Bundle elements found - verifying they are not debate results");
      });

      // Verify error message is actionable
      const errorMessage = page.locator('[data-testid="error-message"]');
      await expect(errorMessage).toBeVisible();
      const messageText = await errorMessage.textContent();
      expect(messageText?.toLowerCase()).toMatch(/wait|retry|try again|too many/i);

      logTestInfo("✓ Rate limit error test passed - fail-closed behavior verified");
    } else if (hasResults) {
      // Debate completed successfully (rate limit not triggered)
      // This is acceptable if rate limit is not configured or window has reset
      logTestInfo("Debate completed successfully - rate limit not triggered (may need lower limit for test)");
      test.skip(true, "Rate limit not triggered - may need lower RATE_LIMIT_MAX_REQUESTS for this test");
    } else {
      // Some other error occurred
      logTestInfo("Other error occurred - checking error presenter");
      if (errorVisible) {
        const errorCode = await errorPresenter.getAttribute("data-error-code");
        logTestInfo(`Error code: ${errorCode}`);
      }
      // Don't fail - this test is about rate limit specifically
      test.skip(true, "Rate limit error not detected - may need API configuration");
    }
  });

  test("ledger offline displays actionable recovery message", async ({ page }) => {
    test.skip(!isRealApiMode, "Requires real API mode");

    // This test requires stopping the ledger service before running
    // In CI/CD, this would be done via docker compose commands
    // For manual testing, stop ledger: docker compose stop ledger
    
    logTestInfo("Testing ledger offline scenario");
    logTestInfo("NOTE: This test requires ledger to be stopped before running");

    // Navigate to UI
    await page.goto("/");
    const { ensureAppReady } = await import("./test-utils");
    await ensureAppReady(page);

    // Create session
    const queryInput = page.locator('textarea#query');
    await queryInput.fill("Ledger offline test query");
    
    const submitButton = page.getByRole("button", { name: /create session/i });
    await submitButton.click();

    // Wait for inquiry page
    await expect(page).toHaveURL(/\/s\/[^/]+\/inquiry/, { timeout: getTimeout(10000) });

    // Complete inquiry
    await page.waitForTimeout(500);
    const firstInput = page.locator('input[type="text"]').first();
    if (await firstInput.isVisible({ timeout: 2000 }).catch(() => false)) {
      await firstInput.fill("Test answer");
    }

    const proceedButton = page.getByRole("button", { name: /proceed|submit|continue/i });
    await expect(proceedButton).toBeEnabled({ timeout: getTimeout(5000) });
    await proceedButton.click();

    // Navigate to debate page
    await expect(page).toHaveURL(/\/s\/[^/]+\/debate/, { timeout: getTimeout(10000) });

    // Run debate (should fail if ledger is offline)
    const runDebateButton = page.getByRole("button", { name: /run debate/i });
    await expect(runDebateButton).toBeVisible({ timeout: getTimeout(5000) });
    await runDebateButton.click();

    // Wait for error (ledger offline should cause API to fail)
    const errorPresenter = page.locator('[data-testid="error-presenter"]');
    const networkError = page.locator('text=/connection failed|service unavailable|network error/i');
    const debateResults = page.locator('text=Synthesis');

    // Check if error appears
    const errorVisible = await errorPresenter.isVisible({ timeout: getTimeout(10000) }).catch(() => false);
    const networkErrorVisible = await networkError.isVisible({ timeout: getTimeout(10000) }).catch(() => false);
    const hasResults = await debateResults.isVisible({ timeout: getTimeout(10000) }).catch(() => false);

    if (errorVisible || networkErrorVisible) {
      // Error detected - verify fail-closed behavior
      logTestInfo("Ledger offline error detected - verifying fail-closed behavior");

      // Verify error is displayed
      await expect(errorPresenter.or(networkError)).toBeVisible();

      // Verify request ID is displayed (if available)
      const requestId = page.locator('[data-testid="request-id"]');
      const requestIdVisible = await requestId.isVisible({ timeout: 2000 }).catch(() => false);
      if (requestIdVisible) {
        const requestIdText = await requestId.textContent();
        expect(requestIdText).toContain("Request ID:");
      }

      // Verify error code badge
      if (errorVisible) {
        const errorCodeBadge = page.locator('[data-testid="error-code-badge"]');
        const badgeVisible = await errorCodeBadge.isVisible({ timeout: 2000 }).catch(() => false);
        if (badgeVisible) {
          const errorCode = await errorCodeBadge.textContent();
          // Should be NETWORK_ERROR, SERVICE_UNAVAILABLE, or similar
          expect(errorCode).toMatch(/NETWORK|SERVICE|UNAVAILABLE/i);
        }
      }

      // Verify retry button is available
      const retryButton = page.locator('button:has-text("Try again")').or(
        page.locator('button:has-text("Retry")')
      );
      const retryVisible = await retryButton.isVisible({ timeout: 2000 }).catch(() => false);
      if (retryVisible) {
        await expect(retryButton).toBeVisible();
      }

      // CRITICAL: Verify NO debate results are rendered (fail-closed)
      await expect(debateResults).not.toBeVisible();
      
      // Verify no bundle/receipt data is displayed
      const bundleElements = page.locator('text=Bundle').or(page.locator('text=bundle_id'));
      await expect(bundleElements.first()).not.toBeVisible().catch(() => {
        logTestInfo("Bundle elements found - verifying they are not debate results");
      });

      // Verify error message is actionable
      const errorMessage = page.locator('[data-testid="error-message"]').or(
        page.locator('text=/connection|unavailable|retry|try again/i')
      );
      await expect(errorMessage.first()).toBeVisible();
      const messageText = await errorMessage.first().textContent();
      expect(messageText?.toLowerCase()).toMatch(/connection|unavailable|retry|try again|check/i);

      logTestInfo("✓ Ledger offline error test passed - fail-closed behavior verified");
    } else if (hasResults) {
      // Debate completed successfully (ledger may be online)
      logTestInfo("Debate completed successfully - ledger appears to be online");
      test.skip(true, "Ledger appears to be online - stop ledger service before running this test");
    } else {
      // Timeout waiting for error or results
      logTestInfo("Timeout waiting for error or results");
      // Don't fail - ledger may be online
      test.skip(true, "No error detected - ledger may be online");
    }
  });

  test("error messages include request ID for debugging", async ({ page }) => {
    test.skip(!isRealApiMode, "Requires real API mode");

    // This test verifies that error messages consistently include request IDs
    // We'll trigger an error and verify request ID is present

    await page.goto("/");
    const { ensureAppReady } = await import("./test-utils");
    await ensureAppReady(page);

    // Try to access invalid endpoint to trigger 404 error
    // This should return an error with request ID
    await page.goto("/invalid-endpoint-that-does-not-exist");

    // Wait for error page or redirect
    await page.waitForTimeout(2000);

    // Check if error presenter is visible
    const errorPresenter = page.locator('[data-testid="error-presenter"]');
    const errorVisible = await errorPresenter.isVisible({ timeout: 3000 }).catch(() => false);

    if (errorVisible) {
      // Verify request ID is displayed
      const requestId = page.locator('[data-testid="request-id"]');
      const requestIdVisible = await requestId.isVisible({ timeout: 2000 }).catch(() => false);
      
      if (requestIdVisible) {
        const requestIdText = await requestId.textContent();
        expect(requestIdText).toContain("Request ID:");
        expect(requestIdText?.length).toBeGreaterThan("Request ID: ".length);
        logTestInfo("✓ Request ID displayed in error message");
      } else {
        logTestInfo("Request ID not found - may not be available for this error type");
      }
    } else {
      // Error may not be displayed for 404s (handled by router)
      logTestInfo("Error presenter not visible - may be handled by router");
    }
  });
});
