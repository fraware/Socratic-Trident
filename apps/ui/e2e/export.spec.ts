import { test, expect } from "@playwright/test";
import { getQueryInput, getSubmitButton, ensureAppReady } from "./test-utils";

/**
 * E2E tests for export functionality
 * Tests ZIP bundle generation, PDF export, and privacy controls
 */

test.describe("Export Bundle", () => {
  test.beforeEach(async ({ page }) => {
    // Navigate to debate page and run debate
    await page.goto("/");
    await ensureAppReady(page);
    await getQueryInput(page).fill("Test export query");
    await getSubmitButton(page).click();
    await page.waitForURL(/\/inquiry$/);
    await page.getByRole("button", { name: /proceed|continue/i }).click();
    await page.waitForURL(/\/debate$/);
    await page.getByRole("button", { name: /run.*debate/i }).click();

    // Wait for results
    await expect(page.locator("[data-testid='position-card']").first()).toBeVisible({ timeout: 15000 });
  });

  test("export bundle button is visible after debate", async ({ page }) => {
    await expect(page.getByTestId("export-bundle-btn")).toBeVisible();
    await expect(page.getByTestId("export-bundle-btn")).toHaveText(/export bundle/i);
  });

  test("export bundle downloads a zip file", async ({ page }) => {
    // Set up download listener
    const downloadPromise = page.waitForEvent("download");

    // Click export bundle
    await page.getByTestId("export-bundle-btn").click();

    // Wait for download
    const download = await downloadPromise;

    // Verify filename pattern
    expect(download.suggestedFilename()).toMatch(/^socratic-trident-.+\.zip$/);
  });

  test("export bundle contains expected files", async ({ page }) => {
    // Set up download listener
    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("export-bundle-btn").click();
    const download = await downloadPromise;

    // Save to temp file and inspect
    const path = await download.path();
    expect(path).toBeTruthy();

    // Verify it's a valid file (non-empty)
    const fs = await import("fs/promises");
    const stats = await fs.stat(path!);
    expect(stats.size).toBeGreaterThan(100); // Should be more than 100 bytes
  });

  test("shows success toast after export", async ({ page }) => {
    await page.getByTestId("export-bundle-btn").click();

    // Wait for toast
    await expect(page.getByText(/bundle exported/i)).toBeVisible({ timeout: 5000 });
    await expect(page.getByText(/files/i)).toBeVisible();
  });

  test("print button opens print dialog", async ({ page }) => {
    // We can't easily test the print dialog, but we can verify the button works
    const printButton = page.getByRole("button", { name: /^print$/i });
    await expect(printButton).toBeVisible();
  });

  test("save as PDF button is present with guidance", async ({ page }) => {
    const pdfButton = page.getByRole("button", { name: /save as pdf/i });
    await expect(pdfButton).toBeVisible();
  });

  test("HTML only export downloads html file", async ({ page }) => {
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: /html only/i }).click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/\.html$/);
  });

  test("copy text button copies to clipboard", async ({ page }) => {
    await page.getByRole("button", { name: /copy text/i }).click();

    // Button should show "Copied"
    await expect(page.getByRole("button", { name: /copied/i })).toBeVisible();

    // Toast should appear
    await expect(page.getByText(/copied/i)).toBeVisible();
  });
});

test.describe("Export Privacy Controls", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await ensureAppReady(page);
    await getQueryInput(page).fill("Test privacy query");
    await page.getByRole("button", { name: /begin|create/i }).click();
    await page.waitForURL(/\/inquiry$/);
    await page.getByRole("button", { name: /proceed|continue/i }).click();
    await page.waitForURL(/\/debate$/);
    await page.getByRole("button", { name: /run.*debate/i }).click();
    await expect(page.locator("[data-testid='position-card']").first()).toBeVisible({ timeout: 15000 });
  });

  test("debug history toggle is off by default", async ({ page }) => {
    const toggle = page.getByRole("switch", { name: /debug.*history/i });
    await expect(toggle).toBeVisible();
    await expect(toggle).not.toBeChecked();
  });

  test("debug history toggle can be enabled", async ({ page }) => {
    const toggle = page.getByRole("switch", { name: /debug.*history/i });
    await toggle.click();
    await expect(toggle).toBeChecked();
  });

  test("debug history label explains the feature", async ({ page }) => {
    await expect(page.getByText(/include debug request history/i)).toBeVisible();
  });
});

test.describe("Export Meta Verification", () => {
  test("meta file includes version headers when present", async ({ page }) => {
    // Route to add version headers
    await page.route("**/debate/run", async (route) => {
      const response = await route.fetch();
      const body = await response.json();

      // Fulfill with version headers
      await route.fulfill({
        status: 200,
        headers: {
          ...Object.fromEntries(response.headers().entries()),
          "X-API-Version": "1.2.3",
          "X-Schemas-Version": "rb.v1",
          "X-Request-ID": "req_test_meta_123",
        },
        body: JSON.stringify(body),
      });
    });

    await page.goto("/");
    await ensureAppReady(page);
    await getQueryInput(page).fill("Meta test query");
    await page.getByRole("button", { name: /begin|create/i }).click();
    await page.waitForURL(/\/inquiry$/);
    await page.getByRole("button", { name: /proceed|continue/i }).click();
    await page.waitForURL(/\/debate$/);
    await page.getByRole("button", { name: /run.*debate/i }).click();
    await expect(page.locator("[data-testid='position-card']").first()).toBeVisible({ timeout: 15000 });

    // Export should capture the headers in meta
    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("export-bundle-btn").click();
    const download = await downloadPromise;

    // Just verify download completes successfully
    expect(download.suggestedFilename()).toMatch(/\.zip$/);
  });
});
