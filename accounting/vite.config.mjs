import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));

// Builds the standalone accounting SPA into accounting/public (served by app.js).
// It reuses the accounting page from the main client so the two stay identical.
export default defineConfig({
  root: path.join(here, "client"),
  plugins: [react()],
  server: {
    port: 5174,
    strictPort: true,
    proxy: {
      "/api": "http://127.0.0.1:4100",
      "/uploads": "http://127.0.0.1:4100",
    },
  },
  build: {
    outDir: path.join(here, "public"),
    emptyOutDir: true,
  },
});
