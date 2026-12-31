import { describe, expect, it } from "vitest";
import { InProcessRequestLimits } from "./in-process-request-limits.ts";

const LIMITS = {
  openRequests: { perAgent: 2, perWorkspace: 3, total: 4 },
  bodyBytes: { perAgent: 60, perWorkspace: 100, total: 150 },
};
const A = { workspaceId: "workspace-1", agentId: "agent-a" };
const B = { workspaceId: "workspace-1", agentId: "agent-b" };
const OTHER = { workspaceId: "workspace-2", agentId: "agent-c" };

describe("InProcessRequestLimits", () => {
  it("limits the open requests of an agent, a workspace and the process", () => {
    const limits = new InProcessRequestLimits(LIMITS);
    const release = limits.openRequest(A);
    limits.openRequest(A);

    expect(limits.openRequest(A)).toBeNull();
    expect(limits.openRequest(B)).not.toBeNull();
    expect(limits.openRequest(B)).toBeNull();
    expect(limits.openRequest(OTHER)).not.toBeNull();
    expect(limits.openRequest(OTHER)).toBeNull();

    release?.();
    expect(limits.openRequest(OTHER)).not.toBeNull();
  });

  it("limits the body bytes of an agent, a workspace and the process", () => {
    const limits = new InProcessRequestLimits(LIMITS);
    const release = limits.receiveBody(A, 60);

    expect(limits.receiveBody(A, 1)).toBeNull();
    expect(limits.receiveBody(B, 41)).toBeNull();
    expect(limits.receiveBody(B, 40)).not.toBeNull();
    expect(limits.receiveBody(OTHER, 51)).toBeNull();
    expect(limits.receiveBody(OTHER, 50)).not.toBeNull();

    release?.();
    release?.();
    expect(limits.receiveBody(A, 61)).toBeNull();
    expect(limits.receiveBody(A, 60)).not.toBeNull();
  });

  it("counts requests and bytes apart", () => {
    const limits = new InProcessRequestLimits(LIMITS);
    limits.receiveBody(A, 60);

    expect(limits.openRequest(A)).not.toBeNull();
  });
});
