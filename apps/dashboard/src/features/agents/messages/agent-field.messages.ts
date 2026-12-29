import type { ILimitRange } from "../constants/agent-limits.ts";

const NUMBER_FORMATTER = new Intl.NumberFormat("en-US");

export const AGENT_FIELD_COPY = {
  name: "Use 2 to 50 lowercase letters, numbers and dashes",
  nameTaken: "That name is already used in this workspace.",
  description: "Use up to 500 characters",
  environment: "Pick an environment from the list",
  budget: "Use dollars with at most 2 decimals, like 25.00",
  budgetShort: "At most 2 decimals, like 25.00",
  keyMode: "Pick live or test",
  keyExpiry: "Use a date from tomorrow to 365 days from today",
} as const;

export function wholeNumberCopy(range: ILimitRange): string {
  return `Use a whole number from ${NUMBER_FORMATTER.format(range.min)} to ${NUMBER_FORMATTER.format(range.max)}`;
}
