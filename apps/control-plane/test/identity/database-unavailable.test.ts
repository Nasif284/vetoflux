// Spec s4-sign-in §10 (fail-closed table): when the database cannot be reached, answers in time or
// is locked too long, a unit of work fails with VF_DEPENDENCY_UNAVAILABLE (503), not a raw
// driver error (500). Runs on a real migrated Postgres as the s4_app login.
import { randomUUID } from "node:crypto";
import { localKeyProvider } from "@vetoflux/crypto";
import { DomainError } from "@vetoflux/errors";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "../../src/infrastructure/prisma/create-prisma-client.ts";
import type { IdGenerator } from "../../src/modules/identity/application/ports/id-generator.ts";
import { DisplayName } from "../../src/modules/identity/domain/display-name.ts";
import { Email } from "../../src/modules/identity/domain/email.ts";
import { User } from "../../src/modules/identity/domain/user.ts";
import { PrismaIdentityUnitOfWork } from "../../src/modules/identity/infrastructure/prisma/prisma-identity-unit-of-work.ts";
import { startMigratedPostgres, type MigratedPostgres } from "../support/migrated-postgres.ts";

const NOW = new Date("2026-12-04T10:00:00.000Z");
const KEY = new Uint8Array(32).fill(7);
const ids: IdGenerator = { next: () => randomUUID() };

let db: MigratedPostgres;
let prisma: ReturnType<typeof createPrismaClient>;
let uow: PrismaIdentityUnitOfWork;

beforeAll(async () => {
  db = await startMigratedPostgres();
  prisma = createPrismaClient(db.appDatabaseUrl);
  uow = new PrismaIdentityUnitOfWork({ prisma, ids, emailPayloadKeys: localKeyProvider(KEY) });
}, 120_000);

afterAll(async () => {
  await prisma.$disconnect();
  await db.stop();
});

function newUser(email: string = `${randomUUID()}@example.com`): User {
  return User.register({
    id: randomUUID(),
    email: Email.create(email),
    displayName: DisplayName.create("Test User"),
    passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA",
    securityStamp: randomUUID(),
    now: NOW,
  });
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe("database unavailable", () => {
  it("rejects a unit of work on an unreachable database with VF_DEPENDENCY_UNAVAILABLE", async () => {
    const closed = createPrismaClient("postgresql://s4_app:x@127.0.0.1:1/vf_control");
    try {
      const closedUow = new PrismaIdentityUnitOfWork({
        prisma: closed,
        ids,
        emailPayloadKeys: localKeyProvider(KEY),
      });

      const error = await rejectionOf(closedUow.run(null, (s) => s.users.findById(randomUUID())));

      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe("VF_DEPENDENCY_UNAVAILABLE");
      expect((error as DomainError).cause).toBeDefined();
    } finally {
      await closed.$disconnect();
    }
  }, 30_000);

  it("sets the session limits on every S4 connection", async () => {
    const client = createPrismaClient(db.appDatabaseUrl);
    try {
      const show = async (name: string): Promise<string> => {
        // `name` is one of three constants below, never request data.
        const rows = await client.$queryRawUnsafe<Record<string, string>[]>(`SHOW ${name}`);
        return Object.values(rows[0] ?? {})[0] ?? "";
      };

      expect(await show("statement_timeout")).toBe("5s");
      expect(await show("lock_timeout")).toBe("2s");
      expect(await show("idle_in_transaction_session_timeout")).toBe("10s");
    } finally {
      await client.$disconnect();
    }
  }, 30_000);

  it("gives VF_DEPENDENCY_UNAVAILABLE when a row lock is held longer than lock_timeout", async () => {
    const user = newUser();
    await uow.run(null, (s) => s.users.insert(user));

    let holding!: () => void;
    const lockTaken = new Promise<void>((resolve) => {
      holding = resolve;
    });
    // Holds the user's row lock for about 3 s, longer than the 2 s lock_timeout.
    const holder = uow.run(user.id, async (s) => {
      await s.users.findById(user.id);
      holding();
      await sleep(3000);
    });
    await lockTaken;

    const error = await rejectionOf(uow.run(user.id, (s) => s.users.findById(user.id)));
    await holder;

    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe("VF_DEPENDENCY_UNAVAILABLE");
  }, 30_000);

  it("leaves a domain conflict (a taken email) as VF_CONFLICT", async () => {
    const first = newUser();
    await uow.run(null, (s) => s.users.insert(first));

    const error = await rejectionOf(
      uow.run(null, (s) => s.users.insert(newUser(first.email.value))),
    );

    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe("VF_CONFLICT");
  }, 30_000);
});
