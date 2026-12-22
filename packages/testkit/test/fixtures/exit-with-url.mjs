import process from "node:process";

const names = process.argv.slice(2);
if (names.length === 0) {
  names.push("DATABASE_URL");
}
for (const name of names) {
  const url = process.env[name] ?? "";
  process.stdout.write(`got ${url}\n`);
  process.stderr.write(`stderr ${url}\n`);
}
process.exit(1);
