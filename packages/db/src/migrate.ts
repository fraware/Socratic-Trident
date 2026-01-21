/**
 * Migration utility script.
 * Run migrations before starting the API server.
 */

import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Run Prisma migrations.
 */
export async function runMigrations(): Promise<void> {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    throw new Error("DATABASE_URL environment variable is required");
  }

  try {
    // Run migrations
    execSync("pnpm db:migrate:deploy", {
      cwd: join(__dirname, ".."),
      stdio: "inherit",
      env: {
        ...process.env,
        DATABASE_URL: dbUrl
      }
    });
    // eslint-disable-next-line no-console
    console.log("Database migrations completed successfully");
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error("Migration failed:", error);
    throw error;
  }
}
