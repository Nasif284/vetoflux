import { describe, expect, it } from "vitest";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { NoMembershipsRepository } from "./no-memberships.repository.ts";

describe("NoMembershipsRepository", () => {
  it("findRole resolves null for any workspace and user", async () => {
    const repository = new NoMembershipsRepository();

    const role = await repository.findRole(
      "0192f0c2-7a3e-7c1d-8f00-1234567890ab",
      UserId.create("0192f0c2-7a3e-7c1d-8f00-ba0987654321"),
    );

    expect(role).toBeNull();
  });
});
