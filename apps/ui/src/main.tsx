import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { initRuntimeConfig } from "./lib/runtime-config";

async function bootstrap() {
  const rootElement = document.getElementById("root");
  if (!rootElement) {
    console.error("[Bootstrap] Root element not found");
    return;
  }

  // Load runtime configuration first (non-blocking, uses defaults if fails)
  // This allows same build artifact to work across environments
  initRuntimeConfig().catch((error) => {
    console.warn("[Bootstrap] Runtime config load failed, using defaults:", error);
    // Continue - app will use build-time defaults
  });

  // Initialize mock API if enabled (non-blocking)
  // If MSW fails, the app should still render
  // Don't await - render immediately and let MSW start in background
  if (import.meta.env.VITE_TRIDENT_MOCK_API === "true") {
    import("./mocks")
      .then(({ initMockApi }) => initMockApi())
      .catch((error) => {
        console.warn("[Bootstrap] MSW initialization failed:", error);
        // Continue - app will work without MSW
      });
  }

  // Render the app immediately - don't wait for config or MSW
  createRoot(rootElement).render(<App />);
}

bootstrap().catch((error) => {
  console.error("[Bootstrap] Fatal error during app initialization:", error);
  const rootElement = document.getElementById("root");
  if (rootElement) {
    rootElement.innerHTML = `
      <div style="padding: 2rem; text-align: center; font-family: sans-serif;">
        <h1>Application Error</h1>
        <p>Failed to initialize the application.</p>
        <pre style="text-align: left; margin-top: 1rem; padding: 1rem; background: #f5f5f5; border-radius: 4px;">${error.message}</pre>
      </div>
    `;
  }
});
