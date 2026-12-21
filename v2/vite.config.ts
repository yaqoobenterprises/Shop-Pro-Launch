import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { serviceWorker } from "./src/sw/plugin";
export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorker()],
  build: { manifest: true },
});
