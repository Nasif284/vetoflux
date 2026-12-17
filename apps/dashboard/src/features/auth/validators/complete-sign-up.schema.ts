import { z } from "zod";
import { FIELD_ERROR_MESSAGES } from "../messages/auth.messages.ts";

export const completeSignUpSchema = z
  .object({
    displayName: z
      .string()
      .trim()
      .min(1, FIELD_ERROR_MESSAGES.nameRequired)
      .max(100, FIELD_ERROR_MESSAGES.nameTooLong),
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

export type CompleteSignUpFormValues = z.infer<typeof completeSignUpSchema>;
