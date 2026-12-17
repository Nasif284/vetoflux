import { z } from "zod";
import { FIELD_ERROR_MESSAGES } from "../messages/auth.messages.ts";

export const signInSchema = z.object({
  email: z.string().trim().pipe(z.email(FIELD_ERROR_MESSAGES.emailInvalid)),
  password: z.string().min(1, FIELD_ERROR_MESSAGES.passwordRequired),
});

export type SignInFormValues = z.infer<typeof signInSchema>;
