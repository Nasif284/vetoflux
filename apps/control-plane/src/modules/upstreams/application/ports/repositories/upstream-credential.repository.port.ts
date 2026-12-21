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

  /** Metadata of the current version; null when the upstream has none (auth type none). */
  currentFor(upstreamId: UpstreamId): Promise<CredentialVersion | null>;

  /** Metadata of the highest version, current or retired; null when none was ever stored. */
  latestFor(upstreamId: UpstreamId): Promise<CredentialVersion | null>;

  /** Marks the current version not current; does nothing when there is none. */
  retireCurrent(upstreamId: UpstreamId): Promise<void>;
}
