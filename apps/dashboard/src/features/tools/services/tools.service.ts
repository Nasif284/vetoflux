import type { IHttpClient } from "../../../shared/api-client/http-client.ts";
import { MAX_FULL_PAGES, TOOLS_PER_FULL_PAGE } from "../constants/list-limits.ts";
import { MAX_REVIEW_PAGES, VERSIONS_PER_PAGE } from "../constants/review-limits.ts";
import type {
  IToolDetail,
  ToolDetailResponse,
  ToolFingerprintResponse,
  ToolFingerprintResponsePage,
  ToolResponse,
  ToolResponsePage,
  IToolReview,
  IToolsFilter,
  IToolsPageData,
  IToolSummary,
  IToolVersion,
  IToolVersionsPageData,
  IUpdateToolInput,
  UpdateToolRequest,
} from "../interfaces/tools.interfaces.ts";
import { versionNumber } from "../lib/version-number.ts";
import { FINGERPRINT_ID_PATTERN, TOOL_ID_PATTERN } from "../validators/tool-id.schema.ts";

function toToolSummary(tool: ToolResponse): IToolSummary {
  return {
    id: tool.id,
    name: tool.name,
    upstreamId: tool.upstreamId,
    status: tool.status,
    heldReason: tool.heldReason,
    labels: tool.labels,
    labelSource: tool.labelSource,
    currentFingerprintId: tool.currentFingerprintId,
    approvedFingerprintId: tool.approvedFingerprintId,
    firstSeenAt: tool.firstSeenAt,
    lastSeenAt: tool.lastSeenAt,
    version: tool.version,
  };
}

function toToolVersion(fingerprint: ToolFingerprintResponse, number: number): IToolVersion {
  return {
    id: fingerprint.id,
    number,
    definition: fingerprint.definition,
    descriptionHash: fingerprint.descriptionHash,
    schemaHash: fingerprint.schemaHash,
    status: fingerprint.status,
    reviewedBy: fingerprint.reviewedBy,
    reviewedAt: fingerprint.reviewedAt,
    createdAt: fingerprint.createdAt,
    isCurrent: fingerprint.isCurrent,
    hasScanFindings: fingerprint.scanFindings !== null,
  };
}

function toolsUrl(workspaceId: string): string {
  return `/api/v1/workspaces/${workspaceId}/tools`;
}

function toolUrl(workspaceId: string, toolId: string): string {
  if (!TOOL_ID_PATTERN.test(toolId)) {
    throw new Error("Invalid tool id");
  }
  return `${toolsUrl(workspaceId)}/${toolId}`;
}

function toFilterQuery({ status, upstreamId }: IToolsFilter): string {
  return [
    status === null ? "" : `&status=${status}`,
    upstreamId === null ? "" : `&upstreamId=${upstreamId}`,
  ].join("");
}

