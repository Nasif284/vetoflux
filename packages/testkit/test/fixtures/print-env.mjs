// Test fixture for commandMigration: lists the names of the environment variables it received.
// Exits 1 so the error message carries the output.
import process from "node:process";

process.stdout.write(JSON.stringify(Object.keys(process.env)));
process.exit(1);
