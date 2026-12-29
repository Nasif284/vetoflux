import { open } from "@vetoflux/crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { openEmailPayload } from "../../../../src/shared/infrastructure/email/email-payload-codec.ts";
import { EmailAddress } from "../../../../src/shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { PrismaIdentityTransaction } from "../../../../src/modules/identity/infrastructure/repositories/prisma/prisma-identity-transaction.ts";
import { PrismaEmailOutboxRepository } from "../../../../src/modules/identity/infrastructure/repositories/prisma-email-outbox.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { PrismaTransactionScope } from "../../../../src/shared/infrastructure/prisma/transaction-scope.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const EMAIL_A = "alice@example.com";
const EMAIL_B = "bob@example.com";
const TOKEN = "tok-SECRET-abc123XYZ";
const LINK = `https://app.example.com/signup/complete#token=${TOKEN}`;
const LINK_EXPIRES_AT = new Date("2026-12-08T11:00:00.000Z");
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

function userIdOf(id: string): UserId {
  return UserId.create(id);
}

function seedUser(admin: PrismaClient, id: string, email: string): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at)
    VALUES (${id}::uuid, ${email}::citext, 'Test User', 'stamp', now(), now())`;
}

interface IStoredEmail {
  id: string;
  workspaceId: string | null;
  toEmail: string;
  template: string;
  status: string;
  payloadEnc: Uint8Array;
}

async function readOutbox(admin: PrismaClient): Promise<IStoredEmail[]> {
  return admin.$queryRaw<IStoredEmail[]>`
    SELECT id::text AS "id", workspace_id::text AS "workspaceId", to_email::text AS "toEmail",
           template, status, payload_enc AS "payloadEnc"
    FROM email_outbox ORDER BY id`;
}

function requireRow(rows: IStoredEmail[]): IStoredEmail {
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

  function enqueueSignup(newId: () => string, payloadKey: Uint8Array = PAYLOAD_KEY): Promise<void> {
    return app.$transaction((tx) =>
      new PrismaEmailOutboxRepository(tx, { payloadKey, newId }).enqueueSignupEmail({
        toEmail: EmailAddress.create(EMAIL_A),
        signupUrl: LINK,
        linkExpiresAt: LINK_EXPIRES_AT,
      }),
    );
  }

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

    await enqueueSignup(newId);
    await enqueueSignup(newId);

    const rows = await readOutbox(admin);
    expect(rows).toHaveLength(2);
    const [first, second] = rows;
    expect(first?.id).not.toBe(second?.id);
    const nonceOf = (row: IStoredEmail | undefined): string =>
      Buffer.from(row?.payloadEnc.subarray(0, NONCE_BYTES) ?? new Uint8Array()).toString("hex");
    expect(nonceOf(first)).not.toBe(nonceOf(second));
  });

  it("refuses when the payload key is not 32 bytes", async () => {
    await rejectionOf(() => enqueueSignup(() => ROW_ID, new Uint8Array(16).fill(7)));

    expect(await readOutbox(admin)).toEqual([]);
  });

  it("payload codec: identity's rows still open after the move to the shared codec", async () => {
    const SIGNUP_ROW_ID = "0190a1b2-0000-7000-8000-0000000c0001";
    const EXISTING_ROW_ID = "0190a1b2-0000-7000-8000-0000000c0002";
    const ids = [SIGNUP_ROW_ID, EXISTING_ROW_ID];
    let next = 0;
    const newId = (): string => {
      const id = ids[next];
      next += 1;
      if (id === undefined) {
        throw new Error("test setup: more ids requested than prepared");
      }
      return id;
    };
    const loginUrl = "https://app.example.com/login";

    await app.$transaction(async (tx) => {
      const repository = new PrismaEmailOutboxRepository(tx, { payloadKey: PAYLOAD_KEY, newId });
      await repository.enqueueSignupEmail({
        toEmail: EmailAddress.create(EMAIL_A),
        signupUrl: LINK,
        linkExpiresAt: LINK_EXPIRES_AT,
      });
      await repository.enqueueExistingAccountEmail({
        toEmail: EmailAddress.create(EMAIL_B),
        loginUrl,
        linkExpiresAt: LINK_EXPIRES_AT,
      });
    });

    const rows = await readOutbox(admin);
    expect(rows).toHaveLength(2);
    const opened = new Map(
      rows.map((row) => [
        row.template,
        openEmailPayload(PAYLOAD_KEY, { rowId: row.id, template: row.template }, row.payloadEnc),
      ]),
    );
    expect(opened.get("signup_continue")).toEqual({
      signup_url: LINK,
      link_expires_at: LINK_EXPIRES_AT.toISOString(),
    });
    expect(opened.get("signup_existing_account")).toEqual({
      login_url: loginUrl,
      link_expires_at: LINK_EXPIRES_AT.toISOString(),
    });
  });

  describe("sign-up emails (asSignup, no app.user_id)", () => {
    const SIGNUP_ID = "0190a1b2-0000-7000-8000-0000000b0001";
    const EXISTING_ID = "0190a1b2-0000-7000-8000-0000000b0002";
    const SIGNUP_TOKEN = "tok-SIGNUP-SECRET-xyz789";
    const SIGNUP_URL = `https://app.example.com/signup/complete#token=${SIGNUP_TOKEN}`;
    const LOGIN_URL = "https://app.example.com/login";
    const STRANGER = "stranger@example.com";

    function transactionWith(ids: string[]): PrismaIdentityTransaction {
      let next = 0;
      return new PrismaIdentityTransaction(
        app,
        {
          emailPayloadKey: PAYLOAD_KEY,
          newId: () => {
            const id = ids[next];
            next += 1;
            if (id === undefined) {
              throw new Error("test setup: more ids requested than prepared");
            }
            return id;
          },
        },
        new PrismaTransactionScope(app),
      );
    }

    function byId(rows: IStoredEmail[], id: string): IStoredEmail {
      const row = rows.find((candidate) => candidate.id === id);
      if (row === undefined) {
        throw new Error(`expected an outbox row ${id}`);
      }
      return row;
    }

    it("enqueueSignupEmail stores one signup_continue row for an address with no account, with an encrypted link", async () => {
      await transactionWith([SIGNUP_ID]).asSignup((repositories) =>
        repositories.emailOutbox.enqueueSignupEmail({
          toEmail: EmailAddress.create(STRANGER),
          signupUrl: SIGNUP_URL,
          linkExpiresAt: LINK_EXPIRES_AT,
        }),
      );

      const row = requireRow(await readOutbox(admin));
      expect(row.id).toBe(SIGNUP_ID);
      expect(row.template).toBe("signup_continue");
      expect(row.toEmail).toBe(STRANGER);
      expect(row.workspaceId).toBeNull();
      expect(row.status).toBe("queued");

      const rawBytes = Buffer.from(row.payloadEnc);
      expect(rawBytes.includes(Buffer.from(SIGNUP_URL, "utf8"))).toBe(false);
      expect(rawBytes.includes(Buffer.from(SIGNUP_TOKEN, "utf8"))).toBe(false);

      const plaintext = decryptPayload(row.payloadEnc, PAYLOAD_KEY, `${SIGNUP_ID}|signup_continue`);
      expect(JSON.parse(plaintext ?? "null")).toEqual({
        signup_url: SIGNUP_URL,
        link_expires_at: LINK_EXPIRES_AT.toISOString(),
      });
      expect(
        decryptPayload(row.payloadEnc, PAYLOAD_KEY, `${SIGNUP_ID}|signup_existing_account`),
      ).toBeNull();
      expect(
        decryptPayload(row.payloadEnc, PAYLOAD_KEY, `${EXISTING_ID}|signup_continue`),
      ).toBeNull();
      expect(decryptPayload(row.payloadEnc, PAYLOAD_KEY, `${SIGNUP_ID}|password_reset`)).toBeNull();
      expect(
        decryptPayload(row.payloadEnc, new Uint8Array(32).fill(8), `${SIGNUP_ID}|signup_continue`),
      ).toBeNull();
    });

    it("enqueueExistingAccountEmail stores one signup_existing_account row, encrypted, bound to its own template", async () => {
      await transactionWith([EXISTING_ID]).asSignup((repositories) =>
        repositories.emailOutbox.enqueueExistingAccountEmail({
          toEmail: EmailAddress.create(EMAIL_A),
          loginUrl: LOGIN_URL,
          linkExpiresAt: LINK_EXPIRES_AT,
        }),
      );

      const row = requireRow(await readOutbox(admin));
      expect(row.id).toBe(EXISTING_ID);
      expect(row.template).toBe("signup_existing_account");
      expect(row.toEmail).toBe(EMAIL_A);
      expect(row.workspaceId).toBeNull();
      expect(row.status).toBe("queued");
      expect(Buffer.from(row.payloadEnc).includes(Buffer.from(LOGIN_URL, "utf8"))).toBe(false);

      const plaintext = decryptPayload(
        row.payloadEnc,
        PAYLOAD_KEY,
        `${EXISTING_ID}|signup_existing_account`,
      );
      expect(JSON.parse(plaintext ?? "null")).toEqual({
        login_url: LOGIN_URL,
        link_expires_at: LINK_EXPIRES_AT.toISOString(),
      });
      expect(
        decryptPayload(row.payloadEnc, PAYLOAD_KEY, `${EXISTING_ID}|signup_continue`),
      ).toBeNull();
    });

    it("both methods in one asSignup transaction store one row each, and a rejection stores neither", async () => {
      await transactionWith([SIGNUP_ID, EXISTING_ID]).asSignup(async (repositories) => {
        await repositories.emailOutbox.enqueueSignupEmail({
          toEmail: EmailAddress.create(STRANGER),
          signupUrl: SIGNUP_URL,
          linkExpiresAt: LINK_EXPIRES_AT,
        });
        await repositories.emailOutbox.enqueueExistingAccountEmail({
          toEmail: EmailAddress.create(EMAIL_A),
          loginUrl: LOGIN_URL,
          linkExpiresAt: LINK_EXPIRES_AT,
        });
      });

      const rows = await readOutbox(admin);
      expect(rows).toHaveLength(2);
      expect(byId(rows, SIGNUP_ID).template).toBe("signup_continue");
      expect(byId(rows, EXISTING_ID).template).toBe("signup_existing_account");

      await admin.$executeRaw`TRUNCATE email_outbox`;
      await rejectionOf(() =>
        transactionWith([SIGNUP_ID]).asSignup(async (repositories) => {
          await repositories.emailOutbox.enqueueSignupEmail({
            toEmail: EmailAddress.create(STRANGER),
            signupUrl: SIGNUP_URL,
            linkExpiresAt: LINK_EXPIRES_AT,
          });
          throw new Error("work failed");
        }),
      );
      expect(await readOutbox(admin)).toEqual([]);
    });
  });

  describe("password reset emails (asUser)", () => {
    const RESET_ID = "0190a1b2-0000-7000-8000-0000000d0001";
    const RESET_TOKEN = "tok-RESET-SECRET-q1w2e3";
    const RESET_URL = `https://app.example.com/reset-password#token=${RESET_TOKEN}`;

    function transaction(): PrismaIdentityTransaction {
      return new PrismaIdentityTransaction(
        app,
        { emailPayloadKey: PAYLOAD_KEY, newId: () => RESET_ID },
        new PrismaTransactionScope(app),
      );
    }

    function enqueueReset(asUserId: string, toEmail: string): Promise<void> {
      return transaction().asUser(userIdOf(asUserId), (repositories) =>
        repositories.emailOutbox.enqueuePasswordResetEmail({
          toEmail: EmailAddress.create(toEmail),
          resetUrl: RESET_URL,
          linkExpiresAt: LINK_EXPIRES_AT,
        }),
      );
    }

    it("a reset payload does not contain the token or link in plain text and opens only with its row id and template", async () => {
      await enqueueReset(USER_A, EMAIL_A);

      const row = requireRow(await readOutbox(admin));
      expect(row).toMatchObject({
        id: RESET_ID,
        workspaceId: null,
        toEmail: EMAIL_A,
        template: "password_reset",
        status: "queued",
      });
      const raw = Buffer.from(row.payloadEnc).toString("latin1");
      expect(raw).not.toContain(RESET_TOKEN);
      expect(raw).not.toContain("reset-password");
      expect(
        openEmailPayload(
          PAYLOAD_KEY,
          { rowId: RESET_ID, template: "password_reset" },
          row.payloadEnc,
        ),
      ).toEqual({ reset_url: RESET_URL, link_expires_at: LINK_EXPIRES_AT.toISOString() });
      expect(decryptPayload(row.payloadEnc, PAYLOAD_KEY, `${RESET_ID}|signup_continue`)).toBeNull();
      expect(decryptPayload(row.payloadEnc, PAYLOAD_KEY, `${ROW_ID}|password_reset`)).toBeNull();
      expect(
        decryptPayload(row.payloadEnc, PAYLOAD_KEY, `${RESET_ID}|password_reset`),
      ).not.toBeNull();
    });

    it("refuses a reset email to another user's address and stores nothing", async () => {
      await rejectionOf(() => enqueueReset(USER_A, EMAIL_B));

      expect(await readOutbox(admin)).toEqual([]);
    });
  });
});
