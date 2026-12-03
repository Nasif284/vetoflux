import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["**/*.test.ts"],
      // 70% is the S4 default (testing.md); identity and auth go to 85% (spec s4-sign-in Q21).
      thresholds: { lines: 70, functions: 70, branches: 70, statements: 70 },
    },
  },
});
