import { test, expect } from "@playwright/test";
import { getTimeout, logTestInfo } from "./test-utils";

test.describe("Transparency Explorer", () => {
  test("shows trust strip, toggles, and anomaly status badges", async ({ page }) => {
    await page.goto("/transparency");

    await expect(page.getByRole("heading", { name: /Trust Status/i })).toBeVisible({
      timeout: getTimeout(15000),
    });
    await expect(page.getByText(/Log Healthy/i)).toBeVisible();
    await expect(page.getByText(/STH Age/i)).toBeVisible();
    await expect(page.getByText(/Tree Growth \(24h\)/i)).toBeVisible();
    await expect(page.getByText(/Last Consistency Check/i)).toBeVisible();
    await expect(page.getByText(/Spike detected:/i)).toBeVisible();

    await page.getByRole("button", { name: /Debate Summaries/i }).click();
    await expect(page.getByRole("columnheader", { name: /Commits/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /View Latest/i }).first()).toBeVisible();

    await page.getByRole("button", { name: /Commit Stream/i }).click();
    await expect(page.getByRole("columnheader", { name: /^Leaf$/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /View Record/i }).first()).toBeVisible();
  });

  test("renders records and supports proof actions", async ({ page }) => {
    await page.goto("/transparency");

    await expect(page.getByRole("heading", { name: /Transparency Explorer/i })).toBeVisible({
      timeout: getTimeout(15000),
    });
    await expect(page.getByRole("heading", { name: /Latest Signed Tree Head/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Records/i })).toBeVisible();

    await expect(page.locator("table")).toBeVisible();
    await expect(page.locator("tbody tr").first()).toBeVisible();

    await page.getByRole("button", { name: /Verify Inclusion/i }).first().click();
    await page.getByRole("button", { name: /View Record/i }).first().click();
    await expect(page.getByText(/proof_version/i)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("heading", { name: /Record Details/i })).not.toBeVisible();

    const bundleHashInput = page.getByLabel(/Bundle Hash/i).first();
    await bundleHashInput.fill("sha256:mockbundle0001");
    await page.getByRole("button", { name: /^Lookup$/i }).click();
    await expect(page.getByText(/commitment_record/i)).toBeVisible();

    await page.getByPlaceholder("From tree size").fill("4");
    await page.getByPlaceholder("To tree size").fill("8");
    await page.getByRole("button", { name: /^Check$/i }).click();
    await expect(page.getByText(/consistency.v1/)).toBeVisible();

    logTestInfo("✓ Transparency explorer test passed!");
  });
});

