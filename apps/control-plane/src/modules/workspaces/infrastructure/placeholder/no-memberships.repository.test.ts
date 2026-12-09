import { describe, expect, it } from "vitest";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { Membership } from "../../domain/entities/membership.entity.ts";
import { MembershipId } from "../../domain/value-objects/membership-id.value-object.ts";
import { WorkspaceId } from "../../domain/value-objects/workspace-id.value-object.ts";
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

  it("listForUser resolves an empty list for any user", async () => {
    const repository = new NoMembershipsRepository();

    const memberships = await repository.listForUser(
      UserId.create("0192f0c2-7a3e-7c1d-8f00-ba0987654321"),
      { after: null, limit: 50 },
    );

    expect(memberships).toEqual([]);
  });

  it("add refuses with VF_INTERNAL instead of pretending to save", async () => {
    const repository = new NoMembershipsRepository();
    const membership = Membership.grantOwner({
      id: MembershipId.create("0192f0c2-7a3e-7c1d-8f00-000000000001"),
      workspaceId: WorkspaceId.create("0192f0c2-7a3e-7c1d-8f00-1234567890ab"),
      userId: UserId.create("0192f0c2-7a3e-7c1d-8f00-ba0987654321"),
      now: new Date("2026-12-09T10:00:00Z"),
    });

    await expect(repository.add(membership)).rejects.toMatchObject({ code: "VF_INTERNAL" });
  });

  it("findById resolves null, so no member is ever found", async () => {
    const repository = new NoMembershipsRepository();

    const membership = await repository.findById(
      WorkspaceId.create("0192f0c2-7a3e-7c1d-8f00-1234567890ab"),
      MembershipId.create("0192f0c2-7a3e-7c1d-8f00-000000000001"),
    );

    expect(membership).toBeNull();
  });

  it("findByUser resolves null, so nobody is ever found to be a member already", async () => {
    const repository = new NoMembershipsRepository();

    const membership = await repository.findByUser(
      WorkspaceId.create("0192f0c2-7a3e-7c1d-8f00-1234567890ab"),
      UserId.create("0192f0c2-7a3e-7c1d-8f00-0000000000aa"),
    );

    expect(membership).toBeNull();
  });

  it("countOwners resolves 0, so the last-owner rule refuses every demotion", async () => {
    const repository = new NoMembershipsRepository();

    const count = await repository.countOwners(
      WorkspaceId.create("0192f0c2-7a3e-7c1d-8f00-1234567890ab"),
    );

    expect(count).toBe(0);
  });

  it("save refuses with VF_INTERNAL instead of pretending to save", async () => {
    const repository = new NoMembershipsRepository();
    const membership = Membership.grantOwner({
      id: MembershipId.create("0192f0c2-7a3e-7c1d-8f00-000000000001"),
      workspaceId: WorkspaceId.create("0192f0c2-7a3e-7c1d-8f00-1234567890ab"),
      userId: UserId.create("0192f0c2-7a3e-7c1d-8f00-ba0987654321"),
      now: new Date("2026-12-09T10:00:00Z"),
    });

    await expect(repository.save(membership)).rejects.toMatchObject({ code: "VF_INTERNAL" });
  });

  it("remove refuses with VF_INTERNAL instead of pretending to delete", async () => {
    const repository = new NoMembershipsRepository();
    const membership = Membership.grantOwner({
      id: MembershipId.create("0192f0c2-7a3e-7c1d-8f00-000000000001"),
      workspaceId: WorkspaceId.create("0192f0c2-7a3e-7c1d-8f00-1234567890ab"),
      userId: UserId.create("0192f0c2-7a3e-7c1d-8f00-ba0987654321"),
      now: new Date("2026-12-09T10:00:00Z"),
    });

    await expect(repository.remove(membership)).rejects.toMatchObject({ code: "VF_INTERNAL" });
  });
});
