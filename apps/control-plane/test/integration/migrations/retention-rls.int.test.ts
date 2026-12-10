import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  daysAgo,
  hoursAgo,
  idsOf,
  requireUrl,
  resetRetentionTables,
  rowId,
  seedEmail,
  seedIdempotencyKey,
  seedInvite,
  seedSignupRequest,
  USER_ID,
  WORKSPACE_ID,
} from "../retention/retention-seed.ts";

// Runs a statement a login may be refused; what matters is that the rows are still there.
async function attempt(statement: Promise<unknown>): Promise<void> {
  await statement.catch(() => undefined);
}

describe("retention migration: what s4_system may delete", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;
  let system: PrismaClient;
  let now: Date;

  function connect(url: string): PrismaClient {
    const client = createPrismaClient(url);
    clients.push(client);
    return client;
  }

  beforeAll(() => {
    admin = connect(adminUrl);
    app = connect(requireUrl(urls, "s4_app"));
    system = connect(requireUrl(urls, "s4_system"));
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await resetRetentionTables(admin);
    now = new Date();
  });

  describe("a DELETE with no WHERE removes only rows past the age rule", () => {
    it("signup_requests: older than 90 days", async () => {
      await seedSignupRequest(admin, rowId(1), daysAgo(now, 91));
      await seedSignupRequest(admin, rowId(2), daysAgo(now, 89));
      await seedSignupRequest(admin, rowId(3), hoursAgo(now, 1));

      const deleted = await system.$executeRaw`DELETE FROM signup_requests`;

      expect(deleted).toBe(1);
      expect(await idsOf(admin, "signup_requests")).toEqual([rowId(2), rowId(3)]);
    });

    it("invites: accepted or expired more than 30 days ago", async () => {
      const longExpired = daysAgo(now, 120);
      await seedInvite(admin, rowId(1), { expiresAt: longExpired, acceptedAt: daysAgo(now, 31) });
      await seedInvite(admin, rowId(2), { expiresAt: longExpired, acceptedAt: daysAgo(now, 29) });
      await seedInvite(admin, rowId(3), { expiresAt: daysAgo(now, 31), acceptedAt: null });
      await seedInvite(admin, rowId(4), { expiresAt: daysAgo(now, 29), acceptedAt: null });
      await seedInvite(admin, rowId(5), { expiresAt: daysAgo(now, -3), acceptedAt: null });

      const deleted = await system.$executeRaw`DELETE FROM invites`;

      expect(deleted).toBe(2);
      expect(await idsOf(admin, "invites")).toEqual([rowId(2), rowId(4), rowId(5)]);
    });

    it("email_outbox: sent or failed more than 30 days ago, and never a queued row", async () => {
      const old = daysAgo(now, 100);
      await seedEmail(admin, rowId(1), {
        status: "sent",
        sentAt: daysAgo(now, 31),
        nextAttemptAt: old,
      });
      await seedEmail(admin, rowId(2), {
        status: "sent",
        sentAt: daysAgo(now, 29),
        nextAttemptAt: old,
      });
      await seedEmail(admin, rowId(3), { status: "failed", nextAttemptAt: daysAgo(now, 31) });
      await seedEmail(admin, rowId(4), { status: "failed", nextAttemptAt: daysAgo(now, 29) });
      await seedEmail(admin, rowId(5), { status: "queued", nextAttemptAt: old });

      const deleted = await system.$executeRaw`DELETE FROM email_outbox`;

      expect(deleted).toBe(2);
      expect(await idsOf(admin, "email_outbox")).toEqual([rowId(2), rowId(4), rowId(5)]);
    });

    it("idempotency_keys: expired", async () => {
      await seedIdempotencyKey(admin, rowId(1), hoursAgo(now, 1));
      await seedIdempotencyKey(admin, rowId(2), hoursAgo(now, -1));

      const deleted = await system.$executeRaw`DELETE FROM idempotency_keys`;

      expect(deleted).toBe(1);
      expect(await idsOf(admin, "idempotency_keys")).toEqual([rowId(2)]);
    });
  });

  describe("s4_system gets no other right on these tables", () => {
    it("cannot INSERT into signup_requests", async () => {
      await expect(
        system.$executeRaw`
          INSERT INTO signup_requests (id, email, token_hash, expires_at)
          VALUES (${rowId(1)}::uuid, 'x@example.com'::citext, decode('00', 'hex'),
                  now() + interval '30 minutes')`,
      ).rejects.toThrow(/permission denied/i);
    });

    it("cannot UPDATE signup_requests", async () => {
      await seedSignupRequest(admin, rowId(1), daysAgo(now, 100));

      await expect(system.$executeRaw`UPDATE signup_requests SET used_at = now()`).rejects.toThrow(
        /permission denied/i,
      );
    });

    it("cannot INSERT into invites", async () => {
      await expect(
        system.$executeRaw`
          INSERT INTO invites (id, workspace_id, email, role, token_hash, expires_at)
          VALUES (${rowId(1)}::uuid, ${WORKSPACE_ID}::uuid, 'x@example.com'::citext, 'viewer',
                  decode('00', 'hex'), now() + interval '1 day')`,
      ).rejects.toThrow(/permission denied/i);
    });

    it("cannot UPDATE invites", async () => {
      await seedInvite(admin, rowId(1), { expiresAt: daysAgo(now, 100), acceptedAt: null });

      await expect(system.$executeRaw`UPDATE invites SET role = 'admin'`).rejects.toThrow(
        /permission denied/i,
      );
    });

    it("cannot INSERT into idempotency_keys", async () => {
      await expect(
        system.$executeRaw`
          INSERT INTO idempotency_keys (id, user_id, scope, key, request_hash, expires_at)
          VALUES (${rowId(1)}::uuid, ${USER_ID}::uuid, 'create_workspace', 'k',
                  decode(repeat('00', 32), 'hex'), now() + interval '1 hour')`,
      ).rejects.toThrow(/permission denied/i);
    });

    it("cannot UPDATE idempotency_keys", async () => {
      await seedIdempotencyKey(admin, rowId(1), hoursAgo(now, 1));

      await expect(system.$executeRaw`UPDATE idempotency_keys SET scope = 'other'`).rejects.toThrow(
        /permission denied/i,
      );
    });

    it("cannot DELETE a queued email, however old", async () => {
      await seedEmail(admin, rowId(1), { status: "queued", nextAttemptAt: daysAgo(now, 400) });

      const deleted = await system.$executeRaw`
        DELETE FROM email_outbox WHERE id = ${rowId(1)}::uuid`;

      expect(deleted).toBe(0);
      expect(await idsOf(admin, "email_outbox")).toEqual([rowId(1)]);
    });

    it("cannot DELETE rows of a table it has no retention rule for", async () => {
      await expect(system.$executeRaw`DELETE FROM memberships`).rejects.toThrow(
        /permission denied/i,
      );
    });
  });

  describe("s4_app gets no delete right", () => {
    it("cannot delete an old signup_requests row", async () => {
      await seedSignupRequest(admin, rowId(1), daysAgo(now, 100));

      await attempt(app.$executeRaw`DELETE FROM signup_requests`);

      expect(await idsOf(admin, "signup_requests")).toEqual([rowId(1)]);
    });

    it("cannot delete an old email_outbox row", async () => {
      await seedEmail(admin, rowId(1), {
        status: "sent",
        sentAt: daysAgo(now, 100),
        nextAttemptAt: daysAgo(now, 100),
      });

      await attempt(app.$executeRaw`DELETE FROM email_outbox`);

      expect(await idsOf(admin, "email_outbox")).toEqual([rowId(1)]);
    });
  });
});
