import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { handoverApi } from "./server/plugin";

export default defineConfig({
  plugins: [react(), handoverApi()],
  server: {
    host: "0.0.0.0",
    port: 4471,
    strictPort: true,
    cors: false,
    fs: { deny: ["data", "data/**", "**/*handover*.json"] },
  },
  preview: { host: "0.0.0.0", port: 4471, strictPort: true, cors: false },
});
