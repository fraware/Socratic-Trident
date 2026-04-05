/**
 * Default `pnpm dev` entry: if the API is not listening on 127.0.0.1:4000, enable MSW
 * (same as VITE_TRIDENT_MOCK_API=true) and skip the Vite /v1 proxy.
 *
 * Override: set VITE_TRIDENT_MOCK_API=true|false in the shell or in `.env` / `.env.local` /
 * `.env.development` / `.env.development.local` under apps/ui.
 *
 * Force live proxy even when API is down: VITE_TRIDENT_MOCK_API=false pnpm dev
 * (or `pnpm dev:live`). Always mock: `pnpm dev:mock`.
 */
import { readFileSync, existsSync } from "node:fs";
import { createConnection } from "node:net";
import { join } from "node:path";
import { spawnVite, uiRoot } from "./vite-spawn.mjs";

function readExplicitMockFromEnvFiles() {
  const names = [".env.development.local", ".env.local", ".env.development", ".env"];
  for (const name of names) {
    const p = join(uiRoot, name);
    if (!existsSync(p)) continue;
    let text;
    try {
      text = readFileSync(p, "utf8");
    } catch {
      continue;
    }
    for (const line of text.split("\n")) {
      const t = line.trim();
      if (!t || t.startsWith("#")) continue;
      const m = t.match(/^VITE_TRIDENT_MOCK_API\s*=\s*(.*)$/);
      if (!m) continue;
      const v = m[1].trim().replace(/^["']|["']$/g, "").toLowerCase();
      if (v === "true") return true;
      if (v === "false") return false;
    }
  }
  return undefined;
}

function probeApi(port, host = "127.0.0.1", ms = 400) {
  return new Promise((resolve) => {
    const s = createConnection({ port, host }, () => {
      s.end();
      resolve(true);
    });
    s.on("error", () => resolve(false));
    s.setTimeout(ms, () => {
      s.destroy();
      resolve(false);
    });
  });
}

/**
 * Poll until the API accepts connections or maxWaitMs elapses (covers `turbo dev` starting API + UI together).
 */
async function waitForApiFirst(port, host = "127.0.0.1", maxWaitMs = 5000, stepMs = 250) {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    if (await probeApi(port, host, 350)) {
      return true;
    }
    await new Promise((r) => setTimeout(r, stepMs));
  }
  return false;
}

async function main() {
  const env = { ...process.env };
  let decided = false;

  const shell = env.VITE_TRIDENT_MOCK_API;
  if (shell === "true" || shell === "false") {
    decided = true;
  }

  if (!decided) {
    const fromFile = readExplicitMockFromEnvFiles();
    if (fromFile === true) {
      env.VITE_TRIDENT_MOCK_API = "true";
      decided = true;
    } else if (fromFile === false) {
      env.VITE_TRIDENT_MOCK_API = "false";
      decided = true;
    }
  }

  if (!decided) {
    const apiListening = await waitForApiFirst(4000);
    if (apiListening) {
      env.VITE_TRIDENT_MOCK_API = "false";
      console.log("[ui dev] 127.0.0.1:4000 is reachable — proxying /v1 to the API (MSW off).");
    } else {
      env.VITE_TRIDENT_MOCK_API = "true";
      console.log(
        "[ui dev] API not reachable on 127.0.0.1:4000 — MSW mock API enabled. Start the API and restart the UI, or run `pnpm dev:live` to force the proxy."
      );
    }
  }

  const child = spawnVite(env);
  child.on("error", (err) => {
    console.error("[ui dev] Failed to start Vite:", err.message);
    process.exit(1);
  });
  child.on("exit", (code, signal) => {
    process.exit(code ?? (signal ? 1 : 0));
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
