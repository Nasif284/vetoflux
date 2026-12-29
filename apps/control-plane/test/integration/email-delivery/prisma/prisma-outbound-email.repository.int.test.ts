import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { IClaimedEmail } from "../../../../src/modules/email-delivery/application/ports/repositories/outbound-email.repository.port.ts";
import { OutboundEmail } from "../../../../src/modules/email-delivery/domain/entities/outbound-email.entity.ts";
import { RetryPolicy } from "../../../../src/modules/email-delivery/domain/services/retry-policy.ts";
import {
  PrismaOutboundEmailRepository,
  type IOutboundEmailSettings,
} from "../../../../src/modules/email-delivery/infrastructure/repositories/prisma-outbound-email.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { EmailAddress } from "../../../../src/shared/domain/value-objects/email-address.value-object.ts";
import { EmailPayload } from "../../../../src/modules/email-delivery/domain/value-objects/email-payload.value-object.ts";
import { EmailTemplate } from "../../../../src/modules/email-delivery/domain/value-objects/email-template.value-object.ts";
import { sealEmailPayload } from "../../../../src/shared/infrastructure/email/email-payload-codec.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";

const PAYLOAD_KEY = new Uint8Array(32).fill(7);
const OTHER_KEY = new Uint8Array(32).fill(8);
const ORIGIN = "https://app.example.com";
const SETTINGS: IOutboundEmailSettings = { payloadKey: PAYLOAD_KEY, dashboardOrigin: ORIGIN };
const NOW = new Date("2026-03-01T12:00:00.000Z");
const EXPIRES_AT = new Date("2026-03-08T12:00:00.000Z");
const INVITE_URL = `${ORIGIN}/invites/accept#token=tok-SECRET-1`;
const SIGNUP_URL = `${ORIGIN}/signup/continue#token=tok-SECRET-2`;
const LOGIN_URL = `${ORIGIN}/login`;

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

function minutes(base: Date, n: number): Date {
  return new Date(base.getTime() + n * 60_000);
}

interface ISeedOptions {
  template?: string;
  toEmail?: string;
  status?: string;
  nextAttemptAt?: Date;
  createdAt?: Date;
  attempts?: number;
  sealedKey?: Uint8Array;
  sealedForRowId?: string;
  record?: Record<string, string>;
}

function inviteRecord(): Record<string, string> {
  return {
    invite_url: INVITE_URL,
    workspace_name: "Acme Security",
    inviter_name: "Alice",
    role: "approver",
    link_expires_at: EXPIRES_AT.toISOString(),
  };
}

async function seedEmail(
  admin: PrismaClient,
  id: string,
  options: ISeedOptions = {},
): Promise<void> {
  const template = options.template ?? "invite";
  const status = options.status ?? "queued";
  const record = options.record ?? inviteRecord();
  const sealed = sealEmailPayload(
    options.sealedKey ?? PAYLOAD_KEY,
    { rowId: options.sealedForRowId ?? id, template },
    record,
  );
  const payload = status === "queued" ? Buffer.from(sealed) : null;
  await admin.$executeRaw`
    INSERT INTO email_outbox (id, to_email, template, payload_enc, status, attempts,
                              next_attempt_at, created_at)
    VALUES (${id}::uuid, ${options.toEmail ?? "bob@example.com"}::citext, ${template}, ${payload}::bytea, ${status},
            ${options.attempts ?? 0}::integer,
            ${options.nextAttemptAt ?? minutes(NOW, -10)}::timestamptz,
            ${options.createdAt ?? minutes(NOW, -20)}::timestamptz)`;
}

interface IStoredRow {
  status: string;
  attempts: number;
  lastError: string | null;
  providerMessageId: string | null;
  sentAt: Date | null;
  nextAttemptAt: Date;
  hasPayload: boolean;
}

async function readRow(admin: PrismaClient, id: string): Promise<IStoredRow> {
  const rows = await admin.$queryRaw<IStoredRow[]>`
    SELECT status, attempts, last_error AS "lastError", provider_message_id AS "providerMessageId",
           sent_at AS "sentAt", next_attempt_at AS "nextAttemptAt",
           payload_enc IS NOT NULL AS "hasPayload"
    FROM email_outbox WHERE id = ${id}::uuid`;
  const row = rows[0];
  if (row === undefined) {
    throw new Error("expected one row");
  }
  return row;
}

async function claimEmail(
  repository: PrismaOutboundEmailRepository,
): Promise<IClaimedEmail | null> {
  const claimed = await repository.claimNextDue(NOW);
  if (claimed?.kind === "invalid_row") {
    throw new Error(`expected a loadable email, got invalid row ${claimed.id}`);
  }
  return claimed;
}

