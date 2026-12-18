import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withUser } from "../../../src/shared/infrastructure/prisma/rls-context.ts";
import { requireUrl } from "../retention/retention-seed.ts";

type Queryable = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

function rowId(n: number): string {
  return `0190a1b2-0000-7000-8000-${String(n).padStart(12, "0")}`;
}

const INVITER = rowId(1);
const INVITEE = rowId(2);
const WORKSPACE = rowId(10);
const INVITE = rowId(100);
const HASH = "ab".repeat(32);
const KEY = "a1".repeat(32);

const NO_TOKEN_ERROR = /42501|insufficient/i;

async function seed(admin: Queryable): Promise<void> {
  await admin.$executeRaw`
    INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at, version)
    VALUES (${INVITER}::uuid, 'inviter@example.com', 'Ivy Inviter', 's', now(), now(), 1),
           (${INVITEE}::uuid, 'invitee@example.com', 'Ian Invitee', 's', now(), now(), 1)`;
  await admin.$executeRaw`
    INSERT INTO workspaces (id, slug, name, status, created_by, updated_at)
    VALUES (${WORKSPACE}::uuid, 'acme', 'Acme', 'active', ${INVITER}::uuid, now())`;
  await admin.$executeRaw`
    INSERT INTO memberships (id, workspace_id, user_id, role, invited_by, updated_at)
    VALUES (${rowId(50)}::uuid, ${WORKSPACE}::uuid, ${INVITER}::uuid, 'owner', NULL, now())`;
  await admin.$executeRaw`
    INSERT INTO invites (id, workspace_id, email, role, token_hash, expires_at, created_by)
    VALUES (${INVITE}::uuid, ${WORKSPACE}::uuid, 'invitee@example.com', 'viewer',
            decode(${HASH}, 'hex'), now() + interval '3 days', ${INVITER}::uuid)`;
}

async function removeInviter(admin: Queryable): Promise<void> {
  await admin.$executeRaw`DELETE FROM memberships WHERE user_id = ${INVITER}::uuid`;
}

describe("invite onboarding hardening migration", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;

  function connect(url: string): PrismaClient {
    const client = createPrismaClient(url);
    clients.push(client);
    return client;
  }

  function heldInviterName(tokenHex: string | null): Promise<{ name: string | null }[]> {
    return app.$transaction(async (tx) => {
      if (tokenHex !== null) {
        await tx.$executeRaw`SELECT set_config('app.invite_token_hash', ${tokenHex}, true)`;
      }
      return tx.$queryRaw<{ name: string | null }[]>`
        SELECT workspaces_held_invite_inviter_name() AS name`;
    });
  }

  beforeAll(() => {
    admin = connect(adminUrl);
    app = connect(requireUrl(urls, "s4_app"));
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await admin.$executeRaw`TRUNCATE users, workspaces, outbox_events, rate_limit_counters CASCADE`;
    await seed(admin);
  });

  describe("workspaces_held_invite_inviter_name", () => {
    it("names the held invite's inviter only while they are a member of its workspace", async () => {
      expect(await heldInviterName(HASH)).toEqual([{ name: "Ivy Inviter" }]);

      await removeInviter(admin);

      expect(await heldInviterName(HASH)).toEqual([{ name: null }]);
    });

    it("returns null for an unknown token and raises without app.invite_token_hash", async () => {
      expect(await heldInviterName("cd".repeat(32))).toEqual([{ name: null }]);
      await expect(heldInviterName(null)).rejects.toThrow(NO_TOKEN_ERROR);
    });

    it("is a definer function with a pinned search_path that only s4_app may execute", async () => {
      const rows = await admin.$queryRaw<
        { definer: boolean; config: string | null; app: boolean; anyone: bigint }[]
      >`
        SELECT p.prosecdef AS definer,
               array_to_string(p.proconfig, ',') AS config,
               has_function_privilege('s4_app', p.oid, 'EXECUTE') AS app,
               (SELECT count(*) FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE') AS anyone
        FROM pg_proc p WHERE p.proname = 'workspaces_held_invite_inviter_name'`;
      expect(rows).toEqual([
        { definer: true, config: "search_path=pg_catalog, public, pg_temp", app: true, anyone: 0n },
      ]);
    });
  });

  describe("workspaces_my_open_invites", () => {
    it("names the inviter only while they are a member of the invite's workspace", async () => {
      const before = await withUser(
        app,
        INVITEE,
        (tx) =>
          tx.$queryRaw<{ name: string | null }[]>`
          SELECT inviter_display_name AS name FROM workspaces_my_open_invites()`,
      );
      expect(before).toEqual([{ name: "Ivy Inviter" }]);

      await removeInviter(admin);

      const after = await withUser(
        app,
        INVITEE,
        (tx) =>
          tx.$queryRaw<{ name: string | null }[]>`
          SELECT inviter_display_name AS name FROM workspaces_my_open_invites()`,
      );
      expect(after).toEqual([{ name: null }]);
    });

    it("open invites have an index by email", async () => {
      const rows = await admin.$queryRaw<{ definition: string }[]>`
        SELECT indexdef AS definition FROM pg_indexes WHERE indexname = 'ix_invites__email__open'`;
      expect(rows).toHaveLength(1);
      expect(rows[0]?.definition).toMatch(/\(email\) WHERE \(accepted_at IS NULL\)/);
    });
  });

  describe("rate_limit_hit", () => {
    async function hit(limit: number): Promise<boolean> {
      const rows = await app.$queryRaw<{ allowed: boolean }[]>`
        SELECT rate_limit_hit(decode(${KEY}, 'hex'), 3600, ${limit}::integer) AS allowed`;
      return rows[0]?.allowed ?? false;
    }

    it("stops writing once the limit is reached, so a flood past the limit takes no row lock", async () => {
      expect(await hit(2)).toBe(true);
      expect(await hit(2)).toBe(true);
      expect(await hit(2)).toBe(false);
      expect(await hit(2)).toBe(false);

      const rows = await admin.$queryRaw<{ hits: number }[]>`
        SELECT hits FROM rate_limit_counters`;
      expect(rows).toEqual([{ hits: 2 }]);
    });

    it("gives up on a held row lock after a short lock_timeout instead of queueing", async () => {
      const rows = await admin.$queryRaw<{ config: string | null }[]>`
        SELECT array_to_string(proconfig, ',') AS config FROM pg_proc WHERE proname = 'rate_limit_hit'`;
      expect(rows[0]?.config).toContain("lock_timeout=100ms");
    });
  });
});
