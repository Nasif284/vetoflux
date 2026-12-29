import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { AuthType } from "../../../domain/enums/auth-type.enum.ts";
import type { ICredentialInput, IUpstreamSummary } from "./add-upstream.use-case.port.ts";

export interface IRotateUpstreamCredentialInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  ip: string | null;
  upstreamId: string;
  authType: AuthType;
  authHeaderName?: string;
  credential?: ICredentialInput;
}

export type RotateUpstreamCredentialResult = IUpstreamSummary;

export interface IRotateUpstreamCredential {
  execute(input: IRotateUpstreamCredentialInput): Promise<RotateUpstreamCredentialResult>;
}

export const ROTATE_UPSTREAM_CREDENTIAL = Symbol("RotateUpstreamCredential");
