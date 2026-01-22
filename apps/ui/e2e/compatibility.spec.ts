import { test, expect } from "@playwright/test";
import { getQueryInput, getSubmitButton, ensureAppReady } from "./test-utils";

/**
 * E2E tests for version compatibility handling
 * Tests warn and block scenarios via mocked headers
 */

test.describe("Version Compatibility", () => {
  test.describe("Warning Mode", () => {
    test("shows warning banner when API version header is missing", async ({ page }) => {
      // Route debate/run to return response without version headers
      await page.route("**/debate/run", async (route) => {
        await route.fulfill({
          status: 200,
          headers: {
            "Content-Type": "application/json",
            // Intentionally omit X-API-Version and X-Schemas-Version
            "X-Request-ID": "req_test_no_version",
          },
          body: JSON.stringify({
            bundle: {
              session_id: "test-session",
              created_at: new Date().toISOString(),
              debate: {
                debate_output: {
                  positions: [
                    { stance: "pro", title: "Position A", argument: "Argument A" },
                    { stance: "con", title: "Position B", argument: "Argument B" },
                  ],
                  synthesis: { minimal_answer: "Test synthesis" },
                },
              },
            },
            receipt: {
              commit_id: "commit_test_123",
              bundle_hash: "sha256-abc123",
            },
          }),
        });
      });

      // Navigate through flow
      await page.goto("/");
      await ensureAppReady(page);
      await getQueryInput(page).fill("Test query");
      await getSubmitButton(page).click();

      await page.waitForURL(/\/inquiry$/);
      await page.getByRole("button", { name: /proceed|continue/i }).click();

      await page.waitForURL(/\/debate$/);
      await page.getByRole("button", { name: /run.*debate/i }).click();

      // Should show warning banner (not block)
      await expect(page.getByRole("alert")).toBeVisible({ timeout: 10000 });
      await expect(page.getByText(/version.*warning/i)).toBeVisible();
      await expect(page.getByText(/header.*not provided/i)).toBeVisible();

      // Debate results should still render (warning, not block)
      await expect(page.getByText("Position A")).toBeVisible();
      await expect(page.getByText("Position B")).toBeVisible();
    });

    test("warning banner can be dismissed", async ({ page }) => {
      await page.route("**/debate/run", async (route) => {
        await route.fulfill({
          status: 200,
          headers: {
            "Content-Type": "application/json",
            // Missing version headers triggers warning
          },
          body: JSON.stringify({
            bundle: {
              session_id: "test-session",
              debate: {
                debate_output: {
                  positions: [
                    { stance: "pro", title: "Position A" },
                    { stance: "con", title: "Position B" },
                  ],
                },
              },
            },
            receipt: { commit_id: "commit_123" },
          }),
        });
      });

      await page.goto("/");
      await getQueryInput(page).fill("Test query");
      await getSubmitButton(page).click();
      await page.waitForURL(/\/inquiry$/);
      await page.getByRole("button", { name: /proceed|continue/i }).click();
      await page.waitForURL(/\/debate$/);
      await page.getByRole("button", { name: /run.*debate/i }).click();

      // Wait for warning
      await expect(page.getByRole("alert")).toBeVisible({ timeout: 10000 });

      // Click dismiss
      await page.getByRole("button", { name: /dismiss/i }).click();

      // Warning should disappear
      await expect(page.getByRole("alert")).not.toBeVisible();

      // Content still visible
      await expect(page.getByText("Position A")).toBeVisible();
    });
  });

  test.describe("Blocking Mode", () => {
    test("blocks rendering when API major version mismatches", async ({ page }) => {
      await page.route("**/debate/run", async (route) => {
        await route.fulfill({
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "X-API-Version": "2.0.0", // UI expects v1.x.x
            "X-Schemas-Version": "rb.v1",
            "X-Request-ID": "req_test_block",
          },
          body: JSON.stringify({
            bundle: {
              session_id: "test-session",
              debate: {
                debate_output: {
                  positions: [
                    { stance: "pro", title: "Position A" },
                    { stance: "con", title: "Position B" },
                  ],
                },
              },
            },
            receipt: { commit_id: "commit_123" },
          }),
        });
      });

      await page.goto("/");
      await getQueryInput(page).fill("Test query");
      await getSubmitButton(page).click();
      await page.waitForURL(/\/inquiry$/);
      await page.getByRole("button", { name: /proceed|continue/i }).click();
      await page.waitForURL(/\/debate$/);
      await page.getByRole("button", { name: /run.*debate/i }).click();

      // Should show blocking alert
      await expect(page.getByRole("alert")).toBeVisible({ timeout: 10000 });
      await expect(page.getByText(/incompatible.*api.*version/i)).toBeVisible();
      await expect(page.getByText(/cannot be displayed/i)).toBeVisible();

      // Position cards should NOT render
      await expect(page.getByText("Position A")).not.toBeVisible();
      await expect(page.getByText("Position B")).not.toBeVisible();

      // Back button should be available
      await expect(page.getByRole("button", { name: /back.*home/i })).toBeVisible();
    });

    test("blocks rendering when schema major version mismatches", async ({ page }) => {
      await page.route("**/debate/run", async (route) => {
        await route.fulfill({
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "X-API-Version": "1.5.0", // Compatible
            "X-Schemas-Version": "rb.v5", // UI expects rb.v1
            "X-Request-ID": "req_test_schema_block",
          },
          body: JSON.stringify({
            bundle: {
              session_id: "test-session",
              debate: {
                debate_output: {
                  positions: [
                    { stance: "pro", title: "Position A" },
                    { stance: "con", title: "Position B" },
                  ],
                },
              },
            },
            receipt: { commit_id: "commit_123" },
          }),
        });
      });

      await page.goto("/");
      await getQueryInput(page).fill("Test query");
      await getSubmitButton(page).click();
      await page.waitForURL(/\/inquiry$/);
      await page.getByRole("button", { name: /proceed|continue/i }).click();
      await page.waitForURL(/\/debate$/);
      await page.getByRole("button", { name: /run.*debate/i }).click();

      // Should show blocking alert for schema mismatch
      await expect(page.getByRole("alert")).toBeVisible({ timeout: 10000 });
      await expect(page.getByText(/schema.*mismatch/i)).toBeVisible();

      // Position cards should NOT render
      await expect(page.getByText("Position A")).not.toBeVisible();
    });

    test("shows version details in expanded view", async ({ page }) => {
      await page.route("**/debate/run", async (route) => {
        await route.fulfill({
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "X-API-Version": "2.1.0",
            "X-Schemas-Version": "rb.3.0",
          },
          body: JSON.stringify({
            bundle: {
              session_id: "test-session",
              debate: {
                debate_output: {
                  positions: [
                    { stance: "pro", title: "Position A" },
                    { stance: "con", title: "Position B" },
                  ],
                },
              },
            },
            receipt: { commit_id: "commit_123" },
          }),
        });
      });

      await page.goto("/");
      await getQueryInput(page).fill("Test query");
      await getSubmitButton(page).click();
      await page.waitForURL(/\/inquiry$/);
      await page.getByRole("button", { name: /proceed|continue/i }).click();
      await page.waitForURL(/\/debate$/);
      await page.getByRole("button", { name: /run.*debate/i }).click();

      await expect(page.getByRole("alert")).toBeVisible({ timeout: 10000 });

      // Expand details
      await page.getByRole("button", { name: /show details/i }).click();

      // Should show version comparison
      await expect(page.getByText("X-API-Version")).toBeVisible();
      await expect(page.getByText("2.1.0")).toBeVisible();
      await expect(page.getByText("1.x.x")).toBeVisible();

      // Should show suggested actions
      await expect(page.getByText(/suggested actions/i)).toBeVisible();
    });
  });

  test.describe("Compatible Mode", () => {
    test("no banner when versions are compatible", async ({ page }) => {
      await page.route("**/debate/run", async (route) => {
        await route.fulfill({
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "X-API-Version": "1.5.2", // Same major as expected
            "X-Schemas-Version": "rb.v1", // Same major as expected
            "X-Request-ID": "req_test_ok",
          },
          body: JSON.stringify({
            bundle: {
              session_id: "test-session",
              debate: {
                debate_output: {
                  positions: [
                    { stance: "pro", title: "Position A" },
                    { stance: "con", title: "Position B" },
                  ],
                  synthesis: { minimal_answer: "Test" },
                },
              },
            },
            receipt: { commit_id: "commit_123" },
          }),
        });
      });

      await page.goto("/");
      await getQueryInput(page).fill("Test query");
      await getSubmitButton(page).click();
      await page.waitForURL(/\/inquiry$/);
      await page.getByRole("button", { name: /proceed|continue/i }).click();
      await page.waitForURL(/\/debate$/);
      await page.getByRole("button", { name: /run.*debate/i }).click();

      // Wait for content to load
      await expect(page.getByText("Position A")).toBeVisible({ timeout: 10000 });

      // No compatibility alert should be visible
      await expect(page.getByRole("alert")).not.toBeVisible();
    });
  });
});
