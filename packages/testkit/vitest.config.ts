import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // These tests start real Docker containers. The first run pulls the image, which can be slow.
    testTimeout: 120_000,
    hookTimeout: 120_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["**/*.test.ts"],
      // 70%: testkit is not one of the higher-gate packages (testing.md).
      thresholds: { lines: 70, functions: 70, branches: 70, statements: 70 },
    },
  },
});
