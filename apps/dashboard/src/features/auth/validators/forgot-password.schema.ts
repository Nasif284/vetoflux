import { z } from "zod";
import { FIELD_ERROR_MESSAGES } from "../messages/auth.messages.ts";

export const forgotPasswordSchema = z.object({
  email: z
    .string()
    .trim()
    .max(254, FIELD_ERROR_MESSAGES.emailInvalid)
    .pipe(z.email(FIELD_ERROR_MESSAGES.emailInvalid)),
});

export type ForgotPasswordFormValues = z.infer<typeof forgotPasswordSchema>;