export function createToolsService(http: IHttpClient) {
  async function listVersions(
    workspaceId: string,
    toolId: string,
    page: number,
    signal?: AbortSignal,
  ): Promise<IToolVersionsPageData> {
    const { data, meta } = await http.request<ToolFingerprintResponsePage>(
      `${toolUrl(workspaceId, toolId)}/fingerprints?page=${String(page)}&limit=${String(VERSIONS_PER_PAGE)}`,
      { signal },
    );
    return {
      items: data.map((item, index) => toToolVersion(item, versionNumber(meta, index))),
      meta,
    };
  }

  async function review(
    workspaceId: string,
    toolId: string,
    fingerprintId: string,
    decision: "approve" | "reject",
  ): Promise<void> {
    if (!FINGERPRINT_ID_PATTERN.test(fingerprintId)) {
      throw new Error("Invalid fingerprint id");
    }
    await http.request<ToolResponse>(
      `${toolUrl(workspaceId, toolId)}/fingerprints/${fingerprintId}/${decision}`,
      { method: "POST" },
    );
  }

  return {
    listVersions,
    async listTools(
      workspaceId: string,
      filter: IToolsFilter,
      page: number,
      signal?: AbortSignal,
    ): Promise<IToolsPageData> {
      const response = await http.request<ToolResponsePage>(
        `${toolsUrl(workspaceId)}?page=${String(page)}&limit=50${toFilterQuery(filter)}`,
        { signal },
      );
      return { items: response.data.map(toToolSummary), meta: response.meta };
    },
    /** Reads every page, and throws when a tool may be missing from what it read. */
    async listUpstreamTools(
      workspaceId: string,
      upstreamId: string,
      signal?: AbortSignal,
    ): Promise<readonly IToolSummary[]> {
      const tools = new Map<string, IToolSummary>();
      let totalPages = 1;
      let totalItems = 0;
      for (let page = 1; page <= totalPages; page += 1) {
        const { data, meta } = await http.request<ToolResponsePage>(
          `${toolsUrl(workspaceId)}?page=${String(page)}&limit=${String(TOOLS_PER_FULL_PAGE)}${toFilterQuery({ status: null, upstreamId })}`,
          { signal },
        );
        for (const tool of data) {
          tools.set(tool.id, toToolSummary(tool));
        }
        ({ totalPages, totalItems } = meta);
        if (totalPages > MAX_FULL_PAGES) {
          throw new Error("Too many tools to list");
        }
      }
      // Security: a list that moved between two pages could hide a tool from the person who grants.
      if (tools.size !== totalItems) {
        throw new Error("The tool list changed while it was read");
      }
      return [...tools.values()];
    },
    async countTools(
      workspaceId: string,
      filter: IToolsFilter,
      signal?: AbortSignal,
    ): Promise<number> {
      const response = await http.request<ToolResponsePage>(
        `${toolsUrl(workspaceId)}?page=1&limit=1${toFilterQuery(filter)}`,
        { signal },
      );
      return response.meta.totalItems;
    },
    async getTool(workspaceId: string, toolId: string, signal?: AbortSignal): Promise<IToolDetail> {
      const response = await http.request<ToolDetailResponse>(toolUrl(workspaceId, toolId), {
        signal,
      });
      return { ...toToolSummary(response), currentDefinition: response.currentDefinition };
    },
    /** Reads the versions, newest first, until both are found or the page limit is reached. */
    async findReview(
      workspaceId: string,
      toolId: string,
      currentId: string,
      approvedId: string | null,
      signal?: AbortSignal,
    ): Promise<IToolReview> {
      let current: IToolVersion | null = null;
      let approved: IToolVersion | null = null;
      let lastRejected: IToolVersion | null = null;
      let totalPages = 1;
      for (let page = 1; page <= Math.min(totalPages, MAX_REVIEW_PAGES); page += 1) {
        const { items, meta } = await listVersions(workspaceId, toolId, page, signal);
        current ??= items.find(({ id }) => id === currentId) ?? null;
        approved ??= items.find(({ id }) => id === approvedId) ?? null;
        lastRejected ??=
          items.find(({ id, status }) => id !== currentId && status === "rejected") ?? null;
        if (current !== null && (approvedId === null || approved !== null)) {
          break;
        }
        totalPages = meta.totalPages;
      }
      return { current, approved, lastRejected };
    },
    approve: (workspaceId: string, toolId: string, fingerprintId: string) =>
      review(workspaceId, toolId, fingerprintId, "approve"),
    reject: (workspaceId: string, toolId: string, fingerprintId: string) =>
      review(workspaceId, toolId, fingerprintId, "reject"),
    async updateTool(
      workspaceId: string,
      toolId: string,
      input: IUpdateToolInput,
    ): Promise<IToolSummary> {
      const body: UpdateToolRequest = input;
      const response = await http.request<ToolResponse>(toolUrl(workspaceId, toolId), {
        method: "PATCH",
        body,
      });
      return toToolSummary(response);
    },
  };
}

export type ToolsService = ReturnType<typeof createToolsService>;
