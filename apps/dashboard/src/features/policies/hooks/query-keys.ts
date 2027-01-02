import { workspacesQueryKeys } from "../../workspaces/index.ts";
import type { TemplateCategory } from "../interfaces/policies.interfaces.ts";

export const policiesQueryKeys = {
  all: (workspaceId: string) => [...workspacesQueryKeys.scope(workspaceId), "policies"] as const,
  active: (workspaceId: string) =>
    [...workspacesQueryKeys.scope(workspaceId), "policies", "active"] as const,
  draft: (workspaceId: string) =>
    [...workspacesQueryKeys.scope(workspaceId), "policies", "draft"] as const,
  versions: (workspaceId: string, page: number) =>
    [...workspacesQueryKeys.scope(workspaceId), "policies", "versions", { page }] as const,
  versionsAll: (workspaceId: string) =>
    [...workspacesQueryKeys.scope(workspaceId), "policies", "versions"] as const,
  version: (workspaceId: string, versionNo: number | null) =>
    [...workspacesQueryKeys.scope(workspaceId), "policies", "version", versionNo] as const,
  ruleTemplates: (category: TemplateCategory | null, page: number) =>
    ["rule-templates", { category, page }] as const,
};
