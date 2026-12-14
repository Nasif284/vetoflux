import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryWorkspacesStore } from "../../../../../../test/fakes/workspaces/repositories/in-memory-workspaces-store.ts";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { InMemoryWorkspacesTransaction } from "../../../../../../test/fakes/workspaces/services/in-memory-workspaces-transaction.ts";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { Invite } from "../../../domain/entities/invite.entity.ts";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import { InviteRole } from "../../../domain/value-objects/invite-role.value-object.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { ListInvitesUseCase } from "./list-invites.use-case.ts";
import type { ListInvitesInput } from "../../ports/use-cases/invites/list-invites.use-case.port.ts";

const NOW = new Date("2026-12-08T10:00:00Z");
const DEFAULT_LIMIT = 50;
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-000000000001");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-000000000002");
const CALLER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const ACCEPTER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f88");

// A UUIDv7-looking id; a bigger `n` sorts later.
function inviteUuid(n: number): string {
  return `0193a5e3-7b1c-7d2e-8f3a-${n.toString(16).padStart(12, "0")}`;
}

function setup() {
  const store = new InMemoryWorkspacesStore();
  const clock = new FixedClock(NOW);
  const transaction = new InMemoryWorkspacesTransaction(store, clock);
  const listInvites = new ListInvitesUseCase({ transaction, clock });

  /** Adds an invite; ids sort by `n`. By default it is open and expires in a day. */
  function addInvite(
    n: number,
    options: {
      workspaceId?: WorkspaceId;
      role?: string;
      createdAt?: Date;
      expiresAt?: Date;
      acceptedAt?: Date | null;
    } = {},
  ): Invite {
    const acceptedAt = options.acceptedAt ?? null;
    const invite = Invite.restore({
      id: InviteId.create(inviteUuid(n)),
      workspaceId: options.workspaceId ?? WORKSPACE_ID,
      email: EmailAddress.create(`invitee${String(n)}@example.com`),
      role: InviteRole.create(options.role ?? "viewer"),
      tokenHash: TokenHash.create(new Uint8Array(32).fill(n % 256)),
      createdBy: CALLER_ID,
      createdAt: options.createdAt ?? new Date("2026-12-07T10:00:00Z"),
      expiresAt: options.expiresAt ?? new Date("2026-12-09T10:00:00Z"),
      acceptedAt,
      acceptedBy: acceptedAt === null ? null : ACCEPTER_ID,
    });
    store.invites.set(invite.id.value, invite);
    return invite;
  }

  function addInvites(count: number): void {
    for (let n = 1; n <= count; n += 1) {
      addInvite(n);
    }
  }

  async function failureOf(request: ListInvitesInput): Promise<DomainError> {
    try {
      await listInvites.execute(request);
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      return error as DomainError;
    }
    throw new Error("expected ListInvites to fail");
  }

  return { store, transaction, listInvites, addInvite, addInvites, failureOf };
}

