import { describe, expect, it } from "vitest";
import { InProcessUpstreamSlots } from "./in-process-upstream-slots.ts";

const of = (agentId: string, workspaceId = "workspace-1") => ({ agentId, workspaceId });

function taken(slots: InProcessUpstreamSlots, agentId: string, workspaceId?: string): () => void {
  const release = slots.acquire(of(agentId, workspaceId));
  if (release === null) {
    throw new Error("expected a free slot");
  }
  return release;
}

describe("InProcessUpstreamSlots", () => {
  it("refuses an agent above its own limit, without touching other agents", () => {
    const slots = new InProcessUpstreamSlots({ perAgent: 2, perWorkspace: 10, total: 10 });
    taken(slots, "agent-a");
    taken(slots, "agent-a");

    expect(slots.acquire(of("agent-a"))).toBeNull();
    expect(slots.acquire(of("agent-b"))).not.toBeNull();
  });

  it("refuses every agent once the process limit is reached", () => {
    const slots = new InProcessUpstreamSlots({ perAgent: 2, perWorkspace: 10, total: 3 });
    taken(slots, "agent-a");
    taken(slots, "agent-a");
    const release = taken(slots, "agent-b");

    expect(slots.acquire(of("agent-b"))).toBeNull();
    expect(slots.acquire(of("agent-c"))).toBeNull();
    release();
    expect(slots.acquire(of("agent-c"))).not.toBeNull();
  });

  it("one workspace cannot use up the slots of another", () => {
    const slots = new InProcessUpstreamSlots({ perAgent: 2, perWorkspace: 3, total: 10 });
    const release = taken(slots, "agent-a");
    taken(slots, "agent-a");
    taken(slots, "agent-b");

    expect(slots.acquire(of("agent-b"))).toBeNull();
    expect(slots.acquire(of("agent-c"))).toBeNull();
    expect(slots.acquire(of("agent-d", "workspace-2"))).not.toBeNull();
    release();
    expect(slots.acquire(of("agent-c"))).not.toBeNull();
  });

  it("gives a released slot out again", () => {
    const slots = new InProcessUpstreamSlots({ perAgent: 1, perWorkspace: 10, total: 1 });
    const release = taken(slots, "agent-a");

    release();

    expect(slots.acquire(of("agent-a"))).not.toBeNull();
  });

  it("gives back exactly once when release is called twice", () => {
    const slots = new InProcessUpstreamSlots({ perAgent: 2, perWorkspace: 10, total: 2 });
    const first = taken(slots, "agent-a");
    taken(slots, "agent-a");

    first();
    first();

    taken(slots, "agent-a");
    expect(slots.acquire(of("agent-a"))).toBeNull();
    expect(slots.acquire(of("agent-b"))).toBeNull();
  });

  it("does not count a refused request", () => {
    const slots = new InProcessUpstreamSlots({ perAgent: 1, perWorkspace: 10, total: 2 });
    const release = taken(slots, "agent-a");
    expect(slots.acquire(of("agent-a"))).toBeNull();

    taken(slots, "agent-b");
    release();

    expect(slots.acquire(of("agent-c"))).not.toBeNull();
  });
});
