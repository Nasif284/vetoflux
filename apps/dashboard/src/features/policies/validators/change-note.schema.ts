import { z } from "zod";

export const CHANGE_NOTE_MAX_LENGTH = 1000;

// The characters S4 refuses in a note; line breaks and tabs are allowed.
const HIDDEN_IN_NOTE =
  /(?![\n\r\t]|\u200C|\u200D|\uFE0E|\uFE0F)[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u;

export const changeNoteSchema = z
  .string()
  .refine((value) => value.trim().length >= 1, {
    error: "Enter a change note.",
  })
  .refine((value) => value.length <= CHANGE_NOTE_MAX_LENGTH, {
    error: "Keep the change note to 1,000 characters or fewer.",
  })
  .refine((value) => !HIDDEN_IN_NOTE.test(value), {
    error: "Remove the hidden characters from the note.",
  });

export function validateChangeNote(value: string): string | null {
  const result = changeNoteSchema.safeParse(value);
  if (result.success) {
    return null;
  }
  return result.error.issues[0]?.message ?? "Enter a change note.";
}
