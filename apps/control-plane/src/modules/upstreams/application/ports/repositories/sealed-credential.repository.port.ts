import type { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";
import type { ISealedCredential } from "../services/credential-sealer.port.ts";

export interface ICurrentSealedCredential {
  version: number;
  sealed: ISealedCredential;
}

export interface ISealedCredentialRepository {
  /** Null when the upstream has no credential, is archived or is in another workspace. */
  currentFor(upstreamId: UpstreamId): Promise<ICurrentSealedCredential | null>;
}
