import type { Upstream as UpstreamRow } from "../../../../../generated/prisma/client.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { Upstream } from "../../../domain/entities/upstream.entity.ts";
import { AUTH_TYPE_VALUES } from "../../../domain/enums/auth-type.enum.ts";
import { LLM_PROVIDER_VALUES } from "../../../domain/enums/llm-provider.enum.ts";
import { UPSTREAM_KIND_VALUES } from "../../../domain/enums/upstream-kind.enum.ts";
import { UPSTREAM_STATUS_VALUES } from "../../../domain/enums/upstream-status.enum.ts";
import { UPSTREAM_TRANSPORT_VALUES } from "../../../domain/enums/upstream-transport.enum.ts";
import { AuthHeaderName } from "../../../domain/value-objects/auth-header-name.value-object.ts";
import { UpstreamBaseUrl } from "../../../domain/value-objects/upstream-base-url.value-object.ts";
import { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";
import { UpstreamName } from "../../../domain/value-objects/upstream-name.value-object.ts";

function oneOf<T extends string>(allowed: readonly T[], raw: string, column: string): T {
  const found = allowed.find((value) => value === raw);
  if (found === undefined) {
    throw new Error(`Unknown ${column} value.`);
  }
  return found;
}

function oneOfOrNull<T extends string>(
  allowed: readonly T[],
  raw: string | null,
  column: string,
): T | null {
  return raw === null ? null : oneOf(allowed, raw, column);
}

export const UpstreamMapper = {
  toDomain(row: UpstreamRow): Upstream {
    try {
      if (row.createdBy === null || row.updatedBy === null) {
        throw new Error("Upstream has no creator or updater.");
      }
      return Upstream.restore({
        id: UpstreamId.create(row.id),
        workspaceId: WorkspaceId.create(row.workspaceId),
        name: UpstreamName.create(row.name),
        kind: oneOf(UPSTREAM_KIND_VALUES, row.kind, "kind"),
        provider: oneOfOrNull(LLM_PROVIDER_VALUES, row.provider, "provider"),
        baseUrl: row.baseUrl === null ? null : UpstreamBaseUrl.create(row.baseUrl),
        transport: oneOfOrNull(UPSTREAM_TRANSPORT_VALUES, row.transport, "transport"),
        authType: oneOf(AUTH_TYPE_VALUES, row.authType, "auth_type"),
        authHeaderName:
          row.authHeaderName === null ? null : AuthHeaderName.create(row.authHeaderName),
        status: oneOf(UPSTREAM_STATUS_VALUES, row.status, "status"),
        lastSyncedAt: row.lastSyncedAt,
        createdBy: UserId.create(row.createdBy),
        updatedBy: UserId.create(row.updatedBy),
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        archivedAt: row.archivedAt,
        version: row.version,
      });
    } catch (error) {
      throw new Error("A stored upstream row is not valid.", { cause: error });
    }
  },
};
