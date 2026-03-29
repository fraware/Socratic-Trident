/**
 * E2E Test Utilities for Socratic Trident
 * Shared helpers for mock and real API mode tests
 */

import type { Page, Locator } from "@playwright/test";

/**
 * Whether tests are running against a real API (not mock)
 */
export const isRealApiMode = process.env.E2E_REAL_API === "true";

/**
 * Test timeout multiplier for real API mode
 * Real API calls are slower and less predictable
 */
export const timeoutMultiplier = isRealApiMode ? 3 : 1;

/**
 * Get timeout value adjusted for API mode
 */
export function getTimeout(baseMs: number): number {
  return baseMs * timeoutMultiplier;
}

/**
 * Log message with mode context
 */
export function logTestInfo(message: string): void {
  const mode = isRealApiMode ? "REAL API" : "MOCK";
  console.log(`[${mode}] ${message}`);
}

/**
 * Get the query textarea on the landing page
 * Uses the correct selector: textarea#query
 */
export function getQueryInput(page: Page): Locator {
  return page.locator("textarea#query");
}

/**
 * Get the submit button on the landing page
 * Matches "Create Session" or "Begin" button
 */
export function getSubmitButton(page: Page): Locator {
  return page.getByRole("button", { name: /create session|begin/i });
}

/**
 * Get the skip navigation link
 */
export function getSkipLink(page: Page): Locator {
  return page.getByRole("link", { name: /skip to main/i });
}

/**
 * Wait for the app to be fully loaded and ready
 * Checks for the root element and basic page structure
 */
export async function waitForAppReady(page: Page, timeout = 10000): Promise<void> {
  // Wait for network to be idle (MSW and assets loaded)
  await page.waitForLoadState("networkidle", { timeout });

  // Wait for the root element to exist and have content
  await page.waitForSelector("#root", { state: "attached", timeout });

  // Wait for React to render - check for any of the common elements
  await Promise.race([
    page.waitForSelector("textarea#query", { timeout }),
    page.waitForSelector("h2", { timeout }),
    page.waitForSelector("main", { timeout }),
    // Fallback: wait for root to have any children
    page.waitForFunction(
      () => {
        const root = document.getElementById("root");
        return root && root.children.length > 0;
      },
      { timeout }
    ),
  ]);
}

/**
 * Navigate to a page and wait for app to be ready
 * Use this instead of page.goto() in tests
 */
export async function gotoAndWait(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await waitForAppReady(page);
}

/**
 * Global helper to wait for app to be ready after navigation
 * Call this after every page.goto() in tests
 */
