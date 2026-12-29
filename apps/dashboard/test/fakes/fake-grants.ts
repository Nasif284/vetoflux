import type { components } from "../../src/shared/api-client/schema.gen.ts";

type ErrorDetail = components["schemas"]["ErrorDetailResponse"];
type GrantResponse = components["schemas"]["GrantResponse"];
type UpstreamKind = components["schemas"]["UpstreamResponse"]["kind"];

export type GrantSettings = Pick<
  GrantResponse,
  "toolScope" | "allowedToolNames" | "maxOutputTokens"
>;

const GRANT_FIELDS = ["toolScope", "allowedToolNames", "allowedModels", "maxOutputTokens"];
const TOOL_NAME_PATTERN = /^[A-Za-z0-9_.\-/]{1,128}$/;
const MAX_NAMES = 200;
const MAX_OUTPUT_TOKENS = 200_000;

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

/** The settings of a set-grant request, or the first thing that the API refuses in it. */
export function readGrant(
  body: Record<string, unknown>,
  kind: UpstreamKind,
  listedTools: readonly string[],
): GrantSettings | ErrorDetail {
  const { toolScope, allowedToolNames = [], allowedModels = [], maxOutputTokens = null } = body;
  const unknownField = Object.keys(body).find((field) => !GRANT_FIELDS.includes(field));
  if (unknownField !== undefined) {
    return { field: unknownField, rule: "whitelistValidation" };
  }
  if (toolScope !== "all" && toolScope !== "listed") {
    return { field: "toolScope", rule: "isIn" };
  }
  if (!isStringList(allowedToolNames)) {
    return { field: "allowedToolNames", rule: "isArray" };
  }
  if (allowedToolNames.length > MAX_NAMES) {
    return { field: "allowedToolNames", rule: "arrayMaxSize" };
  }
  if (kind === "llm_provider" && toolScope === "listed") {
    return { field: "toolScope", rule: "one_of" };
  }
  if (toolScope === "listed" && allowedToolNames.length === 0) {
    return { field: "allowedToolNames", rule: "required" };
  }
  if (toolScope === "all" && allowedToolNames.length > 0) {
    return { field: "allowedToolNames", rule: "not_allowed" };
  }
  if (new Set(allowedToolNames).size !== allowedToolNames.length) {
    return { field: "allowedToolNames", rule: "not_allowed" };
  }
  if (!allowedToolNames.every((name) => TOOL_NAME_PATTERN.test(name))) {
    return { field: "allowedToolNames", rule: "pattern" };
  }
  if (!Array.isArray(allowedModels) || allowedModels.length > 0) {
    return { field: "allowedModels", rule: "not_allowed" };
  }
  if (maxOutputTokens !== null && typeof maxOutputTokens !== "number") {
    return { field: "maxOutputTokens", rule: "isInt" };
  }
  if (maxOutputTokens !== null) {
    if (kind !== "llm_provider") {
      return { field: "maxOutputTokens", rule: "not_allowed" };
    }
    if (maxOutputTokens < 1 || maxOutputTokens > MAX_OUTPUT_TOKENS) {
      return { field: "maxOutputTokens", rule: "range" };
    }
  }
  if (kind !== "mcp_local" && !allowedToolNames.every((name) => listedTools.includes(name))) {
    return { field: "allowedToolNames", rule: "unknown_tool" };
  }
  return { toolScope, allowedToolNames, maxOutputTokens };
}
