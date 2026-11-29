import "dotenv/config";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [react()],
  server: {
    strictPort: true,
    proxy: { "/api": "http://localhost:" + (process.env.PORT || 3000) },
  },
  build: { outDir: "../dist/client", emptyOutDir: true },
});
