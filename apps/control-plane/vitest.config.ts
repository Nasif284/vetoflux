import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Unit tests sit beside the code in src/; integration tests (real Postgres through
    // Testcontainers) live in test/.
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
    // Integration tests start Docker containers; the first run also pulls the image.
    testTimeout: 120_000,
    hookTimeout: 120_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      // Generated Prisma client: not our code, so not part of the coverage gate.
      exclude: ["**/*.test.ts", "src/generated/**"],
      // 70% is the S4 default (testing.md); identity and auth go to 85% (spec s4-sign-in Q21).
      thresholds: { lines: 70, functions: 70, branches: 70, statements: 70 },
    },
  },
});
