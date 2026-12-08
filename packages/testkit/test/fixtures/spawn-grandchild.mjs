// Test fixture for commandMigration: starts sleep.mjs as its own child (like pnpm starting the
// prisma CLI), passes it the pid file, then sleeps too. Both keep stdout open.
import { spawn } from "node:child_process";
import { join } from "node:path";
import process from "node:process";
import { setTimeout } from "node:timers";

spawn(process.execPath, [join(import.meta.dirname, "sleep.mjs")], {
  env: { PID_FILE: process.env["GRANDCHILD_PID_FILE"] ?? "" },
  stdio: ["ignore", "inherit", "inherit"],
});
setTimeout(() => undefined, 60_000);
