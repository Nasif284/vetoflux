import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    testTimeout: 15_000,
    setupFiles: ["test/support/setup.ts"],
    include: ["test/integration/**/*.int.test.{ts,tsx}"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/main.tsx", "src/shared/api-client/schema.gen.ts"],
      thresholds: { lines: 70 },
    },
  },
});
