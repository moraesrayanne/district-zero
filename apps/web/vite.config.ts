import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The browser talks to the API on the same origin, as it will behind Caddy in production.
const proxy = { "/api": "http://127.0.0.1:3000" };

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true, proxy },
  preview: { port: 4173, strictPort: true, proxy },
});
