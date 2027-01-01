import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import {
  setWorkspace,
  type TransactionClient,
} from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type { IBundleSourceRepository } from "../../application/ports/repositories/bundle-source.repository.port.ts";
import { ConfigPublishErrors } from "../../domain/errors/config-publish.errors.ts";
import type { IConfigSnapshot } from "../../domain/value-objects/config-snapshot.value-object.ts";
import {
  AGENT_COLUMNS,
  BundleSourceMapper,
  UPSTREAM_COLUMNS,
  WORKSPACE_COLUMNS,
  type ICredentialRow,
  type IGrantRow,
  type IPolicyRow,
  type KeyRow,
  type IToolRow,
} from "./mappers/bundle-source.mapper.ts";

export class PrismaBundleSourceRepository implements IBundleSourceRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async snapshot(workspaceId: WorkspaceId): Promise<IConfigSnapshot> {
    const live = { workspaceId: workspaceId.value, archivedAt: null };
    const workspace = await this.#tx.workspace.findUnique({
      where: { id: workspaceId.value },
      select: WORKSPACE_COLUMNS,
    });
    if (workspace === null) {
      throw ConfigPublishErrors.snapshotMissing();
    }
    const activePolicy = await this.#activePolicy(workspaceId);
    const agents = await this.#tx.agent.findMany({
      where: live,
      select: AGENT_COLUMNS,
      orderBy: { id: "asc" },
    });
    const grants = await this.#grants(workspaceId);
    const keys = await this.#keys(workspaceId);
    const upstreams = await this.#tx.upstream.findMany({
      where: live,
      select: UPSTREAM_COLUMNS,
      orderBy: { id: "asc" },
    });
    const tools = await this.#tools(workspaceId);
    const credentials = await this.#credentials(workspaceId);
    return BundleSourceMapper.toSnapshot({
      workspace,
      activePolicy,
      agents,
      grants,
      keys,
      upstreams,
      tools,
      credentials,
    });
  }

  async inactiveKeyHashes(
    workspaceId: WorkspaceId,
    now: Date,
    limit: number,
  ): Promise<Uint8Array[]> {
    await setWorkspace(this.#tx, workspaceId.value);
    // Security: a key whose agent is missing counts as inactive, as in BundleContentRules.
    const rows = await this.#tx.$queryRaw<{ keyHash: Uint8Array }[]>`
      SELECT k.key_hash AS "keyHash"
      FROM agent_keys AS k
      LEFT JOIN agents AS a ON a.workspace_id = k.workspace_id AND a.id = k.agent_id
      WHERE k.workspace_id = ${workspaceId.value}::uuid
        AND (a.id IS NULL OR a.archived_at IS NOT NULL OR k.revoked_at IS NOT NULL
             OR k.expires_at <= ${now}::timestamptz)
      ORDER BY LEAST(k.revoked_at, k.expires_at, a.archived_at) DESC
      LIMIT ${limit}`;
    return rows.map((row) => Uint8Array.from(row.keyHash));
  }

  async activeKeyHashes(workspaceId: WorkspaceId, now: Date): Promise<Uint8Array[]> {
    await setWorkspace(this.#tx, workspaceId.value);
    const rows = await this.#tx.$queryRaw<{ keyHash: Uint8Array }[]>`
      SELECT k.key_hash AS "keyHash"
      FROM agent_keys AS k
      JOIN agents AS a ON a.workspace_id = k.workspace_id AND a.id = k.agent_id
      WHERE k.workspace_id = ${workspaceId.value}::uuid
        AND a.archived_at IS NULL AND k.revoked_at IS NULL
        AND (k.expires_at IS NULL OR k.expires_at > ${now}::timestamptz)`;
    return rows.map((row) => Uint8Array.from(row.keyHash));
  }

  async #activePolicy(workspaceId: WorkspaceId): Promise<IPolicyRow | undefined> {
    const rows = await this.#tx.$queryRaw<IPolicyRow[]>`
      SELECT v.compiled_bundle AS "bytes", v.bundle_hash AS "hash"
      FROM workspaces AS w
      JOIN policy_versions AS v
        ON v.workspace_id = w.id AND v.id = w.active_policy_version_id
      WHERE w.id = ${workspaceId.value}::uuid`;
    return rows[0];
  }

  // Raw joins, because Prisma loads relations with one parameter per row and Postgres allows 32,767.
  #keys(workspaceId: WorkspaceId): Promise<KeyRow[]> {
    return this.#tx.$queryRaw<KeyRow[]>`
      SELECT k.agent_id::text AS "agentId", k.key_hash AS "keyHash", k.mode,
             k.expires_at AS "expiresAt", k.revoked_at AS "revokedAt",
             (a.id IS NULL OR a.archived_at IS NOT NULL) AS "agentArchived"
      FROM agent_keys AS k
      LEFT JOIN agents AS a ON a.workspace_id = k.workspace_id AND a.id = k.agent_id
      WHERE k.workspace_id = ${workspaceId.value}::uuid
      ORDER BY k.id`;
  }

  #tools(workspaceId: WorkspaceId): Promise<IToolRow[]> {
    return this.#tx.$queryRaw<IToolRow[]>`
      SELECT t.upstream_id::text AS "upstreamId", t.id::text AS "id", t.name, t.status,
             t.reads_private AS "readsPrivate", t.reads_untrusted AS "readsUntrusted",
             t.sends_external AS "sendsExternal", t.writes_data AS "writesData",
             t.can_receive_pii AS "canReceivePii",
             f.description_hash AS "descriptionHash", f.schema_hash AS "schemaHash"
      FROM tools AS t
      LEFT JOIN tool_fingerprints AS f
        ON f.workspace_id = t.workspace_id AND f.id = t.approved_fingerprint_id
      WHERE t.workspace_id = ${workspaceId.value}::uuid AND t.archived_at IS NULL
      ORDER BY t.id`;
  }

  // Raw, because Prisma's own reads always select the row id, which this login may not read.
  #grants(workspaceId: WorkspaceId): Promise<IGrantRow[]> {
    return this.#tx.$queryRaw<IGrantRow[]>`
      SELECT agent_id::text AS "agentId", upstream_id::text AS "upstreamId",
             tool_scope AS "toolScope", allowed_tool_names AS "allowedToolNames",
             allowed_models AS "allowedModels", max_output_tokens AS "maxOutputTokens"
      FROM agent_grants
      WHERE workspace_id = ${workspaceId.value}::uuid
      ORDER BY agent_id, upstream_id`;
  }

  #credentials(workspaceId: WorkspaceId): Promise<ICredentialRow[]> {
    return this.#tx.$queryRaw<ICredentialRow[]>`
      SELECT upstream_id::text AS "upstreamId", credential_version AS "credentialVersion",
             ciphertext, nonce, wrapped_dek AS "wrappedDek", kek_id AS "kekId"
      FROM upstream_credentials
      WHERE workspace_id = ${workspaceId.value}::uuid AND is_current`;
  }
}
