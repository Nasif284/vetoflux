// Lint rules for every TypeScript file in the monorepo.
// Type-aware rules ("strict-type-checked") catch unsafe use of values typed `any`,
// which matters here because unchecked data is how a gateway lets bad input through.
import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/coverage/**",
      "**/.turbo/**",
      "**/.venv/**",
      "packages/*/gen/**",
      "packages/errors/src/generated/**",
      "apps/control-plane/src/generated/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
      // Use packages/logger, which redacts secrets; console output is not redacted.
      "no-console": "error",
      // NestJS modules are empty classes that carry a @Module decorator.
      "@typescript-eslint/no-extraneous-class": ["error", { allowWithDecorator: true }],
    },
  },
  {
    // NestFactory.create takes its options as a class type, so an object literal trips this
    // rule. Only these two files call it.
    files: ["apps/control-plane/src/main.ts", "apps/control-plane/src/app.factory.ts"],
    rules: { "@typescript-eslint/no-unsafe-class-instance-assignment": "off" },
  },
  {
    // Plain JS config files are not part of any tsconfig, so skip type-aware rules there.
    files: ["**/*.js", "**/*.cjs", "**/*.mjs"],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    files: ["**/*.cjs"],
    languageOptions: {
      sourceType: "commonjs",
      globals: { module: "writable", require: "readonly" },
    },
  },
);
