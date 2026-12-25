import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { ConfigChangeOutboxRepository } from "../repositories/config-change-outbox.repository.port.ts";
import type { ConfigPublicationRepository } from "../repositories/config-publication.repository.port.ts";
import type { SealedCredentialRepository } from "../repositories/sealed-credential.repository.port.ts";
import type { ToolChangeOutboxRepository } from "../repositories/tool-change-outbox.repository.port.ts";
import type { ToolFingerprintRepository } from "../repositories/tool-fingerprint.repository.port.ts";
import type { ToolRepository } from "../repositories/tool.repository.port.ts";
import type { UpstreamCredentialRepository } from "../repositories/upstream-credential.repository.port.ts";
import type { UpstreamRepository } from "../repositories/upstream.repository.port.ts";

// Security: apart from UpstreamRepositories, so only tool use cases can read a sealed credential.
export interface ToolsTransactionRepositories {
  upstreams: UpstreamRepository;
  credentials: UpstreamCredentialRepository;
  sealedCredentials: SealedCredentialRepository;
  tools: ToolRepository;
  fingerprints: ToolFingerprintRepository;
  configPublications: ConfigPublicationRepository;
  configChanges: ConfigChangeOutboxRepository;
  toolChanges: ToolChangeOutboxRepository;
}

export interface ToolsTransaction {
  asWorkspace<T>(
    scope: { workspaceId: WorkspaceId; userId: UserId },
    work: (repositories: ToolsTransactionRepositories) => Promise<T>,
  ): Promise<T>;
}
