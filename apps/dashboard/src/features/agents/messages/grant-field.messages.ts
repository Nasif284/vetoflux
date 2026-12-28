import { MAX_GRANT_TOOLS, MAX_TOOL_NAME_LENGTH } from "../constants/grant-limits.ts";

const TOO_MANY = `A grant can list at most ${String(MAX_GRANT_TOOLS)} tools`;

export const GRANT_FIELD_COPY = {
  tooManyTitle: TOO_MANY,
  tooManyMessage: "Untick some, or choose All tools.",
  tooManyNames: `${TOO_MANY}.`,
  nothingTicked: "Tick at least one tool, or choose All tools.",
  noNames: "Add at least one name, or choose All tools.",
  namesRefused: "Vetoflux refused these tool names. Check each one.",
  wrongCharacters: (line: number) => `Line ${String(line)}: use only letters, digits and _ . - /`,
  tooLong: (line: number) =>
    `Line ${String(line)}: use at most ${String(MAX_TOOL_NAME_LENGTH)} characters`,
  repeated: (line: number, name: string) => `Line ${String(line)}: ${name} is already in the list`,
} as const;
