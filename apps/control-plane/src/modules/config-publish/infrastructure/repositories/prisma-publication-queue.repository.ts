import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import {
  setWorkspace,
  type TransactionClient,
} from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  IClaimedWorkspace,
  IFinishedPublication,
  IPendingWorkspace,
  IPublicationQueueRepository,
} from "../../application/ports/repositories/publication-queue.repository.port.ts";
import type { PublicationError } from "../../domain/enums/publication-error.enum.ts";
import { PublicationStatuses } from "../../domain/enums/publication-status.enum.ts";
import { ConfigPublishErrors } from "../../domain/errors/config-publish.errors.ts";
import type { BundleHash } from "../../domain/value-objects/bundle-hash.value-object.ts";
import { ConfigVersion } from "../../domain/value-objects/config-version.value-object.ts";

const MAX_CANDIDATES = 20;

export class PrismaPublicationQueueRepository implements IPublicationQueueRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async pendingWorkspaces(): Promise<IPendingWorkspace[]> {
    const rows = await this.#tx.$queryRaw<{ id: string; version: bigint; oldest: Date }[]>`
      SELECT workspace_id::text AS "id", max(config_version) AS "version",
             min(created_at) AS "oldest"
      FROM config_publications
      WHERE redis_status = ${PublicationStatuses.PENDING}
      GROUP BY workspace_id
      ORDER BY min(created_at), workspace_id`;
    return rows.map((row) => ({
      workspaceId: WorkspaceId.create(row.id),
      newestPending: ConfigVersion.create(row.version),
      oldestPendingAt: row.oldest,
    }));
  }

  async claimNextWorkspace(options: {
    skip: readonly WorkspaceId[];
  }): Promise<IClaimedWorkspace | null> {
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
      const workspaceId = WorkspaceId.create(id);
      if (await this.tryLockWorkspace(workspaceId)) {
        return this.#claim(workspaceId);
      }
    }
    return null;
  }

  async tryLockWorkspace({ value }: WorkspaceId): Promise<boolean> {
    const rows = await this.#tx.$queryRaw<{ locked: boolean }[]>`
      SELECT pg_try_advisory_xact_lock(hashtextextended('cfg-publish:' || ${value}::text, 0))
        AS "locked"`;
    return rows[0]?.locked === true;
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

  // Jumps from workspace to workspace in the index, because finished rows are never deleted.
  async latestFinished(): Promise<IFinishedPublication[]> {
    const rows = await this.#tx.$queryRaw<
      { id: string; version: bigint; publicationId: string; status: string }[]
    >`
      WITH RECURSIVE known AS (
        (SELECT workspace_id FROM config_publications ORDER BY workspace_id LIMIT 1)
        UNION ALL
        SELECT (
          SELECT p.workspace_id FROM config_publications AS p
          WHERE p.workspace_id > known.workspace_id ORDER BY p.workspace_id LIMIT 1
        )
        FROM known WHERE known.workspace_id IS NOT NULL
      )
      SELECT known.workspace_id::text AS "id", latest.config_version AS "version",
             latest.id::text AS "publicationId", latest.redis_status AS "status"
      FROM known
      CROSS JOIN LATERAL (
        SELECT p.id, p.config_version, p.redis_status FROM config_publications AS p
        WHERE p.workspace_id = known.workspace_id ORDER BY p.config_version DESC LIMIT 1
      ) AS latest
      WHERE latest.redis_status <> ${PublicationStatuses.PENDING}
      ORDER BY known.workspace_id`;
    return rows.map((row) => ({
      workspaceId: WorkspaceId.create(row.id),
      version: ConfigVersion.create(row.version),
      publicationId: row.publicationId,
      written: row.status === PublicationStatuses.WRITTEN,
    }));
  }

  async isNewest(workspaceId: WorkspaceId, version: ConfigVersion): Promise<boolean> {
    const rows = await this.#tx.$queryRaw<{ newest: boolean }[]>`
      SELECT NOT EXISTS (
        SELECT 1 FROM config_publications
        WHERE workspace_id = ${workspaceId.value}::uuid
          AND config_version > ${version.value}::bigint
      ) AS "newest"`;
    return rows[0]?.newest === true;
  }

  async requestRepublish(workspaceId: WorkspaceId, above: ConfigVersion | null): Promise<void> {
    await this.#setContext(workspaceId);
    await this.#tx.$queryRaw`
      SELECT config_request_publication_for(
        ${workspaceId.value}::uuid, ${ConfigPublicationReasons.MANUAL}::text,
        ${above?.value ?? 0n}::bigint)`;
  }

  async #claim(workspaceId: WorkspaceId): Promise<IClaimedWorkspace> {
    await this.#setContext(workspaceId);
    // Security: FOR UPDATE fails if another publisher finished these rows after our snapshot.
    const rows = await this.#tx.$queryRaw<{ id: string; version: bigint; createdAt: Date }[]>`
      SELECT id::text AS "id", config_version AS "version", created_at AS "createdAt"
      FROM config_publications
      WHERE workspace_id = ${workspaceId.value}::uuid
        AND redis_status = ${PublicationStatuses.PENDING}
      ORDER BY config_version DESC
      FOR UPDATE`;
    const newest = rows[0];
    if (newest === undefined) {
      throw ConfigPublishErrors.publicationNotPending();
    }
    const oldest = rows.reduce((a, b) => (a.createdAt <= b.createdAt ? a : b));
    return {
      workspaceId,
      newestPending: ConfigVersion.create(newest.version),
      publicationId: newest.id,
      oldestPendingAt: oldest.createdAt,
    };
  }

  // Security: row-level security shows this login only the workspace set here.
  async #setContext(workspaceId: WorkspaceId): Promise<void> {
    await setWorkspace(this.#tx, workspaceId.value);
  }
}
