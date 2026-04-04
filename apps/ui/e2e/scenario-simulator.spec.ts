import { test, expect } from "@playwright/test";
import {
  completeInquiryWizard,
  ensureAppReady,
  getTimeout,
  isRealApiMode,
  setE2eDebateScenario,
} from "./test-utils";

test.describe("Scenario simulator (removed from debate UI)", () => {
  test("structured debate does not render scenario simulator panel", async ({ page }) => {
    if (isRealApiMode) test.skip();

    await page.goto("/");
    await ensureAppReady(page);
    await setE2eDebateScenario(page, "default");

    await page.locator("textarea#query").fill("Scenario simulator e2e");
    await page.getByRole("button", { name: /create session/i }).click();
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
    await expect(page.locator("#results-scenario-simulator")).toHaveCount(0);
  });

  test("malformed scenario payload does not block debate results", async ({ page }) => {
    if (isRealApiMode) test.skip();

    await page.goto("/");
    await ensureAppReady(page);
    await setE2eDebateScenario(page, "scenario_simulator_contract_mismatch");

    await page.locator("textarea#query").fill("Scenario simulator mismatch");
    await page.getByRole("button", { name: /create session/i }).click();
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
    await expect(page.getByText("Contract Mismatch Detected")).not.toBeVisible();
    await expect(page.locator("#results-scenario-simulator")).toHaveCount(0);
  });
});
