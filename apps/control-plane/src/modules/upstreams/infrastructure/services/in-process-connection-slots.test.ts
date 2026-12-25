import { describe, expect, it } from "vitest";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { InProcessConnectionSlots } from "./in-process-connection-slots.ts";

const LIMITS = { perWorkspace: 1, perUser: 2, total: 3 };

function caller(workspace: number, user: number) {
  return {
    workspaceId: WorkspaceId.create(`0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f0${String(workspace)}`),
    userId: UserId.create(`0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e9f0${String(user)}`),
  };
}

function taken(slots: InProcessConnectionSlots, workspace: number, user: number): () => void {
  const release = slots.acquire(caller(workspace, user));
  if (release === null) {
    throw new Error("expected a free slot");
  }
  return release;
}

describe("InProcessConnectionSlots", () => {
  it("allows one call at a time in a workspace, whoever makes it", () => {
    const slots = new InProcessConnectionSlots(LIMITS);
    const release = taken(slots, 1, 1);

    expect(slots.acquire(caller(1, 2))).toBeNull();
    release();
    expect(slots.acquire(caller(1, 2))).not.toBeNull();
  });

  it("allows a user two calls at a time over all workspaces", () => {
    const slots = new InProcessConnectionSlots(LIMITS);
    const release = taken(slots, 1, 1);
    taken(slots, 2, 1);

    expect(slots.acquire(caller(3, 1))).toBeNull();
    release();
    expect(slots.acquire(caller(3, 1))).not.toBeNull();
  });

  it("allows no more calls than the total", () => {
    const slots = new InProcessConnectionSlots(LIMITS);
    const release = taken(slots, 1, 1);
    taken(slots, 2, 2);
    taken(slots, 3, 3);

    expect(slots.acquire(caller(4, 4))).toBeNull();
    release();
    expect(slots.acquire(caller(4, 4))).not.toBeNull();
  });

  it("frees a slot once, however often it is released", () => {
    const slots = new InProcessConnectionSlots(LIMITS);
    const release = taken(slots, 1, 1);
    release();
    taken(slots, 1, 2);
    release();

    expect(slots.acquire(caller(1, 3))).toBeNull();
  });

  it("takes nothing when it refuses", () => {
    const slots = new InProcessConnectionSlots(LIMITS);
    const release = taken(slots, 1, 1);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(slots.acquire(caller(1, 2))).toBeNull();
    }
    release();

    taken(slots, 1, 2);
    taken(slots, 2, 2);
  });
});
