import { z } from "zod";
import { FIELD_ERROR_MESSAGES } from "../messages/auth.messages.ts";

// The API issues exactly 43 base64url characters (32 random bytes). Anything else, such as a
// link a mail client cut short, cannot be live: the page shows the link problem at once,
// before the person types a new password and spends one of the limited attempts.
export const resetTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const resetPasswordSchema = z
  .object({
    password: z
      .string()
      .min(12, FIELD_ERROR_MESSAGES.passwordTooShort)
      .max(128, FIELD_ERROR_MESSAGES.passwordTooLong),
    confirmPassword: z.string().min(1, FIELD_ERROR_MESSAGES.confirmRequired),
  })
  .refine((data) => data.password === data.confirmPassword, {
    error: FIELD_ERROR_MESSAGES.passwordsDontMatch,
    path: ["confirmPassword"],
  });

export type ResetPasswordFormValues = z.infer<typeof resetPasswordSchema>;
