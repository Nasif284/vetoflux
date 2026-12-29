import { CredentialVersion } from "../../domain/entities/credential-version.entity.ts";
import { CredentialBinding } from "../../domain/value-objects/credential-binding.value-object.ts";
import type { UpstreamCredential } from "../../domain/value-objects/upstream-credential.value-object.ts";
import type { UpstreamId } from "../../domain/value-objects/upstream-id.value-object.ts";
import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { INewCredentialVersion } from "../ports/repositories/upstream-credential.repository.port.ts";
import type { ICredentialSealer } from "../ports/services/credential-sealer.port.ts";

/** Seals the credential for one version; call it with no transaction open (KMS is slow). */
export async function sealCredential(
  sealer: ICredentialSealer,
  credential: UpstreamCredential,
  target: { workspaceId: WorkspaceId; upstreamId: UpstreamId; version: number; now: Date },
): Promise<INewCredentialVersion> {
  const binding = CredentialBinding.create(target);
  const sealed = await sealer.seal(credential, binding);
  return {
    workspaceId: target.workspaceId,
    upstreamId: target.upstreamId,
    sealed,
    metadata: CredentialVersion.create({
      version: target.version,
      hint: credential.hint(),
      kekId: sealed.kekId,
      createdAt: target.now,
    }),
  };
}
