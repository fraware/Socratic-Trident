import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["test/**/*.test.ts", "test/**/*.spec.ts", "src/**/*.test.ts", "src/**/*.spec.ts"],
    testTimeout: 30000, // 30 seconds for integration tests
    hookTimeout: 10000 // 10 seconds for setup/teardown
  }
});
