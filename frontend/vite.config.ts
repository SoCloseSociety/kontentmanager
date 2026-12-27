import { fileURLToPath, URL } from "node:url";

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    // Mirror the tsconfig "@/*" -> "src/*" alias so the bundler resolves the same paths the
    // type-checker does. Without this, every "@/..." import fails at runtime.
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    // In dev the UI is served by Vite but the API/WebSocket live on the backend. Proxy them to the
    // fixed dev port (main.py uses KM_DEV_PORT, default 8770) so same-origin "/api" calls reach it.
    proxy: {
      "/api": { target: "http://127.0.0.1:8770", changeOrigin: true },
      "/ws": { target: "ws://127.0.0.1:8770", ws: true },
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
  },
});
