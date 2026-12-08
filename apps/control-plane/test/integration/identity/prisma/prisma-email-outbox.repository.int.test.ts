import { open } from "@vetoflux/crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { EmailAddress } from "../../../../src/modules/identity/domain/value-objects/email-address.value-object.ts";
import { PrismaEmailOutboxRepository } from "../../../../src/modules/identity/infrastructure/prisma/repositories/prisma-email-outbox.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withUser } from "../../../../src/shared/infrastructure/prisma/rls-context.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const EMAIL_A = "alice@example.com";
const EMAIL_B = "bob@example.com";
const TOKEN = "tok-SECRET-abc123XYZ";
const VERIFY_URL = `https://app.example.com/verify-email?token=${TOKEN}`;
const PAYLOAD_KEY = new Uint8Array(32).fill(7);
const NONCE_BYTES = 12;
const ROW_ID = "0190a1b2-0000-7000-8000-0000000a0001";

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function seedUser(admin: PrismaClient, id: string, email: string): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO users (id, email, display_name, security_stamp, updated_at)
    VALUES (${id}::uuid, ${email}::citext, 'Test User', 'stamp', now())`;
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

function requireRow(rows: StoredEmail[]): StoredEmail {
  const row = rows[0];
  if (rows.length !== 1 || row === undefined) {
    throw new Error(`expected exactly one outbox row, found ${String(rows.length)}`);
  }
  return row;
}

async function rejectionOf(work: () => Promise<unknown>): Promise<unknown> {
  try {
    await work();
  } catch (error: unknown) {
    return error;
  }
  throw new Error("expected the work to reject");
}

function decryptPayload(
  payloadEnc: Uint8Array,
  key: Uint8Array,
  associatedData: string,
): string | null {
  const plaintext = open(
    key,
    { nonce: payloadEnc.subarray(0, NONCE_BYTES), ciphertext: payloadEnc.subarray(NONCE_BYTES) },
    new TextEncoder().encode(associatedData),
  );
  return plaintext === null ? null : new TextDecoder().decode(plaintext);
}

describe("PrismaEmailOutboxRepository", () => {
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
    await admin.$executeRaw`
      TRUNCATE email_outbox, refresh_tokens, user_action_tokens, user_external_logins, users CASCADE`;
    await seedUser(admin, USER_A, EMAIL_A);
    await seedUser(admin, USER_B, EMAIL_B);
  });

  function enqueueAs(
    userId: string,
    toEmail: string,
    newId: () => string,
    payloadKey: Uint8Array = PAYLOAD_KEY,
  ): Promise<void> {
    return withUser(app, userId, (tx) =>
      new PrismaEmailOutboxRepository(tx, { payloadKey, newId }).enqueueVerificationEmail({
        toEmail: EmailAddress.create(toEmail),
        verifyUrl: VERIFY_URL,
      }),
    );
  }

  it("payload_enc does not contain the token or link in plain text, and decrypts only with the right associated data", async () => {
    await enqueueAs(USER_A, EMAIL_A, () => ROW_ID);

    const row = requireRow(await readOutbox(admin));
    const rawBytes = Buffer.from(row.payloadEnc);
    expect(rawBytes.includes(Buffer.from(VERIFY_URL, "utf8"))).toBe(false);
    expect(rawBytes.includes(Buffer.from(TOKEN, "utf8"))).toBe(false);

    const plaintext = decryptPayload(row.payloadEnc, PAYLOAD_KEY, `${ROW_ID}|email_verify`);
    expect(plaintext).not.toBeNull();
    expect(JSON.parse(plaintext ?? "")).toEqual({ verify_url: VERIFY_URL });

    const otherId = "0190a1b2-0000-7000-8000-0000000a0002";
    expect(decryptPayload(row.payloadEnc, PAYLOAD_KEY, `${otherId}|email_verify`)).toBeNull();
    expect(decryptPayload(row.payloadEnc, PAYLOAD_KEY, `${ROW_ID}|password_reset`)).toBeNull();
    expect(
      decryptPayload(row.payloadEnc, new Uint8Array(32).fill(8), `${ROW_ID}|email_verify`),
    ).toBeNull();
  });

  it("queues a row with template email_verify, status queued, no workspace and the user's address", async () => {
    await enqueueAs(USER_A, EMAIL_A, () => ROW_ID);

    const row = requireRow(await readOutbox(admin));
    expect(row.id).toBe(ROW_ID);
    expect(row.template).toBe("email_verify");
    expect(row.status).toBe("queued");
    expect(row.workspaceId).toBeNull();
    expect(row.toEmail).toBe(EMAIL_A);
  });

  it("two enqueues give different nonces and ids", async () => {
    const ids = [ROW_ID, "0190a1b2-0000-7000-8000-0000000a0002"];
    let next = 0;
    const newId = (): string => {
      const id = ids[next];
      next += 1;
      if (id === undefined) {
        throw new Error("test setup: more ids requested than prepared");
      }
      return id;
    };

    await enqueueAs(USER_A, EMAIL_A, newId);
    await enqueueAs(USER_A, EMAIL_A, newId);

    const rows = await readOutbox(admin);
    expect(rows).toHaveLength(2);
    const [first, second] = rows;
    expect(first?.id).not.toBe(second?.id);
    const nonceOf = (row: StoredEmail | undefined): string =>
      Buffer.from(row?.payloadEnc.subarray(0, NONCE_BYTES) ?? new Uint8Array()).toString("hex");
    expect(nonceOf(first)).not.toBe(nonceOf(second));
  });

  it("refuses an email to another user's address (RLS policy)", async () => {
    await rejectionOf(() => enqueueAs(USER_A, EMAIL_B, () => ROW_ID));

    expect(await readOutbox(admin)).toEqual([]);
  });

  it("refuses when the payload key is not 32 bytes", async () => {
    await rejectionOf(() => enqueueAs(USER_A, EMAIL_A, () => ROW_ID, new Uint8Array(16).fill(7)));

    expect(await readOutbox(admin)).toEqual([]);
  });
});
