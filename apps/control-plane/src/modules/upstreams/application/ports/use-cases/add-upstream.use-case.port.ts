import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { AuthType } from "../../../domain/enums/auth-type.enum.ts";
import type { LlmProvider } from "../../../domain/enums/llm-provider.enum.ts";
import type { UpstreamKind } from "../../../domain/enums/upstream-kind.enum.ts";
import type { UpstreamStatus } from "../../../domain/enums/upstream-status.enum.ts";
import type { UpstreamTransport } from "../../../domain/enums/upstream-transport.enum.ts";

/** `secret` for bearer and custom_header; `username` and `password` for basic. */
export interface CredentialInput {
  secret?: string;
  username?: string;
  password?: string;
}

export interface AddUpstreamInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  ip: string | null;
  name: string;
  kind: UpstreamKind;
  provider?: LlmProvider;
  baseUrl?: string;
  transport?: UpstreamTransport;
  authType: AuthType;
  authHeaderName?: string;
  credential?: CredentialInput;
}

/** An upstream as callers see it: the credential's version and hint only, never its value. */
export interface UpstreamSummary {
  id: string;
  name: string;
  kind: UpstreamKind;
  provider: LlmProvider | null;
  baseUrl: string | null;
  transport: UpstreamTransport | null;
  authType: AuthType;
  authHeaderName: string | null;
  status: UpstreamStatus;
  lastSyncedAt: Date | null;
  credentialVersion: number | null;
  credentialHint: string | null;
  createdAt: Date;
  updatedAt: Date;
  version: number;
}

export type AddUpstreamResult = UpstreamSummary;

export interface AddUpstream {
  execute(input: AddUpstreamInput): Promise<AddUpstreamResult>;
}

export const ADD_UPSTREAM = Symbol("AddUpstream");
