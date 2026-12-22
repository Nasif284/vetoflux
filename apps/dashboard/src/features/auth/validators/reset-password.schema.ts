import { z } from "zod";
import { FIELD_ERROR_MESSAGES } from "../messages/auth.messages.ts";

// The API issues 43 base64url characters; anything else cannot be a live link, so the page
// shows the link problem without sending it.
export const resetTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{1,43}$/);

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
