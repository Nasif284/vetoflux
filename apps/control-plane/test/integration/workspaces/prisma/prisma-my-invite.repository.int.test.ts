import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { InviteId } from "../../../../src/modules/workspaces/domain/value-objects/invite-id.value-object.ts";
import { Pagination } from "../../../../src/modules/workspaces/domain/value-objects/pagination.value-object.ts";
import { PrismaMyInviteRepository } from "../../../../src/modules/workspaces/infrastructure/repositories/prisma-my-invite.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withUser } from "../../../../src/shared/infrastructure/prisma/rls-context.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const USER_C = "0190a1b2-0000-7000-8000-00000000000c";
const WORKSPACE_1 = "0190a1b2-0000-7000-8000-0000000000a1";
const WORKSPACE_2 = "0190a1b2-0000-7000-8000-0000000000a2";
const WORKSPACE_3 = "0190a1b2-0000-7000-8000-0000000000a3";
const CALLER_EMAIL = "carol@example.com";

const DAY_MS = 24 * 60 * 60 * 1000;

function rowId(n: number): string {
  return `0190a1b2-0000-7000-8000-${String(n).padStart(12, "0")}`;
}

function hashHex(fill: number): string {
  return Buffer.from(new Uint8Array(32).fill(fill)).toString("hex");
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

// The creator is the owner, so invites they send name them (only members are named).
async function seedWorkspace(admin: PrismaClient, id: string, slug: string, name: string) {
  await admin.$executeRaw`
    INSERT INTO workspaces (id, slug, name, status, created_by, updated_at)
    VALUES (${id}::uuid, ${slug}, ${name}, 'active', ${USER_A}::uuid, now())`;
  await admin.$executeRaw`
    INSERT INTO memberships (id, workspace_id, user_id, role, updated_at)
    VALUES (gen_random_uuid(), ${id}::uuid, ${USER_A}::uuid, 'owner', now())`;
}

interface SeedInviteOptions {
  role?: string;
  expiresAt?: Date;
  acceptedBy?: string | null;
}

function seedInvite(
  admin: PrismaClient,
  id: string,
  workspaceId: string,
  email: string,
  hashFill: number,
  options: SeedInviteOptions = {},
): Promise<number> {
  const role = options.role ?? "viewer";
  const expiresAt = options.expiresAt ?? new Date(Date.now() + 3 * DAY_MS);
  const acceptedBy = options.acceptedBy ?? null;
  const acceptedAt = acceptedBy === null ? null : new Date();
  return admin.$executeRaw`
    INSERT INTO invites (id, workspace_id, email, role, token_hash, expires_at, accepted_at,
                         accepted_by, created_by)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${email}::citext, ${role},
            decode(${hashHex(hashFill)}, 'hex'), ${expiresAt}::timestamptz,
            ${acceptedAt}::timestamptz, ${acceptedBy}::uuid, ${USER_A}::uuid)`;
}

describe("PrismaMyInviteRepository", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
    app = createPrismaClient(requireUrl(urls, "s4_app"), { maxConnections: 4 });
    clients.push(admin, app);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await admin.$executeRaw`TRUNCATE users, workspaces CASCADE`;
    await seedUser(admin, USER_A, "alice@example.com", "Alice Inviter");
    await seedUser(admin, USER_B, "bob@example.com", "Bob Other");
    await seedUser(admin, USER_C, CALLER_EMAIL, "Carol Caller");
    await seedWorkspace(admin, WORKSPACE_1, "workspace-1", "  First  Space ");
    await seedWorkspace(admin, WORKSPACE_2, "workspace-2", "Second Space");
    await seedWorkspace(admin, WORKSPACE_3, "workspace-3", "Third Space");
  });

  function asCaller<T>(
    userId: string,
    work: (repository: PrismaMyInviteRepository) => Promise<T>,
  ): Promise<T> {
    return withUser(app, userId, (tx) => work(new PrismaMyInviteRepository(tx)));
  }

  describe("list", () => {
    it("PrismaMyInviteRepository pages with totalItems from the same transaction", async () => {
      const expiresAt = new Date(Date.now() + 5 * DAY_MS);
      await seedInvite(admin, rowId(3), WORKSPACE_3, CALLER_EMAIL, 3, { role: "viewer" });
      await seedInvite(admin, rowId(1), WORKSPACE_1, CALLER_EMAIL, 1, {
        role: "approver",
        expiresAt,
      });
      await seedInvite(admin, rowId(2), WORKSPACE_2, CALLER_EMAIL, 2, { role: "admin" });
      await seedInvite(admin, rowId(4), WORKSPACE_1, "bob@example.com", 4);

      const first = await asCaller(USER_C, (r) => r.list(Pagination.create(1, 2)));
      const second = await asCaller(USER_C, (r) => r.list(Pagination.create(2, 2)));

      expect(first.items.map((item) => item.inviteId.value)).toEqual([rowId(1), rowId(2)]);
      expect(second.items.map((item) => item.inviteId.value)).toEqual([rowId(3)]);
      expect([first.totalItems, second.totalItems]).toEqual([3, 3]);
      const mapped = first.items[0];
      expect(mapped?.inviteId).toBeInstanceOf(InviteId);
      expect(mapped?.role.value).toBe("approver");
      expect(mapped?.expiresAt.getTime()).toBe(expiresAt.getTime());
      expect(mapped?.workspaceName).toBe("  First  Space ");
      expect(mapped?.inviterDisplayName).toBe("Alice Inviter");
    });

    it("list raises without app.user_id instead of returning an empty page", async () => {
      await seedInvite(admin, rowId(1), WORKSPACE_1, CALLER_EMAIL, 1);

      const outcome = app.$transaction((tx) =>
        new PrismaMyInviteRepository(tx).list(Pagination.create(1, 50)),
      );

      await expect(outcome).rejects.toThrow();
    });
  });

  describe("tokenHashFor", () => {
    it("tokenHashFor returns the hash only for the caller's own open or self-accepted invite", async () => {
      await seedInvite(admin, rowId(1), WORKSPACE_1, CALLER_EMAIL, 1);
      await seedInvite(admin, rowId(2), WORKSPACE_2, CALLER_EMAIL, 2, { acceptedBy: USER_C });
      await seedInvite(admin, rowId(3), WORKSPACE_3, CALLER_EMAIL, 3, { acceptedBy: USER_B });
      await seedInvite(admin, rowId(4), WORKSPACE_1, "bob@example.com", 4);

      const hashOf = async (id: string): Promise<string | null> => {
        const found = await asCaller(USER_C, (r) => r.tokenHashFor(InviteId.create(id)));
        return found === null ? null : Buffer.from(found.toBytes()).toString("hex");
      };

      expect(await hashOf(rowId(1))).toBe(hashHex(1));
      expect(await hashOf(rowId(2))).toBe(hashHex(2));
      expect(await hashOf(rowId(3))).toBeNull();
      expect(await hashOf(rowId(4))).toBeNull();
      expect(await hashOf(rowId(99))).toBeNull();
    });
  });
});
