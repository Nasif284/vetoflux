import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { type InviteRoleName } from "../../../../domain/enums/invite-role.enum.ts";

export interface CreateInviteInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  email: string;
  role: string;
  ip: string | null;
  idempotency?: { key: string; requestHash: Uint8Array };
}

export interface CreateInviteResult {
  id: string;
  email: string;
  role: InviteRoleName;
  expiresAt: string;
  createdAt: string;
  createdBy: string;
}

export interface CreateInvite {
  execute(input: CreateInviteInput): Promise<CreateInviteResult>;
}

export const CREATE_INVITE = Symbol("CreateInvite");
