import { z } from "zod";
import { WORKSPACE_SLUG_PATTERN } from "./workspace-slug.schema.ts";

export const createWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter a workspace name.")
    .max(100, "Workspace name must be 100 characters or fewer."),
  slug: z
    .string()
    .regex(WORKSPACE_SLUG_PATTERN, "Use 3–40 lowercase letters, numbers, or dashes."),
  timeZone: z.string().min(1).max(64),
});

export type CreateWorkspaceValues = z.infer<typeof createWorkspaceSchema>;
