import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { InviteEmail } from "../../../../src/modules/workspaces/application/ports/repositories/invite-email-outbox.repository.port.ts";
import { WorkspaceId } from "../../../../src/modules/workspaces/domain/value-objects/workspace-id.value-object.ts";
import { PrismaInviteEmailOutboxRepository } from "../../../../src/modules/workspaces/infrastructure/prisma/repositories/prisma-invite-email-outbox.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { EmailAddress } from "../../../../src/shared/domain/value-objects/email-address.value-object.ts";
import { openEmailPayload } from "../../../../src/shared/infrastructure/email/email-payload-codec.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withWorkspace } from "../../../../src/shared/infrastructure/prisma/rls-context.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const WORKSPACE_A = "0190a1b2-0000-7000-8000-0000000000aa";
const WORKSPACE_B = "0190a1b2-0000-7000-8000-0000000000bb";
const ROW_ID = "0190a1b2-0000-7000-8000-0000000a0001";
const OTHER_ROW_ID = "0190a1b2-0000-7000-8000-0000000a0002";
const PAYLOAD_KEY = new Uint8Array(32).fill(7);
const TOKEN = "tok-SECRET-abc123XYZ";
const INVITE_URL = `https://app.example.com/invites/accept#token=${TOKEN}`;
const EXPIRES_AT = new Date("2026-12-16T10:00:00.123Z");

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function rowId(n: number): string {
  return `0190a1b2-0000-7000-8000-${String(n).padStart(12, "0")}`;
}

function seedUser(admin: PrismaClient, id: string, email: string): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at)
    VALUES (${id}::uuid, ${email}::citext, 'Test User', 'stamp', now(), now())`;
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

function seedOutbox(
  admin: PrismaClient,
  id: string,
  workspaceId: string | null,
  template: string,
  createdAt: Date,
): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO email_outbox (id, workspace_id, to_email, template, payload_enc, created_at)
    VALUES (${id}::uuid, ${workspaceId}::uuid, 'someone@example.com'::citext, ${template},
            decode('00', 'hex'), ${createdAt}::timestamptz)`;
}

interface StoredEmail {
  id: string;
  workspaceId: string | null;
  toEmail: string;
  template: string;
  status: string;
  payloadEnc: Uint8Array;
}

async function readOutbox(admin: PrismaClient): Promise<StoredEmail[]> {
  return admin.$queryRaw<StoredEmail[]>`
    SELECT id::text AS "id", workspace_id::text AS "workspaceId", to_email::text AS "toEmail",
           template, status, payload_enc AS "payloadEnc"
    FROM email_outbox ORDER BY id`;
}

function requireOnly(rows: StoredEmail[]): StoredEmail {
  const row = rows[0];
  if (rows.length !== 1 || row === undefined) {
    throw new Error(`expected exactly one outbox row, found ${String(rows.length)}`);
  }
  return row;
}

function inviteEmail(workspaceId: string): InviteEmail {
  return {
    workspaceId: WorkspaceId.create(workspaceId),
    toEmail: EmailAddress.create("bob@example.com"),
    inviteUrl: INVITE_URL,
    workspaceName: "Acme Security",
    inviterName: "Alice",
    role: "approver",
    expiresAt: EXPIRES_AT,
  };
}

