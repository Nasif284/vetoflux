import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { ISealedCredential } from "../../../domain/value-objects/config-snapshot.value-object.ts";

export interface IResealBinding {
  workspaceId: WorkspaceId;
  upstreamId: string;
  credentialVersion: number;
}

export interface ICredentialResealer {
  /** Seals a stored credential for the gateway; null when the stored one cannot be used. */
  reseal(sealed: ISealedCredential, binding: IResealBinding): Promise<ISealedCredential | null>;
}
