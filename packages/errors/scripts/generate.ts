// Build step: catalog.yaml -> src/generated/codes.ts. Run by `pnpm turbo run generate`.
// Exits non-zero on an invalid catalog, so turbo stops before typecheck, lint and test.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { CatalogError, parseCatalog, renderCodes } from "./catalog.ts";

const packageDir = resolve(import.meta.dirname, "..");
const outputDir = resolve(packageDir, "src/generated");

try {
  const entries = parseCatalog(readFileSync(resolve(packageDir, "catalog.yaml"), "utf8"));
  mkdirSync(outputDir, { recursive: true });
  writeFileSync(resolve(outputDir, "codes.ts"), renderCodes(entries));
} catch (error) {
  if (!(error instanceof CatalogError)) {
    throw error;
  }
  // A build script has no logger; stderr is the right place for a build failure.
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
