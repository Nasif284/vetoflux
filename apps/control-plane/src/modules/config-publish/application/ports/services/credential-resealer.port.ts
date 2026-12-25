import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { SealedCredential } from "../../../domain/value-objects/config-snapshot.value-object.ts";

export interface ResealBinding {
  workspaceId: WorkspaceId;
  upstreamId: string;
  credentialVersion: number;
}

export interface CredentialResealer {
  /** Seals a stored credential for the gateway; null when the stored one cannot be used. */
  reseal(sealed: SealedCredential, binding: ResealBinding): Promise<SealedCredential | null>;
}
