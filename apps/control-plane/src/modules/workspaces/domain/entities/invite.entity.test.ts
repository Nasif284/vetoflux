import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { InviteId } from "../value-objects/invite-id.value-object.ts";
import { InviteRole } from "../value-objects/invite-role.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { INVITE_LIFETIME_DAYS, Invite } from "./invite.entity.ts";

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

function expectDomainError(fn: () => unknown, code: string): DomainError {
  const error = thrown(fn);
  expect(error).toBeInstanceOf(DomainError);
  expect((error as DomainError).code).toBe(code);
  return error as DomainError;
}

const T0 = new Date("2026-12-08T10:00:00Z");
const DAY_MS = 24 * 60 * 60 * 1000;
const EXPIRES_AT = new Date(T0.getTime() + 7 * DAY_MS);
const ADA = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f91");
const OTHER_USER = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f94");
const ADMIN = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f93");

function hashBytes(): Uint8Array {
  return new Uint8Array(32).fill(7);
}

function issueInput() {
  return {
    id: InviteId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f95"),
    workspaceId: WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90"),
    email: EmailAddress.create("ada@example.com"),
    role: InviteRole.create("approver"),
    tokenHash: TokenHash.create(hashBytes()),
    createdBy: ADMIN,
    now: T0,
  };
}

function restoreInput() {
  return {
    id: InviteId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f95"),
    workspaceId: WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90"),
    email: EmailAddress.create("ada@example.com"),
    role: InviteRole.create("viewer"),
    tokenHash: TokenHash.create(hashBytes()),
    createdBy: ADMIN,
    createdAt: new Date("2026-12-01T08:00:00Z"),
    expiresAt: new Date("2026-12-08T08:00:00Z"),
    acceptedAt: null as Date | null,
    acceptedBy: null as UserId | null,
  };
}

function openInvite(): Invite {
  return Invite.issue(issueInput());
}

function acceptInput(overrides: { userId?: UserId; userEmail?: string; now?: Date } = {}) {
  return {
    userId: overrides.userId ?? ADA,
    userEmail: EmailAddress.create(overrides.userEmail ?? "ada@example.com"),
    now: overrides.now ?? new Date(T0.getTime() + DAY_MS),
  };
}

