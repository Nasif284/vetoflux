import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import {
  PublicationStatuses,
  type PublicationStatus,
} from "../../../src/modules/config-publish/domain/enums/publication-status.enum.ts";
import { ConfigPublicationReasons } from "../../../src/shared/domain/enums/config-publication-reasons.enum.ts";
import type { TransactionClient } from "../../../src/shared/infrastructure/prisma/rls-context.ts";

export interface IStoredPublication {
  version: bigint;
  status: string;
  error: string | null;
  hash: string | null;
  publishedAt: Date | null;
}

/** One publication row; it also raises the workspace to this version, as the real function does. */
export async function seedPublication(
  db: TransactionClient,
  options: {
    workspaceId: string;
    version: number;
    status?: PublicationStatus;
    createdAt?: string;
  },
): Promise<void> {
  const status = options.status ?? PublicationStatuses.PENDING;
  const hash = status === PublicationStatuses.WRITTEN ? Buffer.alloc(32, 0xaa) : null;
  await db.$executeRaw`
    INSERT INTO config_publications (id, workspace_id, config_version, reason, redis_status,
                                     bundle_hash, created_at)
    VALUES (gen_random_uuid(), ${options.workspaceId}::uuid, ${options.version}::bigint,
            ${ConfigPublicationReasons.AGENT_CHANGED}, ${status}, ${hash}::bytea,
            ${options.createdAt ?? "2026-12-24T09:00:00Z"}::timestamptz)`;
  await db.$executeRaw`
    UPDATE workspaces SET config_version = GREATEST(config_version, ${options.version}::bigint)
    WHERE id = ${options.workspaceId}::uuid`;
}

export async function publicationsOf(
  admin: PrismaClient,
  workspaceId: string,
): Promise<IStoredPublication[]> {
  return admin.$queryRaw<IStoredPublication[]>`
    SELECT config_version AS "version", redis_status AS "status", error,
           encode(bundle_hash, 'hex') AS "hash", published_at AS "publishedAt"
    FROM config_publications WHERE workspace_id = ${workspaceId}::uuid ORDER BY config_version`;
}

/** Each row as "version:status", lowest version first. */
export async function statusesOf(admin: PrismaClient, workspaceId: string): Promise<string[]> {
  const rows = await publicationsOf(admin, workspaceId);
  return rows.map((row) => `${row.version.toString()}:${row.status}`);
}
