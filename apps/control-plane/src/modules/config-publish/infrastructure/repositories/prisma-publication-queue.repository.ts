import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  ClaimedWorkspace,
  PublicationQueueRepository,
  WrittenVersion,
} from "../../application/ports/repositories/publication-queue.repository.port.ts";
import type { PublicationError } from "../../domain/enums/publication-error.enum.ts";
import { PublicationStatuses } from "../../domain/enums/publication-status.enum.ts";
import { ConfigPublishErrors } from "../../domain/errors/config-publish.errors.ts";
import type { BundleHash } from "../../domain/value-objects/bundle-hash.value-object.ts";
import { ConfigVersion } from "../../domain/value-objects/config-version.value-object.ts";

const MAX_CANDIDATES = 20;

export class PrismaPublicationQueueRepository implements PublicationQueueRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async claimNextWorkspace(options: {
    skip: readonly WorkspaceId[];
  }): Promise<ClaimedWorkspace | null> {
    const skipped = options.skip.map((workspaceId) => workspaceId.value);
    const candidates = await this.#tx.$queryRaw<{ id: string }[]>`
      SELECT workspace_id::text AS "id"
      FROM config_publications
      WHERE redis_status = ${PublicationStatuses.PENDING}
        AND workspace_id <> ALL (${skipped}::uuid[])
      GROUP BY workspace_id
      ORDER BY min(created_at), workspace_id
      LIMIT ${MAX_CANDIDATES}`;
    for (const { id } of candidates) {
      if (await this.#tryLock(id)) {
        return this.#claim(WorkspaceId.create(id));
      }
    }
    return null;
  }

  async markWritten(
    workspaceId: WorkspaceId,
    version: ConfigVersion,
    outcome: { hash: BundleHash; publishedAt: Date },
  ): Promise<void> {
    await this.#setContext(workspaceId);
    const count = await this.#tx.$executeRaw`
      UPDATE config_publications
      SET redis_status = ${PublicationStatuses.WRITTEN},
          bundle_hash = ${Buffer.from(outcome.hash.toBytes())}::bytea,
          published_at = ${outcome.publishedAt}::timestamptz
      WHERE workspace_id = ${workspaceId.value}::uuid
        AND config_version = ${version.value}::bigint
        AND redis_status = ${PublicationStatuses.PENDING}`;
    if (count !== 1) {
      throw ConfigPublishErrors.publicationNotPending();
    }
  }

  async markSuperseded(workspaceId: WorkspaceId, below: ConfigVersion): Promise<void> {
    await this.#setContext(workspaceId);
    await this.#tx.$executeRaw`
      UPDATE config_publications
      SET redis_status = ${PublicationStatuses.SUPERSEDED}
      WHERE workspace_id = ${workspaceId.value}::uuid
        AND config_version < ${below.value}::bigint
        AND redis_status = ${PublicationStatuses.PENDING}`;
  }

  async markFailed(workspaceId: WorkspaceId, error: PublicationError): Promise<void> {
    await this.#setContext(workspaceId);
    await this.#tx.$executeRaw`
      UPDATE config_publications
      SET redis_status = ${PublicationStatuses.FAILED}, error = ${error}
      WHERE workspace_id = ${workspaceId.value}::uuid
        AND redis_status = ${PublicationStatuses.PENDING}`;
  }

  async latestWritten(): Promise<WrittenVersion[]> {
    const rows = await this.#tx.$queryRaw<{ id: string; version: bigint }[]>`
      SELECT latest.workspace_id::text AS "id", latest.config_version AS "version"
      FROM (
        SELECT DISTINCT ON (workspace_id) workspace_id, config_version, redis_status
        FROM config_publications
        ORDER BY workspace_id, config_version DESC
      ) AS latest
      WHERE latest.redis_status = ${PublicationStatuses.WRITTEN}
      ORDER BY latest.workspace_id`;
    return rows.map((row) => ({
      workspaceId: WorkspaceId.create(row.id),
      version: ConfigVersion.create(row.version),
    }));
  }

  async requestManual(workspaceId: WorkspaceId): Promise<void> {
    await this.#setContext(workspaceId);
    await this.#tx.$queryRaw`
      SELECT config_request_publication_for(
        ${workspaceId.value}::uuid, ${ConfigPublicationReasons.MANUAL}::text, 0::bigint)`;
  }

  async #tryLock(workspaceId: string): Promise<boolean> {
    const rows = await this.#tx.$queryRaw<{ locked: boolean }[]>`
      SELECT pg_try_advisory_xact_lock(hashtextextended('cfg-publish:' || ${workspaceId}::text, 0))
        AS "locked"`;
    return rows[0]?.locked === true;
  }

  async #claim(workspaceId: WorkspaceId): Promise<ClaimedWorkspace> {
    await this.#setContext(workspaceId);
    // Security: FOR UPDATE fails if another publisher finished these rows after our snapshot.
    const rows = await this.#tx.$queryRaw<{ version: bigint }[]>`
      SELECT config_version AS "version"
      FROM config_publications
      WHERE workspace_id = ${workspaceId.value}::uuid
        AND redis_status = ${PublicationStatuses.PENDING}
      ORDER BY config_version DESC
      FOR UPDATE`;
    const newest = rows[0];
    if (newest === undefined) {
      throw ConfigPublishErrors.publicationNotPending();
    }
    return { workspaceId, newestPending: ConfigVersion.create(newest.version) };
  }

  // Security: row-level security shows this login only the workspace set here.
  async #setContext(workspaceId: WorkspaceId): Promise<void> {
    await this.#tx.$queryRaw`SELECT set_config('app.workspace_id', ${workspaceId.value}, true)`;
  }
}
