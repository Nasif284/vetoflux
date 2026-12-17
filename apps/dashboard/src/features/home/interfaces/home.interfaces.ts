import type { components } from "../../../shared/api-client/schema.gen.ts";

export type MeResponse = components["schemas"]["MeResponse"];

export type WorkspaceRole = "owner" | "admin" | "approver" | "viewer";

export interface HomeWorkspace {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly role: WorkspaceRole;
}

export interface MeUserSummary {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
}

export interface MeSummary {
  readonly user: MeUserSummary;
  readonly workspaces: readonly HomeWorkspace[];
}
