import { z } from "zod";

export const signUpSchema = z.object({
  email: z.string().trim().pipe(z.email("Enter a valid work email.")),
});

export type SignUpFormValues = z.infer<typeof signUpSchema>;
