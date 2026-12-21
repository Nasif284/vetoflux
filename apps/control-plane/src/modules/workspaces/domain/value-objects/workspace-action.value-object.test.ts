import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { WorkspaceAction } from "./workspace-action.value-object.ts";
import { WORKSPACE_ACTION_VALUES } from "../../../../shared/domain/enums/workspace-action.enum.ts";

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

function expectRejected(fn: () => unknown, field: string): void {
  const error = thrown(fn);
  expect(error).toBeInstanceOf(DomainError);
  const domainError = error as DomainError;
  expect(domainError.code).toBe("VF_VALIDATION_FAILED");
  expect(domainError.details?.map((d) => d.field)).toEqual([field]);
}

describe("WorkspaceAction", () => {
  it("lists exactly the eight actions", () => {
    expect([...WORKSPACE_ACTION_VALUES]).toEqual([
      "read",
      "decide_approvals",
      "manage_agents",
      "manage_policies",
      "manage_workspace",
      "manage_members",
      "start_audit_jobs",
      "archive_workspace",
    ]);
  });

  it.each([
    "read",
    "decide_approvals",
    "manage_agents",
    "manage_policies",
    "manage_workspace",
    "manage_members",
    "start_audit_jobs",
    "archive_workspace",
  ])("accepts %s", (name) => {
    expect(WorkspaceAction.create(name).value).toBe(name);
  });

  it.each(["__proto__", "constructor", "toString", "hasOwnProperty"])(
    "rejects the object property name %s",
    (name) => {
      expectRejected(() => WorkspaceAction.create(name), "action");
    },
  );

  it("rejects an empty string", () => {
    expectRejected(() => WorkspaceAction.create(""), "action");
  });

  it.each(["READ", "Manage_Agents"])("rejects the uppercase form %s", (name) => {
    expectRejected(() => WorkspaceAction.create(name), "action");
  });

  it("rejects an unknown action", () => {
    expectRejected(() => WorkspaceAction.create("delete_everything"), "action");
  });

  it("rejects a valid action with surrounding spaces", () => {
    expectRejected(() => WorkspaceAction.create(" read "), "action");
  });

  it("equals another instance with the same value", () => {
    expect(WorkspaceAction.create("read").equals(WorkspaceAction.create("read"))).toBe(true);
  });

  it("does not equal an instance with a different value", () => {
    expect(WorkspaceAction.create("read").equals(WorkspaceAction.create("manage_agents"))).toBe(
      false,
    );
  });
});
