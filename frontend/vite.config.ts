import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  /** Load `.env` from repo root alongside backend secrets. */
  envDir: "..",
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:3001",
        changeOrigin: true,
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          maplibre: ["maplibre-gl"],
          deckgl: ["@deck.gl/core", "@deck.gl/layers", "@deck.gl/mapbox", "@deck.gl/aggregation-layers", "@deck.gl/extensions"],
          turf: ["@turf/turf"],
          react: ["react", "react-dom"],
        },
      },
    },
    sourcemap: false,
  },
});
