import type { HttpClient } from "../../../shared/api-client/http-client.ts";
import { UpstreamKinds } from "../constants/upstream-kinds.ts";
import type {
  AddUpstreamInput,
  AddUpstreamRequest,
  ConnectionTestResponse,
  ConnectionTestResult,
  RotateUpstreamCredentialRequest,
  SyncResult,
  SyncResultResponse,
  TestConnectionInput,
  TestUpstreamConnectionRequest,
  UpdateUpstreamInput,
  UpdateUpstreamRequest,
  UpstreamAuthInput,
  UpstreamDetail,
  UpstreamDetailResponse,
  UpstreamKind,
  UpstreamResponse,
  UpstreamResponsePage,
  UpstreamsPageData,
  UpstreamSummary,
} from "../interfaces/upstreams.interfaces.ts";
import { UPSTREAM_ID_PATTERN } from "../validators/upstream-id.schema.ts";

// Test and sync wait for the upstream's own server, so the usual limit would cut them off.
const CONNECTION_TIMEOUT_MS = 45_000;

export function toUpstreamSummary(upstream: UpstreamResponse): UpstreamSummary {
  return {
    id: upstream.id,
    name: upstream.name,
    kind: upstream.kind,
    provider: upstream.provider,
    baseUrl: upstream.baseUrl,
    transport: upstream.transport,
    authType: upstream.authType,
    authHeaderName: upstream.authHeaderName,
    status: upstream.status,
    lastSyncedAt: upstream.lastSyncedAt,
    credentialVersion: upstream.credentialVersion,
    credentialHint: upstream.credentialHint,
    createdAt: upstream.createdAt,
    version: upstream.version,
  };
}

function upstreamUrl(workspaceId: string, upstreamId: string): string {
  if (!UPSTREAM_ID_PATTERN.test(upstreamId)) {
    throw new Error("Invalid upstream id");
  }
  return `/api/v1/workspaces/${workspaceId}/upstreams/${upstreamId}`;
}

export function createUpstreamsService(http: HttpClient) {
  return {
    async listUpstreams(
      workspaceId: string,
      kind: UpstreamKind | null,
      page: number,
      signal?: AbortSignal,
    ): Promise<UpstreamsPageData> {
      const kindFilter = kind === null ? "" : `&kind=${kind}`;
      const response = await http.request<UpstreamResponsePage>(
        `/api/v1/workspaces/${workspaceId}/upstreams?page=${String(page)}&limit=50${kindFilter}`,
        { signal },
      );
      return { items: response.data.map(toUpstreamSummary), meta: response.meta };
    },
    async listAllUpstreams(
      workspaceId: string,
      signal?: AbortSignal,
    ): Promise<readonly UpstreamSummary[]> {
      const upstreams: UpstreamSummary[] = [];
      let totalPages = 1;
      for (let page = 1; page <= totalPages; page += 1) {
        const response = await http.request<UpstreamResponsePage>(
          `/api/v1/workspaces/${workspaceId}/upstreams?page=${String(page)}&limit=100`,
          { signal },
        );
        upstreams.push(...response.data.map(toUpstreamSummary));
        totalPages = response.meta.totalPages;
      }
      return upstreams;
    },
    async getUpstream(
      workspaceId: string,
      upstreamId: string,
      signal?: AbortSignal,
    ): Promise<UpstreamDetail> {
      const response = await http.request<UpstreamDetailResponse>(
        upstreamUrl(workspaceId, upstreamId),
        { signal },
      );
      return {
        ...toUpstreamSummary(response),
        grantedAgents: response.grantedAgents.map(({ agentId, agentName }) => ({
          agentId,
          agentName,
        })),
      };
    },
    async addUpstream(workspaceId: string, input: AddUpstreamInput): Promise<UpstreamSummary> {
      const body: AddUpstreamRequest = input;
      const response = await http.request<UpstreamResponse>(
        `/api/v1/workspaces/${workspaceId}/upstreams`,
        { method: "POST", body },
      );
      return toUpstreamSummary(response);
    },
    async testConnection(
      workspaceId: string,
      input: TestConnectionInput,
    ): Promise<ConnectionTestResult> {
      const body: TestUpstreamConnectionRequest = { kind: UpstreamKinds.MCP_REMOTE, ...input };
      const response = await http.request<ConnectionTestResponse>(
        `/api/v1/workspaces/${workspaceId}/upstreams/test`,
        { method: "POST", body, timeoutMs: CONNECTION_TIMEOUT_MS },
      );
      return { toolCount: response.toolCount, durationMs: response.durationMs };
    },
    async syncTools(workspaceId: string, upstreamId: string): Promise<SyncResult> {
      const response = await http.request<SyncResultResponse>(
        `${upstreamUrl(workspaceId, upstreamId)}/sync-tools`,
        { method: "POST", timeoutMs: CONNECTION_TIMEOUT_MS },
      );
      return {
        added: response.added,
        changed: response.changed,
        removed: response.removed,
        restored: response.restored,
        held: response.held,
        toolCount: response.toolCount,
      };
    },
    async updateUpstream(
      workspaceId: string,
      upstreamId: string,
      input: UpdateUpstreamInput,
    ): Promise<UpstreamSummary> {
      const body: UpdateUpstreamRequest = input;
      const response = await http.request<UpstreamResponse>(upstreamUrl(workspaceId, upstreamId), {
        method: "PATCH",
        body,
      });
      return toUpstreamSummary(response);
    },
    async rotateCredential(
      workspaceId: string,
      upstreamId: string,
      input: UpstreamAuthInput,
    ): Promise<UpstreamSummary> {
      const body: RotateUpstreamCredentialRequest = input;
      const response = await http.request<UpstreamResponse>(
        `${upstreamUrl(workspaceId, upstreamId)}/credentials`,
        { method: "POST", body },
      );
      return toUpstreamSummary(response);
    },
    async archiveUpstream(workspaceId: string, upstreamId: string): Promise<void> {
      await http.request<UpstreamResponse>(upstreamUrl(workspaceId, upstreamId), {
        method: "DELETE",
      });
    },
  };
}

export type UpstreamsService = ReturnType<typeof createUpstreamsService>;
