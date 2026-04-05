import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { existsSync } from "fs";
import type { ServerResponse } from "http";
import type { ProxyServer } from "http-proxy";

// Vite plugin to resolve workspace package imports
// Handles TypeScript source files and missing exports
const resolveWorkspacePackages = () => {
  const invariantsTsPath = path.resolve(__dirname, "../../packages/spec/invariants.ts");
  
  return {
    name: "resolve-workspace-packages",
    enforce: "pre" as const, // Run before other plugins
    resolveId(id: string, importer?: string) {
      // Handle @trident/spec/invariants.js -> invariants.ts
      if (id === "@trident/spec/invariants.js") {
        return invariantsTsPath;
      }
      
      // Handle absolute paths (normalize for Windows)
      const normalizedId = id.replace(/\\/g, "/");
      if (normalizedId.endsWith("/packages/spec/invariants.js")) {
        return invariantsTsPath;
      }
      
      // Handle @trident/verifier/bundle-browser -> dist/bundle.browser.js
      // This allows importing from source paths that resolve to dist
      if (id === "@trident/verifier/bundle-browser") {
        const bundleBrowserPath = path.resolve(__dirname, "../../packages/verifier/dist/bundle.browser.js");
        if (existsSync(bundleBrowserPath)) {
          return bundleBrowserPath;
        }
      }
      
      return null;
    },
  };
};

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, path.resolve(__dirname), "VITE_");
  const mockApi =
    env.VITE_TRIDENT_MOCK_API === "true" ||
    process.env.VITE_TRIDENT_MOCK_API === "true";
  // MSW handles /v1 in the browser; proxying to a dead :4000 only produces confusing 502s.
  const useApiProxy = mode === "development" && !mockApi;

  return {
  // Base path for deployment (supports subdirectory deployments)
  // Can be overridden via --base flag: vite build --base=/app/
  base: process.env.BASE_PATH || "/",
  server: {
    host: "localhost",
    port: process.env.PORT ? parseInt(process.env.PORT, 10) : 8080,
    // For E2E we must *not* silently fall back; otherwise Playwright may hit an unrelated process
    // already bound to the expected port (leading to confusing "#root not found" failures).
    strictPort: process.env.VITE_E2E === "true",
    hmr: {
      overlay: false,
    },
    // Ensure server starts even if there are initial errors
    open: false, // Don't open browser automatically
    // Same-origin /v1 → API in dev (see TRIDENT_API_BASE_URL default in config.ts)
    proxy: useApiProxy
        ? {
            "/v1": {
              target: "http://localhost:4000",
              changeOrigin: true,
              configure: (proxy: ProxyServer) => {
                proxy.on("error", (err, _req, res) => {
                  const r = res as ServerResponse | undefined;
                  if (!r || typeof r.writeHead !== "function" || r.headersSent) {
                    return;
                  }
                  const errno = err as NodeJS.ErrnoException;
                  const code = errno.code ?? err.name;
                  const reason =
                    (errno.message && errno.message.trim()) ||
                    (code === "ECONNREFUSED"
                      ? "connection refused (nothing listening on port 4000)"
                      : err.name || String(err));
                  const body = JSON.stringify({
                    error: "API_PROXY_ERROR",
                    message: `Dev server could not reach the API at http://localhost:4000 (${code}: ${reason}). Start the API (e.g. pnpm --filter @trident/api dev), use UI mock mode (pnpm dev:ui-mock from repo root, or VITE_TRIDENT_MOCK_API=true), or run pnpm verify:local with Docker.`,
                    details: reason,
                  });
                  r.writeHead(502, {
                    "Content-Type": "application/json; charset=utf-8",
                    "Content-Length": Buffer.byteLength(body, "utf8"),
                  });
                  r.end(body);
                });
              },
            },
          }
        : undefined,
  },
  plugins: [
    react(),
    resolveWorkspacePackages(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      // Enable workspace package imports for schemas
      "@trident/spec": path.resolve(__dirname, "../../packages/spec"),
      // Polyfill Buffer for browser compatibility with verifier
      buffer: "buffer",
    },
    extensions: [".mjs", ".js", ".mts", ".ts", ".jsx", ".tsx", ".json"],
  },
  optimizeDeps: {
    include: ["buffer"],
    // Include workspace packages that use TypeScript
    esbuildOptions: {
      resolveExtensions: [".mjs", ".js", ".mts", ".ts", ".jsx", ".tsx", ".json"],
    },
  },
  define: {
    // Make Buffer available globally for verifier package
    global: "globalThis",
  },
  build: {
    // Ensure config.json is copied to dist
    copyPublicDir: true,
    // Generate source maps (disabled in production for smaller bundle)
    sourcemap: process.env.NODE_ENV === "production" ? false : true,
    // Optimize chunk splitting
    rollupOptions: {
      output: {
        manualChunks: {
          "react-vendor": ["react", "react-dom", "react-router-dom"],
          "ui-vendor": ["@radix-ui/react-dialog", "@radix-ui/react-dropdown-menu"],
        },
      },
    },
  },
};
});
