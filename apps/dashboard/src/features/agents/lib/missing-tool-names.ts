import type { IToolSummary } from "../../tools/index.ts";

/** The names that no listed tool has, each once. */
export function missingToolNames(
  tools: readonly IToolSummary[],
  names: readonly string[],
): readonly string[] {
  const listed = new Set(tools.map(({ name }) => name));
  return [...new Set(names)].filter((name) => !listed.has(name));
}
