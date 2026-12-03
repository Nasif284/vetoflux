import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["**/*.test.ts"],
      // 85%: crypto is a human-review zone with the higher gate (testing.md).
      thresholds: { lines: 85, functions: 85, branches: 85, statements: 85 },
    },
  },
});
