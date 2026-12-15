import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../domain/value-objects/workspace-id.value-object.ts";
import { type InviteRoleName } from "../../../../domain/enums/invite-role.enum.ts";

export interface CreateInviteInput {
  workspaceId: WorkspaceId;
  /** The caller, already checked by the guard for the `manage_members` action. */
  userId: UserId;
  email: string;
  role: string;
  ip: string | null;
  /** Present when the request carried an `Idempotency-Key` header. */
  idempotency?: { key: string; requestHash: Uint8Array };
}

/** Plain JSON, so it can be stored for an `Idempotency-Key` replay (spec §3.9). Never a token. */
export interface CreateInviteResult {
  /** The database UUID, without `inv_`. */
  id: string;
  email: string;
  role: InviteRoleName;
  /** ISO 8601. */
  expiresAt: string;
  /** ISO 8601. */
  createdAt: string;
  /** The inviter's database UUID, without `usr_`. */
  createdBy: string;
}

export interface CreateInvite {
  execute(input: CreateInviteInput): Promise<CreateInviteResult>;
}

export const CREATE_INVITE = Symbol("CreateInvite");
