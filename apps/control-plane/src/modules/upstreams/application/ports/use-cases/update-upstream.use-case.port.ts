import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { UpstreamStatus } from "../../../domain/enums/upstream-status.enum.ts";
import type { UpstreamTransport } from "../../../domain/enums/upstream-transport.enum.ts";
import type { ICredentialInput, IUpstreamSummary } from "./add-upstream.use-case.port.ts";

export interface IUpdateUpstreamInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  ip: string | null;
  upstreamId: string;
  version: number;
  baseUrl?: string;
  transport?: UpstreamTransport;
  status?: UpstreamStatus;
  credential?: ICredentialInput;
}

export type UpdateUpstreamResult = IUpstreamSummary;

export interface IUpdateUpstream {
  execute(input: IUpdateUpstreamInput): Promise<UpdateUpstreamResult>;
}

export const UPDATE_UPSTREAM = Symbol("UpdateUpstream");
