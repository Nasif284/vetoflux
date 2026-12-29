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

const PRISMA_CLI = createRequire(import.meta.url).resolve("prisma/build/index.js");

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const postgres = await startPostgres({
    database: "vf_control",
    logins: [
      { name: "s4_migrator", kind: "migrator" },
      { name: "s4_app", kind: "app" },
      { name: "s4_system", kind: "app" },
      { name: "s4_publisher", kind: "app" },
      { name: "s4_relay", kind: "app" },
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
