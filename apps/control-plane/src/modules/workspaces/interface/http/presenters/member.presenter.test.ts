import { describe, expect, it } from "vitest";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { IMemberProfile } from "../../../application/ports/repositories/member-profile.repository.port.ts";
import type { IChangeMemberRoleResult } from "../../../application/ports/use-cases/members/change-member-role.use-case.port.ts";
import type { IListMembersResult } from "../../../application/ports/use-cases/members/list-members.use-case.port.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../../domain/value-objects/role.value-object.ts";
import {
  toChangedMemberResponse,
  toMemberPage,
  toMemberResponse,
  toPublicUserId,
} from "./member.presenter.ts";

const JOINED = new Date("2026-12-08T10:00:00Z");
const MEMBERSHIP_UUID = "0193a5e1-7b1c-7d2e-8f3a-4b5c6d7e8f01";
const USER_UUID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const INVITER_UUID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f55";
const PUBLIC_USER_ID = "usr_0193a5e07b1c7d2e8f3a4b5c6d7e8f77";

function aProfile(): IMemberProfile {
  return {
    membershipId: MembershipId.create(MEMBERSHIP_UUID),
    userId: UserId.create(USER_UUID),
    email: EmailAddress.create("ada@example.com"),
    displayName: "Ada Lovelace",
    role: Role.create("admin"),
    version: 3,
    joinedAt: JOINED,
    invitedBy: null,
  };
}

function aChangeResult(): IChangeMemberRoleResult {
  return {
    membershipId: MEMBERSHIP_UUID,
    userId: USER_UUID,
    role: "viewer",
    version: 4,
    joinedAt: JOINED,
  };
}

describe("toPublicUserId", () => {
  it("gives usr_ plus 32 lowercase hex digits without dashes", () => {
    expect(toPublicUserId(USER_UUID)).toBe(PUBLIC_USER_ID);
    expect(toPublicUserId(USER_UUID)).toMatch(/^usr_[0-9a-f]{32}$/);
  });
});

describe("toMemberResponse", () => {
  it("lists exactly the public fields", () => {
    expect(Object.keys(toMemberResponse(aProfile())).sort()).toEqual([
      "displayName",
      "email",
      "id",
      "invitedBy",
      "joinedAt",
      "role",
      "userId",
      "version",
    ]);
  });

  it("maps every field to its wire name", () => {
    expect(toMemberResponse(aProfile())).toEqual({
      id: `mem_${MEMBERSHIP_UUID}`,
      userId: PUBLIC_USER_ID,
      email: "ada@example.com",
      displayName: "Ada Lovelace",
      role: "admin",
      version: 3,
      joinedAt: "2026-12-08T10:00:00.000Z",
      invitedBy: null,
    });
  });

  it("gives invitedBy as null for the workspace creator", () => {
    expect(toMemberResponse(aProfile()).invitedBy).toBeNull();
  });

  it("gives the inviter as a public user id and the stored display name", () => {
    const profile = {
      ...aProfile(),
      invitedBy: { userId: UserId.create(INVITER_UUID), displayName: "  Grace  Hopper " },
    };

    expect(toMemberResponse(profile).invitedBy).toEqual({
      userId: "usr_0193a5e07b1c7d2e8f3a4b5c6d7e8f55",
      displayName: "  Grace  Hopper ",
    });
  });

  it("gives displayName null when the inviter is no longer a member", () => {
    const profile = {
      ...aProfile(),
      invitedBy: { userId: UserId.create(INVITER_UUID), displayName: null },
    };

    expect(toMemberResponse(profile).invitedBy).toEqual({
      userId: "usr_0193a5e07b1c7d2e8f3a4b5c6d7e8f55",
      displayName: null,
    });
  });
});

describe("toMemberPage", () => {
  it("puts the members in data and where the page sits in meta", () => {
    const result: IListMembersResult = {
      items: [aProfile()],
      page: 2,
      limit: 10,
      totalItems: 11,
      totalPages: 2,
    };

    const page = toMemberPage(result);

    expect(page.data).toEqual([toMemberResponse(aProfile())]);
    expect(page.meta).toEqual({ page: 2, limit: 10, totalItems: 11, totalPages: 2 });
  });

  it("is empty data with the total when there are no members", () => {
    expect(toMemberPage({ items: [], page: 1, limit: 50, totalItems: 0, totalPages: 0 })).toEqual({
      data: [],
      meta: { page: 1, limit: 50, totalItems: 0, totalPages: 0 },
    });
  });

  it("has exactly the keys data and meta", () => {
    expect(
      Object.keys(
        toMemberPage({ items: [], page: 1, limit: 50, totalItems: 0, totalPages: 0 }),
      ).sort(),
    ).toEqual(["data", "meta"]);
  });
});

describe("toChangedMemberResponse", () => {
  it("lists exactly the public fields, with no email or display name", () => {
    expect(Object.keys(toChangedMemberResponse(aChangeResult())).sort()).toEqual([
      "id",
      "joinedAt",
      "role",
      "userId",
      "version",
    ]);
  });

  it("maps every field to its wire name", () => {
    expect(toChangedMemberResponse(aChangeResult())).toEqual({
      id: `mem_${MEMBERSHIP_UUID}`,
      userId: PUBLIC_USER_ID,
      role: "viewer",
      version: 4,
      joinedAt: "2026-12-08T10:00:00.000Z",
    });
  });
});
