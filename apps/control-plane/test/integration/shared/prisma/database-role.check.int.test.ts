import { createLogin } from "@vetoflux/testkit/postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { checkDatabaseRole } from "../../../../src/shared/infrastructure/prisma/database-role.check.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

async function rejectionMessage(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("expected the promise to reject");
}

describe("checkDatabaseRole", () => {
  const { adminUrl, urls } = inject("postgres");
  const migratorUrl = requireUrl(urls, "s4_migrator");
  const clients: PrismaClient[] = [];
  let migrator: PrismaClient;

  function connect(url: string): PrismaClient {
    const client = createPrismaClient(url);
    clients.push(client);
    return client;
  }

  beforeAll(() => {
    migrator = connect(migratorUrl);
  });

  afterAll(async () => {
    await migrator.$executeRaw`DROP TABLE IF EXISTS role_check_owned`;
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  it("startup is refused when connected as the table owner", async () => {
    await migrator.$executeRaw`CREATE TABLE IF NOT EXISTS role_check_owned (id int)`;

    await expect(checkDatabaseRole(connect(migratorUrl))).rejects.toThrow(/owns tables/);
  });

  it("startup is refused when the login inherits the table owner's rights", async () => {
    await migrator.$executeRaw`CREATE TABLE IF NOT EXISTS role_check_owned (id int)`;
    const admin = connect(adminUrl);
    // Security: a member of the owning role counts as an owner in Postgres, so RLS is skipped.
    await admin.$executeRaw`GRANT s4_migrator TO s4_app`;
    try {
      await expect(checkDatabaseRole(connect(requireUrl(urls, "s4_app")))).rejects.toThrow(
        /owns tables/,
      );
    } finally {
      await admin.$executeRaw`REVOKE s4_migrator FROM s4_app`;
    }
  });

  it("startup is refused when the login can create temporary objects", async () => {
    const admin = connect(adminUrl);
    await admin.$executeRaw`GRANT TEMP ON DATABASE vf_control TO s4_app`;
    try {
      await expect(checkDatabaseRole(connect(requireUrl(urls, "s4_app")))).rejects.toThrow(
        /create temporary objects/,
      );
    } finally {
      await admin.$executeRaw`REVOKE TEMP ON DATABASE vf_control FROM s4_app`;
    }
  });

  it("startup is refused for a role with BYPASSRLS", async () => {
    const bypassUrl = await createLogin(adminUrl, {
      database: "vf_control",
      login: { name: "s4_app_bypass", kind: "app", bypassRls: true },
    });

    await expect(checkDatabaseRole(connect(bypassUrl))).rejects.toThrow(/BYPASSRLS/);
  });

  it("startup is refused for a superuser", async () => {
    await expect(checkDatabaseRole(connect(adminUrl))).rejects.toThrow(/superuser/);
  });

  it("the error never contains the connection URL or its password", async () => {
    const message = await rejectionMessage(checkDatabaseRole(connect(adminUrl)));

    expect(message).not.toContain(adminUrl);
    expect(message).not.toContain(new URL(adminUrl).password);
  });

  it("a plain app login passes", async () => {
    await expect(checkDatabaseRole(connect(requireUrl(urls, "s4_app")))).resolves.toBeUndefined();
  });
});
