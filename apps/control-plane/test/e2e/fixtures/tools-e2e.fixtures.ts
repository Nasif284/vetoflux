import type { AnyMethod } from "./agents-upstreams-e2e.fixtures.ts";

export interface IToolBody {
  id: string;
  upstreamId: string;
  name: string;
  title: string | null;
  status: string;
  heldReason: string | null;
  labels: Record<string, boolean>;
  labelSource: string;
  currentFingerprintId: string;
  approvedFingerprintId: string | null;
  version: number;
}

export interface IToolDetailBody extends IToolBody {
  currentDefinition: Record<string, unknown>;
}

export interface IToolFingerprintBody {
  id: string;
  toolId: string;
  descriptionHash: string;
  schemaHash: string;
  definition: Record<string, unknown>;
  scanFindings: null;
  status: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  isCurrent: boolean;
  isApproved: boolean;
}

export interface ISyncBody {
  added: number;
  changed: number;
  removed: number;
  restored: number;
  unchanged: number;
  held: number;
  toolCount: number;
}

export interface IToolRouteIds {
  workspaceId: string;
  upstreamId: string;
  toolId: string;
  fingerprintId: string;
}

export interface IToolRoute {
  name: string;
  method: Exclude<AnyMethod, "PUT" | "DELETE">;
  /** The path in openapi.json, below the workspace. */
  documented: string;
  url: string;
  payload?: object;
}

export function toolRoutes(ids: IToolRouteIds, testBody: object): IToolRoute[] {
  const ws = `/workspaces/${ids.workspaceId}`;
  const tool = `${ws}/tools/${ids.toolId}`;
  const review = `${tool}/fingerprints/${ids.fingerprintId}`;
  return [
    {
      name: "test connection",
      method: "POST",
      documented: "/upstreams/test",
      url: `${ws}/upstreams/test`,
      payload: testBody,
    },
    {
      name: "sync tools",
      method: "POST",
      documented: "/upstreams/{upstreamId}/sync-tools",
      url: `${ws}/upstreams/${ids.upstreamId}/sync-tools`,
    },
    {
      name: "list tools",
      method: "GET",
      documented: "/tools",
      url: `${ws}/tools?upstreamId=${ids.upstreamId}`,
    },
    { name: "get tool", method: "GET", documented: "/tools/{toolId}", url: tool },
    {
      name: "patch tool",
      method: "PATCH",
      documented: "/tools/{toolId}",
      url: tool,
      payload: { version: 1, writesData: false },
    },
    {
      name: "list fingerprints",
      method: "GET",
      documented: "/tools/{toolId}/fingerprints",
      url: `${tool}/fingerprints`,
    },
    {
      name: "approve",
      method: "POST",
      documented: "/tools/{toolId}/fingerprints/{fingerprintId}/approve",
      url: `${review}/approve`,
    },
    {
      name: "reject",
      method: "POST",
      documented: "/tools/{toolId}/fingerprints/{fingerprintId}/reject",
      url: `${review}/reject`,
    },
  ];
}
