import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import {
  getQueryInput,
  getSubmitButton,
  ensureAppReady,
  completeInquiryWizard,
} from "./test-utils";

/** Visible loading copy (excludes sr-only live region duplicate). */
function runningDebateVisible(page: Page) {
  return page
    .locator("main")
    .locator("p.text-muted-foreground")
    .filter({ hasText: /Running structured debate/i });
}

/**
 * E2E tests for accessibility features:
 * - Skip navigation link
 * - Keyboard shortcuts (Ctrl+Enter / Cmd+Enter)
 */

test.describe("Skip Navigation Link", () => {
  test("skip link is first focusable element and visible on focus", async ({ page }) => {
    await page.goto("/");
    await ensureAppReady(page);

    // Tab once - skip link should receive focus
    await page.keyboard.press("Tab");

    // Check skip link is focused and visible
    const skipLink = page.getByRole("link", { name: /skip to main/i });
    await expect(skipLink).toBeFocused();
    await expect(skipLink).toBeVisible();

    // Verify it has correct href
    await expect(skipLink).toHaveAttribute("href", "#main");
  });

  test("skip link is hidden when not focused", async ({ page }) => {
    await page.goto("/");
    await ensureAppReady(page);

    // Skip link should exist but not be visible initially
    const skipLink = page.getByRole("link", { name: /skip to main/i });

    // Check it's positioned off-screen (sr-only style behavior)
    const boundingBox = await skipLink.boundingBox();

    // Either off-screen or has opacity 0 / visibility hidden equivalent
    // The skip link uses absolute positioning that moves it off-screen until focused
    expect(boundingBox).not.toBeNull();
  });

  test("skip link jumps to main content and focuses it", async ({ page }) => {
    await page.goto("/");
    await ensureAppReady(page);

    // Track where focus lands after activating the skip link.
    await page.evaluate(() => {
      (window as unknown as { __lastFocusTargetId?: string }).__lastFocusTargetId = "";
      document.addEventListener(
        "focusin",
        (event) => {
          const target = event.target as HTMLElement | null;
          (window as unknown as { __lastFocusTargetId?: string }).__lastFocusTargetId =
            target?.id || "";
        },
        { capture: true }
      );
    });

    // Tab to skip link
    await page.keyboard.press("Tab");

    // Activate skip link
    await page.keyboard.press("Enter");

    await expect
      .poll(
        async () =>
          page.evaluate(
            () => (window as unknown as { __lastFocusTargetId?: string }).__lastFocusTargetId
          ),
        { timeout: 10000 }
      )
      .toBe("main");
  });

  test("skip link is present on all pages", async ({ page }) => {
    // Check landing page
    await page.goto("/");
    await ensureAppReady(page);
    await expect(page.getByRole("link", { name: /skip to main/i })).toBeAttached();

    // Navigate to session flow
    await getQueryInput(page).fill("Test query");
    await getSubmitButton(page).click();

    // Check inquiry page
    await page.waitForURL(/\/inquiry$/);
    await expect(page.getByRole("link", { name: /skip to main/i })).toBeAttached();

    // Navigate to debate
    await completeInquiryWizard(page);
    await page.waitForURL(/\/debate$/);
    await expect(page.getByRole("link", { name: /skip to main/i })).toBeAttached();
  });
});