export async function ensureAppReady(page: Page): Promise<void> {
  const expectedPort = process.env.PLAYWRIGHT_UI_PORT || "5179";
  // First, wait for navigation to complete
  // The page should already be navigated when this is called
  const url = page.url();

  // If the page hasn't navigated yet, navigate now
  // This handles cases where page.goto() was called but didn't complete
  if (page.url() === "about:blank" || !page.url().startsWith("http")) {
    try {
      const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
      if (!response || !response.ok()) {
        throw new Error(`Server returned ${response?.status()} ${response?.statusText()}`);
      }
    } catch (error) {
      console.error(`[ensureAppReady] Failed to navigate to ${url}:`, error);
      throw new Error(`Failed to navigate to ${url}. Check if dev server is running on port ${expectedPort}.`);
    }
  } else {
    // Page is already navigated, just wait for DOMContentLoaded
    try {
      await page.waitForLoadState("domcontentloaded", { timeout: 30000 });
    } catch (error) {
      // If domcontentloaded times out, try to navigate again
      try {
        const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15000 });
        const status = response?.status();
        const statusText = response?.statusText();

        if (!response || !response.ok()) {
          console.error(`[ensureAppReady] Server returned error. URL: ${url}, Status: ${status} ${statusText}`);
          throw new Error(`Server returned ${status} ${statusText}. Check if dev server is running on port ${expectedPort}.`);
        }
      } catch (navError) {
        // Try to get page content for diagnostics
        try {
          const content = await page.content();
          console.error(`[ensureAppReady] DOMContentLoaded timeout. URL: ${url}`);
          console.error(`[ensureAppReady] Page content length: ${content.length}`);
          console.error(`[ensureAppReady] Page content (first 1000 chars): ${content.substring(0, 1000)}`);
        } catch {
          console.error(`[ensureAppReady] Could not get page content. Page may not have loaded at all.`);
        }

        throw new Error(`Page did not load DOM. URL: ${url}. Check if dev server is running on port ${expectedPort}. Original error: ${navError}`);
      }
    }
  }

  // Check if page loaded at all - look for any HTML element
  try {
    await page.waitForSelector("html", { state: "attached", timeout: 5000 });
  } catch (error) {
    // Page didn't load - get diagnostic info
    const url = page.url();
    const content = await page.content().catch(() => "Could not get page content");
    console.error(`[ensureAppReady] Page failed to load. URL: ${url}`);
    console.error(`[ensureAppReady] Page content (first 500 chars): ${content.substring(0, 500)}`);
    throw new Error(`Page did not load. URL: ${url}. Check if dev server is running.`);
  }

  // Wait for root element (should be in index.html)
  try {
    await page.waitForSelector("#root", { state: "attached", timeout: 10000 });
  } catch (error) {
    // Root not found - get diagnostic info
    const bodyContent = await page.evaluate(() => document.body?.innerHTML || "No body").catch(() => "Could not get body");
    const headContent = await page.evaluate(() => document.head?.innerHTML || "No head").catch(() => "Could not get head");
    console.error(`[ensureAppReady] #root element not found.`);
    console.error(`[ensureAppReady] Body content (first 500 chars): ${bodyContent.substring(0, 500)}`);
    console.error(`[ensureAppReady] Head content (first 500 chars): ${headContent.substring(0, 500)}`);
    throw new Error("#root element not found in page. Check if index.html is being served correctly.");
  }

  // Wait for network to be idle (but don't fail if it times out)
  try {
    await page.waitForLoadState("networkidle", { timeout: 10000 });
  } catch {
    // If networkidle times out, continue anyway - assets might still be loading
  }

  // Wait for React to render - check for any content
  try {
    await page.waitForFunction(
      () => {
        const root = document.getElementById("root");
        if (!root) return false;
        // Check if root has any children (React has rendered)
        if (root.children.length > 0) return true;
        // Or check if root has text content
        return root.textContent && root.textContent.trim().length > 0;
      },
      { timeout: 15000 }
    );
  } catch (error) {
    // React didn't render - get diagnostic info
    const rootHTML = await page.evaluate(() => {
      const root = document.getElementById("root");
      return root ? root.innerHTML : "Root element not found";
    }).catch(() => "Could not evaluate root");

    const consoleErrors = await page.evaluate(() => {
      // This won't capture runtime errors, but we can try
      return "Console errors not accessible from test context";
    }).catch(() => "Could not get console errors");

    console.error(`[ensureAppReady] React did not render within timeout.`);
    console.error(`[ensureAppReady] Root HTML: ${rootHTML}`);
    console.error(`[ensureAppReady] Check browser console for JavaScript errors.`);

    throw new Error("React app did not render. Check browser console for errors.");
  }

  // MSW replaces `fetch` after registration; wait so the E2E bridge wraps MSW, not the native fetch.
  await page
    .waitForFunction(
      () => (window as unknown as { __MSW_READY__?: boolean }).__MSW_READY__ === true,
      { timeout: 15000 }
    )
    .catch(() => {
      /* MSW may have timed out; still install the bridge over whatever fetch is present */
    });

  await ensureE2eFetchBridge(page);
}

/**
 * Fill the chunked inquiry UI until submission (Lock in context) succeeds.
 */
export async function completeInquiryWizard(page: Page): Promise<void> {
  for (let step = 0; step < 20; step++) {
    // Ensure the wizard UI has rendered before interacting.
    await page
      .getByRole("button", { name: /next|lock in context/i })
      .first()
      .waitFor({ state: "attached", timeout: 15000 })
      .catch(() => undefined);

    const lockBtn = page.getByRole("button", { name: /lock in context/i });
    if (
      (await lockBtn.isVisible().catch(() => false)) &&
      (await lockBtn.isEnabled().catch(() => false))
    ) {
      await lockBtn.click();
      // After successful submit, the UI shows a "Proceed to debate" button.
      const proceed = page.getByRole("button", { name: /proceed to debate/i });
      await proceed.click({ timeout: 20000 });
      return;
    }

    const textInputs = page.locator('input[type="text"]:visible, input[type="number"]:visible');
    const nText = await textInputs.count();
    for (let i = 0; i < nText; i++) {
      await textInputs.nth(i).fill("E2E test answer");
    }

    const dates = page.locator('input[type="date"]:visible');
    const nDate = await dates.count();
    for (let i = 0; i < nDate; i++) {
      await dates.nth(i).fill("2024-01-15");
    }

    const textareas = page.locator("textarea:visible");
    const nTa = await textareas.count();
    for (let i = 0; i < nTa; i++) {
      await textareas.nth(i).fill("E2E detail");
    }

    const combos = page.locator('[role="combobox"]:visible');
    const nCombo = await combos.count();
    for (let i = 0; i < nCombo; i++) {
      await combos.nth(i).click();
      const opt = page.locator('[role="option"]').first();
      if (await opt.isVisible({ timeout: 2000 }).catch(() => false)) {
        await opt.click();
      }
    }

    const next = page.getByRole("button", { name: /^next$/i });
    if ((await next.isVisible().catch(() => false)) && (await next.isEnabled().catch(() => false))) {
      await next.click();
    }
  }

  throw new Error("completeInquiryWizard: could not submit inquiry within step limit");
}

