import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      { test: { name: "unit", include: ["src/**/*.test.ts"] } },
      // Needs Docker. Run by `test:integration`, never by `test`.
      { test: { name: "integration", include: ["test/integration/**/*.int.test.ts"] } },
    ],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      // The unit run gates only the files it can reach without Docker (spec Q7); the container
      // code is covered by the integration run.
      exclude: [
        "**/*.test.ts",
        "src/postgres/index.ts",
        "src/postgres/start-postgres.ts",
        "src/postgres/create-login.ts",
        "src/postgres/command-migration.ts",
      ],
      thresholds: { lines: 70, functions: 70, branches: 70, statements: 70 },
    },
  },
});
