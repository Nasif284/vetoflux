import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { type Roles } from "../../../../domain/enums/role.enum.ts";

export interface CreateWorkspaceInput {
  userId: UserId;
  slug: string;
  name: string;
  /** An IANA zone name; `UTC` when not given. */
  timeZone?: string;
  ip: string | null;
  /** Present when the request carried an `Idempotency-Key` header. */
  idempotency?: { key: string; requestHash: Uint8Array };
}

/** Plain JSON, so it can be stored for an `Idempotency-Key` replay (spec §3.9). */
export interface CreateWorkspaceResult {
  /** The database UUID, without `ws_`. */
  id: string;
  slug: string;
  name: string;
  timeZone: string;
  status: string;
  failModeWriteTools: string;
  failModeReadTools: string;
  auditRetentionClass: string;
  /** A decimal string, because JSON has no bigint; null means no cap. */
  dailyBudgetMicros: string | null;
  restoreLlmReplies: boolean;
  configVersion: number;
  /** ISO 8601. */
  createdAt: string;
  version: number;
  myRole: typeof Roles.OWNER;
}

export interface CreateWorkspace {
  execute(input: CreateWorkspaceInput): Promise<CreateWorkspaceResult>;
}

export const CREATE_WORKSPACE = Symbol("CreateWorkspace");
