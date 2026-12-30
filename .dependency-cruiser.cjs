/**
 * Clean Architecture dependency rule for every TS service. Run: pnpm depcruise
 * Conventions: docs/architecture/conventions.md
 *
 * A layer folder is found in three places:
 *   - layer-first services (S1, S3, S5):  apps/<app>/src/<layer>/
 *   - S4 modules:                         apps/control-plane/src/modules/<module>/<layer>/
 *   - S4 cross-module plumbing:           apps/control-plane/src/shared/<layer>/
 */
const L = (layer) =>
  `^apps/[^/]+/src/${layer}/|^apps/control-plane/src/modules/[^/]+/${layer}/|^apps/control-plane/src/shared/${layer}/`;

module.exports = {
  forbidden: [
    {
      name: "domain-is-pure",
      comment:
        "domain imports only domain code, packages/errors and two pure files of packages/mcp-transport",
      severity: "error",
      from: { path: L("domain") },
      to: {
        pathNot: [
          L("domain"),
          "^packages/errors/",
          "node_modules/@vetoflux/errors",
          "^packages/mcp-transport/src/(address-classifier|tool-definition-parts)\\.ts$",
        ],
      },
    },
    {
      name: "transport-files-for-domain-are-pure",
      comment: "domain may import these two, so they import nothing themselves",
      severity: "error",
      from: {
        path: "^packages/mcp-transport/src/(address-classifier|tool-definition-parts)\\.ts$",
      },
      to: { path: ".*" },
    },
    {
      name: "application-no-adapters",
      comment: "use cases depend on ports, never on interface/infrastructure",
      severity: "error",
      from: { path: L("application") },
      to: { path: [L("interface"), L("infrastructure")] },
    },
    {
      name: "application-no-frameworks",
      comment: "no framework, ORM, driver or DI library in use cases and ports",
      severity: "error",
      from: { path: L("application") },
      to: {
        dependencyTypes: ["npm"],
        path: "node_modules/(fastify|@nestjs|@prisma|prisma|ioredis|@grpc|@confluentinc|@platformatic|@slack|postgres|@aws-sdk|pg-boss|tsyringe|inversify|class-validator|class-transformer)",
      },
    },
    {
      name: "application-no-config",
      comment: "use cases get settings through the constructor; only main reads packages/config",
      severity: "error",
      from: { path: L("application") },
      to: { path: ["^packages/config/", "node_modules/@vetoflux/config"] },
    },
    {
      name: "ports-not-use-cases",
      comment: "a port describes a need; it never depends on the use cases that use it",
      severity: "error",
      from: { path: "/application/ports/" },
      to: { path: "/application/use-cases/" },
    },
    {
      name: "use-cases-only-through-their-port",
      comment:
        "outer code depends on a use case's interface in ports/use-cases/; only wiring builds the class",
      severity: "error",
      from: {
        path: "^apps/[^/]+/src/",
        pathNot: [
          "/application/use-cases/",
          "^apps/control-plane/src/modules/[^/]+/[^/]+\\.module\\.ts$",
          "^apps/[^/]+/src/main[^/]*\\.ts$",
        ],
      },
      to: { path: "/application/use-cases/" },
    },
    {
      name: "mappers-only-in-use-cases",
      comment: "application mappers build use case results; outer code gets them through the port",
      severity: "error",
      from: { path: "^apps/[^/]+/src/", pathNot: "/application/(use-cases|mappers)/" },
      to: { path: "/application/mappers/" },
    },
    {
      name: "application-mappers-are-pure",
      comment: "a mapper loads nothing and calls nothing: no use case, no service port",
      severity: "error",
      from: { path: "/application/mappers/" },
      to: { path: "/application/(use-cases|ports/services)/" },
    },
    {
      name: "interface-not-infrastructure",
      comment: "inbound adapters call use cases, not outbound adapters",
      severity: "error",
      from: { path: L("interface") },
      to: { path: L("infrastructure") },
    },
    {
      name: "infrastructure-not-interface",
      severity: "error",
      from: { path: L("infrastructure") },
      to: { path: L("interface") },
    },
    {
      name: "no-cross-module-internals",
      comment: "S4 modules talk only through another module's index.ts (its exported use cases)",
      severity: "error",
      from: { path: "^apps/control-plane/src/modules/([^/]+)/" },
      to: {
        path: "^apps/control-plane/src/modules/[^/]+/",
        pathNot: [
          "^apps/control-plane/src/modules/$1/",
          "^apps/control-plane/src/modules/[^/]+/index\\.ts$",
        ],
      },
    },
    {
      name: "shared-not-modules",
      comment: "S4 shared/ is plumbing for modules; it never depends on a module",
      severity: "error",
      from: { path: "^apps/control-plane/src/shared/" },
      to: { path: "^apps/control-plane/src/modules/" },
    },
    {
      name: "dashboard-shared-not-features-or-app",
      comment: "dashboard shared/ never imports features/ or app/ (dashboard-conventions §2)",
      severity: "error",
      from: { path: "^apps/dashboard/src/shared/" },
      to: { path: "^apps/dashboard/src/(features|app)/" },
    },
    {
      name: "dashboard-shared-ui-is-presentational",
      comment:
        "dashboard shared/ui/ never imports shared/api-client/, TanStack Query, router or features (dashboard-conventions §2)",
      severity: "error",
      from: { path: "^apps/dashboard/src/shared/ui/" },
      to: {
        path: [
          "^apps/dashboard/src/shared/api-client/",
          "^apps/dashboard/src/(features|app)/",
          "node_modules/(@tanstack/react-query|react-router)/",
        ],
      },
    },
    {
      name: "dashboard-no-cross-feature-internals",
      comment:
        "dashboard features talk only through another feature's index.ts (dashboard-conventions §2)",
      severity: "error",
      from: { path: "^apps/dashboard/src/features/([^/]+)/" },
      to: {
        path: "^apps/dashboard/src/features/[^/]+/",
        pathNot: [
          "^apps/dashboard/src/features/$1/",
          "^apps/dashboard/src/features/[^/]+/index\\.ts$",
        ],
      },
    },
    {
      name: "dashboard-app-uses-feature-index",
      comment:
        "dashboard app/ imports features only through features/<x>/index.ts (dashboard-conventions §2)",
      severity: "error",
      from: { path: "^apps/dashboard/src/app/" },
      to: {
        path: "^apps/dashboard/src/features/[^/]+/",
        pathNot: "^apps/dashboard/src/features/[^/]+/index\\.ts$",
      },
    },
    {
      name: "dashboard-api-client-only-in-services",
      comment:
        "inside features/, only services/, interfaces/, messages/ and auth/session/ may import shared/api-client/ (dashboard-conventions §2)",
      severity: "error",
      from: {
        path: "^apps/dashboard/src/",
        pathNot: [
          "^apps/dashboard/src/shared/api-client/",
          "^apps/dashboard/src/shared/errors/",
          "^apps/dashboard/src/features/[^/]+/(services|interfaces|messages)/",
          "^apps/dashboard/src/features/auth/session/",
        ],
      },
      to: { path: "^apps/dashboard/src/shared/api-client/" },
    },
    {
      name: "dashboard-axios-only-in-api-client",
      comment: "only shared/api-client/ may import axios (dashboard-conventions §2)",
      severity: "error",
      from: {
        path: "^apps/dashboard/src/",
        pathNot: "^apps/dashboard/src/shared/api-client/",
      },
      to: { path: "node_modules/axios" },
    },
    {
      name: "production-not-test-code",
      comment: "fakes, builders and test helpers in apps/<app>/test/ never ship",
      severity: "error",
      from: { path: "^apps/[^/]+/src/" },
      to: { path: "^apps/[^/]+/test/" },
    },
    {
      name: "production-not-testkit",
      comment:
        "testkit holds superuser URLs and login creation; it is test tooling and never ships (spec testkit-postgres §4.9)",
      severity: "error",
      from: { path: ["^apps/[^/]+/src/", "^packages/(?!testkit/)[^/]+/src/"] },
      to: { path: ["^packages/testkit/", "node_modules/@vetoflux/testkit"] },
    },
    {
      name: "production-not-testkit-indirectly",
      comment: "same as production-not-testkit, through any chain of imports",
      severity: "error",
      from: { path: ["^apps/[^/]+/src/", "^packages/(?!testkit/)[^/]+/src/"] },
      to: { path: "^packages/testkit/", reachable: true },
    },
    {
      name: "testcontainers-only-in-testkit",
      comment:
        "one place starts containers, so every test uses the pinned image and the same login rights",
      severity: "error",
      from: { pathNot: "^packages/testkit/" },
      to: { path: "node_modules/(testcontainers|@testcontainers|dockerode|docker-modem)/" },
    },
    {
      name: "testkit-orm-agnostic",
      comment: "migrations are a callback; Prisma must not become a testkit dependency (F16)",
      severity: "error",
      from: { path: "^packages/testkit/" },
      to: { path: "node_modules/(@prisma|prisma)/" },
    },
    {
      name: "not-to-unresolvable",
      comment:
        "an import depcruise cannot resolve is invisible to every rule above, so it is an error",
      severity: "error",
      from: {},
      to: { couldNotResolve: true },
    },
    { name: "no-circular", severity: "error", from: {}, to: { circular: true } },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsPreCompilationDeps: true, // also check type-only imports
    // Unit test files are left out (a use case test may import a fake from test/). Files under
    // an app's test/ folder stay in, so production-not-test-code can see an import of them, and
    // so do *.int.test.ts and *.e2e.test.ts, so testcontainers-only-in-testkit sees them.
    exclude: { path: "((?<!\\.(int|e2e))\\.test\\.ts$|/generated/)" },
    tsConfig: { fileName: "tsconfig.base.json" },
    // Follow the "exports" field of workspace packages (spec Q7: packages are used as TS
    // source), so an import such as @vetoflux/errors resolves to packages/errors/src and the
    // layer rules can see where it goes.
    // conditionNames: which branch of an "exports" map to follow. The repo is ESM, so "import"
    // first; without it, subpath exports such as @bufbuild/protobuf/wire do not resolve.
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "node", "default"],
    },
  },
};
