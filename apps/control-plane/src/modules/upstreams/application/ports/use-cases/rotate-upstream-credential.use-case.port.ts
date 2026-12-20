import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { AuthType } from "../../../domain/enums/auth-type.enum.ts";
import type { CredentialInput, UpstreamSummary } from "./add-upstream.use-case.port.ts";

export interface RotateUpstreamCredentialInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  ip: string | null;
  upstreamId: string;
  authType: AuthType;
  authHeaderName?: string;
  credential?: CredentialInput;
}

export type RotateUpstreamCredentialResult = UpstreamSummary;

export interface RotateUpstreamCredential {
  execute(input: RotateUpstreamCredentialInput): Promise<RotateUpstreamCredentialResult>;
}

export const ROTATE_UPSTREAM_CREDENTIAL = Symbol("RotateUpstreamCredential");
