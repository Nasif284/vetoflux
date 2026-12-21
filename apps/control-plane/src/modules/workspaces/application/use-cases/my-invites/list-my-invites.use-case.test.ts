import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { FakeOpaqueTokenFactory } from "../../../../../../test/fakes/shared/services/fake-opaque-token-factory.ts";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { InMemoryWorkspacesStore } from "../../../../../../test/fakes/workspaces/repositories/in-memory-workspaces-store.ts";
import { InMemoryWorkspacesTransaction } from "../../../../../../test/fakes/workspaces/services/in-memory-workspaces-transaction.ts";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { Invite } from "../../../domain/entities/invite.entity.ts";
import { Workspace } from "../../../domain/entities/workspace.entity.ts";
import { Membership } from "../../../domain/entities/membership.entity.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../../domain/value-objects/role.value-object.ts";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import { InviteRole } from "../../../domain/value-objects/invite-role.value-object.ts";
import { TimeZone } from "../../../domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../domain/value-objects/workspace-slug.value-object.ts";
import { ListMyInvitesUseCase } from "./list-my-invites.use-case.ts";
import type { ListMyInvitesInput } from "../../ports/use-cases/my-invites/list-my-invites.use-case.port.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const NOW = new Date("2026-12-09T08:30:00Z");
const FUTURE = new Date("2026-12-15T10:00:00Z");
const CALLER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const INVITER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f88");
const GHOST_INVITER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f99");
const OTHER_USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8faa");
const CALLER_EMAIL = "invitee@example.com";
const OTHER_EMAIL = "someone-else@example.com";

function uuidFor(prefix: string, n: number): string {
  return `${prefix}-7b1c-7d2e-8f3a-${n.toString(16).padStart(12, "0")}`;
}

function setup() {
  const store = new InMemoryWorkspacesStore();
  const clock = new FixedClock(NOW);
  const transaction = new InMemoryWorkspacesTransaction(store, clock);
  const tokens = new FakeOpaqueTokenFactory();
  const listMyInvites = new ListMyInvitesUseCase({ transaction });
  transaction.repositories.myInvites.addProfile({
    userId: CALLER_ID,
    email: EmailAddress.create(CALLER_EMAIL),
    displayName: "Caller",
  });
  transaction.repositories.myInvites.addProfile({
    userId: INVITER_ID,
    email: EmailAddress.create("inviter@example.com"),
    displayName: "Ines\u202E\nInviter",
  });

  function addWorkspace(
    n: number,
    name: string,
    status: "active" | "suspended" | "archived" = "active",
  ): WorkspaceId {
    const id = WorkspaceId.create(uuidFor("0193a5e0", n));
    const created = Workspace.create({
      id,
      slug: WorkspaceSlug.create(`team-${String(n)}`),
      name: WorkspaceName.create("Placeholder"),
      timeZone: TimeZone.create("UTC"),
      createdBy: INVITER_ID,
      now: T0,
    });
    const workspace = Workspace.restore({
      id: created.id,
      slug: created.slug,
      name: WorkspaceName.create(name),
      timeZone: created.timeZone,
      status,
      failModeWriteTools: created.failModeWriteTools,
      failModeReadTools: created.failModeReadTools,
      auditRetentionClass: created.auditRetentionClass,
      dailyBudgetMicros: created.dailyBudgetMicros,
      restoreLlmReplies: created.restoreLlmReplies,
      configVersion: created.configVersion,
      createdBy: created.createdBy,
      createdAt: created.createdAt,
      archivedAt: status === "archived" ? T0 : null,
      version: created.version,
    });
    store.workspaces.set(workspace.id.value, workspace);
    // The inviter created the workspace and is its owner, so the invites name them.
    const owner = Membership.restore({
      id: MembershipId.create(uuidFor("0193a5e1", n)),
      workspaceId: id,
      userId: INVITER_ID,
      role: Role.create("owner"),
      invitedBy: null,
      createdAt: T0,
      updatedAt: T0,
      version: 1,
    });
    store.memberships.set(owner.id.value, owner);
    return id;
  }

  function addInvite(
    n: number,
    workspaceId: WorkspaceId,
    options: {
      email?: string;
      role?: string;
      expiresAt?: Date;
      accepted?: boolean;
      createdBy?: UserId;
    } = {},
  ): InviteId {
    const id = InviteId.create(uuidFor("0193a5e3", n));
    const accepted = options.accepted === true;
    const invite = Invite.restore({
      id,
      workspaceId,
      email: EmailAddress.create(options.email ?? CALLER_EMAIL),
      role: InviteRole.create(options.role ?? "viewer"),
      tokenHash: tokens.create().hash,
      createdBy: options.createdBy ?? INVITER_ID,
      createdAt: T0,
      expiresAt: options.expiresAt ?? FUTURE,
      acceptedAt: accepted ? T0 : null,
      acceptedBy: accepted ? OTHER_USER_ID : null,
    });
    store.invites.set(id.value, invite);
    return id;
  }

  async function failureOf(request: ListMyInvitesInput): Promise<DomainError> {
    try {
      await listMyInvites.execute(request);
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      return error as DomainError;
    }
    throw new Error("expected ListMyInvites to fail");
  }

  return { store, transaction, listMyInvites, addWorkspace, addInvite, failureOf };
}

describe("ListMyInvites", () => {
  it.each([
    ["page 0", { page: 0 }],
    ["limit 101", { limit: 101 }],
  ])("rejects page 0 and limit 101 before any I/O", async (_label, paging) => {
    const { transaction, failureOf } = setup();

    const error = await failureOf({ userId: CALLER_ID, ...paging });

    expect(error.code).toBe("VF_VALIDATION_FAILED");
    expect(transaction.usersSeen).toEqual([]);
  });

  it("lists only open, unexpired invites for the caller's email, with cleaned names", async () => {
    const { transaction, listMyInvites, addWorkspace, addInvite } = setup();
    const acme = addWorkspace(1, "Acme\u202ECorp");
    const beta = addWorkspace(2, "Beta");
    const suspended = addWorkspace(3, "Suspended Inc", "suspended");
    const justBefore = new Date(NOW.getTime() + 1000);
    const later = new Date("2026-12-20T10:00:00Z");
    // Added out of id order on purpose: the list must come back ordered by invite id.
    const ghost = addInvite(7, beta, {
      createdBy: GHOST_INVITER_ID,
      role: "admin",
      expiresAt: later,
    });
    const first = addInvite(2, acme, { role: "approver", expiresAt: justBefore });
    addInvite(1, acme, { email: OTHER_EMAIL });
    addInvite(3, acme, { accepted: true });
    addInvite(4, acme, { expiresAt: new Date("2026-12-08T08:30:00Z") });
    addInvite(5, acme, { expiresAt: NOW });
    addInvite(6, suspended);

    const result = await listMyInvites.execute({ userId: CALLER_ID });

    expect(result).toEqual({
      items: [
        {
          inviteId: first,
          workspaceName: "Acme Corp",
          inviterDisplayName: "Ines Inviter",
          role: InviteRole.create("approver"),
          expiresAt: justBefore,
        },
        {
          inviteId: ghost,
          workspaceName: "Beta",
          inviterDisplayName: null,
          role: InviteRole.create("admin"),
          expiresAt: later,
        },
      ],
      page: 1,
      limit: 50,
      totalItems: 2,
      totalPages: 1,
    });
    expect(transaction.usersSeen).toHaveLength(1);
    expect(transaction.usersSeen[0]?.equals(CALLER_ID)).toBe(true);
  });
});
