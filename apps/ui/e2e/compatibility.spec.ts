import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import {
  getQueryInput,
  getSubmitButton,
  ensureAppReady,
  completeInquiryWizard,
  setE2eDebateScenario,
} from "./test-utils";

/**
 * E2E tests for version compatibility handling.
 *
 * MSW runs in a service worker, so Playwright `page.route` cannot override `/debate/run`.
 * Tests call `setE2eDebateScenario` (see `e2e/test-utils.ts`) so MSW receives `x-e2e-debate-scenario`.
 */

const MOCK_PRO_TITLE = "Evidence supports the claim";
const MOCK_CON_TITLE = "Significant concerns warrant skepticism";

function compatibilityHeading(page: Page) {
  return page.getByRole("heading", {
    name: /Version Compatibility Warning|Incompatible API Version/,
  });
}

test.describe("Version Compatibility", () => {
  test.describe("Warning Mode", () => {
    test("shows warning banner when API version header is missing", async ({ page }) => {
      await page.goto("/");
      await ensureAppReady(page);
      await getQueryInput(page).fill("Test query");
      await getSubmitButton(page).click();

      await page.waitForURL(/\/inquiry$/);
      await completeInquiryWizard(page);

      await page.waitForURL(/\/debate$/);
      await setE2eDebateScenario(page, "warn_missing");
      await page.getByRole("button", { name: /run.*debate/i }).click();

      await expect(page.getByRole("heading", { name: "Version Compatibility Warning" })).toBeVisible({
        timeout: 10000,
      });
      await expect(
        page.getByText(/API version header \(X-API-Version\) not provided/i)
      ).toBeVisible();

      await expect(page.getByText(MOCK_PRO_TITLE).first()).toBeVisible();
      await expect(page.getByText(MOCK_CON_TITLE).first()).toBeVisible();
    });

    test("warning banner can be dismissed", async ({ page }) => {
      await page.goto("/");
      await ensureAppReady(page);
      await getQueryInput(page).fill("Test query");
      await getSubmitButton(page).click();
      await page.waitForURL(/\/inquiry$/);
      await completeInquiryWizard(page);
      await page.waitForURL(/\/debate$/);
      await setE2eDebateScenario(page, "dismiss");
      await page.getByRole("button", { name: /run.*debate/i }).click();

      await expect(page.getByRole("heading", { name: "Version Compatibility Warning" })).toBeVisible({
        timeout: 10000,
      });

      await page.getByRole("button", { name: /dismiss/i }).click();

      await expect(page.getByRole("heading", { name: "Version Compatibility Warning" })).not.toBeVisible();

      await expect(page.getByText(MOCK_PRO_TITLE).first()).toBeVisible();
    });
  });

  test.describe("Blocking Mode", () => {
    test("blocks rendering when API major version mismatches", async ({ page }) => {
      await page.goto("/");
      await ensureAppReady(page);
      await getQueryInput(page).fill("Test query");
      await getSubmitButton(page).click();
      await page.waitForURL(/\/inquiry$/);
      await completeInquiryWizard(page);
      await page.waitForURL(/\/debate$/);
      await setE2eDebateScenario(page, "block_api_major");
      await page.getByRole("button", { name: /run.*debate/i }).click();

      await expect(page.getByRole("heading", { name: "Incompatible API Version" })).toBeVisible({
        timeout: 10000,
      });
      await expect(page.getByText(/API version is incompatible with this UI/i)).toBeVisible();
      await expect(page.getByText(/Debate results cannot be displayed/i)).toBeVisible();

      await expect(page.locator("main").getByText(MOCK_PRO_TITLE)).not.toBeVisible();
      await expect(page.locator("main").getByText(MOCK_CON_TITLE)).not.toBeVisible();

      await expect(page.getByRole("button", { name: /back.*home/i })).toBeVisible();
    });

    test("blocks rendering when schema major version mismatches", async ({ page }) => {
      await page.goto("/");
      await ensureAppReady(page);
      await getQueryInput(page).fill("Test query");
      await getSubmitButton(page).click();
      await page.waitForURL(/\/inquiry$/);
      await completeInquiryWizard(page);
      await page.waitForURL(/\/debate$/);
      await setE2eDebateScenario(page, "block_schema_major");
      await page.getByRole("button", { name: /run.*debate/i }).click();

      await expect(page.getByRole("heading", { name: "Incompatible API Version" })).toBeVisible({
        timeout: 10000,
      });
      await expect(page.getByText(/Schema major version mismatch/i)).toBeVisible();

      await expect(page.locator("main").getByText(MOCK_PRO_TITLE)).not.toBeVisible();
    });

    test("shows version details in expanded view", async ({ page }) => {
      await page.goto("/");
      await ensureAppReady(page);
      await getQueryInput(page).fill("Test query");
      await getSubmitButton(page).click();
      await page.waitForURL(/\/inquiry$/);
      await completeInquiryWizard(page);
      await page.waitForURL(/\/debate$/);
      await setE2eDebateScenario(page, "block_details");
      await page.getByRole("button", { name: /run.*debate/i }).click();

      await expect(page.getByRole("heading", { name: "Incompatible API Version" })).toBeVisible({
        timeout: 10000,
      });

      await page.getByRole("button", { name: /show details/i }).click();

      await expect(page.getByText("X-API-Version")).toBeVisible();
      await expect(page.getByText("2.1.0")).toBeVisible();
      await expect(page.getByText("1.x.x")).toBeVisible();

      await expect(page.getByText(/suggested actions/i)).toBeVisible();
    });
  });

  test.describe("Compatible Mode", () => {
    test("no banner when versions are compatible", async ({ page }) => {
      await page.goto("/");
      await ensureAppReady(page);
      await getQueryInput(page).fill("Test query");
      await getSubmitButton(page).click();
      await page.waitForURL(/\/inquiry$/);
      await completeInquiryWizard(page);
      await page.waitForURL(/\/debate$/);
      await setE2eDebateScenario(page, "compatible_ok");
      await page.getByRole("button", { name: /run.*debate/i }).click();

      await expect(page.getByText(MOCK_PRO_TITLE).first()).toBeVisible({ timeout: 10000 });

      await expect(compatibilityHeading(page)).not.toBeVisible();
    });
  });
});
