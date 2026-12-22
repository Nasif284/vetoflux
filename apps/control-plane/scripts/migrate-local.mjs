// Local development only. The API reads DATABASE_URL as the s4_app login, but migrations must run
// as s4_migrator (the owner of every table), so this runs `prisma migrate deploy` with
// DATABASE_URL set to S4_MIGRATOR_DATABASE_URL for this one command. In AWS the migration job
// gets its own DATABASE_URL and never uses this file.
import { spawnSync } from "node:child_process";
import process from "node:process";

const migratorUrl = process.env["S4_MIGRATOR_DATABASE_URL"];
if (migratorUrl === undefined || migratorUrl === "") {
  process.stderr.write("S4_MIGRATOR_DATABASE_URL is not set (see apps/control-plane/.env.example).\n");
  process.exit(1);
}

const result = spawnSync("pnpm", ["exec", "prisma", "migrate", "deploy"], {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: migratorUrl },
});
process.exit(result.status ?? 1);
