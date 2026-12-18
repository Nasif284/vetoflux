import { z } from "zod";

export const inviteTeammateSchema = z.object({
  email: z
    .string()
    .trim()
    .pipe(z.email("Enter a valid email address."))
    .refine((value) => value.length <= 254, "Enter a valid email address."),
  role: z.enum(["admin", "approver", "viewer"]),
});

export type InviteTeammateFormValues = z.infer<typeof inviteTeammateSchema>;
