import { describe, expect, it } from "vitest";
import { InProcessUpstreamSlots } from "./in-process-upstream-slots.ts";

function taken(slots: InProcessUpstreamSlots, agentId: string): () => void {
  const release = slots.acquire(agentId);
  if (release === null) {
    throw new Error("expected a free slot");
  }
  return release;
}

describe("InProcessUpstreamSlots", () => {
  it("refuses an agent above its own limit, without touching other agents", () => {
    const slots = new InProcessUpstreamSlots({ perAgent: 2, total: 10 });
    taken(slots, "agent-a");
    taken(slots, "agent-a");

    expect(slots.acquire("agent-a")).toBeNull();
    expect(slots.acquire("agent-b")).not.toBeNull();
  });

  it("refuses every agent once the process limit is reached", () => {
    const slots = new InProcessUpstreamSlots({ perAgent: 2, total: 3 });
    taken(slots, "agent-a");
    taken(slots, "agent-a");
    const release = taken(slots, "agent-b");

    expect(slots.acquire("agent-b")).toBeNull();
    expect(slots.acquire("agent-c")).toBeNull();
    release();
    expect(slots.acquire("agent-c")).not.toBeNull();
  });

  it("gives a released slot out again", () => {
    const slots = new InProcessUpstreamSlots({ perAgent: 1, total: 1 });
    const release = taken(slots, "agent-a");

    release();

    expect(slots.acquire("agent-a")).not.toBeNull();
  });

  it("gives back exactly once when release is called twice", () => {
    const slots = new InProcessUpstreamSlots({ perAgent: 2, total: 2 });
    const first = taken(slots, "agent-a");
    taken(slots, "agent-a");

    first();
    first();

    taken(slots, "agent-a");
    expect(slots.acquire("agent-a")).toBeNull();
    expect(slots.acquire("agent-b")).toBeNull();
  });

  it("does not count a refused request", () => {
    const slots = new InProcessUpstreamSlots({ perAgent: 1, total: 2 });
    const release = taken(slots, "agent-a");
    expect(slots.acquire("agent-a")).toBeNull();

    taken(slots, "agent-b");
    release();

    expect(slots.acquire("agent-c")).not.toBeNull();
  });
});
