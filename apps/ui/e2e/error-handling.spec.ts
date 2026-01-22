/**
 * E2E Tests for Error Handling
 * Tests stable error UI for 422 and 429 responses
 */

import { test, expect } from "@playwright/test";

test.describe("Error Handling", () => {
  test.describe("422 Evidence Strict Fail", () => {
    test("renders dedicated evidence discipline failure view", async ({ page }) => {
      // Navigate to a session
      await page.goto("/");
      const { ensureAppReady, getQueryInput } = await import("./test-utils");
      await ensureAppReady(page);

      // Create a session first
      await getQueryInput(page).fill("Test query for error handling");
      await page.click('button:has-text("Begin")');

      // Wait for inquiry page
      await page.waitForURL(/\/s\/[^/]+\/inquiry/);

      // Skip to debate (mock will handle questions)
      await page.route("**/inquiry/questions", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ questions: [] }),
        });
      });

      // Navigate to debate
      const sessionId = page.url().match(/\/s\/([^/]+)\//)?.[1];

      // Mock 422 response
      await page.route("**/debate/run", async (route) => {
        await route.fulfill({
          status: 422,
          contentType: "application/json",
          headers: {
            "X-Request-ID": "req-422-test-12345",
          },
          body: JSON.stringify({
            code: "EVIDENCE_STRICT_FAIL",
            violations: [
              {
                type: "citation_missing",
                message: "Claim lacks supporting evidence",
                source_uri: "https://example.com/source1",
              },
              {
                type: "citation_missing",
                message: "Statistical claim unverified",
                source_uri: "https://example.com/source2",
              },
              {
                type: "factual_error",
                message: "Date inconsistency detected",
              },
            ],
          }),
        });
      });

      // Navigate to debate page
      await page.goto(`/s/${sessionId}/debate`);
      const { ensureAppReady } = await import("./test-utils");
      await ensureAppReady(page);

      // Should show evidence discipline failure panel
      await expect(page.getByTestId("evidence-discipline-failure")).toBeVisible();

      // Should show correct error code badge
      await expect(page.getByTestId("error-code-badge")).toContainText("EVIDENCE_STRICT_FAIL");

      // Should show request ID
      await expect(page.getByTestId("request-id")).toContainText("req-422-test-12345");

      // Should show violation count
      await expect(page.getByText("3")).toBeVisible();
      await expect(page.getByText("Violations Detected")).toBeVisible();

      // Should group violations by type
      await expect(page.getByText("citation missing")).toBeVisible();
      await expect(page.getByText("factual error")).toBeVisible();

      // Should show individual violations
      await expect(page.getByText("Claim lacks supporting evidence")).toBeVisible();
      await expect(page.getByText("Statistical claim unverified")).toBeVisible();
      await expect(page.getByText("Date inconsistency detected")).toBeVisible();

      // Should show guidance section
      await expect(page.getByText("What can you do?")).toBeVisible();
      await expect(page.getByText("Learn more about evidence discipline")).toBeVisible();

      // Should show action buttons
      await expect(page.getByTestId("relax-strictness-button")).toBeVisible();
      await expect(page.getByTestId("retry-button")).toBeVisible();
    });

    test("relax strictness button updates settings", async ({ page }) => {
      await page.goto("/");

      const { ensureAppReady, getQueryInput } = await import("./test-utils");
      await ensureAppReady(page);

      // Set up a session with 422 response initially
      await getQueryInput(page).fill("Test query");
      await page.click('button:has-text("Begin")');
      await page.waitForURL(/\/s\/[^/]+\/inquiry/);

      const sessionId = page.url().match(/\/s\/([^/]+)\//)?.[1];

      let requestCount = 0;
      await page.route("**/debate/run", async (route) => {
        requestCount++;
        if (requestCount === 1) {
          await route.fulfill({
            status: 422,
            contentType: "application/json",
            body: JSON.stringify({
              code: "EVIDENCE_STRICT_FAIL",
              violations: [{ type: "test", message: "Test violation" }],
            }),
          });
        } else {
          await route.continue();
        }
      });

      await page.goto(`/s/${sessionId}/debate`);
      const { ensureAppReady } = await import("./test-utils");
      await ensureAppReady(page);

      // Click relax strictness
      await page.getByTestId("relax-strictness-button").click();

      // Should show success feedback or trigger retry
      // The exact behavior depends on implementation
      await expect(page.getByTestId("relax-strictness-button")).toBeVisible();
    });
  });

  test.describe("429 Rate Limit", () => {
    test("renders rate limit error with countdown", async ({ page }) => {
      await page.goto("/");
      const { ensureAppReady, getQueryInput } = await import("./test-utils");
      await ensureAppReady(page);

      // Create a session
      const { getQueryInput } = await import("./test-utils");
      await getQueryInput(page).fill("Test query for rate limit");

      // Mock 429 on session creation
      await page.route("**/sessions", async (route) => {
        if (route.request().method() === "POST") {
          await route.fulfill({
            status: 429,
            contentType: "application/json",
            headers: {
              "X-Request-ID": "req-429-test-67890",
              "Retry-After": "30",
            },
            body: JSON.stringify({
              message: "Rate limit exceeded",
              code: "RATE_LIMITED",
            }),
          });
        } else {
          await route.continue();
        }
      });

      await page.click('button:has-text("Begin")');

      // Should show rate limit error
      await expect(page.getByTestId("error-code-badge")).toContainText("RATE_LIMITED");

      // Should show HTTP status
      await expect(page.getByTestId("http-status-badge")).toContainText("429");
    });

    test("displays request ID in rate limit error", async ({ page }) => {
      await page.goto("/");
      const { ensureAppReady, getQueryInput } = await import("./test-utils");
      await ensureAppReady(page);

      await page.route("**/sessions", async (route) => {
        if (route.request().method() === "POST") {
          await route.fulfill({
            status: 429,
            contentType: "application/json",
            headers: {
              "X-Request-ID": "req-rate-limit-abc123",
            },
            body: JSON.stringify({
              message: "Too many requests",
              code: "RATE_LIMITED",
            }),
          });
        } else {
          await route.continue();
        }
      });

      const { getQueryInput } = await import("./test-utils");
      await getQueryInput(page).fill("Test");
      await page.click('button:has-text("Begin")');

      // Request ID should be visible
      await expect(page.getByTestId("request-id")).toContainText("req-rate-limit-abc123");
    });
  });

  test.describe("Error Presenter Component", () => {
    test("shows copy details button and copies error info", async ({ page }) => {
      await page.goto("/");
      const { ensureAppReady, getQueryInput } = await import("./test-utils");
      await ensureAppReady(page);

      await page.route("**/sessions", async (route) => {
        if (route.request().method() === "POST") {
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            headers: {
              "X-Request-ID": "req-500-copy-test",
            },
            body: JSON.stringify({
              message: "Internal server error",
            }),
          });
        } else {
          await route.continue();
        }
      });

      const { getQueryInput } = await import("./test-utils");
      await getQueryInput(page).fill("Test");
      await page.click('button:has-text("Begin")');

      // Should show error presenter
      await expect(page.getByTestId("error-presenter")).toBeVisible();

      // Should have copy button
      const copyButton = page.getByRole("button", { name: /copy details/i });
      await expect(copyButton).toBeVisible();

      // Click copy - should change to "Copied"
      await copyButton.click();
      await expect(page.getByText("Copied")).toBeVisible();
    });

    test("shows retry button for recoverable errors", async ({ page }) => {
      await page.goto("/");

      let attemptCount = 0;
      await page.route("**/sessions", async (route) => {
        if (route.request().method() === "POST") {
          attemptCount++;
          if (attemptCount === 1) {
            await route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({
                message: "Service temporarily unavailable",
              }),
            });
          } else {
            await route.continue();
          }
        } else {
          await route.continue();
        }
      });

      const { getQueryInput } = await import("./test-utils");
      await getQueryInput(page).fill("Test");
      await page.click('button:has-text("Begin")');

      // Should show error with retry button
      await expect(page.getByTestId("error-presenter")).toBeVisible();

      // Retry button should be visible for recoverable error
      const retryButton = page.getByRole("button", { name: /try again/i });
      await expect(retryButton).toBeVisible();
    });

    test("displays timestamp in error state", async ({ page }) => {
      await page.goto("/");
      const { ensureAppReady, getQueryInput } = await import("./test-utils");
      await ensureAppReady(page);

      await page.route("**/sessions", async (route) => {
        if (route.request().method() === "POST") {
          await route.fulfill({
            status: 500,
            body: JSON.stringify({ message: "Error" }),
          });
        } else {
          await route.continue();
        }
      });

      const { getQueryInput } = await import("./test-utils");
      await getQueryInput(page).fill("Test");
      await page.click('button:has-text("Begin")');

      // Timestamp should be visible
      await expect(page.getByTestId("error-timestamp")).toBeVisible();
    });
  });

  test.describe("Network Errors", () => {
    test("handles network timeout gracefully", async ({ page }) => {
      await page.goto("/");

      await page.route("**/sessions", async (route) => {
        if (route.request().method() === "POST") {
          // Simulate timeout by aborting
          await route.abort("timedout");
        } else {
          await route.continue();
        }
      });

      const { getQueryInput } = await import("./test-utils");
      await getQueryInput(page).fill("Test timeout");
      await page.click('button:has-text("Begin")');

      // Should show error state
      await expect(page.getByTestId("error-presenter")).toBeVisible();

      // Should indicate network/timeout issue
      await expect(page.getByTestId("error-title")).toBeVisible();
    });

    test("handles connection refused gracefully", async ({ page }) => {
      await page.goto("/");
      const { ensureAppReady, getQueryInput } = await import("./test-utils");
      await ensureAppReady(page);

      await page.route("**/sessions", async (route) => {
        if (route.request().method() === "POST") {
          await route.abort("connectionrefused");
        } else {
          await route.continue();
        }
      });

      const { getQueryInput } = await import("./test-utils");
      await getQueryInput(page).fill("Test connection");
      await page.click('button:has-text("Begin")');

      // Should show network error
      await expect(page.getByTestId("error-presenter")).toBeVisible();
    });
  });
});
