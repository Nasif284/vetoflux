import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { UpstreamStatus } from "../../../domain/enums/upstream-status.enum.ts";
import type { UpstreamTransport } from "../../../domain/enums/upstream-transport.enum.ts";
import type { CredentialInput, UpstreamSummary } from "./add-upstream.use-case.port.ts";

/** `credential` is required when `baseUrl` moves to another origin. */
export interface UpdateUpstreamInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  ip: string | null;
  upstreamId: string;
  version: number;
  baseUrl?: string;
  transport?: UpstreamTransport;
  status?: UpstreamStatus;
  credential?: CredentialInput;
}

export type UpdateUpstreamResult = UpstreamSummary;

export interface UpdateUpstream {
  execute(input: UpdateUpstreamInput): Promise<UpdateUpstreamResult>;
}

export const UPDATE_UPSTREAM = Symbol("UpdateUpstream");
