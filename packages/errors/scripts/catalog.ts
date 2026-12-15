// Reads and validates catalog.yaml, and renders it as TypeScript.
// Used only at build time by scripts/generate.ts; nothing here ships in the runtime package.
import { parse } from "yaml";

export interface CatalogEntry {
  code: string;
  description: string;
  httpStatus: number | null;
  jsonRpcCode: number | null;
  retryable: boolean | null;
}

/** Thrown when catalog.yaml is invalid. `problems` lists every problem found, not only the first. */
export class CatalogError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(`catalog.yaml is invalid:\n- ${problems.join("\n- ")}`);
    this.name = "CatalogError";
    this.problems = problems;
  }
}

const CODE_PATTERN = /^VF_[A-Z0-9_]+$/;
const ENTRY_FIELDS = new Set(["code", "description", "http_status", "jsonrpc_code", "retryable"]);
// JSON-RPC reserves -32099..-32000 for implementation-defined server errors.
const JSONRPC_MIN = -32099;
const JSONRPC_MAX = -32000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIntegerIn(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

/** Parses the YAML text and checks every rule. Throws one CatalogError listing all problems. */
export function parseCatalog(source: string): CatalogEntry[] {
  let root: unknown;
  try {
    // `uniqueKeys` (the default, set here on purpose) turns a repeated key into an error
    // instead of letting the last value silently win.
    root = parse(source, { uniqueKeys: true });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new CatalogError([`not valid YAML: ${reason}`]);
  }

  if (!isRecord(root)) {
    throw new CatalogError(["the top level must be a mapping with a `codes` list"]);
  }

  const problems: string[] = [];
  for (const key of Object.keys(root)) {
    if (key !== "codes") {
      problems.push(`unknown top-level key "${key}"`);
    }
  }

  const items = root["codes"];
  if (!Array.isArray(items) || items.length === 0) {
    problems.push("`codes` must be a non-empty list");
    throw new CatalogError(problems);
  }

  const entries: CatalogEntry[] = [];
  const seenCodes = new Set<string>();
  const seenRpcCodes = new Map<number, string>();

  items.forEach((item: unknown, index) => {
    const where = `entry ${String(index + 1)}`;
    if (!isRecord(item)) {
      problems.push(`${where}: must be a mapping`);
      return;
    }

    const code = item["code"];
    const label = typeof code === "string" ? `${where} (${code})` : where;

    for (const key of Object.keys(item)) {
      if (!ENTRY_FIELDS.has(key)) {
        problems.push(`${label}: unknown field "${key}"`);
      }
    }

    if (typeof code !== "string" || !CODE_PATTERN.test(code)) {
      problems.push(`${label}: code ${JSON.stringify(code)} must match ${CODE_PATTERN.source}`);
    } else if (seenCodes.has(code)) {
      problems.push(`${label}: duplicate code ${code}`);
    } else {
      seenCodes.add(code);
    }

    const description = item["description"];
    if (typeof description !== "string" || description.trim() === "") {
      problems.push(`${label}: description is required and must be non-empty text`);
    }

    const httpStatus = item["http_status"];
    if (httpStatus !== undefined && !isIntegerIn(httpStatus, 400, 599)) {
      problems.push(`${label}: http_status must be a whole number from 400 to 599`);
    }

    const rpcCode = item["jsonrpc_code"];
    if (rpcCode !== undefined) {
      if (!isIntegerIn(rpcCode, JSONRPC_MIN, JSONRPC_MAX)) {
        problems.push(
          `${label}: jsonrpc_code must be a whole number from ${String(JSONRPC_MIN)} to ${String(JSONRPC_MAX)}`,
        );
      } else {
        const owner = seenRpcCodes.get(rpcCode);
        if (owner !== undefined) {
          problems.push(`${label}: jsonrpc_code ${String(rpcCode)} is already used by ${owner}`);
        } else {
          seenRpcCodes.set(rpcCode, typeof code === "string" ? code : where);
        }
      }
    }

    const retryable = item["retryable"];
    if (retryable !== undefined && typeof retryable !== "boolean") {
      problems.push(`${label}: retryable must be true or false`);
    }

    entries.push({
      code: typeof code === "string" ? code : "",
      description: typeof description === "string" ? description : "",
      httpStatus: typeof httpStatus === "number" ? httpStatus : null,
      jsonRpcCode: typeof rpcCode === "number" ? rpcCode : null,
      retryable: typeof retryable === "boolean" ? retryable : null,
    });
  });

  if (problems.length > 0) {
    throw new CatalogError(problems);
  }
  return entries;
}

/** Returns the source of src/generated/codes.ts for the given (already validated) entries. */
export function renderCodes(entries: readonly CatalogEntry[]): string {
  // Every value goes through JSON.stringify, so text from the catalog (a description with a
  // quote, for example) can never break out of its string and become code.
  const lines = entries.map((entry) => {
    const fields = [
      `code: ${JSON.stringify(entry.code)}`,
      `httpStatus: ${JSON.stringify(entry.httpStatus)}`,
      `jsonRpcCode: ${JSON.stringify(entry.jsonRpcCode)}`,
      `retryable: ${JSON.stringify(entry.retryable)}`,
      `description: ${JSON.stringify(entry.description)}`,
    ];
    return `  ${JSON.stringify(entry.code)}: Object.freeze({ ${fields.join(", ")} }),`;
  });
  // CODE_PATTERN already limits codes to VF_[A-Z0-9_]+, so the name is a safe identifier.
  const names = entries.map(
    (entry) => `  ${entry.code.slice("VF_".length)}: ${JSON.stringify(entry.code)},`,
  );

  return [
    "// Generated by packages/errors/scripts/generate.ts from catalog.yaml. Do not edit.",
    "// Change catalog.yaml and run `pnpm turbo run generate` instead.",
    "",
    "export const ERROR_CODES = Object.freeze({",
    ...lines,
    "} as const);",
    "",
    "export type ErrorCode = keyof typeof ERROR_CODES;",
    "",
    "/** Each code by name, so code writes `ErrorCodes.NOT_FOUND` instead of a string. */",
    "export const ErrorCodes = Object.freeze({",
    ...names,
    "} as const satisfies Record<string, ErrorCode>);",
    "",
  ].join("\n");
}
