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

    await worker.start({
      onUnhandledRequest: "bypass", // Don't warn about unhandled requests (assets, etc.)
      serviceWorker: {
        url: "/mockServiceWorker.js",
      },
      quiet: true, // Suppress MSW warnings
      // In test environments, wait for registration before continuing.
      waitUntilReady: isTestEnv,
    });

    (window as unknown as { __MSW_READY__?: boolean }).__MSW_READY__ = true;

    console.log("[Mock API] MSW started - all API requests will be intercepted");
  } catch (error) {
    console.warn("[Mock API] Failed to start MSW:", error);
    (window as unknown as { __MSW_READY__?: boolean }).__MSW_READY__ = true;
  }
}
