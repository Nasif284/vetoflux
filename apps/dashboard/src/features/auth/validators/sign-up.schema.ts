import { z } from "zod";
import { FIELD_ERROR_MESSAGES } from "../messages/auth.messages.ts";

export const signUpSchema = z.object({
  email: z.string().trim().pipe(z.email(FIELD_ERROR_MESSAGES.emailInvalid)),
});

export type SignUpFormValues = z.infer<typeof signUpSchema>;
