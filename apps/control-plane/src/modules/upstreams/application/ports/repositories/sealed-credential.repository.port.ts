import type { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";
import type { SealedCredential } from "../services/credential-sealer.port.ts";

export interface CurrentSealedCredential {
  version: number;
  sealed: SealedCredential;
}

export interface SealedCredentialRepository {
  /** Null when the upstream has no credential, is archived or is in another workspace. */
  currentFor(upstreamId: UpstreamId): Promise<CurrentSealedCredential | null>;
}