type E2EHeaderWindow = Window & {
  __TRIDENT_FETCH_E2E_PATCHED__?: boolean;
  __TRIDENT_E2E_SESSION_BEHAVIOR__?: string;
  __TRIDENT_E2E_INQUIRY_SCENARIO__?: string;
  __TRIDENT_E2E_DEBATE_SCENARIO__?: string;
  __TRIDENT_E2E_CORRELATION_ID__?: string;
};

/**
 * Patches `window.fetch` once so MSW handlers can read E2E-only headers.
 * Playwright `page.route` loses to the MSW service worker for same-origin API calls.
 */
export async function ensureE2eFetchBridge(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as E2EHeaderWindow;
    if (w.__TRIDENT_FETCH_E2E_PATCHED__) return;
    w.__TRIDENT_FETCH_E2E_PATCHED__ = true;
    const orig = w.fetch.bind(window);

    w.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const wnd = window as unknown as E2EHeaderWindow;
      const urlStr =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input instanceof Request
              ? input.url
              : String(input);

      const method = (
        init?.method ??
        (input instanceof Request ? input.method : "GET")
      ).toUpperCase();

      let path = urlStr;
      try {
        path = new URL(urlStr, window.location.href).pathname;
      } catch {
        /* keep urlStr */
      }

      const isPostCreateSession =
        method === "POST" && /\/v1\/sessions\/?(\?.*)?$/.test(path);
      const isPostInquiryQuestions =
        method === "POST" && path.includes("/inquiry/questions");
      const isPostDebateRun = method === "POST" && path.includes("/debate/run");

      const headers = new Headers();
      if (input instanceof Request) {
        input.headers.forEach((v, k) => {
          headers.set(k, v);
        });
      }
      if (init?.headers) {
        new Headers(init.headers as HeadersInit).forEach((v, k) => {
          headers.set(k, v);
        });
      }

      if (isPostCreateSession) {
        if (wnd.__TRIDENT_E2E_SESSION_BEHAVIOR__) {
          headers.set("x-e2e-session-behavior", wnd.__TRIDENT_E2E_SESSION_BEHAVIOR__);
        }
        if (wnd.__TRIDENT_E2E_CORRELATION_ID__) {
          headers.set("x-e2e-correlation-id", wnd.__TRIDENT_E2E_CORRELATION_ID__);
        }
      } else if (isPostInquiryQuestions) {
        if (wnd.__TRIDENT_E2E_INQUIRY_SCENARIO__) {
          headers.set("x-e2e-inquiry-scenario", wnd.__TRIDENT_E2E_INQUIRY_SCENARIO__);
        }
      } else if (isPostDebateRun) {
        headers.set(
          "x-e2e-debate-scenario",
          wnd.__TRIDENT_E2E_DEBATE_SCENARIO__ || "default"
        );
      }

      if (input instanceof Request) {
        return orig(
          new Request(input, {
            headers,
            method: init?.method ?? input.method,
          })
        );
      }

      return orig(urlStr, {
        ...init,
        headers,
        method: init?.method ?? method,
      });
    };
  });
}

export async function setE2eSessionBehavior(
  page: Page,
  behavior: string | undefined
): Promise<void> {
  await ensureE2eFetchBridge(page);
  await page.evaluate((b) => {
    const w = window as unknown as E2EHeaderWindow;
    if (b) w.__TRIDENT_E2E_SESSION_BEHAVIOR__ = b;
    else delete w.__TRIDENT_E2E_SESSION_BEHAVIOR__;
  }, behavior);
}

export async function setE2eInquiryScenario(
  page: Page,
  scenario: string | undefined
): Promise<void> {
  await ensureE2eFetchBridge(page);
  await page.evaluate((s) => {
    const w = window as unknown as E2EHeaderWindow;
    if (s) w.__TRIDENT_E2E_INQUIRY_SCENARIO__ = s;
    else delete w.__TRIDENT_E2E_INQUIRY_SCENARIO__;
  }, scenario);
}

export async function setE2eDebateScenario(
  page: Page,
  scenario: string | undefined
): Promise<void> {
  await ensureE2eFetchBridge(page);
  await page.evaluate((s) => {
    const w = window as unknown as E2EHeaderWindow;
    if (s) w.__TRIDENT_E2E_DEBATE_SCENARIO__ = s;
    else delete w.__TRIDENT_E2E_DEBATE_SCENARIO__;
  }, scenario);
}

export async function setE2eCorrelationId(
  page: Page,
  id: string | undefined
): Promise<void> {
  await ensureE2eFetchBridge(page);
  await page.evaluate((c) => {
    const w = window as unknown as E2EHeaderWindow;
    if (c) w.__TRIDENT_E2E_CORRELATION_ID__ = c;
    else delete w.__TRIDENT_E2E_CORRELATION_ID__;
  }, id);
}

/** @deprecated Use setE2eDebateScenario — kept for existing specs */
export const setDebateScenario = setE2eDebateScenario;
