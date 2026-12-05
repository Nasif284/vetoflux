import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["**/*.test.ts"],
      // 85%, above the usual 70%: config guards fail-closed startup (spec Q18).
      thresholds: { lines: 85, functions: 85, branches: 85, statements: 85 },
    },
  },
});
