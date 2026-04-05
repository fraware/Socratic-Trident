import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export function bootstrapEnvFromDotenv(): void {
  try {
    const currentDir = dirname(fileURLToPath(import.meta.url));
    const projectRoot = join(currentDir, "../../..");
    const envFiles = [".env", ".env.local", ".env.development.local"];
    for (const fileName of envFiles) {
      const envPath = join(projectRoot, fileName);
      if (!existsSync(envPath)) {
        continue;
      }

      const envContent = readFileSync(envPath, "utf-8");
      const lines = envContent.split("\n");
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;

        const match = trimmed.match(/^([^=]+)=(.*)$/);
        if (!match?.[1] || match[2] === undefined) continue;

        const key = match[1].trim();
        let value = match[2].trim();
        if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
          value = value.slice(1, -1);
        }

        // Later files intentionally override earlier files for local-only dev tuning.
        process.env[key] = value;
      }
    }
  } catch {
    // Best-effort dotenv bootstrap for local development.
  }

  if (!process.env.NODE_ENV) {
    process.env.NODE_ENV = "development";
  }

  // Local dev default: root docker-compose.yml maps Postgres to host 5433 (trident_dev).
  // Skip in production so missing DATABASE_URL fails loudly.
  if (!process.env.DATABASE_URL && process.env.NODE_ENV !== "production") {
    process.env.DATABASE_URL = "postgresql://trident:trident_dev@127.0.0.1:5433/trident";
  }

  const liveFastMode = process.env.TRIDENT_LIVE_FAST_MODE === "1" || process.env.TRIDENT_LIVE_FAST_MODE === "true";
  if (liveFastMode) {
    const integrationModel = process.env.INTEGRATION_PRIME_MODEL?.trim();
    if (integrationModel) {
      process.env.PRIME_INTELLECT_MODEL ??= integrationModel;
      process.env.MODEL_NAME ??= integrationModel;
      process.env.INQUIRY_MODEL ??= integrationModel;
    }

    // Keep calls live but reduce expensive retries and secondary judging calls.
    process.env.JUDGE_USE_LLM ??= "false";
    process.env.PRIME_INTELLECT_MAX_RETRIES ??= "0";
    process.env.INQUIRY_PRIME_RETRY_BUDGET_MS ??= "30000";
    process.env.PRIME_INTELLECT_POSITION_TIMEOUT_MS ??= "60000";
    process.env.DEBATE_TIME_BUDGET_MS ??= "90000";
    process.env.JUDGE_TIMEOUT_MS ??= "15000";
  }
}