describe("PrismaInviteEmailOutboxRepository", () => {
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
    await admin.$executeRaw`TRUNCATE email_outbox, users, workspaces CASCADE`;
    await seedUser(admin, USER_A, "alice@example.com");
    await seedUser(admin, USER_B, "bob@example.com");
    await seedWorkspace(admin, WORKSPACE_A, "workspace-a", USER_A);
    await seedWorkspace(admin, WORKSPACE_B, "workspace-b", USER_B);
  });

  function enqueue(
    contextWorkspaceId: string,
    email: InviteEmail,
    newId: () => string = () => ROW_ID,
  ): Promise<void> {
    return withWorkspace(app, { workspaceId: contextWorkspaceId, userId: USER_A }, (tx) =>
      new PrismaInviteEmailOutboxRepository(tx, {
        payloadKey: PAYLOAD_KEY,
        newId,
      }).enqueueInviteEmail(email),
    );
  }

  describe("enqueueInviteEmail", () => {
    it("writes one queued invite row for the workspace whose payload opens to the link details", async () => {
      await enqueue(WORKSPACE_A, inviteEmail(WORKSPACE_A));

      const row = requireOnly(await readOutbox(admin));
      expect(row.id).toBe(ROW_ID);
      expect(row.workspaceId).toBe(WORKSPACE_A);
      expect(row.toEmail).toBe("bob@example.com");
      expect(row.template).toBe("invite");
      expect(row.status).toBe("queued");
      expect(
        openEmailPayload(PAYLOAD_KEY, { rowId: ROW_ID, template: "invite" }, row.payloadEnc),
      ).toEqual({
        invite_url: INVITE_URL,
        workspace_name: "Acme Security",
        inviter_name: "Alice",
        role: "approver",
        link_expires_at: EXPIRES_AT.toISOString(),
      });
    });

    it("keeps the token and the link out of the stored bytes and binds the payload to its row and template", async () => {
      await enqueue(WORKSPACE_A, inviteEmail(WORKSPACE_A));

      const row = requireOnly(await readOutbox(admin));
      const raw = Buffer.from(row.payloadEnc);
      expect(raw.includes(Buffer.from(TOKEN, "utf8"))).toBe(false);
      expect(raw.includes(Buffer.from(INVITE_URL, "utf8"))).toBe(false);
      expect(
        openEmailPayload(PAYLOAD_KEY, { rowId: OTHER_ROW_ID, template: "invite" }, row.payloadEnc),
      ).toBeNull();
      expect(
        openEmailPayload(
          PAYLOAD_KEY,
          { rowId: ROW_ID, template: "signup_continue" },
          row.payloadEnc,
        ),
      ).toBeNull();
      expect(
        openEmailPayload(
          new Uint8Array(32).fill(8),
          { rowId: ROW_ID, template: "invite" },
          row.payloadEnc,
        ),
      ).toBeNull();
    });

    it("cannot be read back by s4_app, which has no SELECT on email_outbox", async () => {
      await enqueue(WORKSPACE_A, inviteEmail(WORKSPACE_A));

      await expect(
        withWorkspace(
          app,
          { workspaceId: WORKSPACE_A, userId: USER_A },
          (tx) => tx.$queryRaw`SELECT id FROM email_outbox`,
        ),
      ).rejects.toThrow(/permission denied/i);
    });

    it("is refused by row-level security for another workspace than the one in context", async () => {
      await expect(enqueue(WORKSPACE_A, inviteEmail(WORKSPACE_B))).rejects.toThrow(
        /row-level security/i,
      );

      expect(await readOutbox(admin)).toEqual([]);
    });
  });

  describe("countQueuedSince", () => {
    const since = new Date("2026-01-10T12:00:00.000Z");
    const before = new Date("2026-01-10T11:59:59.000Z");
    const after = new Date("2026-01-10T12:30:00.000Z");

    function count(contextWorkspaceId: string, workspaceId: string): Promise<number> {
      return withWorkspace(app, { workspaceId: contextWorkspaceId, userId: USER_A }, (tx) =>
        new PrismaInviteEmailOutboxRepository(tx, {
          payloadKey: PAYLOAD_KEY,
          newId: () => ROW_ID,
        }).countQueuedSince(WorkspaceId.create(workspaceId), since),
      );
    }

    beforeEach(async () => {
      await seedOutbox(admin, rowId(100), WORKSPACE_A, "invite", before);
      await seedOutbox(admin, rowId(101), WORKSPACE_A, "invite", since);
      await seedOutbox(admin, rowId(102), WORKSPACE_A, "invite", after);
      await seedOutbox(admin, rowId(103), WORKSPACE_A, "password_reset", after);
      await seedOutbox(admin, rowId(104), WORKSPACE_B, "invite", after);
    });

    it("counts only this workspace's invite rows at or after since", async () => {
      expect(await count(WORKSPACE_A, WORKSPACE_A)).toBe(2);
      expect(await count(WORKSPACE_B, WORKSPACE_B)).toBe(1);
    });

    it("rejects when asked about a workspace other than the one in context", async () => {
      await expect(count(WORKSPACE_A, WORKSPACE_B)).rejects.toThrow(/context|insufficient/i);
    });
  });

  describe("constructor", () => {
    it("refuses a payload key that is not 32 bytes", async () => {
      await expect(
        withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, (tx) => {
          const repository = new PrismaInviteEmailOutboxRepository(tx, {
            payloadKey: new Uint8Array(16).fill(7),
            newId: () => ROW_ID,
          });
          return repository.enqueueInviteEmail(inviteEmail(WORKSPACE_A));
        }),
      ).rejects.toThrow();

      expect(await readOutbox(admin)).toEqual([]);
    });

    it("throws on construction, before any query, when the key is not 32 bytes", async () => {
      await withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, (tx) => {
        expect(
          () =>
            new PrismaInviteEmailOutboxRepository(tx, {
              payloadKey: new Uint8Array(16).fill(7),
              newId: () => ROW_ID,
            }),
        ).toThrow();
        return Promise.resolve();
      });
    });
  });
});
