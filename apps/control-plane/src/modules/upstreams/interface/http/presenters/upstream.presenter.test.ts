import { describe, expect, it } from "vitest";
import type { IUpstreamSummary } from "../../../application/ports/use-cases/add-upstream.use-case.port.ts";
import type { IGetUpstreamResult } from "../../../application/ports/use-cases/get-upstream.use-case.port.ts";
import type { IListUpstreamsResult } from "../../../application/ports/use-cases/list-upstreams.use-case.port.ts";
import {
  toUpstreamDetailResponse,
  toUpstreamPage,
  toUpstreamResponse,
} from "./upstream.presenter.ts";

const UPSTREAM_UUID = "0193a5e1-7b1c-7d2e-8f3a-4b5c6d7e8f01";
const SECOND_UUID = "0193a5e1-7b1c-7d2e-8f3a-4b5c6d7e8f02";
const AGENT_UUID = "0193a5e2-7b1c-7d2e-8f3a-4b5c6d7e8f01";
const CREATED = new Date("2026-12-08T10:00:00Z");
const UPDATED = new Date("2026-12-09T11:30:00Z");
const SYNCED = new Date("2026-12-09T12:00:00Z");

const PUBLIC_KEYS = [
  "authHeaderName",
  "authType",
  "baseUrl",
  "createdAt",
  "credentialHint",
  "credentialVersion",
  "id",
  "kind",
  "lastSyncedAt",
  "name",
  "provider",
  "status",
  "transport",
  "updatedAt",
  "version",
];

function aSummary(overrides: Partial<IUpstreamSummary> = {}): IUpstreamSummary {
  return {
    id: UPSTREAM_UUID,
    name: "github",
    kind: "mcp_remote",
    provider: null,
    baseUrl: "https://mcp.example.com/v1",
    transport: "streamable_http",
    authType: "bearer",
    authHeaderName: null,
    status: "active",
    lastSyncedAt: null,
    credentialVersion: 2,
    credentialHint: "XYZ9",
    createdAt: CREATED,
    updatedAt: UPDATED,
    version: 3,
    ...overrides,
  };
}

describe("toUpstreamResponse", () => {
  it("lists exactly the public fields", () => {
    expect(Object.keys(toUpstreamResponse(aSummary())).sort()).toEqual(PUBLIC_KEYS);
  });

  it("gives the id as up_ plus the dashed UUID", () => {
    expect(toUpstreamResponse(aSummary()).id).toBe(`up_${UPSTREAM_UUID}`);
  });

  it("gives dates as ISO strings and a missing sync date as null", () => {
    const response = toUpstreamResponse(aSummary());

    expect(response.createdAt).toBe("2026-12-08T10:00:00.000Z");
    expect(response.updatedAt).toBe("2026-12-09T11:30:00.000Z");
    expect(response.lastSyncedAt).toBeNull();
    expect(toUpstreamResponse(aSummary({ lastSyncedAt: SYNCED })).lastSyncedAt).toBe(
      "2026-12-09T12:00:00.000Z",
    );
  });

  it("passes the other fields through", () => {
    expect(toUpstreamResponse(aSummary())).toMatchObject({
      name: "github",
      kind: "mcp_remote",
      provider: null,
      baseUrl: "https://mcp.example.com/v1",
      transport: "streamable_http",
      authType: "bearer",
      authHeaderName: null,
      status: "active",
      credentialVersion: 2,
      credentialHint: "XYZ9",
      version: 3,
    });
  });

  it("keeps null credential fields for an upstream without a credential", () => {
    const response = toUpstreamResponse(
      aSummary({ authType: "none", credentialVersion: null, credentialHint: null }),
    );

    expect(response.credentialVersion).toBeNull();
    expect(response.credentialHint).toBeNull();
  });
});

describe("toUpstreamPage", () => {
  it("maps every item and the page meta", () => {
    const result: IListUpstreamsResult = {
      items: [aSummary(), aSummary({ id: SECOND_UUID, name: "slack" })],
      page: 2,
      limit: 2,
      totalItems: 3,
      totalPages: 2,
    };

    const page = toUpstreamPage(result);

    expect(page.data.map((item) => item.id)).toEqual([`up_${UPSTREAM_UUID}`, `up_${SECOND_UUID}`]);
    expect(page.meta).toEqual({ page: 2, limit: 2, totalItems: 3, totalPages: 2 });
  });
});

describe("toUpstreamDetailResponse", () => {
  it("adds grantedAgents with agt_ ids to the public fields", () => {
    const result: IGetUpstreamResult = {
      ...aSummary(),
      grantedAgents: [{ agentId: AGENT_UUID, agentName: "support-bot" }],
    };

    const response = toUpstreamDetailResponse(result);

    expect(Object.keys(response).sort()).toEqual([...PUBLIC_KEYS, "grantedAgents"].sort());
    expect(response.id).toBe(`up_${UPSTREAM_UUID}`);
    expect(response.grantedAgents).toEqual([
      { agentId: `agt_${AGENT_UUID}`, agentName: "support-bot" },
    ]);
  });

  it("gives an empty list when no agent has a grant", () => {
    const response = toUpstreamDetailResponse({ ...aSummary(), grantedAgents: [] });

    expect(response.grantedAgents).toEqual([]);
  });
});
