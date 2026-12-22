import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const appRoot = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  publicDir: false,
  build: {
    lib: {
      entry: path.resolve(appRoot, "motion/main.js"),
      formats: ["es"],
      fileName: "motion"
    },
    outDir: path.resolve(appRoot, "public/motion"),
    emptyOutDir: true
  }
});
