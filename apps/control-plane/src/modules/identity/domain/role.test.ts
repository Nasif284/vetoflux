import { describe, expect, it } from "vitest";
import { isAllowed, ROLES, WORKSPACE_ACTIONS, type Role, type WorkspaceAction } from "./role.ts";

// Written out literally from docs/specs/s4-sign-in.md §3.2 (api.md "Roles").
// Do not derive this from role.ts: the test must catch a wrong cell in the module.
const EXPECTED: Record<WorkspaceAction, Record<Role, boolean>> = {
  read: { owner: true, admin: true, approver: true, viewer: true },
  decide_approvals: { owner: true, admin: true, approver: true, viewer: false },
  manage_agents: { owner: true, admin: true, approver: false, viewer: false },
  manage_policies: { owner: true, admin: true, approver: false, viewer: false },
  manage_settings: { owner: true, admin: true, approver: false, viewer: false },
  manage_members: { owner: true, admin: true, approver: false, viewer: false },
  start_integrity_checks: { owner: true, admin: true, approver: false, viewer: true },
  archive_workspace: { owner: true, admin: false, approver: false, viewer: false },
};

const CASES = (Object.keys(EXPECTED) as WorkspaceAction[]).flatMap((action) =>
  (Object.keys(EXPECTED[action]) as Role[]).map((role) => ({
    role,
    action,
    allowed: EXPECTED[action][role],
  })),
);

describe("role matrix", () => {
  it("has 32 expected cells in the test table", () => {
    expect(CASES).toHaveLength(32);
  });

  describe("isAllowed matches every cell of the api.md Roles table", () => {
    it.each(CASES)("$role / $action → $allowed", ({ role, action, allowed }) => {
      expect(isAllowed(role, action)).toBe(allowed);
    });
  });

  it("the test table covers exactly ROLES x WORKSPACE_ACTIONS", () => {
    expect(Object.keys(EXPECTED).sort()).toEqual([...WORKSPACE_ACTIONS].sort());
    for (const action of WORKSPACE_ACTIONS) {
      expect(Object.keys(EXPECTED[action]).sort()).toEqual([...ROLES].sort());
    }
  });

  it("isAllowed denies an unknown role", () => {
    const unknownRoles = [
      "superadmin",
      "",
      "OWNER",
      " owner",
      "__proto__",
      "constructor",
      "toString",
    ];
    for (const role of unknownRoles) {
      for (const action of WORKSPACE_ACTIONS) {
        expect(isAllowed(role, action), `${JSON.stringify(role)} / ${action}`).toBe(false);
      }
    }
  });

  it("isAllowed denies an unknown action", () => {
    const unknownActions = ["delete_everything", "", "__proto__", "constructor", "hasOwnProperty"];
    for (const action of unknownActions) {
      for (const role of ROLES) {
        expect(isAllowed(role, action), `${role} / ${JSON.stringify(action)}`).toBe(false);
      }
    }
  });

  it("viewer may start integrity checks; approver may not", () => {
    expect(isAllowed("viewer", "start_integrity_checks")).toBe(true);
    expect(isAllowed("approver", "start_integrity_checks")).toBe(false);
  });

  it("only owner may archive the workspace", () => {
    const allowedRoles = ROLES.filter((role) => isAllowed(role, "archive_workspace"));
    expect(allowedRoles).toEqual(["owner"]);
  });

  it("the matrix cannot be changed at runtime", () => {
    expect(Object.isFrozen(ROLES)).toBe(true);
    expect(Object.isFrozen(WORKSPACE_ACTIONS)).toBe(true);
  });
});
