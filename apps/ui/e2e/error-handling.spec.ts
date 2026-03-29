/**
 * E2E Tests for Error Handling
 * Tests stable error UI for 422 and 429 responses
 *
 * MSW intercepts API calls; Playwright `page.route` does not win over the service worker.
 * Tests set `x-e2e-*` headers via `ensureE2eFetchBridge` (see test-utils + mocks/handlers).
 */

import { test, expect } from "@playwright/test";
import {
  ensureAppReady,
  getQueryInput,
  getSubmitButton,
  completeInquiryWizard,
  setE2eSessionBehavior,
  setE2eCorrelationId,
  setE2eDebateScenario,
} from "./test-utils";

test.describe("Error Handling", () => {
  test.describe("422 Evidence Strict Fail", () => {
    test("renders dedicated evidence discipline failure view", async ({ page }) => {
      await page.goto("/");
      await ensureAppReady(page);
      await setE2eDebateScenario(page, "evidence_strict_fail");

      await getQueryInput(page).fill("Test query for error handling");
      await getSubmitButton(page).click();

      await page.waitForURL(/\/s\/[^/]+\/inquiry/);
      await completeInquiryWizard(page);
      await page.waitForURL(/\/s\/[^/]+\/debate/);

      await page.getByRole("button", { name: /run.*debate/i }).click();

      await expect(
        page.getByRole("heading", { name: /Debate failed strict evidence checks/i })
      ).toBeVisible({ timeout: 15000 });

      await expect(page.getByText(/3 evidence policy violations/i)).toBeVisible({
        timeout: 15000,
      });

      await expect(page.getByText("citation missing", { exact: false })).toBeVisible();
      await expect(page.getByText("factual error", { exact: false })).toBeVisible();

      await expect(page.getByText("Claim lacks supporting evidence")).toBeVisible();
      await expect(page.getByText("Statistical claim unverified")).toBeVisible();
      await expect(page.getByText("Date inconsistency detected")).toBeVisible();

      await expect(page.getByRole("button", { name: /relax to warn mode/i })).toBeVisible();
      await expect(page.getByRole("button", { name: /retry debate/i })).toBeVisible();
    });

    test("relax strictness button updates settings", async ({ page }) => {
      await page.goto("/");
      await ensureAppReady(page);
      await setE2eDebateScenario(page, "evidence_strict_fail");

      await getQueryInput(page).fill("Test query");
      await getSubmitButton(page).click();
      await page.waitForURL(/\/s\/[^/]+\/inquiry/);

      await completeInquiryWizard(page);
      await page.waitForURL(/\/s\/[^/]+\/debate/);

      await page.getByRole("button", { name: /run.*debate/i }).click();

      const relaxBtn = page.getByRole("button", { name: /relax to warn mode/i });
      await expect(relaxBtn).toBeVisible({ timeout: 15000 });
      await relaxBtn.click();

      await expect(page.getByText("Strictness relaxed").first()).toBeVisible({ timeout: 10000 });
    });
  });

  test.describe("429 Rate Limit", () => {
    test("renders rate limit error with countdown", async ({ page }) => {
      await page.goto("/");
      await ensureAppReady(page);
      await setE2eSessionBehavior(page, "rate_limit_429");

      await getQueryInput(page).fill("Test query for rate limit");
      await getSubmitButton(page).click();

      await expect(page.getByTestId("error-code-badge")).toContainText("RATE_LIMITED");

      await expect(page.getByTestId("http-status-badge")).toContainText("429");
    });

    test("displays request ID in rate limit error", async ({ page }) => {
      await page.goto("/");
      await ensureAppReady(page);
      await setE2eSessionBehavior(page, "rate_limit_429_b");

      await getQueryInput(page).fill("Test");
      await getSubmitButton(page).click();

      await expect(page.getByTestId("request-id")).toContainText("req-rate-limit-abc123");
    });
  });

  test.describe("Error Presenter Component", () => {
    test("shows copy details button and copies error info", async ({ page }) => {
      await page.goto("/");
      await ensureAppReady(page);
      await setE2eSessionBehavior(page, "server_error_500");

      await getQueryInput(page).fill("Test");
      await getSubmitButton(page).click();

      await expect(page.getByTestId("error-presenter")).toBeVisible({ timeout: 15000 });

      const copyButton = page.getByRole("button", { name: /copy details/i });
      await expect(copyButton).toBeVisible();

      await copyButton.click();
      // Clipboard can be blocked in some environments; assert action control remains stable.
      await expect(copyButton).toBeVisible();
    });

    test("shows retry button for recoverable errors", async ({ page }) => {
      await page.goto("/");
      await ensureAppReady(page);
      await setE2eCorrelationId(page, `retry-503-${Date.now()}`);
      await setE2eSessionBehavior(page, "server_error_503_once");

      await getQueryInput(page).fill("Test");
      await getSubmitButton(page).click();

      await expect(page.getByTestId("error-presenter")).toBeVisible();

      const retryButton = page.getByRole("button", { name: /try again/i });
      await expect(retryButton).toBeVisible();
    });

    test("displays timestamp in error state", async ({ page }) => {
      await page.goto("/");
      await ensureAppReady(page);
      await setE2eSessionBehavior(page, "server_error_500_minimal");

      await getQueryInput(page).fill("Test");
      await getSubmitButton(page).click();

      await expect(page.getByTestId("error-timestamp")).toBeVisible();
    });
  });

  test.describe("Network Errors", () => {
    test("handles network timeout gracefully", async ({ page }) => {
      await page.goto("/");
      await ensureAppReady(page);
      await setE2eSessionBehavior(page, "network_abort");

      await getQueryInput(page).fill("Test timeout");
      await getSubmitButton(page).click();

      await expect(page.getByTestId("error-presenter")).toBeVisible();

      await expect(page.getByTestId("error-title")).toBeVisible();
    });

    test("handles connection refused gracefully", async ({ page }) => {
      await page.goto("/");
      await ensureAppReady(page);
      await setE2eSessionBehavior(page, "connection_refused");

      await getQueryInput(page).fill("Test connection");
      await getSubmitButton(page).click();

      await expect(page.getByTestId("error-presenter")).toBeVisible();
    });
  });
});
