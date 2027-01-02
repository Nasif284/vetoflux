import { z } from "zod";

export const CHANGE_NOTE_MAX_LENGTH = 1000;

export const changeNoteSchema = z
  .string()
  .refine((value) => value.trim().length >= 1, {
    error: "Enter a change note.",
  })
  .refine((value) => value.length <= CHANGE_NOTE_MAX_LENGTH, {
    error: "Keep the change note to 1,000 characters or fewer.",
  });

export function validateChangeNote(value: string): string | null {
  const result = changeNoteSchema.safeParse(value);
  if (result.success) {
    return null;
  }
  return result.error.issues[0]?.message ?? "Enter a change note.";
}
