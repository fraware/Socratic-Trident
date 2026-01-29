import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { existsSync } from "fs";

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
      
      // Handle @trident/verifier/src/bundle.browser.js -> dist/bundle.browser.js
      // This allows importing from source paths that resolve to dist
      if (id === "@trident/verifier/src/bundle.browser.js") {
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
export default defineConfig({
  // Base path for deployment (supports subdirectory deployments)
  // Can be overridden via --base flag: vite build --base=/app/
  base: process.env.BASE_PATH || "/",
  server: {
    host: "localhost",
    port: process.env.PORT ? parseInt(process.env.PORT, 10) : 8080,
    strictPort: false, // Allow fallback to next available port if 8080 is taken
    hmr: {
      overlay: false,
    },
    // Ensure server starts even if there are initial errors
    open: false, // Don't open browser automatically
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
});
