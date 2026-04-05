import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    exclude: [
      ...configDefaults.exclude,
      "test/integration/**",
      "test/integration.test.ts"
    ],
    env: {
      // Unit tests must not require cloud API keys; default provider is prime_intellect in production.
      USE_REAL_MODELS: "false"
    },
    globals: true,
    environment: "node",
    include: ["test/**/*.test.ts", "test/**/*.spec.ts", "src/**/*.test.ts", "src/**/*.spec.ts"],
    testTimeout: 30000, // 30 seconds for integration tests
    hookTimeout: 10000, // 10 seconds for setup/teardown
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      thresholds: {
        lines: 75,
        functions: 70,
        branches: 65,
        statements: 75
      }
    }
  }
});
