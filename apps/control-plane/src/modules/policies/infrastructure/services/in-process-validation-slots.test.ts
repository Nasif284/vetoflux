import { describe, expect, it } from "vitest";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { InProcessValidationSlots } from "./in-process-validation-slots.ts";

const LIMITS = { perWorkspace: 1, perUser: 2, total: 4 };

function caller(workspace: number, user: number) {
  return {
    workspaceId: WorkspaceId.create(`0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f0${String(workspace)}`),
    userId: UserId.create(`0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e9f0${String(user)}`),
  };
}

function taken(slots: InProcessValidationSlots, workspace: number, user: number): () => void {
  const release = slots.acquire(caller(workspace, user));
  if (release === null) {
    throw new Error("expected a free slot");
  }
  return release;
}

describe("InProcessValidationSlots", () => {
  it("allows one validation at a time in a workspace, whoever asks", () => {
    const slots = new InProcessValidationSlots(LIMITS);
    const release = taken(slots, 1, 1);

    expect(slots.acquire(caller(1, 1))).toBeNull();
    expect(slots.acquire(caller(1, 2))).toBeNull();
    release();
    expect(slots.acquire(caller(1, 2))).not.toBeNull();
  });

  it("gives one user two workspaces at once, and leaves the other slots to others", () => {
    const slots = new InProcessValidationSlots(LIMITS);
    const release = taken(slots, 1, 1);
    taken(slots, 2, 1);

    expect(slots.acquire(caller(3, 1))).toBeNull();
    taken(slots, 3, 2);
    release();
    expect(slots.acquire(caller(4, 1))).not.toBeNull();
  });

  it("refuses the fifth validation at once in the process", () => {
    const slots = new InProcessValidationSlots(LIMITS);
    const release = taken(slots, 1, 1);
    taken(slots, 2, 2);
    taken(slots, 3, 3);
    taken(slots, 4, 4);

    expect(slots.acquire(caller(5, 5))).toBeNull();
    release();
    expect(slots.acquire(caller(5, 5))).not.toBeNull();
  });

  it("frees only its own slot, however often it is released", () => {
    const slots = new InProcessValidationSlots(LIMITS);
    const release = taken(slots, 1, 1);
    release();
    taken(slots, 1, 2);
    taken(slots, 2, 2);
    taken(slots, 3, 3);
    taken(slots, 4, 4);
    release();

    expect(slots.acquire(caller(1, 3))).toBeNull();
    expect(slots.acquire(caller(5, 5))).toBeNull();
  });

  it("takes nothing when it refuses", () => {
    const slots = new InProcessValidationSlots(LIMITS);
    const release = taken(slots, 1, 1);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(slots.acquire(caller(1, 2))).toBeNull();
    }
    release();

    for (const workspace of [1, 2, 3, 4]) {
      taken(slots, workspace, workspace);
    }
  });
});
