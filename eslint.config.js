// Lint rules for every TypeScript file in the monorepo.
// Type-aware rules ("strict-type-checked") catch unsafe use of values typed `any`,
// which matters here because unchecked data is how a gateway lets bad input through.
import { createRequire } from "node:module";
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

const requireFromDashboard = createRequire(
  new URL("./apps/dashboard/package.json", import.meta.url),
);
const reactHooks = requireFromDashboard("eslint-plugin-react-hooks");
const jsxA11y = requireFromDashboard("eslint-plugin-jsx-a11y");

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
    // Interfaces start with "I" (conventions.md §4). The names below extend a library's own type.
    files: ["**/*.{ts,tsx}"],
    ignores: ["**/*.gen.ts"],
    rules: {
      "@typescript-eslint/naming-convention": [
        "error",
        {
          selector: "interface",
          format: ["PascalCase"],
          prefix: ["I"],
          filter: {
            regex: "^(ProvidedContext|InternalAxiosRequestConfig|ImportMeta|ImportMetaEnv)$",
            match: false,
          },
        },
      ],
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
  {
    // Dashboard (React + browser): hooks, accessibility, and security rules (dashboard-conventions §5).
    files: ["apps/dashboard/**/*.{ts,tsx}"],
    ...jsxA11y.flatConfigs.recommended,
    plugins: {
      ...jsxA11y.flatConfigs.recommended.plugins,
      "react-hooks": reactHooks,
    },
    rules: {
      ...jsxA11y.flatConfigs.recommended.rules,
      ...reactHooks.configs.flat.recommended.rules,
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "no-restricted-globals": [
        "error",
        {
          name: "localStorage",
          message:
            "Browser storage is forbidden; tokens live in memory only (dashboard-conventions §5).",
        },
        {
          name: "sessionStorage",
          message:
            "Browser storage is forbidden; tokens live in memory only (dashboard-conventions §5).",
        },
        {
          name: "indexedDB",
          message:
            "Browser storage is forbidden; tokens live in memory only (dashboard-conventions §5).",
        },
      ],
      "no-restricted-properties": [
        "error",
        {
          object: "window",
          property: "localStorage",
          message:
            "Browser storage is forbidden; tokens live in memory only (dashboard-conventions §5).",
        },
        {
          object: "window",
          property: "sessionStorage",
          message:
            "Browser storage is forbidden; tokens live in memory only (dashboard-conventions §5).",
        },
        {
          object: "window",
          property: "indexedDB",
          message:
            "Browser storage is forbidden; tokens live in memory only (dashboard-conventions §5).",
        },
        {
          object: "globalThis",
          property: "localStorage",
          message:
            "Browser storage is forbidden; tokens live in memory only (dashboard-conventions §5).",
        },
        {
          object: "globalThis",
          property: "sessionStorage",
          message:
            "Browser storage is forbidden; tokens live in memory only (dashboard-conventions §5).",
        },
        {
          object: "globalThis",
          property: "indexedDB",
          message:
            "Browser storage is forbidden; tokens live in memory only (dashboard-conventions §5).",
        },
        {
          object: "document",
          property: "cookie",
          message:
            "document.cookie is forbidden; refresh cookies are HttpOnly (dashboard-conventions §5).",
        },
        {
          object: "vi",
          property: "mock",
          message:
            "vi.mock of app code is forbidden; fake only external boundaries (dashboard-conventions §7).",
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: "dangerouslySetInnerHTML is forbidden (dashboard-conventions §5).",
        },
        {
          selector: "MemberExpression[property.name='innerHTML']",
          message: "innerHTML is forbidden (dashboard-conventions §5).",
        },
        {
          selector: "JSXAttribute[name.name='style']",
          message: "Inline style props are forbidden (dashboard-design-system §5).",
        },
      ],
    },
  },
  {
    // Dashboard design system: lock className to Figma tokens only (dashboard-design-system §5),
    // merged with security selectors so the flat config does not overwrite them.
    files: ["apps/dashboard/src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: "dangerouslySetInnerHTML is forbidden (dashboard-conventions §5).",
        },
        {
          selector: "MemberExpression[property.name='innerHTML']",
          message: "innerHTML is forbidden (dashboard-conventions §5).",
        },
        {
          selector: "JSXAttribute[name.name='style']",
          message: "Inline style props are forbidden (dashboard-design-system §5).",
        },
        {
          selector:
            "JSXAttribute[name.name='className'] Literal[value=/(?:^|\\s)(?:font-(?:thin|extralight|light|normal|medium|semibold|bold|extrabold|black)|tracking-|leading-|text-(?:xs|sm|base|lg|xl|2xl|3xl|4xl|5xl))(?:\\s|$)/]",
          message:
            "Use Figma text-style tokens (e.g. text-body, text-heading-1) instead of font-weight, tracking, leading, or default Tailwind text sizes (dashboard-design-system §5).",
        },
        {
          selector:
            "JSXAttribute[name.name='className'] TemplateElement[value.raw=/(?:^|\\s)(?:font-(?:thin|extralight|light|normal|medium|semibold|bold|extrabold|black)|tracking-|leading-|text-(?:xs|sm|base|lg|xl|2xl|3xl|4xl|5xl))(?:\\s|$)/]",
          message:
            "Use Figma text-style tokens (e.g. text-body, text-heading-1) instead of font-weight, tracking, leading, or default Tailwind text sizes (dashboard-design-system §5).",
        },
        {
          selector:
            "JSXAttribute[name.name='className'] Literal[value=/(?:^|\\s)(?!(?:w|h|min-w|max-w|min-h|max-h)-\\[\\d+px\\](?:\\s|$))[^\\s]*-\\[[^\\]]+\\]/]",
          message:
            "Arbitrary Tailwind values are forbidden except w/h/min-w/max-w/min-h/max-h-[Npx] (dashboard-design-system §5).",
        },
        {
          selector:
            "JSXAttribute[name.name='className'] TemplateElement[value.raw=/(?:^|\\s)(?!(?:w|h|min-w|max-w|min-h|max-h)-\\[\\d+px\\](?:\\s|$))[^\\s]*-\\[[^\\]]+\\]/]",
          message:
            "Arbitrary Tailwind values are forbidden except w/h/min-w/max-w/min-h/max-h-[Npx] (dashboard-design-system §5).",
        },
      ],
    },
  },
  {
    // Session store Zustand boundaries (spec §4.1 "Session store"):
    // 1) Never allow zustand/middleware anywhere in dashboard src.
    files: ["apps/dashboard/src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["zustand/middleware", "zustand/middleware/*"],
              message:
                "Zustand middleware is forbidden; access tokens live in memory only (dashboard-foundation-auth §4.1).",
            },
          ],
        },
      ],
    },
  },
  {
    // 2) Only features/auth/session/** and hooks/use-session.ts may import zustand.
    files: ["apps/dashboard/src/**/*.{ts,tsx}"],
    ignores: [
      "apps/dashboard/src/features/auth/session/**/*.{ts,tsx}",
      "apps/dashboard/src/features/auth/hooks/use-session.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["zustand/middleware", "zustand/middleware/*"],
              message:
                "Zustand middleware is forbidden; access tokens live in memory only (dashboard-foundation-auth §4.1).",
            },
            {
              group: ["zustand", "zustand/*"],
              message:
                "Zustand may only be imported in features/auth/session/ and features/auth/hooks/use-session.ts (dashboard-foundation-auth §4.1).",
            },
          ],
        },
      ],
    },
  },
);
