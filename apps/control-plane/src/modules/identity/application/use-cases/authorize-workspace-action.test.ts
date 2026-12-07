import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { ROLES, WORKSPACE_ACTIONS, isAllowed, type WorkspaceAction } from "../../domain/role.ts";
import { FakeMembershipReader } from "../../test/fakes/fake-membership-reader.ts";
import { RecordingSecurityEventLog } from "../../test/fakes/recording-security-event-log.ts";
import type { MembershipReader } from "../ports/membership-reader.ts";
import { AuthorizeWorkspaceAction } from "./authorize-workspace-action.ts";

function setup() {
  const memberships = new FakeMembershipReader();
  const events = new RecordingSecurityEventLog();
  const useCase = new AuthorizeWorkspaceAction({ memberships, events });

  const authorize = (action: WorkspaceAction, userId = "user-1", workspaceId = "ws-1") =>
    useCase.execute({ userId, workspaceId, action });

  return { memberships, events, authorize };
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

async function expectDomainError(promise: Promise<unknown>, code: string): Promise<DomainError> {
  const error = await rejectionOf(promise);
  expect(error).toBeInstanceOf(DomainError);
  expect((error as DomainError).code).toBe(code);
  return error as DomainError;
}

describe("AuthorizeWorkspaceAction", () => {
  it("a non-member is VF_FORBIDDEN", async () => {
    const { authorize } = setup();
    await expectDomainError(authorize("read"), "VF_FORBIDDEN");
  });

  it("a member of a different workspace only is VF_FORBIDDEN in this one", async () => {
    const { memberships, authorize } = setup();
    memberships.setRole("user-1", "ws-other", "owner");

    await expectDomainError(authorize("read", "user-1", "ws-1"), "VF_FORBIDDEN");
  });

  it("an approver cannot manage agents", async () => {
    const { memberships, authorize } = setup();
    memberships.setRole("user-1", "ws-1", "approver");

    await expectDomainError(authorize("manage_agents"), "VF_FORBIDDEN");
  });

  it("an admin can manage agents", async () => {
    const { memberships, authorize } = setup();
    memberships.setRole("user-1", "ws-1", "admin");

    await expect(authorize("manage_agents")).resolves.toEqual({ role: "admin" });
  });

  it.each(["superuser", "Owner", ""])(
    "unknown role %j is VF_FORBIDDEN and logs one unknownRoleDenied event",
    async (role) => {
      const { memberships, events, authorize } = setup();
      memberships.setRole("user-1", "ws-1", role);

      await expectDomainError(authorize("read"), "VF_FORBIDDEN");

      expect(events.events).toEqual([
        { type: "unknownRoleDenied", userId: "user-1", workspaceId: "ws-1" },
      ]);
    },
  );

  it("non-member, wrong-role and unknown-role refusals share code and message", async () => {
    const { memberships, authorize } = setup();
    memberships.setRole("user-2", "ws-1", "viewer");
    memberships.setRole("user-3", "ws-1", "superuser");

    const nonMember = await expectDomainError(authorize("manage_agents", "user-1"), "VF_FORBIDDEN");
    const wrongRole = await expectDomainError(authorize("manage_agents", "user-2"), "VF_FORBIDDEN");
    const unknownRole = await expectDomainError(
      authorize("manage_agents", "user-3"),
      "VF_FORBIDDEN",
    );

    expect(wrongRole.message).toBe(nonMember.message);
    expect(unknownRole.message).toBe(nonMember.message);
  });

  it("a viewer may start integrity checks", async () => {
    const { memberships, authorize } = setup();
    memberships.setRole("user-1", "ws-1", "viewer");

    await expect(authorize("start_integrity_checks")).resolves.toEqual({ role: "viewer" });
  });

  it("an approver may not start integrity checks", async () => {
    const { memberships, authorize } = setup();
    memberships.setRole("user-1", "ws-1", "approver");

    await expectDomainError(authorize("start_integrity_checks"), "VF_FORBIDDEN");
  });

  it("only the owner may archive the workspace", async () => {
    const { memberships, authorize } = setup();
    for (const role of ["admin", "approver", "viewer"]) {
      memberships.setRole("user-1", "ws-1", role);
      await expectDomainError(authorize("archive_workspace"), "VF_FORBIDDEN");
    }

    memberships.setRole("user-1", "ws-1", "owner");
    await expect(authorize("archive_workspace")).resolves.toEqual({ role: "owner" });
  });

  describe.each(ROLES)("role %s", (role) => {
    it.each(WORKSPACE_ACTIONS)("action %s agrees with isAllowed", async (action) => {
      const { memberships, events, authorize } = setup();
      memberships.setRole("user-1", "ws-1", role);

      if (isAllowed(role, action)) {
        await expect(authorize(action)).resolves.toEqual({ role });
      } else {
        await expectDomainError(authorize(action), "VF_FORBIDDEN");
      }
      expect(events.events).toEqual([]);
    });
  });

  it("reads the role on every call, so a role change applies immediately", async () => {
    const { memberships, authorize } = setup();
    memberships.setRole("user-1", "ws-1", "admin");
    await expect(authorize("manage_agents")).resolves.toEqual({ role: "admin" });

    memberships.setRole("user-1", "ws-1", "viewer");

    await expectDomainError(authorize("manage_agents"), "VF_FORBIDDEN");
  });

  it("a membership reader failure propagates and never allows", async () => {
    const boom = new Error("boom");
    const failing: MembershipReader = { findRole: () => Promise.reject(boom) };
    const useCase = new AuthorizeWorkspaceAction({
      memberships: failing,
      events: new RecordingSecurityEventLog(),
    });

    const error = await rejectionOf(
      useCase.execute({ userId: "user-1", workspaceId: "ws-1", action: "read" }),
    );

    expect(error).toBe(boom);
  });

  it("known-role denials and non-member denials record no events", async () => {
    const { memberships, events, authorize } = setup();
    memberships.setRole("user-2", "ws-1", "viewer");

    await expectDomainError(authorize("manage_agents", "user-1"), "VF_FORBIDDEN");
    await expectDomainError(authorize("manage_agents", "user-2"), "VF_FORBIDDEN");

    expect(events.events).toEqual([]);
  });
});
