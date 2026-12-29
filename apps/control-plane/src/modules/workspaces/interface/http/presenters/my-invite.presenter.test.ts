import { describe, expect, it } from "vitest";
import type { IMyInvite } from "../../../application/ports/repositories/my-invite.repository.port.ts";
import type { IListMyInvitesResult } from "../../../application/ports/use-cases/my-invites/list-my-invites.use-case.port.ts";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import { InviteRole } from "../../../domain/value-objects/invite-role.value-object.ts";
import { toMyInvitePage, toMyInviteResponse } from "./my-invite.presenter.ts";

const EXPIRES = new Date("2026-12-15T10:00:00Z");
const INVITE_UUID = "0193a5e3-7b1c-7d2e-8f3a-4b5c6d7e8f01";
const RESPONSE_KEYS = ["expiresAt", "id", "inviterDisplayName", "role", "workspaceName"];

function aMyInvite(overrides: Partial<IMyInvite> = {}): IMyInvite {
  return {
    inviteId: InviteId.create(INVITE_UUID),
    workspaceName: "Acme",
    inviterDisplayName: "Ivy Inviter",
    role: InviteRole.create("approver"),
    expiresAt: EXPIRES,
    ...overrides,
  };
}

describe("toMyInviteResponse", () => {
  it("prefixes the id with inv_ and writes expiresAt as an ISO string", () => {
    expect(toMyInviteResponse(aMyInvite())).toEqual({
      id: `inv_${INVITE_UUID}`,
      workspaceName: "Acme",
      inviterDisplayName: "Ivy Inviter",
      role: "approver",
      expiresAt: "2026-12-15T10:00:00.000Z",
    });
  });

  it("keeps a missing inviter name as null", () => {
    expect(
      toMyInviteResponse(aMyInvite({ inviterDisplayName: null })).inviterDisplayName,
    ).toBeNull();
  });

  it("has exactly the public keys and no workspace id", () => {
    expect(Object.keys(toMyInviteResponse(aMyInvite())).sort()).toEqual(RESPONSE_KEYS);
  });
});

describe("toMyInvitePage", () => {
  it("puts the invites in data and where the page sits in meta", () => {
    const result: IListMyInvitesResult = {
      items: [aMyInvite()],
      page: 2,
      limit: 10,
      totalItems: 11,
      totalPages: 2,
    };

    const page = toMyInvitePage(result);

    expect(page.data).toEqual([toMyInviteResponse(aMyInvite())]);
    expect(page.meta).toEqual({ page: 2, limit: 10, totalItems: 11, totalPages: 2 });
  });

  it("is empty data with the total when there are no invites", () => {
    expect(toMyInvitePage({ items: [], page: 1, limit: 50, totalItems: 0, totalPages: 0 })).toEqual(
      {
        data: [],
        meta: { page: 1, limit: 50, totalItems: 0, totalPages: 0 },
      },
    );
  });
});
