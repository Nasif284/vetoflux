import { afterAll, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { DatabaseRoleError } from "../../../../src/shared/infrastructure/prisma/database-role.check.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { checkEmailWorkerPrivileges } from "../../../../src/modules/email-delivery/infrastructure/repositories/prisma/email-worker-privileges.check.ts";

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

describe("checkEmailWorkerPrivileges", () => {
  const { urls } = inject("postgres");
  const clients: PrismaClient[] = [];

  function connect(url: string): PrismaClient {
    const client = createPrismaClient(url);
    clients.push(client);
    return client;
  }

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  it("passes for the s4_system login", async () => {
    await expect(
      checkEmailWorkerPrivileges(connect(requireUrl(urls, "s4_system"))),
    ).resolves.toBeUndefined();
  });

  it("refuses the s4_app login, which cannot read email_outbox", async () => {
    const error = await rejection(checkEmailWorkerPrivileges(connect(requireUrl(urls, "s4_app"))));

    expect(error).toBeInstanceOf(DatabaseRoleError);
    expect((error as DatabaseRoleError).message).toMatch(/email_outbox/);
  });

  it("the error names the reason and never the connection URL or its password", async () => {
    const appUrl = requireUrl(urls, "s4_app");

    const error = await rejection(checkEmailWorkerPrivileges(connect(appUrl)));

    const message = error instanceof Error ? error.message : String(error);
    expect(message).not.toContain(appUrl);
    expect(message).not.toContain(new URL(appUrl).password);
  });
});
