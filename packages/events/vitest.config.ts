import { defineConfig } from "vitest/config";

// Only round-trip tests of the generated code live here; generated code is not measured for
// coverage, so there is no coverage gate.
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
  },
});
