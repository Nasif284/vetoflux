import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { type Roles } from "../../../../domain/enums/role.enum.ts";

export interface ICreateWorkspaceInput {
  userId: UserId;
  slug: string;
  name: string;
  timeZone?: string;
  ip: string | null;
  idempotency?: { key: string; requestHash: Uint8Array };
}

export interface ICreateWorkspaceResult {
  id: string;
  slug: string;
  name: string;
  timeZone: string;
  status: string;
  failModeWriteTools: string;
  failModeReadTools: string;
  auditRetentionClass: string;
  dailyBudgetMicros: string | null;
  restoreLlmReplies: boolean;
  configVersion: number;
  createdAt: string;
  version: number;
  myRole: typeof Roles.OWNER;
}

export interface ICreateWorkspace {
  execute(input: ICreateWorkspaceInput): Promise<ICreateWorkspaceResult>;
}

export const CREATE_WORKSPACE = Symbol("CreateWorkspace");
