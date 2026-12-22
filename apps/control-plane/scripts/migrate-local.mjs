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
