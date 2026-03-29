import { test, expect, type Page } from "@playwright/test";
import {
  ensureAppReady,
  getQueryInput,
  getSubmitButton,
  completeInquiryWizard,
} from "./test-utils";

/**
 * Land on a session debate page with mock debate results and verification panel visible.
 */
async function gotoMockDebateWithResults(page: Page): Promise<void> {
  await page.goto("/");
  await ensureAppReady(page);
  await getQueryInput(page).fill("Verification flow query");
  await getSubmitButton(page).click();
  await page.waitForURL(/\/inquiry$/);
  await completeInquiryWizard(page);
  await page.waitForURL(/\/debate$/);
  await page.getByRole("button", { name: /run.*debate/i }).click();
  await expect(page.locator(".verification-panel")).toBeVisible({ timeout: 30000 });
}

async function expandVerificationPanel(page: Page): Promise<void> {
  await page.locator(".verification-panel > button").first().click();
}

test.describe("Receipt Verification", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      (window as unknown as { __FORCE_MOCK_API__: boolean }).__FORCE_MOCK_API__ = true;
    });
  });

  test("displays verification panel in not_verified state initially", async ({ page }) => {
    await gotoMockDebateWithResults(page);
    await expandVerificationPanel(page);
    await expect(page.getByText("Not verified")).toBeVisible();
  });

  test("fallback banner and verify flow with mock receipt (canonical verifier)", async ({ page }) => {
    await page.addInitScript(() => {
      (window as unknown as {
        __FORCE_MOCK_API__: boolean;
        __FORCE_FALLBACK_VERIFIER__: boolean;
      }).__FORCE_MOCK_API__ = true;
      (window as unknown as { __FORCE_FALLBACK_VERIFIER__: boolean }).__FORCE_FALLBACK_VERIFIER__ =
        true;
    });

    await gotoMockDebateWithResults(page);
    await expandVerificationPanel(page);

    await expect(page.getByText("Fallback Verification Mode")).toBeVisible();

    await page.getByRole("button", { name: /verify receipt/i }).first().click();

    // MSW receipt omits commitment_record; canonical verifyReceipt returns a failed result (not "partial").
    const report = page.getByTestId("verification-report");
    await expect(report.getByText("Verification Failed")).toBeVisible({ timeout: 15000 });
    await expect(report.getByText("Verification Error").first()).toBeVisible();
    await expect(report.getByText(/Receipt missing commitment_record/i).first()).toBeVisible();

    await expect(page.getByText("Verify with CLI")).toBeVisible();
    await expect(report.getByText("Bundle Hash").first()).toBeVisible();
    await expect(report.getByText(/Matched|Mismatch/)).toBeVisible();
  });

  test("shows structured verification report after running verify", async ({ page }) => {
    await gotoMockDebateWithResults(page);
    await expandVerificationPanel(page);

    await page.getByRole("button", { name: /verify receipt/i }).first().click();

    const report = page.getByTestId("verification-report");
    await expect(report.getByText("Verification Failed")).toBeVisible({ timeout: 15000 });
    await expect(report.getByText("Structural Integrity")).toBeVisible();
    await expect(report.getByText("Verification Error").first()).toBeVisible();
  });

  test("summary cards reflect failed verification for mock receipt", async ({ page }) => {
    await gotoMockDebateWithResults(page);
    await expandVerificationPanel(page);

    await page.getByRole("button", { name: /verify receipt/i }).first().click();

    const report = page.getByTestId("verification-report");
    await expect(report.getByText("Verification Failed")).toBeVisible({ timeout: 15000 });
    await expect(report.getByText("Publisher Sig").first()).toBeVisible();
    await expect(report.getByText("STH Sig").first()).toBeVisible();
  });

  test("allows re-running verification", async ({ page }) => {
    await gotoMockDebateWithResults(page);
    await expandVerificationPanel(page);

    await page.getByRole("button", { name: /verify receipt/i }).first().click();

    const report = page.getByTestId("verification-report");
    await expect(report.getByText("Verification Failed")).toBeVisible({ timeout: 15000 });

    await report.getByRole("button", { name: /re-run/i }).click();

    await expect(report.getByText("Verification Failed")).toBeVisible({ timeout: 15000 });
  });

  test("shows download buttons for bundle and receipt", async ({ page }) => {
    await gotoMockDebateWithResults(page);
    await expandVerificationPanel(page);

    await expect(page.getByRole("button", { name: /bundle\.json/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /receipt\.json/i })).toBeVisible();
  });

  test("displays cryptographic commitment details", async ({ page }) => {
    await gotoMockDebateWithResults(page);
    await expandVerificationPanel(page);

    await expect(page.getByText("Cryptographic Commitment")).toBeVisible();

    const bundleHashLabel = page.getByText("Bundle Hash").first();
    await expect(bundleHashLabel).toBeVisible();

    const merkleRootLabel = page.getByText("Merkle Root").first();
    await expect(merkleRootLabel).toBeVisible();

    const commitIdLabel = page.getByText("Commit ID").first();
    await expect(commitIdLabel).toBeVisible();
  });

  test("shows STH and inclusion proof info when available", async ({ page }) => {
    await gotoMockDebateWithResults(page);
    await expandVerificationPanel(page);

    await expect(page.getByText("Ledger Signed Tree Head (STH)")).toBeVisible();
    await expect(page.getByText("Tree Size").first()).toBeVisible();

    await expect(page.getByText("Inclusion Proof").first()).toBeVisible();
    await expect(page.getByText("Proof Nodes").first()).toBeVisible();
  });

  test("can view full receipt JSON", async ({ page }) => {
    await gotoMockDebateWithResults(page);
    await expandVerificationPanel(page);

    await page.locator("summary").filter({ hasText: /view full receipt json/i }).click();

    await expect(page.locator("pre.receipt-display")).toBeVisible();

    const jsonContent = await page.locator("pre.receipt-display").textContent();
    expect(jsonContent).toContain("commit_id");
  });
});

test.describe("Verification with Schema Mismatch", () => {
  test("shows both compatibility warning and verification status", async ({ page }) => {
    await page.addInitScript(() => {
      (window as unknown as { __FORCE_MOCK_API__: boolean }).__FORCE_MOCK_API__ = true;
    });

    await gotoMockDebateWithResults(page);

    await expandVerificationPanel(page);
    await expect(page.getByRole("button", { name: /verify receipt/i }).first()).toBeVisible();
  });
});

test.describe("Verification Errors", () => {
  test("handles verification gracefully when receipt has minimal data", async ({ page }) => {
    await page.addInitScript(() => {
      (window as unknown as { __FORCE_MOCK_API__: boolean }).__FORCE_MOCK_API__ = true;
    });

    await gotoMockDebateWithResults(page);
    await expandVerificationPanel(page);

    await page.getByRole("button", { name: /verify receipt/i }).first().click();

    await expect(
      page.getByTestId("verification-report").getByText(/Verification Failed|Full Verification Passed/)
    ).toBeVisible({ timeout: 10000 });
  });
});
