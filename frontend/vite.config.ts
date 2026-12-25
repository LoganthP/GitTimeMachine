import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwind()],
  // Two pages: the landing page at /, and the app behind it.
  build: { rolldownOptions: { input: { app: "index.html", welcome: "welcome.html" } } },
  server: { proxy: { "/api": { target: "http://localhost:8083" } } },
});
