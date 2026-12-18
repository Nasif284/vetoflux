import { Pagination } from "../../../../src/modules/workspaces/domain/value-objects/pagination.value-object.ts";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { MemberProfilesPage } from "../../../../src/modules/workspaces/application/ports/repositories/member-profile.repository.port.ts";
import { WorkspaceId } from "../../../../src/modules/workspaces/domain/value-objects/workspace-id.value-object.ts";
import { PrismaMemberProfileRepository } from "../../../../src/modules/workspaces/infrastructure/repositories/prisma-member-profile.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { EmailAddress } from "../../../../src/shared/domain/value-objects/email-address.value-object.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withWorkspace } from "../../../../src/shared/infrastructure/prisma/rls-context.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const USER_C = "0190a1b2-0000-7000-8000-00000000000c";
const USER_D = "0190a1b2-0000-7000-8000-00000000000d";
const WORKSPACE_A = "0190a1b2-0000-7000-8000-0000000000aa";
const WORKSPACE_B = "0190a1b2-0000-7000-8000-0000000000bb";

const MEMBERSHIP_A_OWNER = rowId(1);
const MEMBERSHIP_A_VIEWER = rowId(2);
const MEMBERSHIP_A_ADMIN = rowId(3);
const MEMBERSHIP_B_OWNER = rowId(4);

const JOINED_AT = new Date("2026-12-01T08:09:10.789Z");

function rowId(n: number): string {
  return `0190a1b2-0000-7000-8000-${String(n).padStart(12, "0")}`;
}

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function seedUser(
  admin: PrismaClient,
  id: string,
  email: string,
  displayName: string,
): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at)
    VALUES (${id}::uuid, ${email}::citext, ${displayName}, 'stamp', now(), now())`;
}

function seedWorkspace(
  admin: PrismaClient,
  id: string,
  slug: string,
  createdBy: string,
): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO workspaces (id, slug, name, status, created_by, updated_at)
    VALUES (${id}::uuid, ${slug}, 'Seeded Workspace', 'active', ${createdBy}::uuid, now())`;
}

