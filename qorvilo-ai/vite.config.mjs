import { fileURLToPath } from "node:url";
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const appRoot = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  publicDir: false,
  define: {
    "process.env.NODE_ENV": JSON.stringify("production")
  },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": appRoot
    }
  },
  build: {
    lib: {
      entry: path.resolve(appRoot, "chart-ui/main.jsx"),
      formats: ["es"],
      fileName: "evil-chart",
      cssFileName: "evil-chart"
    },
    outDir: path.resolve(appRoot, "public/evil-chart"),
    emptyOutDir: true
  }
});
