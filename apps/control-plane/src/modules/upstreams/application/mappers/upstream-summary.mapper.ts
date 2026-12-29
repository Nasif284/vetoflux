import type { CredentialVersion } from "../../domain/entities/credential-version.entity.ts";
import type { Upstream } from "../../domain/entities/upstream.entity.ts";
import type { IUpstreamSummary } from "../ports/use-cases/add-upstream.use-case.port.ts";

export function toUpstreamSummary(
  upstream: Upstream,
  credential: CredentialVersion | null,
): IUpstreamSummary {
  return {
    id: upstream.id.value,
    name: upstream.name.value,
    kind: upstream.kind,
    provider: upstream.provider,
    baseUrl: upstream.baseUrl?.value ?? null,
    transport: upstream.transport,
    authType: upstream.authType,
    authHeaderName: upstream.authHeaderName?.value ?? null,
    status: upstream.status,
    lastSyncedAt: upstream.lastSyncedAt,
    credentialVersion: credential?.version ?? null,
    credentialHint: credential?.hint ?? null,
    createdAt: upstream.createdAt,
    updatedAt: upstream.updatedAt,
    version: upstream.version,
  };
}
