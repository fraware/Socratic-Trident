import { test, expect } from "@playwright/test";
import {
  ensureAppReady,
  completeInquiryWizard,
  setE2eDebateScenario,
} from "./test-utils";

/**
 * E2E Test for 422 Evidence Strict Fail Handling
 *
 * MSW handles `/debate/run`; scenarios are selected via `x-e2e-debate-scenario` (see mocks/handlers).
 */

test.describe("422 Evidence Strict Fail", () => {
  test("renders proper remediation panel on 422 EVIDENCE_STRICT_FAIL", async ({ page }) => {
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        console.log(`Browser console error: ${msg.text()}`);
      }
    });

    await page.goto("/");
    await ensureAppReady(page);
    await setE2eDebateScenario(page, "strict_fail_remediation");

    const queryInput = page.locator("textarea#query");
    await queryInput.fill("Test strict fail scenario");

    const submitButton = page.getByRole("button", { name: /create session/i });
    await submitButton.click();

    await expect(page).toHaveURL(/\/s\/[^/]+\/inquiry/, { timeout: 10000 });

    await completeInquiryWizard(page);

    await expect(page.getByRole("heading", { name: /Structured Debate/i })).toBeVisible({
      timeout: 15000,
    });

    const proceedToDebate = page.getByRole("button", { name: /proceed to debate/i });
    if (await proceedToDebate.isVisible({ timeout: 2000 }).catch(() => false)) {
      await proceedToDebate.click();
    }

    await expect(page).toHaveURL(/\/s\/[^/]+\/debate/, { timeout: 10000 });

    const runDebateButton = page.getByRole("button", { name: /run debate/i });
    await expect(runDebateButton).toBeVisible({ timeout: 5000 });
    await runDebateButton.click();

    await expect(
      page.getByRole("heading", { name: /Debate failed strict evidence checks/i })
    ).toBeVisible({
      timeout: 10000,
    });

    await expect(
      page.locator("text=Uncited Claims").or(page.locator("text=uncited_claim"))
    ).toBeVisible();
    await expect(
      page.locator("text=Unknown Evidence").or(page.locator("text=unknown_evidence"))
    ).toBeVisible();

    await expect(page.locator("text=Global temperatures have risen")).toBeVisible();
    await expect(page.locator("text=ev-999")).toBeVisible();

    await expect(page.getByRole("button", { name: /relax|warn mode/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /retry/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /back/i })).toBeVisible();
  });

  test("relax to warn mode button updates setting and allows retry", async ({ page }) => {
    await page.goto("/");
    await ensureAppReady(page);
    await setE2eDebateScenario(page, "strict_fail_remediation");

    const queryInput = page.locator("textarea#query");
    await queryInput.fill("Test relax mode");

    const submitButton = page.getByRole("button", { name: /create session/i });
    await submitButton.click();

    await expect(page).toHaveURL(/\/s\/[^/]+\/inquiry/, { timeout: 10000 });

    await completeInquiryWizard(page);

    const proceedToDebate = page.getByRole("button", { name: /proceed to debate/i });
    if (await proceedToDebate.isVisible({ timeout: 2000 }).catch(() => false)) {
      await proceedToDebate.click();
    }

    await expect(page).toHaveURL(/\/s\/[^/]+\/debate/, { timeout: 10000 });

    const runDebateButton = page.getByRole("button", { name: /run debate/i });
    await runDebateButton.click();

    await expect(
      page.getByRole("heading", { name: /Debate failed strict evidence checks/i })
    ).toBeVisible({
      timeout: 10000,
    });

    const relaxButton = page.getByRole("button", { name: /relax|warn mode/i });
    await relaxButton.click();

    await expect(page.getByText("Strictness relaxed").first()).toBeVisible({
      timeout: 5000,
    });
  });
});
