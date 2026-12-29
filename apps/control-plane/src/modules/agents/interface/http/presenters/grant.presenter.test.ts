import { describe, expect, it } from "vitest";
import type { IGrantSummary } from "../../../application/ports/use-cases/get-agent.use-case.port.ts";
import { toGrantResponse } from "./grant.presenter.ts";

const UPSTREAM_UUID = "0193a5e2-7b1c-7d2e-8f3a-4b5c6d7e8f01";
const CREATED = new Date("2026-12-08T10:00:00Z");
const UPDATED = new Date("2026-12-09T11:30:00Z");

const PUBLIC_KEYS = [
  "allowedModels",
  "allowedToolNames",
  "createdAt",
  "maxOutputTokens",
  "toolScope",
  "updatedAt",
  "upstreamId",
  "upstreamName",
];

function aSummary(overrides: Partial<IGrantSummary> = {}): IGrantSummary {
  return {
    upstreamId: UPSTREAM_UUID,
    upstreamName: "github-mcp",
    toolScope: "listed",
    allowedToolNames: ["search", "read_file"],
    allowedModels: ["gpt-4o"],
    maxOutputTokens: 2048,
    createdAt: CREATED,
    updatedAt: UPDATED,
    ...overrides,
  };
}

describe("toGrantResponse", () => {
  it("lists exactly the public fields", () => {
    expect(Object.keys(toGrantResponse(aSummary())).sort()).toEqual(PUBLIC_KEYS);
  });

  it("gives the upstream id as up_ plus the dashed UUID", () => {
    expect(toGrantResponse(aSummary()).upstreamId).toBe(`up_${UPSTREAM_UUID}`);
  });

  it("gives dates as ISO strings", () => {
    const response = toGrantResponse(aSummary());

    expect(response.createdAt).toBe("2026-12-08T10:00:00.000Z");
    expect(response.updatedAt).toBe("2026-12-09T11:30:00.000Z");
  });

  it("passes the other fields through", () => {
    expect(toGrantResponse(aSummary())).toMatchObject({
      upstreamName: "github-mcp",
      toolScope: "listed",
      allowedToolNames: ["search", "read_file"],
      allowedModels: ["gpt-4o"],
      maxOutputTokens: 2048,
    });
  });

  it("keeps a missing output cap as null and empty lists as empty", () => {
    const response = toGrantResponse(
      aSummary({
        toolScope: "all",
        allowedToolNames: [],
        allowedModels: [],
        maxOutputTokens: null,
      }),
    );

    expect(response.maxOutputTokens).toBeNull();
    expect(response.allowedToolNames).toEqual([]);
    expect(response.allowedModels).toEqual([]);
  });
});
