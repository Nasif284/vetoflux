import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { CredentialVersion } from "../../../domain/entities/credential-version.entity.ts";
import type { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";
import type { ISealedCredential } from "../services/credential-sealer.port.ts";

export interface INewCredentialVersion {
  workspaceId: WorkspaceId;
  upstreamId: UpstreamId;
  sealed: ISealedCredential;
  metadata: CredentialVersion;
}

export interface IUpstreamCredentialRepository {
  insert(credential: INewCredentialVersion): Promise<void>;

  currentFor(upstreamId: UpstreamId): Promise<CredentialVersion | null>;

  latestFor(upstreamId: UpstreamId): Promise<CredentialVersion | null>;

  retireCurrent(upstreamId: UpstreamId): Promise<void>;
}
