import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type { BundleSourceRepository } from "../../application/ports/repositories/bundle-source.repository.port.ts";
import { ConfigPublishErrors } from "../../domain/errors/config-publish.errors.ts";
import type { ConfigSnapshot } from "../../domain/value-objects/config-snapshot.value-object.ts";
import {
  AGENT_COLUMNS,
  BundleSourceMapper,
  KEY_COLUMNS,
  UPSTREAM_COLUMNS,
  WORKSPACE_COLUMNS,
  type CredentialRow,
  type GrantRow,
} from "./mappers/bundle-source.mapper.ts";

export class PrismaBundleSourceRepository implements BundleSourceRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async snapshot(workspaceId: WorkspaceId): Promise<ConfigSnapshot> {
    const live = { workspaceId: workspaceId.value, archivedAt: null };
    const workspace = await this.#tx.workspace.findUnique({
      where: { id: workspaceId.value },
      select: WORKSPACE_COLUMNS,
    });
    if (workspace === null) {
      throw ConfigPublishErrors.snapshotMissing();
    }
    const agents = await this.#tx.agent.findMany({
      where: live,
      select: AGENT_COLUMNS,
      orderBy: { id: "asc" },
    });
    const grants = await this.#grants(workspaceId);
    const keys = await this.#tx.agentKey.findMany({
      where: { workspaceId: workspaceId.value },
      select: KEY_COLUMNS,
      orderBy: { id: "asc" },
    });
    const upstreams = await this.#tx.upstream.findMany({
      where: live,
      select: UPSTREAM_COLUMNS,
      orderBy: { id: "asc" },
    });
    const credentials = await this.#credentials(workspaceId);
    return BundleSourceMapper.toSnapshot({
      workspace,
      agents,
      grants,
      keys,
      upstreams,
      credentials,
    });
  }

  // Raw, because Prisma's own reads always select the row id, which this login may not read.
  #grants(workspaceId: WorkspaceId): Promise<GrantRow[]> {
    return this.#tx.$queryRaw<GrantRow[]>`
      SELECT agent_id::text AS "agentId", upstream_id::text AS "upstreamId",
             tool_scope AS "toolScope", allowed_tool_names AS "allowedToolNames",
             allowed_models AS "allowedModels", max_output_tokens AS "maxOutputTokens"
      FROM agent_grants
      WHERE workspace_id = ${workspaceId.value}::uuid
      ORDER BY agent_id, upstream_id`;
  }

  #credentials(workspaceId: WorkspaceId): Promise<CredentialRow[]> {
    return this.#tx.$queryRaw<CredentialRow[]>`
      SELECT upstream_id::text AS "upstreamId", credential_version AS "credentialVersion",
             ciphertext, nonce, wrapped_dek AS "wrappedDek", kek_id AS "kekId"
      FROM upstream_credentials
      WHERE workspace_id = ${workspaceId.value}::uuid AND is_current`;
  }
}
