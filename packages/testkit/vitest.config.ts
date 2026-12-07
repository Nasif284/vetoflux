import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      { test: { name: "unit", include: ["src/**/*.test.ts"] } },
      // Needs Docker. Run by `test:integration`, never by `test`.
      {
        test: {
          name: "integration",
          include: ["test/integration/**/*.int.test.ts"],
          // The first run pulls the image; every start waits for Postgres to be ready.
          testTimeout: 180_000,
          hookTimeout: 180_000,
          // One file at a time: tests count this package's containers by label.
          fileParallelism: false,
        },
      },
    ],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      // Each run gates the files it exercises (spec Q7): the unit run the pure files below; the
      // integration run (`test:integration` in package.json) the three container files.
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
