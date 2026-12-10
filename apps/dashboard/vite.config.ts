import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { devSecurityHeaders, previewSecurityHeaders } from "./config/security-headers.ts";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    headers: devSecurityHeaders(),
  },
  preview: {
    port: 5173,
    strictPort: true,
    headers: previewSecurityHeaders(),
  },
});
