import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { Role } from "../value-objects/role.value-object.ts";
import { WorkspaceAction } from "../value-objects/workspace-action.value-object.ts";
import { RolePermissions } from "./role-permissions.ts";
import { ROLE_VALUES } from "../enums/role.enum.ts";
import { WORKSPACE_ACTION_VALUES } from "../enums/workspace-action.enum.ts";

type Row = { owner: boolean; admin: boolean; approver: boolean; viewer: boolean };

// Written out by hand from the api.md Roles table, not derived from the implementation.
const EXPECTED: Record<string, Row> = {
  read: { owner: true, admin: true, approver: true, viewer: true },
  decide_approvals: { owner: true, admin: true, approver: true, viewer: false },
  manage_agents: { owner: true, admin: true, approver: false, viewer: false },
  manage_policies: { owner: true, admin: true, approver: false, viewer: false },
  manage_workspace: { owner: true, admin: true, approver: false, viewer: false },
  manage_members: { owner: true, admin: true, approver: false, viewer: false },
  start_audit_jobs: { owner: true, admin: true, approver: false, viewer: true },
  archive_workspace: { owner: true, admin: false, approver: false, viewer: false },
};

const CELLS = Object.entries(EXPECTED).flatMap(([action, row]) =>
  Object.entries(row).map(([role, allowed]) => ({ role, action, allowed })),
);

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

function expectRejected(fn: () => unknown): void {
  const error = thrown(fn);
  expect(error).toBeInstanceOf(DomainError);
  expect((error as DomainError).code).toBe("VF_VALIDATION_FAILED");
}

function allows(role: string, action: string): boolean {
  return new RolePermissions().allows(Role.create(role), WorkspaceAction.create(action));
}

describe("RolePermissions", () => {
  it("matches every cell of the api.md Roles table", () => {
    expect(CELLS).toHaveLength(32);
    for (const { role, action, allowed } of CELLS) {
      expect(allows(role, action), `${role} on ${action}`).toBe(allowed);
    }
  });

  it("has a table row for every action and a cell for every role", () => {
    expect(Object.keys(EXPECTED).sort()).toEqual([...WORKSPACE_ACTION_VALUES].sort());
    for (const action of WORKSPACE_ACTION_VALUES) {
      expect(Object.keys(EXPECTED[action] ?? {}).sort(), action).toEqual([...ROLE_VALUES].sort());
    }
  });

  it("denies an unknown role or action", () => {
    expectRejected(() => Role.create("superuser"));
    expectRejected(() => Role.create("__proto__"));
    expectRejected(() => WorkspaceAction.create("delete_everything"));
    expectRejected(() => WorkspaceAction.create("constructor"));
  });

  it("only the owner may archive the workspace", () => {
    expect(allows("owner", "archive_workspace")).toBe(true);
    expect(allows("admin", "archive_workspace")).toBe(false);
    expect(allows("approver", "archive_workspace")).toBe(false);
    expect(allows("viewer", "archive_workspace")).toBe(false);
  });

  it("a viewer may start audit jobs but an approver may not", () => {
    expect(allows("viewer", "start_audit_jobs")).toBe(true);
    expect(allows("approver", "start_audit_jobs")).toBe(false);
  });

  it("an approver may decide approvals but not manage members", () => {
    expect(allows("approver", "decide_approvals")).toBe(true);
    expect(allows("approver", "manage_members")).toBe(false);
  });

  it("every role may read", () => {
    for (const role of ROLE_VALUES) {
      expect(allows(role, "read"), role).toBe(true);
    }
  });
});
