import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    env: {
      USE_REAL_MODELS: "false"
    },
    globals: true,
    environment: "node"
  }
});
