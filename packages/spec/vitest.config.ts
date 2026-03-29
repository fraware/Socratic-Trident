import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    // Enable parallel execution for performance
    pool: "threads",
    poolOptions: {
      threads: {
        // Use all available threads for maximum performance
        singleThread: false,
      },
    },
    // Increase timeout for schema validation (large fixtures)
    testTimeout: 10000,
    // Coverage configuration
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      thresholds: {
        lines: 85,
        functions: 80,
        branches: 75,
        statements: 85
      },
      exclude: [
        "**/node_modules/**",
        "**/dist/**",
        "**/*.config.*",
        "**/fixtures/**",
        "**/scripts/**",
      ],
    },
    // Better error reporting
    reporter: ["verbose"],
    // Include test files
    include: ["test/**/*.spec.ts"],
  },
});
