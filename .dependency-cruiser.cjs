/** Clean Architecture dependency rule for every TS service. Run: pnpm depcruise */
const L = (layer) => `^apps/[^/]+/src/${layer}/|^apps/control-plane/src/modules/[^/]+/${layer}/`;

module.exports = {
  forbidden: [
    {
      name: "domain-is-pure",
      comment: "domain imports only domain code and packages/errors",
      severity: "error",
      from: { path: L("domain") },
      to: { pathNot: [L("domain"), "^packages/errors/", "node_modules/@vetoflux/errors"] },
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
      comment: "no framework, ORM or driver in use cases",
      severity: "error",
      from: { path: L("application") },
      to: {
        dependencyTypes: ["npm"],
        path: "node_modules/(fastify|@nestjs|@prisma|prisma|ioredis|@grpc|@confluentinc|@slack|postgres|@aws-sdk|pg-boss)",
      },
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
      comment: "S4 modules talk only through another module's exported use cases (index.ts)",
      severity: "error",
      from: { path: "^apps/control-plane/src/modules/([^/]+)/" },
      to: {
        path: "^apps/control-plane/src/modules/([^/]+)/(domain|infrastructure|interface)/",
        pathNot: "^apps/control-plane/src/modules/$1/",
      },
    },
    {
      name: "prisma-client-only-in-infrastructure",
      comment:
        "the generated Prisma client is the ORM: only outbound adapters may import it " +
        "(spec s4-sign-in step 19)",
      severity: "error",
      from: {
        path: "^apps/control-plane/src/",
        pathNot: ["^apps/control-plane/src/generated/", L("infrastructure")],
      },
      to: { path: "^apps/control-plane/src/generated/prisma/" },
    },
    { name: "no-circular", severity: "error", from: {}, to: { circular: true } },
  ],
  options: {
    // Generated code is not followed (its own imports are not ours to check), but it stays in
    // the graph, so a rule can still see a layer importing it. Excluding it would hide that.
    doNotFollow: { path: ["node_modules", "/generated/"] },
    tsPreCompilationDeps: true, // also check type-only imports
    exclude: { path: "(\\.test\\.ts$|/test/)" },
    tsConfig: { fileName: "tsconfig.base.json" },
    // Follow the "exports" field of workspace packages (spec Q7: packages are used as TS
    // source), so an import such as @vetoflux/errors resolves to packages/errors/src and the
    // layer rules can see where it goes.
    enhancedResolveOptions: { exportsFields: ["exports"] },
  },
};
