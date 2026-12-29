import { z } from "zod";

export const inviteEmailSchema = z
  .string()
  .trim()
  .pipe(z.email("Enter a valid email address.").max(254, "Email must be 254 characters or fewer."));

export interface IValidatableInviteRow {
  readonly id: string;
  readonly email: string;
}

export function validateInviteRowEmails(
  rows: readonly IValidatableInviteRow[],
): ReadonlyMap<string, string> {
  const errors = new Map<string, string>();
  const seen = new Map<string, string>();

  for (const row of rows) {
    const trimmed = row.email.trim();
    if (trimmed.length === 0) {
      continue;
    }
    const parsed = inviteEmailSchema.safeParse(trimmed);
    if (!parsed.success) {
      errors.set(row.id, parsed.error.issues[0]?.message ?? "Enter a valid email address.");
      continue;
    }
    const normalized = trimmed.toLowerCase();
    if (seen.has(normalized)) {
      errors.set(row.id, "This email is already in the list.");
    } else {
      seen.set(normalized, row.id);
    }
  }

  return errors;
}
