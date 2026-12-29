import { describe, expect, it } from "vitest";
import type { IAgentSummary } from "../../../application/ports/use-cases/create-agent.use-case.port.ts";
import type { IGetAgentResult } from "../../../application/ports/use-cases/get-agent.use-case.port.ts";
import type { IListAgentsResult } from "../../../application/ports/use-cases/list-agents.use-case.port.ts";
import { toAgentDetailResponse, toAgentPage, toAgentResponse } from "./agent.presenter.ts";

const AGENT_UUID = "0193a5e1-7b1c-7d2e-8f3a-4b5c6d7e8f01";
const SECOND_UUID = "0193a5e1-7b1c-7d2e-8f3a-4b5c6d7e8f02";
const UPSTREAM_UUID = "0193a5e2-7b1c-7d2e-8f3a-4b5c6d7e8f01";
const CREATED = new Date("2026-12-08T10:00:00Z");
const UPDATED = new Date("2026-12-09T11:30:00Z");
const ARCHIVED = new Date("2026-12-10T08:00:00Z");

const PUBLIC_KEYS = [
  "archivedAt",
  "createdAt",
  "dailyBudgetMicros",
  "description",
  "environment",
  "id",
  "loopWindowSeconds",
  "maxCallsPerDay",
  "maxCallsPerMinute",
  "maxIdenticalCalls",
  "name",
  "sessionBudgetMicros",
  "status",
  "updatedAt",
  "version",
];

function aSummary(overrides: Partial<IAgentSummary> = {}): IAgentSummary {
  return {
    id: AGENT_UUID,
    name: "support-bot",
    description: "Answers tickets",
    environment: "production",
    status: "active",
    dailyBudgetMicros: 5_000_000,
    sessionBudgetMicros: null,
    maxIdenticalCalls: 3,
    loopWindowSeconds: 60,
    maxCallsPerMinute: 120,
    maxCallsPerDay: null,
    archivedAt: null,
    createdAt: CREATED,
    updatedAt: UPDATED,
    version: 3,
    ...overrides,
  };
}

describe("toAgentResponse", () => {
  it("lists exactly the public fields", () => {
    expect(Object.keys(toAgentResponse(aSummary())).sort()).toEqual(PUBLIC_KEYS);
  });

  it("gives the id as agt_ plus the dashed UUID", () => {
    expect(toAgentResponse(aSummary()).id).toBe(`agt_${AGENT_UUID}`);
  });

  it("gives dates as ISO strings and a missing archive date as null", () => {
    const response = toAgentResponse(aSummary());

    expect(response.createdAt).toBe("2026-12-08T10:00:00.000Z");
    expect(response.updatedAt).toBe("2026-12-09T11:30:00.000Z");
    expect(response.archivedAt).toBeNull();
    expect(toAgentResponse(aSummary({ archivedAt: ARCHIVED })).archivedAt).toBe(
      "2026-12-10T08:00:00.000Z",
    );
  });

  it("passes the other fields through, keeping null limits as null", () => {
    expect(toAgentResponse(aSummary())).toMatchObject({
      name: "support-bot",
      description: "Answers tickets",
      environment: "production",
      status: "active",
      dailyBudgetMicros: 5_000_000,
      sessionBudgetMicros: null,
      maxIdenticalCalls: 3,
      loopWindowSeconds: 60,
      maxCallsPerMinute: 120,
      maxCallsPerDay: null,
      version: 3,
    });
  });

  it("keeps the stored status for an archived agent", () => {
    const response = toAgentResponse(aSummary({ status: "paused", archivedAt: ARCHIVED }));

    expect(response.status).toBe("paused");
  });
});

describe("toAgentPage", () => {
  it("maps every item and the page meta", () => {
    const result: IListAgentsResult = {
      items: [aSummary(), aSummary({ id: SECOND_UUID, name: "billing-bot" })],
      page: 2,
      limit: 2,
      totalItems: 3,
      totalPages: 2,
    };

    const page = toAgentPage(result);

    expect(page.data.map((item) => item.id)).toEqual([`agt_${AGENT_UUID}`, `agt_${SECOND_UUID}`]);
    expect(page.meta).toEqual({ page: 2, limit: 2, totalItems: 3, totalPages: 2 });
  });
});

describe("toAgentDetailResponse", () => {
  it("adds grants with up_ ids to the public fields", () => {
    const result: IGetAgentResult = {
      ...aSummary(),
      grants: [
        {
          upstreamId: UPSTREAM_UUID,
          upstreamName: "github-mcp",
          toolScope: "listed",
          allowedToolNames: ["search"],
          allowedModels: [],
          maxOutputTokens: 2048,
          createdAt: CREATED,
          updatedAt: UPDATED,
        },
      ],
    };

    const response = toAgentDetailResponse(result);

    expect(Object.keys(response).sort()).toEqual([...PUBLIC_KEYS, "grants"].sort());
    expect(response.id).toBe(`agt_${AGENT_UUID}`);
    expect(response.grants).toHaveLength(1);
    expect(response.grants[0]?.upstreamId).toBe(`up_${UPSTREAM_UUID}`);
    expect(response.grants[0]?.createdAt).toBe("2026-12-08T10:00:00.000Z");
  });

  it("gives an empty list when the agent has no grant", () => {
    const response = toAgentDetailResponse({ ...aSummary(), grants: [] });

    expect(response.grants).toEqual([]);
  });
});
