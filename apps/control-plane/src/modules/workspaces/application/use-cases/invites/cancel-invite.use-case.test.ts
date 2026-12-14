import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { InMemoryWorkspacesStore } from "../../../../../../test/fakes/workspaces/repositories/in-memory-workspaces-store.ts";
import { InMemoryWorkspacesTransaction } from "../../../../../../test/fakes/workspaces/services/in-memory-workspaces-transaction.ts";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { Invite } from "../../../domain/entities/invite.entity.ts";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import { InviteRole } from "../../../domain/value-objects/invite-role.value-object.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { CancelInviteUseCase } from "./cancel-invite.use-case.ts";
import type { CancelInviteInput } from "../../ports/use-cases/invites/cancel-invite.use-case.port.ts";

const NOW = new Date("2026-12-09T08:30:00Z");
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-000000000001");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-000000000002");
const CALLER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const ACCEPTER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f88");
const IP = "203.0.113.7";

function inviteUuid(n: number): string {
  return `0193a5e3-7b1c-7d2e-8f3a-${n.toString(16).padStart(12, "0")}`;
}

function setup() {
  const store = new InMemoryWorkspacesStore();
  const clock = new FixedClock(NOW);
  const transaction = new InMemoryWorkspacesTransaction(store, clock);
  const cancelInvite = new CancelInviteUseCase({ transaction, clock });

  /** By default the invite is open and expires in a day. */
  function addInvite(
    n: number,
    options: { workspaceId?: WorkspaceId; expiresAt?: Date; acceptedAt?: Date | null } = {},
  ): Invite {
    const acceptedAt = options.acceptedAt ?? null;
    const invite = Invite.restore({
      id: InviteId.create(inviteUuid(n)),
      workspaceId: options.workspaceId ?? WORKSPACE_ID,
      email: EmailAddress.create(`invitee${String(n)}@example.com`),
      role: InviteRole.create("viewer"),
      tokenHash: TokenHash.create(new Uint8Array(32).fill(n % 256)),
      createdBy: CALLER_ID,
      createdAt: new Date("2026-12-07T10:00:00Z"),
      expiresAt: options.expiresAt ?? new Date("2026-12-10T10:00:00Z"),
      acceptedAt,
      acceptedBy: acceptedAt === null ? null : ACCEPTER_ID,
    });
    store.invites.set(invite.id.value, invite);
    return invite;
  }

  function requestFor(
    inviteId: string,
    overrides: Partial<CancelInviteInput> = {},
  ): CancelInviteInput {
    return { workspaceId: WORKSPACE_ID, userId: CALLER_ID, inviteId, ip: IP, ...overrides };
  }

  async function failureOf(request: CancelInviteInput): Promise<DomainError> {
    try {
      await cancelInvite.execute(request);
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      return error as DomainError;
    }
    throw new Error("expected CancelInvite to fail");
  }

  return { store, transaction, cancelInvite, addInvite, requestFor, failureOf };
}

describe("CancelInvite", () => {
  it.each([
    ["text", "not-a-uuid"],
    ["an invite id with its inv_ prefix", `inv_${inviteUuid(1)}`],
  ])("fails with VF_NOT_FOUND for an invite id that is not a UUID (%s)", async (_label, id) => {
    const { store, transaction, addInvite, requestFor, failureOf } = setup();
    addInvite(1);
    const before = store.snapshot();

    const error = await failureOf(requestFor(id));

    expect(error.code).toBe("VF_NOT_FOUND");
    expect(transaction.workspacesSeen).toEqual([]);
    expect(store.snapshot()).toEqual(before);
  });

  it("fails with VF_NOT_FOUND for an invite of another workspace and for an unknown id", async () => {
    const { store, addInvite, requestFor, failureOf } = setup();
    const foreign = addInvite(1, { workspaceId: OTHER_WORKSPACE_ID });
    const before = store.snapshot();

    const foreignError = await failureOf(requestFor(foreign.id.value));
    const missingError = await failureOf(requestFor(inviteUuid(500)));

    expect(foreignError.code).toBe("VF_NOT_FOUND");
    expect(missingError.code).toBe("VF_NOT_FOUND");
    expect(store.invites.get(foreign.id.value)).toBe(foreign);
    expect(store.snapshot()).toEqual(before);
  });

  it("fails with VF_CONFLICT for an accepted invite, and changes nothing", async () => {
    const { store, addInvite, requestFor, failureOf } = setup();
    const accepted = addInvite(1, { acceptedAt: new Date("2026-12-08T09:00:00Z") });
    const before = store.snapshot();

    const error = await failureOf(requestFor(accepted.id.value));

    expect(error.code).toBe("VF_CONFLICT");
    expect(store.snapshot()).toEqual(before);
    expect(store.configChanges).toEqual([]);
  });

  it("keeps the invite when the event cannot be recorded", async () => {
    const { store, transaction, cancelInvite, addInvite, requestFor } = setup();
    const invite = addInvite(1);
    const before = store.snapshot();
    transaction.repositories.configChanges.failWith(new Error("db down"));

    await expect(cancelInvite.execute(requestFor(invite.id.value))).rejects.toThrow("db down");

    expect(store.snapshot()).toEqual(before);
    expect(store.invites.has(invite.id.value)).toBe(true);
  });

  it("deletes the invite and records membership.invite_cancelled without the email", async () => {
    const { store, cancelInvite, addInvite, requestFor } = setup();
    const target = addInvite(1);
    const bystander = addInvite(2);

    await expect(cancelInvite.execute(requestFor(target.id.value))).resolves.toBeUndefined();

    expect(store.invites.has(target.id.value)).toBe(false);
    expect(store.invites.has(bystander.id.value)).toBe(true);
    expect(store.configChanges).toHaveLength(1);
    const change = store.configChanges[0];
    expect(change?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(change?.eventType).toBe("membership.invite_cancelled");
    expect(change?.entityType).toBe("invite");
    expect(change?.entityId).toBe(target.id.value);
    expect(change?.actorUserId?.equals(CALLER_ID)).toBe(true);
    expect(change?.actorIp).toBe(IP);
    expect(change?.changedFields).toEqual([]);
    expect(change?.occurredAt).toEqual(NOW);
    // Security: the audit event carries no personal data.
    const json = JSON.stringify(change);
    expect(json).not.toContain("invitee1@example.com");
    expect(json).not.toContain("@");
  });

  it("cancels an expired invite", async () => {
    const { store, cancelInvite, addInvite, requestFor } = setup();
    const expired = addInvite(1, { expiresAt: new Date(NOW.getTime() - 1000) });

    await cancelInvite.execute(requestFor(expired.id.value));

    expect(store.invites.has(expired.id.value)).toBe(false);
    expect(store.configChanges).toHaveLength(1);
  });

  it("runs inside asWorkspace with the given workspace and caller", async () => {
    const { transaction, cancelInvite, addInvite, requestFor } = setup();
    const invite = addInvite(1);

    await cancelInvite.execute(requestFor(invite.id.value));

    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(transaction.workspacesSeen[0]?.userId.equals(CALLER_ID)).toBe(true);
  });
});
