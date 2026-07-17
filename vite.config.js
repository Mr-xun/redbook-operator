import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

const apiTarget = process.env.VITE_API_TARGET || "http://127.0.0.1:4318";

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    strictPort: false,
    proxy: {
      "/api": apiTarget
    }
  },
  preview: {
    port: 4173,
    strictPort: false,
    proxy: {
      "/api": apiTarget
    }
  },
  build: {
    outDir: "dist"
  }
});
