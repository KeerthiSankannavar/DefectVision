import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const here = path.dirname(fileURLToPath(import.meta.url));

const BACKEND_PORT = Number(process.env.PORT || 5000);
const BACKEND_TARGET =
  process.env.VITE_API_URL?.trim() || `http://localhost:${BACKEND_PORT}`;

export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile()],
  resolve: {
    alias: { "@": path.resolve(here, "src") },
  },
  server: {
    port: 5173,
    open: true,
    // Proxy /api and /uploads -> Express backend so Vite NEVER returns index.html for API or stored media.
    proxy: {
      "/api": {
        target: BACKEND_TARGET,
        changeOrigin: true,
        secure: false,
        rewrite: (p) => p,
      },
      "/uploads": {
        target: BACKEND_TARGET,
        changeOrigin: true,
        secure: false,
        rewrite: (p) => p,
      },
    },
  },
});
