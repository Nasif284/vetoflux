import process from "node:process";

process.stdout.write(JSON.stringify(Object.keys(process.env)));
process.exit(1);
