import { describe, expect, it } from "vitest";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { AcceptInviteResult } from "../../../application/ports/use-cases/invites/accept-invite.use-case.port.ts";
import type { CreateInviteResult } from "../../../application/ports/use-cases/invites/create-invite.use-case.port.ts";
import type {
  ListedInvite,
  ListInvitesResult,
} from "../../../application/ports/use-cases/invites/list-invites.use-case.port.ts";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import { InviteRole } from "../../../domain/value-objects/invite-role.value-object.ts";
import { encodeCursor } from "../pagination/cursor.ts";
import {
  toAcceptInviteResponse,
  toCreatedInviteResponse,
  toInvitePageResponse,
  toInviteResponse,
} from "./invite.presenter.ts";

const CREATED = new Date("2026-12-08T10:00:00Z");
const EXPIRES = new Date("2026-12-15T10:00:00Z");
const INVITE_UUID = "0193a5e3-7b1c-7d2e-8f3a-4b5c6d7e8f01";
const USER_UUID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const WORKSPACE_UUID = "0193a5e0-7b1c-7d2e-8f3a-000000000001";
const RESPONSE_KEYS = ["created_at", "created_by", "email", "expired", "expires_at", "id", "role"];
const SECRET_KEYS = ["token", "token_hash", "link", "url"];

function aListedInvite(overrides: Partial<ListedInvite> = {}): ListedInvite {
  return {
    id: InviteId.create(INVITE_UUID),
    email: EmailAddress.create("new.person@example.com"),
    role: InviteRole.create("approver"),
    expiresAt: EXPIRES,
    expired: false,
    createdAt: CREATED,
    createdBy: UserId.create(USER_UUID),
    ...overrides,
  };
}

function aCreateResult(): CreateInviteResult {
  return {
    id: INVITE_UUID,
    email: "new.person@example.com",
    role: "approver",
    expiresAt: EXPIRES.toISOString(),
    createdAt: CREATED.toISOString(),
    createdBy: USER_UUID,
  };
}

describe("toInviteResponse", () => {
  it("lists exactly the public fields and none of the secret fields", () => {
    const response = toInviteResponse(aListedInvite());

    expect(Object.keys(response).sort()).toEqual(RESPONSE_KEYS);
    for (const key of SECRET_KEYS) {
      expect(response).not.toHaveProperty(key);
    }
  });

  it("maps every field to its wire name", () => {
    expect(toInviteResponse(aListedInvite())).toEqual({
      id: `inv_${INVITE_UUID}`,
      email: "new.person@example.com",
      role: "approver",
      expires_at: "2026-12-15T10:00:00.000Z",
      expired: false,
      created_at: "2026-12-08T10:00:00.000Z",
      created_by: "usr_0193a5e07b1c7d2e8f3a4b5c6d7e8f77",
    });
  });

  it("passes expired through", () => {
    expect(toInviteResponse(aListedInvite({ expired: true })).expired).toBe(true);
  });
});

describe("toCreatedInviteResponse", () => {
  it("lists exactly the public fields and none of the secret fields", () => {
    const response = toCreatedInviteResponse(aCreateResult());

    expect(Object.keys(response).sort()).toEqual(RESPONSE_KEYS);
    for (const key of SECRET_KEYS) {
      expect(response).not.toHaveProperty(key);
    }
  });

  it("gives the same body as toInviteResponse for a new invite, with expired false", () => {
    expect(toCreatedInviteResponse(aCreateResult())).toEqual(toInviteResponse(aListedInvite()));
    expect(toCreatedInviteResponse(aCreateResult()).expired).toBe(false);
  });
});

describe("toInvitePageResponse", () => {
  it("gives items and a null next_cursor on the last page", () => {
    const result: ListInvitesResult = { items: [aListedInvite()], nextCursor: null };

    const page = toInvitePageResponse(result);

    expect(Object.keys(page).sort()).toEqual(["items", "next_cursor"]);
    expect(page.items).toEqual([toInviteResponse(aListedInvite())]);
    expect(page.next_cursor).toBeNull();
  });

  it("encodes the cursor", () => {
    const result: ListInvitesResult = { items: [aListedInvite()], nextCursor: INVITE_UUID };

    expect(toInvitePageResponse(result).next_cursor).toBe(encodeCursor(INVITE_UUID));
  });

  it("gives an empty list for no invites", () => {
    expect(toInvitePageResponse({ items: [], nextCursor: null })).toEqual({
      items: [],
      next_cursor: null,
    });
  });
});

describe("toAcceptInviteResponse", () => {
  it("gives exactly workspace_id and role", () => {
    const result: AcceptInviteResult = { workspaceId: WORKSPACE_UUID, role: "viewer" };

    const response = toAcceptInviteResponse(result);

    expect(Object.keys(response).sort()).toEqual(["role", "workspace_id"]);
    expect(response).toEqual({ workspace_id: `ws_${WORKSPACE_UUID}`, role: "viewer" });
  });
});
