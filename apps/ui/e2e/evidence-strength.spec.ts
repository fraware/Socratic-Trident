import { test, expect } from "@playwright/test";
import {
  completeInquiryWizard,
  ensureAppReady,
  getTimeout,
  isRealApiMode,
  setE2eDebateScenario,
} from "./test-utils";

test.describe("Evidence Strength", () => {
  test("renders panel and supports keyboard + drawer interactions", async ({ page }) => {
    if (isRealApiMode) test.skip();

    await page.goto("/");
    await ensureAppReady(page);
    await setE2eDebateScenario(page, "default");

    await page.locator("textarea#query").fill("Evidence strength e2e");
    await page.getByRole("button", { name: /create session/i }).click();
    await expect(page).toHaveURL(/\/s\/[^/]+\/inquiry/, { timeout: getTimeout(10000) });
    await completeInquiryWizard(page);
    await expect(page).toHaveURL(/\/s\/[^/]+\/debate/, { timeout: getTimeout(10000) });

    const runDebateButton = page.getByRole("button", { name: /run debate/i });
    if (await runDebateButton.isVisible({ timeout: 2000 }).catch(() => false)) {
      await runDebateButton.click();
    }

    const panel = page.locator("#results-evidence-strength");
    await expect(panel).toBeVisible({ timeout: getTimeout(30000) });
    await expect(panel.getByText("Evidence strength")).toBeVisible();

    const tableRegion = panel.getByRole("region", { name: /evidence diagnostics table/i });
    await tableRegion.click();
    await tableRegion.press("ArrowDown");
    await tableRegion.press("Enter");

    const drawerTitle = page.getByRole("heading", { name: /evidence diagnostic details/i });
    await expect(drawerTitle).toBeVisible();
    await expect(page.getByText(/Supporting evidence IDs/i)).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(drawerTitle).not.toBeVisible();
  });

  test("fails closed on malformed claim evidence diagnostics payload", async ({ page }) => {
    if (isRealApiMode) test.skip();

    await page.goto("/");
    await ensureAppReady(page);
    await setE2eDebateScenario(page, "claim_evidence_diagnostics_contract_mismatch");

    await page.locator("textarea#query").fill("Evidence diagnostics mismatch");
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
    await expect(page.locator("#results-evidence-strength")).not.toBeVisible();
  });
});
