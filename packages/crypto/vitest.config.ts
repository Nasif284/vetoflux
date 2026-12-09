import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["**/*.test.ts"],
      // testing.md: packages/crypto has the 85% gate.
      thresholds: { lines: 85, functions: 85, branches: 85, statements: 85 },
    },
  },
});
