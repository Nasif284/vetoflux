import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { IConfigChangeOutboxRepository } from "../repositories/config-change-outbox.repository.port.ts";
import type { IConfigPublicationRepository } from "../repositories/config-publication.repository.port.ts";
import type { ISealedCredentialRepository } from "../repositories/sealed-credential.repository.port.ts";
import type { IToolChangeOutboxRepository } from "../repositories/tool-change-outbox.repository.port.ts";
import type { IToolFingerprintRepository } from "../repositories/tool-fingerprint.repository.port.ts";
import type { IToolRepository } from "../repositories/tool.repository.port.ts";
import type { IUpstreamCredentialRepository } from "../repositories/upstream-credential.repository.port.ts";
import type { IUpstreamRepository } from "../repositories/upstream.repository.port.ts";

// Security: apart from IUpstreamRepositories, so only tool use cases can read a sealed credential.
export interface IToolsTransactionRepositories {
  upstreams: IUpstreamRepository;
  credentials: IUpstreamCredentialRepository;
  sealedCredentials: ISealedCredentialRepository;
  tools: IToolRepository;
  fingerprints: IToolFingerprintRepository;
  configPublications: IConfigPublicationRepository;
  configChanges: IConfigChangeOutboxRepository;
  toolChanges: IToolChangeOutboxRepository;
}

export interface IToolsTransaction {
  asWorkspace<T>(
    scope: { workspaceId: WorkspaceId; userId: UserId },
    work: (repositories: IToolsTransactionRepositories) => Promise<T>,
  ): Promise<T>;
}
