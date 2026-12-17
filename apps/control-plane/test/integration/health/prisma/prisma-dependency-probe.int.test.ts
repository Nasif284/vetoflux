import { afterAll, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { PrismaDependencyProbe } from "../../../../src/modules/health/infrastructure/repositories/prisma/prisma-dependency-probe.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

describe("PrismaDependencyProbe", () => {
  const { urls } = inject("postgres");
  const appUrl = requireUrl(urls, "s4_app");
  const clients: PrismaClient[] = [];

  function connect(url: string): PrismaClient {
    const client = createPrismaClient(url);
    clients.push(client);
    return client;
  }

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  it("check resolves against a reachable database", async () => {
    const probe = new PrismaDependencyProbe(connect(appUrl));

    expect(probe.name).toBe("postgres");
    await expect(probe.check()).resolves.toBeUndefined();
  });

  it("check rejects when the database refuses the login", async () => {
    const wrongPassword = new URL(appUrl);
    wrongPassword.password = "not-the-password";
    const probe = new PrismaDependencyProbe(connect(wrongPassword.toString()));

    await expect(probe.check()).rejects.toThrow();
  });

  it("check rejects for a login that owns tables", async () => {
    const migrator = connect(requireUrl(urls, "s4_migrator"));
    try {
      await migrator.$executeRaw`CREATE TABLE probe_owned (id int)`;
      const probe = new PrismaDependencyProbe(migrator);

      await expect(probe.check()).rejects.toThrow(/owns tables/);
    } finally {
      await migrator.$executeRaw`DROP TABLE IF EXISTS probe_owned`;
    }
  });
});
