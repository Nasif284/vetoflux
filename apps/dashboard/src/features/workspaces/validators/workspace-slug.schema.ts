import { z } from "zod";

export const WORKSPACE_SLUG_PATTERN = /^[a-z0-9-]{3,40}$/;
export const WORKSPACE_ID_PATTERN =
  /^ws_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const workspaceSlugSchema = z.string().regex(WORKSPACE_SLUG_PATTERN);
export const workspaceIdSchema = z.string().regex(WORKSPACE_ID_PATTERN);

export type WorkspaceSlug = z.infer<typeof workspaceSlugSchema>;
export type WorkspaceId = z.infer<typeof workspaceIdSchema>;
