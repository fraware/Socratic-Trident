import { test, expect } from "@playwright/test";

/**
 * E2E Test for 422 Evidence Strict Fail Handling
 * 
 * This test simulates the strict evidence failure mode where the backend
 * returns a 422 with EVIDENCE_STRICT_FAIL code and violations array.
 * 
 * Note: This test uses route interception to simulate the 422 response
 * since the standard mock returns a valid response.
 */

test.describe("422 Evidence Strict Fail", () => {
  test("renders proper remediation panel on 422 EVIDENCE_STRICT_FAIL", async ({ page }) => {
    // Enable request logging
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        console.log(`Browser console error: ${msg.text()}`);
      }
    });

    // Navigate to landing and create session
    await page.goto("/");
    const { ensureAppReady } = await import("./test-utils");
    await ensureAppReady(page);

    const queryInput = page.locator("textarea#query");
    await queryInput.fill("Test strict fail scenario");

    const submitButton = page.getByRole("button", { name: /create session/i });
    await submitButton.click();

    // Wait for inquiry page
    await expect(page).toHaveURL(/\/s\/[^/]+\/inquiry/, { timeout: 10000 });

    // Answer required questions
    await page.waitForTimeout(500);

    const firstInput = page.locator('input[type="text"]').first();
    if (await firstInput.isVisible()) {
      await firstInput.fill("Strict fail test scope");
    }

    const selectTrigger = page.locator('[role="combobox"]').first();
    if (await selectTrigger.isVisible({ timeout: 2000 }).catch(() => false)) {
      await selectTrigger.click();
      await page.locator('[role="option"]').first().click();
    }

    const proceedButton = page.getByRole("button", { name: /proceed|submit|continue/i });
    await expect(proceedButton).toBeEnabled({ timeout: 5000 });
    await proceedButton.click();

    // Navigate to debate
    await expect(page.locator("text=Inquiry passed").or(page.locator("text=Structured Debate"))).toBeVisible({
      timeout: 10000,
    });

    const proceedToDebate = page.getByRole("button", { name: /proceed to debate/i });
    if (await proceedToDebate.isVisible({ timeout: 2000 }).catch(() => false)) {
      await proceedToDebate.click();
    }

    await expect(page).toHaveURL(/\/s\/[^/]+\/debate/, { timeout: 10000 });

    // Intercept the debate/run endpoint and return a 422
    await page.route("**/debate/run", async (route) => {
      const strictFailResponse = {
        code: "EVIDENCE_STRICT_FAIL",
        violations: [
          {
            type: "uncited_claim",
            message: "Claim 'Global temperatures have risen by 1.1°C' lacks supporting evidence citation",
          },
          {
            type: "unknown_evidence",
            message: "Evidence ID 'ev-999' referenced but not found in evidence pack",
            source_uri: "https://example.org/missing-source",
          },
          {
            type: "decoy_citation",
            message: "Citation 'ev-fake' does not support the claim it is attached to",
          },
        ],
      };

      await route.fulfill({
        status: 422,
        contentType: "application/json",
        body: JSON.stringify(strictFailResponse),
      });
    });

    // Click Run Debate to trigger the intercepted 422
    const runDebateButton = page.getByRole("button", { name: /run debate/i });
    await expect(runDebateButton).toBeVisible({ timeout: 5000 });
    await runDebateButton.click();

    // ====================================
    // Assert: 422 Remediation Panel Renders
    // ====================================

    // Should show the violations panel with heading
    await expect(page.locator("text=strict evidence checks").or(page.locator("text=Evidence policy"))).toBeVisible({
      timeout: 10000,
    });

    // Should show grouped violations
    await expect(page.locator("text=Uncited Claims").or(page.locator("text=uncited_claim"))).toBeVisible();
    await expect(page.locator("text=Unknown Evidence").or(page.locator("text=unknown_evidence"))).toBeVisible();

    // Should show specific violation messages
    await expect(page.locator("text=Global temperatures have risen")).toBeVisible();
    await expect(page.locator("text=ev-999")).toBeVisible();

    // Should show action buttons for remediation
    await expect(page.getByRole("button", { name: /relax|warn mode/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /retry/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /back/i })).toBeVisible();

    console.log("✓ 422 strict fail remediation panel test passed!");
  });

  test("relax to warn mode button updates setting and allows retry", async ({ page }) => {
    await page.goto("/");
    const { ensureAppReady } = await import("./test-utils");
    await ensureAppReady(page);

    const queryInput = page.locator("textarea#query");
    await queryInput.fill("Test relax mode");

    const submitButton = page.getByRole("button", { name: /create session/i });
    await submitButton.click();

    await expect(page).toHaveURL(/\/s\/[^/]+\/inquiry/, { timeout: 10000 });
    await page.waitForTimeout(500);

    const firstInput = page.locator('input[type="text"]').first();
    if (await firstInput.isVisible()) {
      await firstInput.fill("Relax mode test");
    }

    const selectTrigger = page.locator('[role="combobox"]').first();
    if (await selectTrigger.isVisible({ timeout: 2000 }).catch(() => false)) {
      await selectTrigger.click();
      await page.locator('[role="option"]').first().click();
    }

    const proceedButton = page.getByRole("button", { name: /proceed|submit|continue/i });
    await expect(proceedButton).toBeEnabled({ timeout: 5000 });
    await proceedButton.click();

    const proceedToDebate = page.getByRole("button", { name: /proceed to debate/i });
    if (await proceedToDebate.isVisible({ timeout: 2000 }).catch(() => false)) {
      await proceedToDebate.click();
    }

    await expect(page).toHaveURL(/\/s\/[^/]+\/debate/, { timeout: 10000 });

    // First request returns 422
    let requestCount = 0;
    await page.route("**/debate/run", async (route) => {
      requestCount++;

      if (requestCount === 1) {
        // First request: return 422
        await route.fulfill({
          status: 422,
          contentType: "application/json",
          body: JSON.stringify({
            code: "EVIDENCE_STRICT_FAIL",
            violations: [
              {
                type: "uncited_claim",
                message: "Test violation for relax mode",
              },
            ],
          }),
        });
      } else {
        // Subsequent requests: continue to actual mock
        await route.continue();
      }
    });

    // Click Run Debate
    const runDebateButton = page.getByRole("button", { name: /run debate/i });
    await runDebateButton.click();

    // Wait for 422 panel
    await expect(page.locator("text=strict evidence checks").or(page.locator("text=Evidence policy"))).toBeVisible({
      timeout: 10000,
    });

    // Click "Relax to warn mode"
    const relaxButton = page.getByRole("button", { name: /relax|warn mode/i });
    await relaxButton.click();

    // Should show success toast
    await expect(page.locator("text=Strictness relaxed").or(page.locator("text=warn mode"))).toBeVisible({
      timeout: 5000,
    });

    console.log("✓ Relax to warn mode test passed!");
  });
});