function seedMembership(
  admin: PrismaClient,
  id: string,
  workspaceId: string,
  userId: string,
  role: string,
): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO memberships (id, workspace_id, user_id, role, created_at, updated_at)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${userId}::uuid, ${role},
            ${JOINED_AT}::timestamptz, ${JOINED_AT}::timestamptz)`;
}

describe("PrismaMemberProfileRepository", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;

  function connect(url: string, maxConnections?: number): PrismaClient {
    const client = createPrismaClient(url, { maxConnections });
    clients.push(client);
    return client;
  }

  beforeAll(() => {
    admin = connect(adminUrl);
    app = connect(requireUrl(urls, "s4_app"), 4);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await admin.$executeRaw`TRUNCATE users, workspaces CASCADE`;
    await seedUser(admin, USER_A, "alice@example.com", "Alice Owner");
    await seedUser(admin, USER_B, "bob@example.com", "Bob Builder");
    await seedUser(admin, USER_C, "carol@example.com", "Carol Viewer");
    await seedUser(admin, USER_D, "dave@example.com", "Dave Outsider");
    await seedWorkspace(admin, WORKSPACE_A, "workspace-a", USER_A);
    await seedWorkspace(admin, WORKSPACE_B, "workspace-b", USER_B);
    await seedMembership(admin, MEMBERSHIP_A_OWNER, WORKSPACE_A, USER_A, "owner");
    await seedMembership(admin, MEMBERSHIP_A_VIEWER, WORKSPACE_A, USER_C, "viewer");
    await seedMembership(admin, MEMBERSHIP_A_ADMIN, WORKSPACE_A, USER_B, "admin");
    await seedMembership(admin, MEMBERSHIP_B_OWNER, WORKSPACE_B, USER_B, "owner");
  });

  function as<T>(
    context: { workspaceId: string; userId: string },
    work: (repository: PrismaMemberProfileRepository) => Promise<T>,
  ): Promise<T> {
    return withWorkspace(app, context, (tx) => work(new PrismaMemberProfileRepository(tx)));
  }

  const memberOfA = { workspaceId: WORKSPACE_A, userId: USER_A };

  function listOf(
    context: { workspaceId: string; userId: string },
    workspaceId: string,
    page: number,
    limit: number,
  ): Promise<MemberProfilesPage> {
    return as(context, (r) =>
      r.list(WorkspaceId.create(workspaceId), Pagination.create(page, limit)),
    );
  }

  describe("list", () => {
    it("returns the members with their profile, ordered by membership id", async () => {
      const { items: members, totalItems } = await listOf(memberOfA, WORKSPACE_A, 1, 50);

      expect(totalItems).toBe(3);

      expect(members.map((m) => m.membershipId.value)).toEqual([
        MEMBERSHIP_A_OWNER,
        MEMBERSHIP_A_VIEWER,
        MEMBERSHIP_A_ADMIN,
      ]);
      const viewer = members[1];
      expect(viewer?.userId.value).toBe(USER_C);
      expect(viewer?.email.value).toBe("carol@example.com");
      expect(viewer?.displayName).toBe("Carol Viewer");
      expect(viewer?.role.value).toBe("viewer");
      expect(viewer?.version).toBe(1);
      expect(viewer?.joinedAt.getTime()).toBe(JOINED_AT.getTime());
    });

    it("maps invitedBy: null for the creator, a name for a current member, and a null name for a former member", async () => {
      await admin.$executeRaw`
        UPDATE memberships SET invited_by = ${USER_A}::uuid WHERE id = ${MEMBERSHIP_A_VIEWER}::uuid`;
      await admin.$executeRaw`
        UPDATE memberships SET invited_by = ${USER_D}::uuid WHERE id = ${MEMBERSHIP_A_ADMIN}::uuid`;

      const { items } = await listOf(memberOfA, WORKSPACE_A, 1, 50);

      const byUser = (userId: string) => items.find((m) => m.userId.value === userId);
      expect(byUser(USER_A)?.invitedBy).toBeNull();
      expect(byUser(USER_C)?.invitedBy?.userId.value).toBe(USER_A);
      expect(byUser(USER_C)?.invitedBy?.displayName).toBe("Alice Owner");
      expect(byUser(USER_B)?.invitedBy?.userId.value).toBe(USER_D);
      expect(byUser(USER_B)?.invitedBy?.displayName).toBeNull();
    });

    it("respects page and limit, and counts every member on each page", async () => {
      const firstPage = await listOf(memberOfA, WORKSPACE_A, 1, 2);
      const secondPage = await listOf(memberOfA, WORKSPACE_A, 2, 2);

      expect(firstPage.items.map((m) => m.membershipId.value)).toEqual([
        MEMBERSHIP_A_OWNER,
        MEMBERSHIP_A_VIEWER,
      ]);
      expect(secondPage.items.map((m) => m.membershipId.value)).toEqual([MEMBERSHIP_A_ADMIN]);
      expect([firstPage.totalItems, secondPage.totalItems]).toEqual([3, 3]);
    });

    it("returns nothing for workspace B under workspace A's context", async () => {
      expect(await listOf(memberOfA, WORKSPACE_B, 1, 50)).toEqual({ items: [], totalItems: 0 });
    });

    it("returns nothing to a caller who is not a member of the workspace", async () => {
      const outsider = { workspaceId: WORKSPACE_A, userId: USER_D };

      expect(await listOf(outsider, WORKSPACE_A, 1, 50)).toEqual({ items: [], totalItems: 0 });
    });
  });

  describe("isMemberByEmail", () => {
    const isMember = (email: string): Promise<boolean> =>
      as(memberOfA, (r) =>
        r.isMemberByEmail(WorkspaceId.create(WORKSPACE_A), EmailAddress.create(email)),
      );

    it("is true for a member's email in another case", async () => {
      expect(await isMember("CAROL@Example.com")).toBe(true);
    });

    it("is false for an email that is not a member", async () => {
      expect(await isMember("dave@example.com")).toBe(false);
    });

    it("is false for a member of another workspace only", async () => {
      await seedUser(admin, rowId(90), "erin@example.com", "Erin Elsewhere");
      await seedMembership(admin, rowId(91), WORKSPACE_B, rowId(90), "viewer");

      expect(await isMember("erin@example.com")).toBe(false);
    });
  });
});
