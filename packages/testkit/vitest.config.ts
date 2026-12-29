import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      { test: { name: "unit", include: ["src/**/*.test.ts"] } },
      {
        test: {
          name: "integration",
          include: ["test/integration/**/*.int.test.ts"],
          testTimeout: 180_000,
          hookTimeout: 180_000,
          fileParallelism: false,
        },
      },
    ],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: [
        "**/*.test.ts",
        "src/postgres/index.ts",
        "src/postgres/start-postgres.ts",
        "src/postgres/create-login.ts",
        "src/postgres/command-migration.ts",
        "src/kafka/index.ts",
        "src/redis/index.ts",
        "src/mcp/index.ts",
        "src/mcp/fake-mcp-server.ts",
        "src/mcp/test-certificate.ts",
      ],
      thresholds: { lines: 70, functions: 70, branches: 70, statements: 70 },
    },
  },
});
