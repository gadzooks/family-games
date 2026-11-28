import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // In dev, the Worker runs separately under `wrangler dev` on :8787.
    // Proxy API calls (and later WebSockets, via ws: true) so the browser sees one origin.
    proxy: {
      "/api": { target: "http://localhost:8787", ws: true },
    },
  },
});
