import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { devSecurityHeaders, previewSecurityHeaders } from "./config/security-headers.ts";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const apiOrigin = env["VITE_API_BASE_URL"];
  const resolvedOrigin =
    typeof apiOrigin === "string" && apiOrigin.trim().length > 0 ? apiOrigin.trim() : undefined;

  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      strictPort: true,
      headers: devSecurityHeaders(resolvedOrigin),
    },
    preview: {
      port: 5173,
      strictPort: true,
      headers: previewSecurityHeaders(resolvedOrigin),
    },
  };
});
