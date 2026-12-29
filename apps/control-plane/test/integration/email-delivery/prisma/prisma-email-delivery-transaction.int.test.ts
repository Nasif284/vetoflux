import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { IEmailDeliveryRepositories } from "../../../../src/modules/email-delivery/application/ports/services/email-delivery-transaction.port.ts";
import { PrismaEmailDeliveryTransaction } from "../../../../src/modules/email-delivery/infrastructure/repositories/prisma/prisma-email-delivery-transaction.ts";
import type { IOutboundEmailSettings } from "../../../../src/modules/email-delivery/infrastructure/repositories/prisma-outbound-email.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { sealEmailPayload } from "../../../../src/shared/infrastructure/email/email-payload-codec.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";

const ROW_ID = "0190a1b2-0000-7000-8000-000000000001";
const PAYLOAD_KEY = new Uint8Array(32).fill(7);
const SETTINGS: IOutboundEmailSettings = {
  payloadKey: PAYLOAD_KEY,
  dashboardOrigin: "https://app.example.com",
};
const NOW = new Date("2026-03-01T12:00:00.000Z");
const SEND_TIMEOUT_MS = 10_000;
const LONG_WORK_MS = 12_000;

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

interface IStoredRow {
  status: string;
  attempts: number;
  hasPayload: boolean;
}

describe("PrismaEmailDeliveryTransaction", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let system: PrismaClient;
  let app: PrismaClient;

  function connect(url: string, maxConnections?: number): PrismaClient {
    const client = createPrismaClient(url, { maxConnections });
    clients.push(client);
    return client;
  }

  async function claimAndMarkSent(repositories: IEmailDeliveryRepositories): Promise<void> {
    const claimed = await repositories.outboundEmails.claimNextDue(NOW);
    if (claimed?.kind !== "email") {
      throw new Error("test setup: expected a due email");
    }
    claimed.email.markSent("msg-1", NOW);
    await repositories.outboundEmails.save(claimed.email);
  }

  async function readRow(): Promise<IStoredRow> {
    const rows = await admin.$queryRaw<IStoredRow[]>`
      SELECT status, attempts, payload_enc IS NOT NULL AS "hasPayload"
      FROM email_outbox WHERE id = ${ROW_ID}::uuid`;
    const row = rows[0];
    if (row === undefined) {
      throw new Error("expected one row");
    }
    return row;
  }

  beforeAll(() => {
    admin = connect(adminUrl);
    system = connect(requireUrl(urls, "s4_system"), 4);
    app = connect(requireUrl(urls, "s4_app"), 2);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await admin.$executeRaw`TRUNCATE email_outbox CASCADE`;
    const payload = sealEmailPayload(
      PAYLOAD_KEY,
      { rowId: ROW_ID, template: "signup_existing_account" },
      { login_url: "https://app.example.com/login", link_expires_at: "2026-03-08T12:00:00.000Z" },
    );
    await admin.$executeRaw`
      INSERT INTO email_outbox (id, to_email, template, payload_enc, next_attempt_at)
      VALUES (${ROW_ID}::uuid, 'bob@example.com'::citext, 'signup_existing_account',
              ${Buffer.from(payload)}::bytea, '2026-03-01T11:00:00Z'::timestamptz)`;
  });

  it("commits the work's save when the work resolves", async () => {
    const transaction = new PrismaEmailDeliveryTransaction(system, SETTINGS);

    await transaction.run(claimAndMarkSent);

    expect(await readRow()).toEqual({ status: "sent", attempts: 1, hasPayload: false });
  });

  it("returns what the work returns", async () => {
    const transaction = new PrismaEmailDeliveryTransaction(system, SETTINGS);

    const result = await transaction.run(() => Promise.resolve("done"));

    expect(result).toBe("done");
  });

  it("rolls back and rethrows the same error when the work rejects, releasing the lock", async () => {
    const transaction = new PrismaEmailDeliveryTransaction(system, SETTINGS);
    const failure = new Error("send crashed");

    await expect(
      transaction.run(async (repositories) => {
        await claimAndMarkSent(repositories);
        throw failure;
      }),
    ).rejects.toBe(failure);

    expect(await readRow()).toEqual({ status: "queued", attempts: 0, hasPayload: true });
    const reclaimed = await transaction.run((repositories) =>
      repositories.outboundEmails.claimNextDue(NOW),
    );
    expect(reclaimed).toMatchObject({ kind: "email", email: { id: ROW_ID } });
  });

  it("still commits work that outlasts the 10-second send timeout", async () => {
    expect(LONG_WORK_MS).toBeGreaterThan(SEND_TIMEOUT_MS);
    const transaction = new PrismaEmailDeliveryTransaction(system, SETTINGS);

    await transaction.run(async (repositories) => {
      const claimed = await repositories.outboundEmails.claimNextDue(NOW);
      if (claimed?.kind !== "email") {
        throw new Error("test setup: expected a due email");
      }
      await sleep(LONG_WORK_MS);
      claimed.email.markSent("msg-slow", NOW);
      await repositories.outboundEmails.save(claimed.email);
    });

    expect(await readRow()).toEqual({ status: "sent", attempts: 1, hasPayload: false });
  }, 30_000);

  it("cannot read email_outbox as s4_app: claiming rejects with permission denied", async () => {
    const transaction = new PrismaEmailDeliveryTransaction(app, SETTINGS);

    await expect(
      transaction.run((repositories) => repositories.outboundEmails.claimNextDue(NOW)),
    ).rejects.toThrow(/permission denied/i);
  });
});
