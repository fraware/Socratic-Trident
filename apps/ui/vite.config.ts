import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "localhost",
    port: process.env.PORT ? parseInt(process.env.PORT, 10) : 8080,
    strictPort: true,
    hmr: {
      overlay: false,
    },
    // Ensure server starts even if there are initial errors
    open: false, // Don't open browser automatically
  },
  plugins: [react(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
