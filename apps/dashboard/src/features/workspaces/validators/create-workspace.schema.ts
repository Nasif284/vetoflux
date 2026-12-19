import { z } from "zod";
import { WORKSPACE_SLUG_PATTERN } from "./workspace-slug.schema.ts";

export const createWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter a workspace name.")
    .max(100, "Use at most 100 characters."),
  slug: z
    .string()
    .regex(WORKSPACE_SLUG_PATTERN, "Use 3 to 40 lowercase letters, numbers or dashes."),
  timeZone: z
    .string()
    .min(1, "Pick a time zone from the list.")
    .max(64, "Pick a time zone from the list."),
});

export type CreateWorkspaceValues = z.infer<typeof createWorkspaceSchema>;
