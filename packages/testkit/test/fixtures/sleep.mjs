// Test fixture for commandMigration: records its pid (if PID_FILE is set), then sleeps for 60 seconds.
import { writeFileSync } from "node:fs";
import process from "node:process";
import { setTimeout } from "node:timers";

const pidFile = process.env["PID_FILE"];
if (pidFile !== undefined) {
  writeFileSync(pidFile, String(process.pid));
}
setTimeout(() => undefined, 60_000);