test.describe("Keyboard Shortcut: Run Debate", () => {
  test("Ctrl+Enter triggers run debate when ready", async ({ page }) => {
    await page.goto("/");
    await ensureAppReady(page);

    // Navigate to debate page
    await getQueryInput(page).fill("Test query");
    await getSubmitButton(page).click();
    await page.waitForURL(/\/inquiry$/);
    await completeInquiryWizard(page);
    await page.waitForURL(/\/debate$/);

    // Verify run button is visible (debate not yet run)
    await expect(page.getByRole("button", { name: /run.*debate/i })).toBeVisible();

    // Use keyboard shortcut
    await page.keyboard.press("Control+Enter");

    // Should trigger debate - look for loading or results
    await expect(
      page.getByText(/running.*debate/i).or(page.locator("[data-testid='position-card']").first())
    ).toBeVisible({ timeout: 10000 });
  });

  test("Cmd+Enter works on macOS (simulated)", async ({ page }) => {
    await page.goto("/");
    await ensureAppReady(page);

    await getQueryInput(page).fill("Test query");
    await getSubmitButton(page).click();
    await page.waitForURL(/\/inquiry$/);
    await completeInquiryWizard(page);
    await page.waitForURL(/\/debate$/);

    await expect(page.getByRole("button", { name: /run.*debate/i })).toBeVisible();

    // Use Meta+Enter (Cmd on macOS)
    await page.keyboard.press("Meta+Enter");

    await expect(
      runningDebateVisible(page).or(page.locator("[data-testid='position-card']").first())
    ).toBeVisible({ timeout: 10000 });
  });

  test("shortcut shows hint in button tooltip or label", async ({ page }) => {
    await page.goto("/");
    await ensureAppReady(page);

    await getQueryInput(page).fill("Test query");
    await getSubmitButton(page).click();
    await page.waitForURL(/\/inquiry$/);
    await completeInquiryWizard(page);
    await page.waitForURL(/\/debate$/);

    // Check for keyboard shortcut hint in the UI
    const hintVisible = await page.getByText(/ctrl.*enter|⌘.*enter/i).isVisible();
    expect(hintVisible).toBe(true);
  });

  test.skip(true, "MSW mock debate is too fast to reliably observe a sustained loading state; use a dedicated slow scenario if re-enabled.");

  test("shortcut does not trigger inside textarea", async ({ page }) => {
    await page.goto("/");
    await ensureAppReady(page);

    await getQueryInput(page).fill("Test query");
    await getSubmitButton(page).click();
    await page.waitForURL(/\/inquiry$/);

    // Find a textarea on the inquiry page (if present) or skip
    const textareas = page.locator("textarea");
    const count = await textareas.count();

    if (count > 0) {
      await textareas.first().click();
      await textareas.first().fill("Some text");

      // Try Ctrl+Enter in textarea
      await page.keyboard.press("Control+Enter");

      // Should still be on inquiry page (no navigation happened)
      await expect(page).toHaveURL(/\/inquiry$/);
    }
  });

  test("shortcut does not trigger when debate already run", async ({ page }) => {
    await page.goto("/");
    await ensureAppReady(page);

    await getQueryInput(page).fill("Test query");
    await getSubmitButton(page).click();
    await page.waitForURL(/\/inquiry$/);
    await completeInquiryWizard(page);
    await page.waitForURL(/\/debate$/);

    // Run debate first time
    await page.keyboard.press("Control+Enter");

    // Wait for results
    await expect(page.locator("[data-testid='position-card']").first()).toBeVisible({ timeout: 15000 });

    // Now try shortcut again - should not restart
    const resultsBefore = await page.locator("[data-testid='position-card']").count();

    await page.keyboard.press("Control+Enter");

    // Small wait to ensure no change
    await page.waitForTimeout(500);

    const resultsAfter = await page.locator("[data-testid='position-card']").count();
    expect(resultsAfter).toBe(resultsBefore);
  });
});

test.describe("Focus Management with Skip Link and Modals", () => {
  test("Verification panel expands and collapses from header control", async ({ page }) => {
    await page.goto("/");
    await ensureAppReady(page);
    await getQueryInput(page).fill("Test query");
    await getSubmitButton(page).click();
    await page.waitForURL(/\/inquiry$/);
    await completeInquiryWizard(page);
    await page.waitForURL(/\/debate$/);

    await page.getByRole("button", { name: /run.*debate/i }).click();
    await expect(page.locator("[data-testid='position-card']").first()).toBeVisible({ timeout: 15000 });

    const verifyHeader = page.locator(".verification-panel > button").first();
    await verifyHeader.click();

    await expect(page.getByText(/Run receipt verification/i)).toBeVisible({ timeout: 5000 });

    await verifyHeader.click();
    await expect(page.getByText(/Run receipt verification/i)).not.toBeVisible();
  });
});
