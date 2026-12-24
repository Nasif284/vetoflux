import type { ConfigPublicationReason } from "../../domain/enums/config-publication-reasons.enum.ts";
import { SharedErrors } from "../../domain/errors/shared.errors.ts";
import type { TransactionClient } from "./rls-context.ts";

/** Raises the context workspace's config version by one and returns it; both undo on rollback. */
export async function requestConfigPublication(
  tx: TransactionClient,
  reason: ConfigPublicationReason,
): Promise<bigint> {
  const rows = await tx.$queryRaw<{ config_version: bigint }[]>`
    SELECT config_request_publication(${reason}::text) AS config_version`;
  const row = rows[0];
  if (row === undefined) {
    throw SharedErrors.configVersionMissing();
  }
  return row.config_version;
}
