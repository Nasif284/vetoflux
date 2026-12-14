import { describe, expect, it } from "vitest";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { MemberProfile } from "../../../application/ports/repositories/member-profile.repository.port.ts";
import type { ChangeMemberRoleResult } from "../../../application/ports/use-cases/members/change-member-role.use-case.port.ts";
import type { ListMembersResult } from "../../../application/ports/use-cases/members/list-members.use-case.port.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../../domain/value-objects/role.value-object.ts";
import { encodeCursor } from "../pagination/cursor.ts";
import {
  toChangedMemberResponse,
  toMemberPageResponse,
  toMemberResponse,
  toPublicUserId,
} from "./member.presenter.ts";

const JOINED = new Date("2026-12-08T10:00:00Z");
const MEMBERSHIP_UUID = "0193a5e1-7b1c-7d2e-8f3a-4b5c6d7e8f01";
const USER_UUID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const PUBLIC_USER_ID = "usr_0193a5e07b1c7d2e8f3a4b5c6d7e8f77";

function aProfile(): MemberProfile {
  return {
    membershipId: MembershipId.create(MEMBERSHIP_UUID),
    userId: UserId.create(USER_UUID),
    email: EmailAddress.create("ada@example.com"),
    displayName: "Ada Lovelace",
    role: Role.create("admin"),
    version: 3,
    joinedAt: JOINED,
  };
}

function aChangeResult(): ChangeMemberRoleResult {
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
      "display_name",
      "email",
      "id",
      "joined_at",
      "role",
      "user_id",
      "version",
    ]);
  });

  it("maps every field to its wire name", () => {
    expect(toMemberResponse(aProfile())).toEqual({
      id: `mem_${MEMBERSHIP_UUID}`,
      user_id: PUBLIC_USER_ID,
      email: "ada@example.com",
      display_name: "Ada Lovelace",
      role: "admin",
      version: 3,
      joined_at: "2026-12-08T10:00:00.000Z",
    });
  });
});

describe("toMemberPageResponse", () => {
  it("has a null next_cursor on the last page", () => {
    const result: ListMembersResult = { items: [aProfile()], nextCursor: null };

    const page = toMemberPageResponse(result);

    expect(page.next_cursor).toBeNull();
    expect(page.items).toEqual([toMemberResponse(aProfile())]);
  });

  it("encodes the next cursor", () => {
    const result: ListMembersResult = { items: [aProfile()], nextCursor: MEMBERSHIP_UUID };

    expect(toMemberPageResponse(result).next_cursor).toBe(encodeCursor(MEMBERSHIP_UUID));
  });

  it("is an empty list with no cursor when there are no members", () => {
    expect(toMemberPageResponse({ items: [], nextCursor: null })).toEqual({
      items: [],
      next_cursor: null,
    });
  });

  it("has exactly the keys items and next_cursor", () => {
    expect(Object.keys(toMemberPageResponse({ items: [], nextCursor: null })).sort()).toEqual([
      "items",
      "next_cursor",
    ]);
  });
});

describe("toChangedMemberResponse", () => {
  it("lists exactly the public fields, with no email or display name", () => {
    expect(Object.keys(toChangedMemberResponse(aChangeResult())).sort()).toEqual([
      "id",
      "joined_at",
      "role",
      "user_id",
      "version",
    ]);
  });

  it("maps every field to its wire name", () => {
    expect(toChangedMemberResponse(aChangeResult())).toEqual({
      id: `mem_${MEMBERSHIP_UUID}`,
      user_id: PUBLIC_USER_ID,
      role: "viewer",
      version: 4,
      joined_at: "2026-12-08T10:00:00.000Z",
    });
  });
});
