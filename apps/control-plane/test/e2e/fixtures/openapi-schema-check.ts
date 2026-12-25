import type { OpenAPIObject } from "@nestjs/swagger";

type Schema = Readonly<Record<string, unknown>>;

const ANNOTATIONS = new Set(["description", "example", "title"]);
const CHECKED = new Set([
  "$ref",
  "anyOf",
  "type",
  "nullable",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "enum",
  "pattern",
  "format",
  "minimum",
  "maximum",
  "minLength",
  "maxLength",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function typeOf(value: unknown): string {
  if (value === null) {
    return "null";
  }
  if (Array.isArray(value)) {
    return "array";
  }
  if (typeof value === "number") {
    return Number.isInteger(value) ? "integer" : "number";
  }
  return typeof value;
}

function allowedTypes(schema: Schema): string[] | undefined {
  const declared = schema["type"];
  const types = Array.isArray(declared)
    ? declared.filter((type): type is string => typeof type === "string")
    : typeof declared === "string"
      ? [declared]
      : undefined;
  if (types !== undefined && schema["nullable"] === true) {
    types.push("null");
  }
  return types?.includes("number") === true ? [...types, "integer"] : types;
}

function resolve(document: OpenAPIObject, schema: Schema): Schema {
  const ref = schema["$ref"];
  if (typeof ref !== "string") {
    return schema;
  }
  const target = document.components?.schemas?.[ref.split("/").at(-1) ?? ""];
  if (!isRecord(target)) {
    throw new Error(`unknown schema reference ${ref}`);
  }
  return target;
}

function formatProblem(format: unknown, value: string): string | undefined {
  if (format === "date-time" && Number.isNaN(Date.parse(value))) {
    return "is not a date-time";
  }
  if (format === "email" && !/^[^@\s]+@[^@\s]+$/.test(value)) {
    return "is not an email address";
  }
  return undefined;
}

export function schemaProblems(
  document: OpenAPIObject,
  rawSchema: Schema,
  value: unknown,
  at = "body",
): string[] {
  const schema = resolve(document, rawSchema);
  const unknown = Object.keys(schema).filter((key) => !CHECKED.has(key) && !ANNOTATIONS.has(key));
  if (unknown.length > 0) {
    return [`${at}: unsupported schema keyword(s) ${unknown.join(", ")}`];
  }

  const branches = schema["anyOf"];
  if (Array.isArray(branches)) {
    return anyOfProblems(document, branches, value, at);
  }

  const types = allowedTypes(schema);
  if (types !== undefined && !types.includes(typeOf(value))) {
    return [`${at}: is ${typeOf(value)}, expected ${types.join(" or ")}`];
  }
  if (value === null) {
    return [];
  }

  const problems: string[] = [];
  const enumValues = schema["enum"];
  if (Array.isArray(enumValues) && !enumValues.includes(value)) {
    problems.push(`${at}: ${JSON.stringify(value)} is not one of ${JSON.stringify(enumValues)}`);
  }
  if (typeof value === "string") {
    const pattern = schema["pattern"];
    // Security: test-only; patterns come from our own generated openapi.json, never from input.
    // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp
    if (typeof pattern === "string" && !new RegExp(pattern, "u").test(value)) {
      problems.push(`${at}: does not match ${pattern}`);
    }
    const formatIssue = formatProblem(schema["format"], value);
    if (formatIssue !== undefined) {
      problems.push(`${at}: ${formatIssue}`);
    }
    const length = Array.from(value).length;
    const { minLength, maxLength } = schema;
    if (typeof minLength === "number" && length < minLength) {
      problems.push(`${at}: shorter than ${String(minLength)}`);
    }
    if (typeof maxLength === "number" && length > maxLength) {
      problems.push(`${at}: longer than ${String(maxLength)}`);
    }
  }
  if (typeof value === "number" && typeof schema["minimum"] === "number") {
    if (value < schema["minimum"]) {
      problems.push(`${at}: below ${String(schema["minimum"])}`);
    }
  }
  if (typeof value === "number" && typeof schema["maximum"] === "number") {
    if (value > schema["maximum"]) {
      problems.push(`${at}: above ${String(schema["maximum"])}`);
    }
  }
  if (Array.isArray(value) && isRecord(schema["items"])) {
    const items = schema["items"];
    value.forEach((item, index) => {
      problems.push(...schemaProblems(document, items, item, `${at}[${String(index)}]`));
    });
  }
  if (isRecord(value)) {
    problems.push(...objectProblems(document, schema, value, at));
  }
  return problems;
}

function anyOfProblems(
  document: OpenAPIObject,
  branches: unknown[],
  value: unknown,
  at: string,
): string[] {
  const results = branches
    .filter(isRecord)
    .map((branch) => schemaProblems(document, branch, value, at));
  if (results.some((problems) => problems.length === 0)) {
    return [];
  }
  return [`${at}: matches no anyOf branch`, ...results.flat()];
}

function objectProblems(
  document: OpenAPIObject,
  schema: Schema,
  value: Record<string, unknown>,
  at: string,
): string[] {
  const properties = isRecord(schema["properties"]) ? schema["properties"] : {};
  const required = Array.isArray(schema["required"]) ? schema["required"] : [];
  const extra = schema["additionalProperties"];
  const problems: string[] = required
    .filter((name): name is string => typeof name === "string" && !(name in value))
    .map((name) => `${at}.${name}: is missing`);
  for (const [name, item] of Object.entries(value)) {
    const propertySchema = properties[name];
    if (isRecord(propertySchema)) {
      problems.push(...schemaProblems(document, propertySchema, item, `${at}.${name}`));
    } else if (isRecord(extra)) {
      problems.push(...schemaProblems(document, extra, item, `${at}.${name}`));
    } else if (extra !== true) {
      problems.push(`${at}.${name}: is not documented`);
    }
  }
  return problems;
}

export function responseSchema(
  document: OpenAPIObject,
  method: "get" | "post" | "patch" | "delete",
  path: string,
  status: number,
): Schema | undefined {
  const response: unknown = document.paths[path]?.[method]?.responses[String(status)];
  if (!isRecord(response) || !isRecord(response["content"])) {
    return undefined;
  }
  const media = response["content"]["application/json"];
  return isRecord(media) && isRecord(media["schema"]) ? media["schema"] : undefined;
}