function payloadOf(claimed: IClaimedEmail | null): EmailPayload {
  if (!(claimed?.payload instanceof EmailPayload)) {
    throw new Error(`expected a readable payload, got ${String(claimed?.payload)}`);
  }
  return claimed.payload;
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("PrismaOutboundEmailRepository", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let system: PrismaClient;

  function connect(url: string, maxConnections?: number): PrismaClient {
    const client = createPrismaClient(url, { maxConnections });
    clients.push(client);
    return client;
  }

  function inTransaction<T>(
    work: (repository: PrismaOutboundEmailRepository) => Promise<T>,
    settings: IOutboundEmailSettings = SETTINGS,
  ): Promise<T> {
    return system.$transaction((tx) => work(new PrismaOutboundEmailRepository(tx, settings)));
  }

  beforeAll(() => {
    admin = connect(adminUrl);
    system = connect(requireUrl(urls, "s4_system"), 4);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await admin.$executeRaw`TRUNCATE email_outbox CASCADE`;
  });

  describe("claimNextDue", () => {
    it("claims the oldest due queued row, ordered by next_attempt_at then created_at, with the email fields mapped", async () => {
      await seedEmail(admin, rowId(1), { nextAttemptAt: minutes(NOW, -5) });
      await seedEmail(admin, rowId(2), {
        nextAttemptAt: minutes(NOW, -30),
        createdAt: minutes(NOW, -40),
        attempts: 2,
      });
      await seedEmail(admin, rowId(3), {
        nextAttemptAt: minutes(NOW, -30),
        createdAt: minutes(NOW, -50),
      });

      const claimed = await inTransaction((repository) => claimEmail(repository));

      expect(claimed?.email.id).toBe(rowId(3));
      expect(claimed?.email.template.value).toBe("invite");
      expect(claimed?.email.toEmail.value).toBe("bob@example.com");
      expect(claimed?.email.status).toBe("queued");
      expect(claimed?.email.attempts).toBe(0);
      expect(claimed?.email.nextAttemptAt).toEqual(minutes(NOW, -30));
      expect(claimed?.email.lastError).toBeNull();
    });

    it("claims the earlier next_attempt_at before an older created_at", async () => {
      await seedEmail(admin, rowId(1), {
        nextAttemptAt: minutes(NOW, -5),
        createdAt: minutes(NOW, -60),
      });
      await seedEmail(admin, rowId(2), {
        nextAttemptAt: minutes(NOW, -9),
        createdAt: minutes(NOW, -10),
      });

      const claimed = await inTransaction((repository) => claimEmail(repository));

      expect(claimed?.email.id).toBe(rowId(2));
    });

    it("returns null when nothing is due: sent and failed rows and future retries are skipped", async () => {
      await seedEmail(admin, rowId(1), { status: "sent" });
      await seedEmail(admin, rowId(2), { status: "failed" });
      await seedEmail(admin, rowId(3), { nextAttemptAt: minutes(NOW, 1) });

      const claimed = await inTransaction((repository) => claimEmail(repository));

      expect(claimed).toBeNull();
    });

    it("opens an invite payload with its link, expiry and names", async () => {
      await seedEmail(admin, rowId(1));

      const claimed = await inTransaction((repository) => claimEmail(repository));

      expect(payloadOf(claimed).revealLink()).toBe(INVITE_URL);
      expect(payloadOf(claimed).linkExpiresAt).toEqual(EXPIRES_AT);
      expect(payloadOf(claimed).workspaceName).toBe("Acme Security");
      expect(payloadOf(claimed).inviterName).toBe("Alice");
    });

    it("opens a signup_continue payload from signup_url", async () => {
      await seedEmail(admin, rowId(1), {
        template: "signup_continue",
        record: { signup_url: SIGNUP_URL, link_expires_at: EXPIRES_AT.toISOString() },
      });

      const claimed = await inTransaction((repository) => claimEmail(repository));

      expect(payloadOf(claimed).revealLink()).toBe(SIGNUP_URL);
      expect(payloadOf(claimed).linkExpiresAt).toEqual(EXPIRES_AT);
      expect(payloadOf(claimed).workspaceName).toBeNull();
    });

    it("opens a signup_existing_account payload from login_url", async () => {
      await seedEmail(admin, rowId(1), {
        template: "signup_existing_account",
        record: { login_url: LOGIN_URL, link_expires_at: EXPIRES_AT.toISOString() },
      });

      const claimed = await inTransaction((repository) => claimEmail(repository));

      expect(payloadOf(claimed).revealLink()).toBe(LOGIN_URL);
      expect(payloadOf(claimed).linkExpiresAt).toEqual(EXPIRES_AT);
    });

    it("a queued password_reset email opens with its reset_url", async () => {
      const resetUrl = `${ORIGIN}/reset-password#token=tok-RESET-1`;
      await seedEmail(admin, rowId(1), {
        template: "password_reset",
        record: { reset_url: resetUrl, link_expires_at: EXPIRES_AT.toISOString() },
      });

      const claimed = await inTransaction((repository) => claimEmail(repository));

      expect(claimed?.email.template.value).toBe("password_reset");
      expect(payloadOf(claimed).revealLink()).toBe(resetUrl);
      expect(payloadOf(claimed).linkExpiresAt).toEqual(EXPIRES_AT);
      expect(payloadOf(claimed).workspaceName).toBeNull();
    });

    it("gives link_off_origin for a password_reset link off the dashboard origin", async () => {
      await seedEmail(admin, rowId(1), {
        template: "password_reset",
        record: {
          reset_url: "https://evil.example.com/reset-password#token=1",
          link_expires_at: EXPIRES_AT.toISOString(),
        },
      });

      const claimed = await inTransaction((repository) => claimEmail(repository));

      expect(claimed?.payload).toBe("link_off_origin");
    });

    const unreadable: [string, ISeedOptions][] = [
      ["a payload sealed for another row id", { sealedForRowId: rowId(99) }],
      ["a payload sealed with another key", { sealedKey: OTHER_KEY }],
      [
        "a payload without link_expires_at",
        { record: { invite_url: INVITE_URL, workspace_name: "Acme", inviter_name: "Alice" } },
      ],
      [
        "a payload with an invalid link_expires_at",
        { record: { ...inviteRecord(), link_expires_at: "not-a-date" } },
      ],
      [
        "an invite without the inviter name",
        {
          record: {
            invite_url: INVITE_URL,
            workspace_name: "Acme",
            link_expires_at: EXPIRES_AT.toISOString(),
          },
        },
      ],
      [
        "a password_reset row without reset_url",
        {
          template: "password_reset",
          record: {
            signup_url: `${ORIGIN}/reset-password#token=1`,
            link_expires_at: EXPIRES_AT.toISOString(),
          },
        },
      ],
    ];

    for (const [name, options] of unreadable) {
      it(`still claims the row but gives an unreadable payload for ${name}`, async () => {
        await seedEmail(admin, rowId(1), options);

        const claimed = await inTransaction((repository) => claimEmail(repository));

        expect(claimed?.email.id).toBe(rowId(1));
        expect(claimed?.payload).toBe("unreadable");
      });
    }

    it("gives link_off_origin for a payload whose link is off the dashboard origin", async () => {
      await seedEmail(admin, rowId(1), {
        record: { ...inviteRecord(), invite_url: "https://evil.example.com/invites/accept#t=1" },
      });

      const claimed = await inTransaction((repository) => claimEmail(repository));

      expect(claimed?.email.id).toBe(rowId(1));
      expect(claimed?.payload).toBe("link_off_origin");
    });

    it("gives link_off_origin when the repository was built with another dashboard origin", async () => {
      await seedEmail(admin, rowId(1));

      const claimed = await inTransaction((repository) => claimEmail(repository), {
        payloadKey: PAYLOAD_KEY,
        dashboardOrigin: "https://other.example.com",
      });

      expect(claimed?.payload).toBe("link_off_origin");
    });

    it("reports a row it cannot load as an invalid row, with only its id", async () => {
      await seedEmail(admin, rowId(1), { toEmail: "not-an-address" });

      const claimed = await inTransaction((repository) => repository.claimNextDue(NOW));

      expect(claimed).toEqual({ kind: "invalid_row", id: rowId(1) });
    });

    it("gives a null payload, not a throw, when the repository was built with another key", async () => {
      await seedEmail(admin, rowId(1));

      const claimed = await inTransaction((repository) => claimEmail(repository), {
        payloadKey: OTHER_KEY,
        dashboardOrigin: ORIGIN,
      });

      expect(claimed?.email.id).toBe(rowId(1));
      expect(claimed?.payload).toBe("unreadable");
    });

    it("never lets two workers polling together claim the same row", async () => {
      await seedEmail(admin, rowId(1), { nextAttemptAt: minutes(NOW, -30) });
      await seedEmail(admin, rowId(2), { nextAttemptAt: minutes(NOW, -20) });

      const bothClaimed = deferred();
      let arrived = 0;
      const worker = (): Promise<string | null> =>
        inTransaction(async (repository) => {
          const claimed = await claimEmail(repository);
          arrived += 1;
          if (arrived === 2) {
            bothClaimed.resolve();
          }
          await bothClaimed.promise;
          return claimed?.email.id ?? null;
        });

      const ids = await Promise.all([worker(), worker()]);

      expect([...ids].sort()).toEqual([rowId(1), rowId(2)]);
    });

    it("gives the second worker null, without blocking, when the only due row is locked", async () => {
      await seedEmail(admin, rowId(1));

      const bothClaimed = deferred();
      let arrived = 0;
      const worker = (): Promise<string | null> =>
        inTransaction(async (repository) => {
          const claimed = await claimEmail(repository);
          arrived += 1;
          if (arrived === 2) {
            bothClaimed.resolve();
          }
          await bothClaimed.promise;
          return claimed?.email.id ?? null;
        });

      const ids = await Promise.all([worker(), worker()]);

      expect(ids.filter((id) => id === rowId(1))).toHaveLength(1);
      expect(ids.filter((id) => id === null)).toHaveLength(1);
    });
  });

  describe("save", () => {
    const policy = new RetryPolicy();

    it("stores a sent email with its provider message id, sent time and attempts, and clears the payload", async () => {
      await seedEmail(admin, rowId(1));

      await inTransaction(async (repository) => {
        const claimed = await claimEmail(repository);
        claimed?.email.markSent("msg-42", NOW);
        if (claimed !== null) {
          await repository.save(claimed.email);
        }
      });

      expect(await readRow(admin, rowId(1))).toMatchObject({
        status: "sent",
        providerMessageId: "msg-42",
        sentAt: NOW,
        attempts: 1,
        lastError: null,
        hasPayload: false,
      });
    });

    it("keeps the payload and stores attempts, last error and next attempt after a transient failure", async () => {
      await seedEmail(admin, rowId(1));

      await inTransaction(async (repository) => {
        const claimed = await claimEmail(repository);
        claimed?.email.recordTransientFailure("timeout", NOW, policy);
        if (claimed !== null) {
          await repository.save(claimed.email);
        }
      });

      expect(await readRow(admin, rowId(1))).toMatchObject({
        status: "queued",
        attempts: 1,
        lastError: "timeout",
        nextAttemptAt: minutes(NOW, 1),
        providerMessageId: null,
        sentAt: null,
        hasPayload: true,
      });
    });

    it("stores a failed email with the category code and clears the payload after a permanent failure", async () => {
      await seedEmail(admin, rowId(1));

      await inTransaction(async (repository) => {
        const claimed = await claimEmail(repository);
        claimed?.email.recordPermanentFailure("provider_rejected");
        if (claimed !== null) {
          await repository.save(claimed.email);
        }
      });

      expect(await readRow(admin, rowId(1))).toMatchObject({
        status: "failed",
        lastError: "provider_rejected",
        attempts: 1,
        hasPayload: false,
      });
    });

    it("throws when the row is no longer queued in the database, and leaves it unchanged", async () => {
      await seedEmail(admin, rowId(1), { status: "sent" });
      const stale = OutboundEmail.restore({
        id: rowId(1),
        template: EmailTemplate.create("invite"),
        toEmail: EmailAddress.create("bob@example.com"),
        status: "queued",
        attempts: 0,
        nextAttemptAt: minutes(NOW, -10),
        lastError: null,
        providerMessageId: null,
        sentAt: null,
      });
      stale.recordPermanentFailure("provider_rejected");

      await expect(inTransaction((repository) => repository.save(stale))).rejects.toThrow();

      expect(await readRow(admin, rowId(1))).toMatchObject({
        status: "sent",
        lastError: null,
        attempts: 0,
      });
    });
  });

  describe("markRowInvalid", () => {
    it("fails the row with row_invalid, clears its payload and lets the next row be claimed", async () => {
      await seedEmail(admin, rowId(1), {
        toEmail: "not-an-address",
        nextAttemptAt: minutes(NOW, -30),
      });
      await seedEmail(admin, rowId(2), { nextAttemptAt: minutes(NOW, -20) });

      await inTransaction(async (repository) => {
        const claimed = await repository.claimNextDue(NOW);
        if (claimed?.kind !== "invalid_row") {
          throw new Error("test setup: expected the invalid row first");
        }
        await repository.markRowInvalid(claimed.id);
      });

      expect(await readRow(admin, rowId(1))).toMatchObject({
        status: "failed",
        lastError: "row_invalid",
        attempts: 0,
        hasPayload: false,
      });
      const next = await inTransaction((repository) => claimEmail(repository));
      expect(next?.email.id).toBe(rowId(2));
    });

    it("throws when the row is no longer queued, and leaves it unchanged", async () => {
      await seedEmail(admin, rowId(1), { status: "sent" });

      await expect(
        inTransaction((repository) => repository.markRowInvalid(rowId(1))),
      ).rejects.toThrow();

      expect(await readRow(admin, rowId(1))).toMatchObject({ status: "sent", lastError: null });
    });
  });

  describe("constructor", () => {
    it("throws when the payload key is not 32 bytes", async () => {
      await system.$transaction((tx) => {
        expect(
          () =>
            new PrismaOutboundEmailRepository(tx, {
              payloadKey: new Uint8Array(16).fill(7),
              dashboardOrigin: ORIGIN,
            }),
        ).toThrow();
        return Promise.resolve();
      });
    });
  });
});
