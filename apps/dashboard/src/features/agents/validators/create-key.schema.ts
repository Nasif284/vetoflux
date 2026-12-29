import { z } from "zod";
import { KeyModes } from "../constants/key-modes.ts";
import { AGENT_FIELD_COPY } from "../messages/agent-field.messages.ts";

const MAX_KEY_LIFETIME_DAYS = 365;

function localDay(offsetInDays: number): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetInDays);
}

function toDateInputValue(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${String(date.getFullYear())}-${month}-${day}`;
}

/** The first and last day a key may expire on, as a date input wants them. */
export function keyExpiryBounds(): { readonly min: string; readonly max: string } {
  return {
    min: toDateInputValue(localDay(1)),
    max: toDateInputValue(localDay(MAX_KEY_LIFETIME_DAYS)),
  };
}

function isAllowedExpiry(text: string): boolean {
  const { min, max } = keyExpiryBounds();
  return text === "" || (z.iso.date().safeParse(text).success && text >= min && text <= max);
}

export const createKeySchema = z.object({
  mode: z.enum(KeyModes),
  // The key ends when the chosen day starts, so the last day stays within the server's 365 days.
  expiresAt: z
    .string()
    .refine(isAllowedExpiry, { error: AGENT_FIELD_COPY.keyExpiry })
    .transform((text) => (text === "" ? null : new Date(`${text}T00:00:00`).toISOString())),
});

/** What the inputs hold; once parsed they are a `ICreateAgentKeyInput`. */
export type CreateKeyFormValues = z.input<typeof createKeySchema>;
export type CreateKeyField = keyof CreateKeyFormValues;
