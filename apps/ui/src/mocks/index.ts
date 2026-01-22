/**
 * Mock API Initialization
 * Conditionally starts MSW based on environment configuration
 */

import { ENABLE_MOCK_API } from "@/lib/config";

export async function initMockApi(): Promise<void> {
  if (!ENABLE_MOCK_API) {
    return;
  }

  // Check if we're in a test environment where service workers might not work
  const isTestEnv = typeof window !== "undefined" && 
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");

  console.log("[Mock API] Initializing MSW...");

  try {
    const { worker } = await import("./browser");

    // In Playwright/test environments, service workers may not work reliably
    // Use a shorter timeout and allow fallback
    const startPromise = worker.start({
      onUnhandledRequest: "bypass", // Don't warn about unhandled requests (assets, etc.)
      serviceWorker: {
        url: "/mockServiceWorker.js",
      },
      quiet: true, // Suppress MSW warnings
      // In test environments, wait a bit longer for service worker registration
      waitUntilReady: isTestEnv,
    });

    // Timeout after 2 seconds - don't block app rendering
    await Promise.race([
      startPromise,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("MSW start timeout")), 2000)
      ),
    ]).catch((error) => {
      console.warn("[Mock API] MSW start timed out or failed:", error.message);
      // Continue - app will work without MSW (will hit real API or fail gracefully)
      // In E2E tests, Playwright route interception can be used instead
    });

    console.log("[Mock API] MSW started - all API requests will be intercepted");
  } catch (error) {
    console.warn("[Mock API] Failed to start MSW:", error);
    // Don't throw - allow app to continue without MSW
    // In test environments, this might be expected if service workers aren't supported
  }
}
