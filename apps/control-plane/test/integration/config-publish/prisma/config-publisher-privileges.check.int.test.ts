import { afterEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { checkConfigPublisherPrivileges } from "../../../../src/modules/config-publish/infrastructure/repositories/prisma/config-publisher-privileges.check.ts";
import { DatabaseRoleError } from "../../../../src/shared/infrastructure/prisma/database-role.check.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { requireUrl } from "../../upstreams/upstreams-seed.ts";

describe("checkConfigPublisherPrivileges", () => {
  const { urls } = inject("postgres");
  let client: PrismaClient | null = null;

  function connectAs(login: string): PrismaClient {
    client = createPrismaClient(requireUrl(urls, login));
    return client;
  }

  afterEach(async () => {
    await client?.$disconnect();
  });

  it.each(["s4_app", "s4_system"])("refuses the login %s", async (login) => {
    await expect(checkConfigPublisherPrivileges(connectAs(login))).rejects.toThrow(
      DatabaseRoleError,
    );
  });

  it("accepts s4_publisher", async () => {
    await expect(
      checkConfigPublisherPrivileges(connectAs("s4_publisher")),
    ).resolves.toBeUndefined();
  });
});