describe("Invite", () => {
  it("lives for seven days", () => {
    expect(INVITE_LIFETIME_DAYS).toBe(7);
  });

  describe("issue", () => {
    it("creates an open invite that expires seven days after it was made", () => {
      const input = issueInput();
      const invite = Invite.issue(input);
      expect(invite.id.value).toBe("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f95");
      expect(invite.workspaceId.value).toBe("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90");
      expect(invite.email.value).toBe("ada@example.com");
      expect(invite.role.value).toBe("approver");
      expect(invite.tokenHash.toBytes()).toEqual(hashBytes());
      expect(invite.createdBy.equals(ADMIN)).toBe(true);
      expect(invite.createdAt.toISOString()).toBe(T0.toISOString());
      expect(invite.expiresAt.toISOString()).toBe(EXPIRES_AT.toISOString());
      expect(invite.acceptedAt).toBeNull();
      expect(invite.acceptedBy).toBeNull();
      expect(invite.isAccepted()).toBe(false);
    });

    it("does not keep a reference to the date it was issued with", () => {
      const now = new Date("2026-12-08T10:00:00Z");
      const invite = Invite.issue({ ...issueInput(), now });
      now.setFullYear(1999);
      expect(invite.createdAt.toISOString()).toBe(T0.toISOString());
      expect(invite.expiresAt.toISOString()).toBe(EXPIRES_AT.toISOString());
    });
  });

  describe("restore", () => {
    it("keeps every stored field of an open invite", () => {
      const input = restoreInput();
      const invite = Invite.restore(input);
      expect(invite.id.equals(input.id)).toBe(true);
      expect(invite.workspaceId.equals(input.workspaceId)).toBe(true);
      expect(invite.email.value).toBe("ada@example.com");
      expect(invite.role.value).toBe("viewer");
      expect(invite.tokenHash.toBytes()).toEqual(hashBytes());
      expect(invite.createdBy.equals(ADMIN)).toBe(true);
      expect(invite.createdAt.toISOString()).toBe("2026-12-01T08:00:00.000Z");
      expect(invite.expiresAt.toISOString()).toBe("2026-12-08T08:00:00.000Z");
      expect(invite.acceptedAt).toBeNull();
      expect(invite.acceptedBy).toBeNull();
      expect(invite.isAccepted()).toBe(false);
    });

    it("keeps who accepted the invite and when", () => {
      const invite = Invite.restore({
        ...restoreInput(),
        acceptedAt: new Date("2026-12-02T09:00:00Z"),
        acceptedBy: ADA,
      });
      expect(invite.acceptedAt?.toISOString()).toBe("2026-12-02T09:00:00.000Z");
      expect(invite.acceptedBy?.equals(ADA)).toBe(true);
      expect(invite.isAccepted()).toBe(true);
    });

    it("does not keep references to the dates it is given", () => {
      const input = {
        ...restoreInput(),
        acceptedAt: new Date("2026-12-02T09:00:00Z"),
        acceptedBy: ADA,
      };
      const invite = Invite.restore(input);
      input.createdAt.setFullYear(1999);
      input.expiresAt.setFullYear(1999);
      input.acceptedAt.setFullYear(1999);
      expect(invite.createdAt.toISOString()).toBe("2026-12-01T08:00:00.000Z");
      expect(invite.expiresAt.toISOString()).toBe("2026-12-08T08:00:00.000Z");
      expect(invite.acceptedAt?.toISOString()).toBe("2026-12-02T09:00:00.000Z");
    });
  });

  it("date getters return copies that callers cannot use to change state", () => {
    const invite = openInvite();
    invite.accept(acceptInput());
    invite.createdAt.setFullYear(1999);
    invite.expiresAt.setFullYear(1999);
    invite.acceptedAt?.setFullYear(1999);
    expect(invite.createdAt.toISOString()).toBe(T0.toISOString());
    expect(invite.expiresAt.toISOString()).toBe(EXPIRES_AT.toISOString());
    expect(invite.acceptedAt?.toISOString()).toBe(new Date(T0.getTime() + DAY_MS).toISOString());
  });

  describe("isExpiredAt", () => {
    it("is false one millisecond before the expiry time", () => {
      expect(openInvite().isExpiredAt(new Date(EXPIRES_AT.getTime() - 1))).toBe(false);
    });

    it("is true at exactly the expiry time", () => {
      expect(openInvite().isExpiredAt(EXPIRES_AT)).toBe(true);
    });

    it("is true after the expiry time", () => {
      expect(openInvite().isExpiredAt(new Date(EXPIRES_AT.getTime() + 1))).toBe(true);
    });
  });

  describe("accept", () => {
    it("records who accepted and when", () => {
      const invite = openInvite();
      const now = new Date(T0.getTime() + DAY_MS);
      invite.accept(acceptInput({ now }));
      expect(invite.isAccepted()).toBe(true);
      expect(invite.acceptedAt?.toISOString()).toBe(now.toISOString());
      expect(invite.acceptedBy?.equals(ADA)).toBe(true);
    });

    it("accepts when the signed-in email differs only in case", () => {
      const invite = openInvite();
      invite.accept(acceptInput({ userEmail: "ADA@Example.com" }));
      expect(invite.isAccepted()).toBe(true);
    });

    it("accepts one millisecond before the expiry time", () => {
      const invite = openInvite();
      invite.accept(acceptInput({ now: new Date(EXPIRES_AT.getTime() - 1) }));
      expect(invite.isAccepted()).toBe(true);
    });

    it("does not keep a reference to the date it is given", () => {
      const invite = openInvite();
      const now = new Date(T0.getTime() + DAY_MS);
      invite.accept(acceptInput({ now }));
      now.setFullYear(1999);
      expect(invite.acceptedAt?.toISOString()).toBe(new Date(T0.getTime() + DAY_MS).toISOString());
    });

    it("refuses a second accept with VF_TOKEN_INVALID", () => {
      const invite = openInvite();
      invite.accept(acceptInput());
      expectDomainError(() => {
        invite.accept(acceptInput());
      }, "VF_TOKEN_INVALID");
    });

    it("keeps the first acceptance when a second user tries to accept", () => {
      const invite = openInvite();
      const first = new Date(T0.getTime() + DAY_MS);
      invite.accept(acceptInput({ now: first }));
      expectDomainError(() => {
        invite.accept(acceptInput({ userId: OTHER_USER, now: new Date(first.getTime() + 1000) }));
      }, "VF_TOKEN_INVALID");
      expect(invite.acceptedAt?.toISOString()).toBe(first.toISOString());
      expect(invite.acceptedBy?.equals(ADA)).toBe(true);
    });

    it("reports an already accepted invite as VF_TOKEN_INVALID even when it has also expired", () => {
      const invite = openInvite();
      invite.accept(acceptInput());
      expectDomainError(() => {
        invite.accept(acceptInput({ now: new Date(EXPIRES_AT.getTime() + DAY_MS) }));
      }, "VF_TOKEN_INVALID");
    });

    it("refuses an expired invite with VF_INVITE_EXPIRED at exactly the expiry time", () => {
      const invite = openInvite();
      expectDomainError(() => {
        invite.accept(acceptInput({ now: EXPIRES_AT }));
      }, "VF_INVITE_EXPIRED");
      expect(invite.isAccepted()).toBe(false);
    });

    it("refuses an expired invite with VF_INVITE_EXPIRED after the expiry time", () => {
      const invite = openInvite();
      expectDomainError(() => {
        invite.accept(acceptInput({ now: new Date(EXPIRES_AT.getTime() + DAY_MS) }));
      }, "VF_INVITE_EXPIRED");
    });

    it("refuses an expired invite before checking the email", () => {
      const invite = openInvite();
      expectDomainError(() => {
        invite.accept(acceptInput({ userEmail: "mallory@example.com", now: EXPIRES_AT }));
      }, "VF_INVITE_EXPIRED");
    });

    it("refuses a different email with VF_FORBIDDEN", () => {
      const invite = openInvite();
      expectDomainError(() => {
        invite.accept(acceptInput({ userId: OTHER_USER, userEmail: "mallory@example.com" }));
      }, "VF_FORBIDDEN");
      expect(invite.isAccepted()).toBe(false);
    });

    it("does not reveal the invited address in the error message", () => {
      const invite = openInvite();
      const error = expectDomainError(() => {
        invite.accept(acceptInput({ userId: OTHER_USER, userEmail: "mallory@example.com" }));
      }, "VF_FORBIDDEN");
      const message = error.message.toLowerCase();
      expect(message).not.toContain("ada@example.com");
      expect(message).not.toContain("ada");
    });

    it("leaves the invite open after a wrong user tried, so the right user can still accept", () => {
      const invite = openInvite();
      expectDomainError(() => {
        invite.accept(acceptInput({ userId: OTHER_USER, userEmail: "mallory@example.com" }));
      }, "VF_FORBIDDEN");
      expect(invite.acceptedAt).toBeNull();
      expect(invite.acceptedBy).toBeNull();

      invite.accept(acceptInput());

      expect(invite.isAccepted()).toBe(true);
      expect(invite.acceptedBy?.equals(ADA)).toBe(true);
    });
  });

  describe("assertUsableAt", () => {
    it("refuses an accepted invite with VF_TOKEN_INVALID", () => {
      const invite = openInvite();
      invite.accept(acceptInput());
      expectDomainError(() => {
        invite.assertUsableAt(new Date(T0.getTime() + DAY_MS));
      }, ErrorCodes.TOKEN_INVALID);
    });

    it("refuses an accepted invite that is not yet expired with VF_TOKEN_INVALID", () => {
      const invite = openInvite();
      invite.accept(acceptInput());
      expectDomainError(() => {
        invite.assertUsableAt(new Date(EXPIRES_AT.getTime() - 1));
      }, ErrorCodes.TOKEN_INVALID);
    });

    it("reports an accepted and expired invite as VF_TOKEN_INVALID", () => {
      const invite = openInvite();
      invite.accept(acceptInput());
      expectDomainError(() => {
        invite.assertUsableAt(new Date(EXPIRES_AT.getTime() + DAY_MS));
      }, ErrorCodes.TOKEN_INVALID);
    });

    it("refuses an expired invite with VF_INVITE_EXPIRED at exactly the expiry time", () => {
      const invite = openInvite();
      expectDomainError(() => {
        invite.assertUsableAt(EXPIRES_AT);
      }, ErrorCodes.INVITE_EXPIRED);
    });

    it("refuses an expired invite with VF_INVITE_EXPIRED after the expiry time", () => {
      const invite = openInvite();
      expectDomainError(() => {
        invite.assertUsableAt(new Date(EXPIRES_AT.getTime() + DAY_MS));
      }, ErrorCodes.INVITE_EXPIRED);
    });

    it("passes one millisecond before the expiry time", () => {
      const invite = openInvite();
      expect(() => {
        invite.assertUsableAt(new Date(EXPIRES_AT.getTime() - 1));
      }).not.toThrow();
    });

    it("changes nothing after a passing call, so a later accept still works", () => {
      const invite = openInvite();
      invite.assertUsableAt(new Date(T0.getTime() + DAY_MS));
      expect(invite.isAccepted()).toBe(false);
      expect(invite.acceptedAt).toBeNull();
      expect(invite.acceptedBy).toBeNull();

      invite.accept(acceptInput());

      expect(invite.isAccepted()).toBe(true);
      expect(invite.acceptedBy?.equals(ADA)).toBe(true);
    });

    it("changes nothing after a failing call, so a later accept still works", () => {
      const invite = openInvite();
      expectDomainError(() => {
        invite.assertUsableAt(EXPIRES_AT);
      }, ErrorCodes.INVITE_EXPIRED);
      expect(invite.isAccepted()).toBe(false);
      expect(invite.acceptedAt).toBeNull();
      expect(invite.acceptedBy).toBeNull();

      invite.accept(acceptInput());

      expect(invite.isAccepted()).toBe(true);
    });

    it("does not check the email, so an open invite passes whoever calls", () => {
      const invite = openInvite();
      expect(() => {
        invite.assertUsableAt(new Date(T0.getTime() + DAY_MS));
      }).not.toThrow();
    });
  });

  describe("assertCancellable", () => {
    it("allows cancelling an open invite", () => {
      const invite = openInvite();
      expect(() => {
        invite.assertCancellable();
      }).not.toThrow();
    });

    it("allows cancelling an open invite that has expired", () => {
      const invite = Invite.restore(restoreInput());
      expect(invite.isExpiredAt(new Date("2026-12-09T00:00:00Z"))).toBe(true);
      expect(() => {
        invite.assertCancellable();
      }).not.toThrow();
    });

    it("refuses an accepted invite with VF_CONFLICT", () => {
      const invite = openInvite();
      invite.accept(acceptInput());
      expectDomainError(() => {
        invite.assertCancellable();
      }, "VF_CONFLICT");
    });
  });
});
