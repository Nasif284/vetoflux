// Lint rules for every TypeScript file in the monorepo.
// Type-aware rules ("strict-type-checked") catch unsafe use of values typed `any`,
// which matters here because unchecked data is how a gateway lets bad input through.
import js from "@eslint/js";
import tseslint from "typescript-eslint";

const ERROR_LITERAL_RULES = [
  {
    selector: "Literal[value=/^VF_[A-Z0-9_]+$/]",
    message: "Use ErrorCodes.<NAME> from @vetoflux/errors, not a code string.",
  },
  {
    // Only error details ({ field, rule }); config problems use { variable, rule } on purpose.
    selector:
      "ObjectExpression:has(> Property[key.name='field']) > Property[key.name='rule'] > Literal",
    message: "Use ErrorRules.<NAME> from @vetoflux/errors, not a rule string.",
  },
  {
    selector: "CallExpression[callee.name='HttpCode'] > Literal",
    message: "Use HttpStatus.<NAME> from @nestjs/common, not a status number.",
  },
  {
    selector: "CallExpression[callee.property.name='status'] > Literal[raw=/^[0-9]+$/]",
    message: "Use HttpStatus.<NAME> from @nestjs/common, not a status number.",
  },
];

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
    // Errors are built only in *.errors.ts factories, so each code, message and rule has one home.
    files: ["apps/*/src/**/*.ts", "apps/*/test/fakes/**/*.ts"],
    ignores: ["**/*.test.ts", "**/*.errors.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "NewExpression[callee.name='DomainError']",
          message:
            "Add a factory to the module's domain/errors/<module>.errors.ts and throw that instead.",
        },
        ...ERROR_LITERAL_RULES,
      ],
    },
  },
  {
    files: ["apps/*/src/**/*.errors.ts"],
    rules: { "no-restricted-syntax": ["error", ...ERROR_LITERAL_RULES] },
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
