import { defineConfig } from "vite";

export default defineConfig({
  // Relative paths, so the build works at a domain's root and in a subfolder.
  base: "./",
  server: { port: 5173, proxy: { "/media": "http://localhost:8000" } },
});
