/**
 * Start Vite with MSW mock API enabled (no backend on :4000 required).
 */
import { spawnVite } from "./vite-spawn.mjs";

const child = spawnVite({ ...process.env, VITE_TRIDENT_MOCK_API: "true" });

child.on("error", (err) => {
  console.error("[dev-mock] Failed to start Vite:", err.message);
  process.exit(1);
});

child.on("exit", (code, signal) => {
  process.exit(code ?? (signal ? 1 : 0));
});
