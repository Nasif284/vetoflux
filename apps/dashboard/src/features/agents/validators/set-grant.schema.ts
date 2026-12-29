import { z } from "zod";
import { UpstreamKinds } from "../../upstreams/index.ts";
import {
  MAX_GRANT_TOOLS,
  MAX_TOOL_NAME_LENGTH,
  OUTPUT_TOKENS_RANGE,
  ToolScopes,
} from "../constants/grant-limits.ts";
import type { ISetAgentGrantInput } from "../interfaces/agents.interfaces.ts";
import { GRANT_FIELD_COPY } from "../messages/grant-field.messages.ts";
import { optionalWholeNumberSchema } from "./agent-fields.schema.ts";

const TOOL_NAME_PATTERN = /^[A-Za-z0-9_.\-/]+$/;

const outputTokensSchema = optionalWholeNumberSchema(OUTPUT_TOKENS_RANGE);

/** One name per line, trimmed; empty lines are dropped. */
export function toToolNames(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((name) => name !== "");
}

function typedNamesProblem(text: string): string | null {
  const names = toToolNames(text);
  if (names.length === 0) {
    return GRANT_FIELD_COPY.noNames;
  }
  if (names.length > MAX_GRANT_TOOLS) {
    return GRANT_FIELD_COPY.tooManyNames;
  }
  const seen = new Set<string>();
  for (const [index, line] of text.split("\n").entries()) {
    const name = line.trim();
    if (name === "") {
      continue;
    }
    if (!TOOL_NAME_PATTERN.test(name)) {
      return GRANT_FIELD_COPY.wrongCharacters(index + 1);
    }
    if (name.length > MAX_TOOL_NAME_LENGTH) {
      return GRANT_FIELD_COPY.tooLong(index + 1);
    }
    if (seen.has(name)) {
      return GRANT_FIELD_COPY.repeated(index + 1, name);
    }
    seen.add(name);
  }
  return null;
}

function tickedNamesProblem(names: readonly string[]): string | null {
  if (names.length === 0) {
    return GRANT_FIELD_COPY.nothingTicked;
  }
  return names.length > MAX_GRANT_TOOLS ? GRANT_FIELD_COPY.tooManyNames : null;
}

/** The kind of the upstream decides which fields count, and what the request may hold. */
export const setGrantSchema = z
  .object({
    kind: z.enum(UpstreamKinds),
    toolScope: z.enum(ToolScopes),
    tickedNames: z.array(z.string()),
    typedNames: z.string(),
    maxOutputTokens: z.string(),
  })
  .transform((values, context): ISetAgentGrantInput => {
    if (values.kind === UpstreamKinds.LLM_PROVIDER) {
      const tokens = outputTokensSchema.safeParse(values.maxOutputTokens);
      if (!tokens.success) {
        for (const { message } of tokens.error.issues) {
          context.addIssue({ code: "custom", path: ["maxOutputTokens"], message });
        }
        return z.NEVER;
      }
      return { toolScope: ToolScopes.ALL, maxOutputTokens: tokens.data };
    }
    if (values.toolScope === ToolScopes.ALL) {
      return { toolScope: ToolScopes.ALL };
    }
    const isLocal = values.kind === UpstreamKinds.MCP_LOCAL;
    const problem = isLocal
      ? typedNamesProblem(values.typedNames)
      : tickedNamesProblem(values.tickedNames);
    if (problem !== null) {
      const path = [isLocal ? "typedNames" : "tickedNames"];
      context.addIssue({ code: "custom", path, message: problem });
      return z.NEVER;
    }
    return {
      toolScope: ToolScopes.LISTED,
      allowedToolNames: isLocal ? toToolNames(values.typedNames) : values.tickedNames,
    };
  });

/** What the inputs hold; once parsed they are a `ISetAgentGrantInput`. */
export type SetGrantFormValues = z.input<typeof setGrantSchema>;
export type SetGrantField = keyof SetGrantFormValues;
