import { test, expect } from "@playwright/test";
import {
  completeInquiryWizard,
  ensureAppReady,
  getTimeout,
  isRealApiMode,
  setE2eDebateScenario,
} from "./test-utils";

test.describe("Decision Support", () => {
  test("renders decision support panel in valid payloads", async ({ page }) => {
    if (isRealApiMode) test.skip();

    await page.goto("/");
    await ensureAppReady(page);
    await setE2eDebateScenario(page, "default");

    await page.locator("textarea#query").fill("Decision support e2e");
    await page.getByRole("button", { name: /create session/i }).click();
    await expect(page).toHaveURL(/\/s\/[^/]+\/inquiry/, { timeout: getTimeout(10000) });
    await completeInquiryWizard(page);
    await expect(page).toHaveURL(/\/s\/[^/]+\/debate/, { timeout: getTimeout(10000) });

    const runDebateButton = page.getByRole("button", { name: /run debate/i });
    if (await runDebateButton.isVisible({ timeout: 2000 }).catch(() => false)) {
      await runDebateButton.click();
    }

    await expect(page.locator("#results-decision-support")).toBeVisible({
      timeout: getTimeout(30000),
    });
    await expect(page.getByRole("heading", { name: /^Decision support$/i })).toBeVisible();
    await expect(page.getByText(/Recommended/i)).toBeVisible();
  });

  test("fails closed on malformed decision_support payload", async ({ page }) => {
    if (isRealApiMode) test.skip();

    await page.goto("/");
    await ensureAppReady(page);
    await setE2eDebateScenario(page, "decision_support_contract_mismatch");

    await page.locator("textarea#query").fill("Decision support mismatch");
    await page.getByRole("button", { name: /create session/i }).click();
    await expect(page).toHaveURL(/\/s\/[^/]+\/inquiry/, { timeout: getTimeout(10000) });
    await completeInquiryWizard(page);
    await expect(page).toHaveURL(/\/s\/[^/]+\/debate/, { timeout: getTimeout(10000) });

    const runDebateButton = page.getByRole("button", { name: /run debate/i });
    if (await runDebateButton.isVisible({ timeout: 2000 }).catch(() => false)) {
      await runDebateButton.click();
    }

    await expect(page.getByText("Contract Mismatch Detected")).toBeVisible({
      timeout: getTimeout(30000),
    });
    await expect(page.locator("#results-decision-support")).not.toBeVisible();
  });
});
