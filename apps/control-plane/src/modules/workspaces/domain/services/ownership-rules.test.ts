import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { Role } from "../value-objects/role.value-object.ts";
import { OwnershipRules } from "./ownership-rules.ts";

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

function expectRejected(fn: () => unknown, code: "VF_FORBIDDEN" | "VF_LAST_OWNER"): void {
  const error = thrown(fn);
  expect(error).toBeInstanceOf(DomainError);
  expect((error as DomainError).code).toBe(code);
}

function roleChange(actor: string, target: string, next: string, ownerCount: number): () => void {
  return () => {
    new OwnershipRules().checkRoleChange({
      actorRole: Role.create(actor),
      targetCurrentRole: Role.create(target),
      newRole: Role.create(next),
      ownerCount,
    });
  };
}

function removal(
  actor: string,
  target: string,
  ownerCount: number,
  actorIsTarget: boolean,
): () => void {
  return () => {
    new OwnershipRules().checkRemoval({
      actorRole: Role.create(actor),
      targetRole: Role.create(target),
      ownerCount,
      actorIsTarget,
    });
  };
}

describe("OwnershipRules.checkRoleChange", () => {
  it("refuses demoting the last owner", () => {
    expectRejected(roleChange("owner", "owner", "admin", 1), "VF_LAST_OWNER");
  });

  it("treats an owner count of zero like one and refuses demoting an owner", () => {
    expectRejected(roleChange("owner", "owner", "admin", 0), "VF_LAST_OWNER");
  });

  it("refuses an admin granting owner to an admin", () => {
    expectRejected(roleChange("admin", "admin", "owner", 1), "VF_FORBIDDEN");
  });

  it("refuses an admin promoting a viewer to owner", () => {
    expectRejected(roleChange("admin", "viewer", "owner", 1), "VF_FORBIDDEN");
  });

  it("refuses an admin demoting an owner", () => {
    expectRejected(roleChange("admin", "owner", "admin", 3), "VF_FORBIDDEN");
  });

  it("refuses an admin demoting the last owner with VF_FORBIDDEN, not VF_LAST_OWNER", () => {
    expectRejected(roleChange("admin", "owner", "viewer", 1), "VF_FORBIDDEN");
  });

  it.each(["approver", "viewer"])("refuses an %s actor changing a role", (actor) => {
    expectRejected(roleChange(actor, "viewer", "approver", 2), "VF_FORBIDDEN");
  });

  it.each(["approver", "viewer"])("refuses an %s actor touching an owner", (actor) => {
    expectRejected(roleChange(actor, "owner", "admin", 3), "VF_FORBIDDEN");
  });

  it("allows an owner to demote another owner while one owner remains", () => {
    expect(roleChange("owner", "owner", "admin", 2)).not.toThrow();
  });

  it("allows an owner to promote a viewer to owner", () => {
    expect(roleChange("owner", "viewer", "owner", 1)).not.toThrow();
  });

  it("allows a change to the same role", () => {
    expect(roleChange("admin", "viewer", "viewer", 1)).not.toThrow();
  });

  it.each([
    ["admin", "approver"],
    ["admin", "viewer"],
    ["approver", "admin"],
    ["approver", "viewer"],
    ["viewer", "admin"],
    ["viewer", "approver"],
  ])("allows an admin to change %s to %s", (from, to) => {
    expect(roleChange("admin", from, to, 1)).not.toThrow();
  });

  it("gives non-empty messages on both refusal codes", () => {
    const forbidden = thrown(roleChange("viewer", "viewer", "admin", 1)) as DomainError;
    const lastOwner = thrown(roleChange("owner", "owner", "admin", 1)) as DomainError;
    expect(forbidden.message).not.toBe("");
    expect(lastOwner.message).not.toBe("");
  });
});

describe("OwnershipRules.checkRemoval", () => {
  it("refuses removing the last owner", () => {
    expectRejected(removal("owner", "owner", 1, false), "VF_LAST_OWNER");
  });

  it("refuses the last owner removing themselves", () => {
    expectRejected(removal("owner", "owner", 1, true), "VF_LAST_OWNER");
  });

  it("refuses an owner leaving when the owner count is zero", () => {
    expectRejected(removal("owner", "owner", 0, true), "VF_LAST_OWNER");
  });

  it("refuses an admin removing an owner", () => {
    expectRejected(removal("admin", "owner", 3, false), "VF_FORBIDDEN");
  });

  it("refuses an admin removing the last owner with VF_FORBIDDEN, not VF_LAST_OWNER", () => {
    expectRejected(removal("admin", "owner", 1, false), "VF_FORBIDDEN");
  });

  it.each(["approver", "viewer"])("refuses an %s actor removing another member", (actor) => {
    expectRejected(removal(actor, "viewer", 2, false), "VF_FORBIDDEN");
  });

  it.each(["approver", "viewer"])("refuses an %s actor removing an owner", (actor) => {
    expectRejected(removal(actor, "owner", 3, false), "VF_FORBIDDEN");
  });

  it("allows an owner to remove another owner while one owner remains", () => {
    expect(removal("owner", "owner", 2, false)).not.toThrow();
  });

  it.each(["admin", "approver", "viewer"])("allows an admin to remove an %s", (target) => {
    expect(removal("admin", target, 1, false)).not.toThrow();
  });

  it.each(["admin", "approver", "viewer"])("allows an owner to remove an %s", (target) => {
    expect(removal("owner", target, 1, false)).not.toThrow();
  });

  it.each([
    ["owner", 2],
    ["admin", 1],
    ["approver", 1],
    ["viewer", 1],
  ])("allows a %s to leave the workspace (owner count %i)", (role, ownerCount) => {
    expect(removal(role, role, ownerCount, true)).not.toThrow();
  });
});
