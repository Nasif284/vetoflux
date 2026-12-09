import { createRequire } from "node:module";
import { join } from "node:path";
import { commandMigration, startPostgres } from "@vetoflux/testkit/postgres";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    postgres: { adminUrl: string; urls: Readonly<Record<string, string>> };
  }
}

const APP_ROOT = join(import.meta.dirname, "..", "..");

// The Prisma CLI's own entry file, run with this Node: no shell and no package manager in between.
const PRISMA_CLI = createRequire(import.meta.url).resolve("prisma/build/index.js");

/** One Postgres container for the whole integration project, migrated as the migrator. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const postgres = await startPostgres({
    database: "vf_control",
    logins: [
      { name: "s4_migrator", kind: "migrator" },
      { name: "s4_app", kind: "app" },
      // The email worker's login: CONNECT only, like s4_app; the migrations grant its rights.
      { name: "s4_system", kind: "app" },
    ],
    migrate: {
      as: "s4_migrator",
      run: commandMigration({
        command: process.execPath,
        args: [PRISMA_CLI, "migrate", "deploy"],
        cwd: APP_ROOT,
        env: { PATH: process.env["PATH"] ?? "" },
      }),
    },
  });
  project.provide("postgres", { adminUrl: postgres.adminUrl, urls: postgres.urls });
  return () => postgres.stop();
}
