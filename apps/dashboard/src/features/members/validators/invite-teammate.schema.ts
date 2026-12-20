import { z } from "zod";
import { Roles } from "../../workspaces/index.ts";

export const inviteTeammateSchema = z.object({
  email: z
    .string()
    .trim()
    .pipe(z.email("Enter a valid email address."))
    .refine((value) => value.length <= 254, "Enter a valid email address."),
  role: z.enum([Roles.ADMIN, Roles.APPROVER, Roles.VIEWER]),
});

export type InviteTeammateFormValues = z.infer<typeof inviteTeammateSchema>;
