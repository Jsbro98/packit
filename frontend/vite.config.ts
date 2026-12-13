// frontend/vite.config.ts
import { defineConfig } from "vite";

const backendUrl = process.env.PACKIT_BACKEND_URL ?? "http://localhost:8080";
const websocketBackendUrl = backendUrl.replace(/^http/, "ws");

export default defineConfig({
  build: {
    outDir: "../src/main/resources/static",
    emptyOutDir: true,
  },
  server: {
    proxy: {
      "/api": backendUrl,
      "/ws": {
        target: websocketBackendUrl,
        ws: true,
      },
    },

    // allowedHosts: ["yadira-weakhanded-phonogrammically.ngrok-free.dev"],
  },
});
