import { z } from "zod";

export const WORKSPACE_SLUG_PATTERN = /^[a-z0-9-]{3,40}$/;

export const workspaceSlugSchema = z.string().regex(WORKSPACE_SLUG_PATTERN);

export type WorkspaceSlug = z.infer<typeof workspaceSlugSchema>;
