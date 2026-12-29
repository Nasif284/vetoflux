import { z } from "zod";
import { DOLLARS_PATTERN, dollarsToMicros, microsToDollars } from "../../../shared/lib/money.ts";
import type { ILimitRange } from "../constants/agent-limits.ts";
import { Environments } from "../constants/environments.ts";
import { AGENT_FIELD_COPY, wholeNumberCopy } from "../messages/agent-field.messages.ts";

const DESCRIPTION_MAX_LENGTH = 500;
const WHOLE_NUMBER_PATTERN = /^\d{1,9}$/;

export const descriptionSchema = z
  .string()
  .trim()
  .refine((text) => Array.from(text).length <= DESCRIPTION_MAX_LENGTH, {
    error: AGENT_FIELD_COPY.description,
  });

export const environmentSchema = z.enum(Environments);

/** Dollars to micros; empty means no cap. The saved amount is always accepted as it is shown. */
export function budgetSchema(message: string, savedMicros: number | null = null) {
  const savedText = savedMicros === null ? null : microsToDollars(savedMicros);
  return z
    .string()
    .trim()
    .refine((text) => text === "" || text === savedText || DOLLARS_PATTERN.test(text), {
      error: message,
    })
    .transform((text) => {
      if (text === "") {
        return null;
      }
      return text === savedText ? savedMicros : dollarsToMicros(text);
    });
}

function isWholeNumberIn(range: ILimitRange, text: string): boolean {
  return WHOLE_NUMBER_PATTERN.test(text) && Number(text) >= range.min && Number(text) <= range.max;
}

export function wholeNumberSchema(range: ILimitRange) {
  return z
    .string()
    .trim()
    .refine((text) => isWholeNumberIn(range, text), { error: wholeNumberCopy(range) })
    .transform(Number);
}

/** Like `wholeNumberSchema`, but empty means no cap. */
export function optionalWholeNumberSchema(range: ILimitRange) {
  return z
    .string()
    .trim()
    .refine((text) => text === "" || isWholeNumberIn(range, text), {
      error: wholeNumberCopy(range),
    })
    .transform((text) => (text === "" ? null : Number(text)));
}
