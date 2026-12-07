// Test fixture for commandMigration: prints its arguments as JSON, then exits 1 so the error carries them.
import process from "node:process";

process.stdout.write(JSON.stringify(process.argv.slice(2)));
process.exit(1);
