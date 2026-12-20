import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
    // MapLibre GL (~1 MB) is lazy-loaded in its own chunk by BaseMap.
    chunkSizeWarningLimit: 1100,
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      "/api": "http://localhost:3001",
    },
  },
});
