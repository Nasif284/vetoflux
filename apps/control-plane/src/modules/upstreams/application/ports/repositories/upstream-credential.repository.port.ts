import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { CredentialVersion } from "../../../domain/entities/credential-version.entity.ts";
import type { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";
import type { SealedCredential } from "../services/credential-sealer.port.ts";

export interface NewCredentialVersion {
  workspaceId: WorkspaceId;
  upstreamId: UpstreamId;
  sealed: SealedCredential;
  metadata: CredentialVersion;
}

export interface UpstreamCredentialRepository {
  insert(credential: NewCredentialVersion): Promise<void>;

  currentFor(upstreamId: UpstreamId): Promise<CredentialVersion | null>;

  latestFor(upstreamId: UpstreamId): Promise<CredentialVersion | null>;

  retireCurrent(upstreamId: UpstreamId): Promise<void>;
}