describe("ListInvites", () => {
  it.each([
    ["zero", 0],
    ["above 100", 101],
    ["negative", -1],
    ["not a whole number", 1.5],
  ])("rejects a limit outside 1–100 or not a whole number (%s)", async (_label, limit) => {
    const { transaction, failureOf } = setup();

    const error = await failureOf({ workspaceId: WORKSPACE_ID, userId: CALLER_ID, limit });

    expect(error.code).toBe("VF_VALIDATION_FAILED");
    expect(error.details?.map((detail) => detail.field)).toContain("limit");
    expect(transaction.workspacesSeen).toEqual([]);
  });

  it.each([
    ["text", "abc"],
    ["an empty string", ""],
    ["an invite id with its inv_ prefix", `inv_${inviteUuid(1)}`],
  ])("rejects a cursor that is not an invite id (%s)", async (_label, after) => {
    const { transaction, failureOf } = setup();

    const error = await failureOf({ workspaceId: WORKSPACE_ID, userId: CALLER_ID, after });

    expect(error.code).toBe("VF_VALIDATION_FAILED");
    expect(error.details?.map((detail) => detail.field)).toContain("cursor");
    expect(transaction.workspacesSeen).toEqual([]);
  });

  it("rejects with the repository error instead of returning an empty list", async () => {
    const { transaction, listInvites, addInvites } = setup();
    addInvites(1);
    transaction.repositories.invites.failWith(new Error("db down"));

    await expect(
      listInvites.execute({ workspaceId: WORKSPACE_ID, userId: CALLER_ID }),
    ).rejects.toThrow("db down");
  });

  it("lists the open invites of this workspace only", async () => {
    const { listInvites, addInvite } = setup();
    const first = addInvite(1, { role: "admin" });
    const second = addInvite(2);
    addInvite(3, { acceptedAt: new Date("2026-12-08T09:00:00Z") });
    addInvite(4, { workspaceId: OTHER_WORKSPACE_ID });

    const result = await listInvites.execute({ workspaceId: WORKSPACE_ID, userId: CALLER_ID });

    expect(result.items.map((item) => item.id.value)).toEqual([first.id.value, second.id.value]);
    const item = result.items[0];
    expect(item?.email.value).toBe("invitee1@example.com");
    expect(item?.role.value).toBe("admin");
    expect(item?.expiresAt).toEqual(first.expiresAt);
    expect(item?.createdAt).toEqual(first.createdAt);
    expect(item?.createdBy.value).toBe(CALLER_ID.value);
    expect(item?.expired).toBe(false);
    expect(result.nextCursor).toBeNull();
  });

  it("flags expired invites with expired: true, including one at exactly expires_at, and keeps them", async () => {
    const { listInvites, addInvite } = setup();
    addInvite(1, { expiresAt: new Date(NOW.getTime() - 1000) });
    addInvite(2, { expiresAt: new Date(NOW.getTime()) });
    addInvite(3, { expiresAt: new Date(NOW.getTime() + 1000) });

    const result = await listInvites.execute({ workspaceId: WORKSPACE_ID, userId: CALLER_ID });

    expect(result.items.map((item) => [item.id.value, item.expired])).toEqual([
      [inviteUuid(1), true],
      [inviteUuid(2), true],
      [inviteUuid(3), false],
    ]);
  });

  it("pages by invite id with next_cursor null on the last page", async () => {
    const { listInvites, addInvites } = setup();
    addInvites(5);
    const base = { workspaceId: WORKSPACE_ID, userId: CALLER_ID, limit: 2 };

    const first = await listInvites.execute(base);
    expect(first.items.map((item) => item.id.value)).toEqual([inviteUuid(1), inviteUuid(2)]);
    expect(first.nextCursor).toBe(inviteUuid(2));

    const second = await listInvites.execute({ ...base, after: first.nextCursor ?? undefined });
    expect(second.items.map((item) => item.id.value)).toEqual([inviteUuid(3), inviteUuid(4)]);
    expect(second.nextCursor).toBe(inviteUuid(4));

    const last = await listInvites.execute({ ...base, after: second.nextCursor ?? undefined });
    expect(last.items.map((item) => item.id.value)).toEqual([inviteUuid(5)]);
    expect(last.nextCursor).toBeNull();
  });

  it("has no next cursor on the last page when the count is a multiple of the limit", async () => {
    const { listInvites, addInvites } = setup();
    addInvites(4);
    const base = { workspaceId: WORKSPACE_ID, userId: CALLER_ID, limit: 2 };

    const first = await listInvites.execute(base);
    const second = await listInvites.execute({ ...base, after: first.nextCursor ?? undefined });

    expect(first.nextCursor).toBe(inviteUuid(2));
    expect(second.items).toHaveLength(2);
    expect(second.nextCursor).toBeNull();
  });

  it("uses 50 as the limit when none is given", async () => {
    const { listInvites, addInvites } = setup();
    addInvites(DEFAULT_LIMIT + 1);

    const result = await listInvites.execute({ workspaceId: WORKSPACE_ID, userId: CALLER_ID });

    expect(result.items).toHaveLength(DEFAULT_LIMIT);
    expect(result.nextCursor).toBe(inviteUuid(DEFAULT_LIMIT));
  });

  it("returns items without a token hash", async () => {
    const { listInvites, addInvites } = setup();
    addInvites(2);

    const result = await listInvites.execute({ workspaceId: WORKSPACE_ID, userId: CALLER_ID });

    expect(result.items).toHaveLength(2);
    for (const item of result.items) {
      expect(Object.keys(item).sort()).toEqual(
        ["createdAt", "createdBy", "email", "expired", "expiresAt", "id", "role"].sort(),
      );
    }
    const json = JSON.stringify(result.items);
    expect(json).not.toContain("tokenHash");
    expect(json).not.toContain("token_hash");
  });

  it("runs inside asWorkspace with the given workspace and caller", async () => {
    const { transaction, listInvites, addInvites } = setup();
    addInvites(1);

    await listInvites.execute({ workspaceId: WORKSPACE_ID, userId: CALLER_ID });

    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(transaction.workspacesSeen[0]?.userId.equals(CALLER_ID)).toBe(true);
  });
});
