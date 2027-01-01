import { afterEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { checkConfigPublisherPrivileges } from "../../../../src/modules/config-publish/infrastructure/repositories/prisma/config-publisher-privileges.check.ts";
import { DatabaseRoleError } from "../../../../src/shared/infrastructure/prisma/database-role.check.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { requireUrl } from "../../upstreams/upstreams-seed.ts";

describe("checkConfigPublisherPrivileges", () => {
  const { adminUrl, urls } = inject("postgres");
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

  it("refuses s4_publisher when it cannot read the active policy", async () => {
    client = createPrismaClient(adminUrl);

    await expect(
      client.$transaction(async (tx) => {
        await tx.$executeRaw`
          REVOKE SELECT ("compiled_bundle") ON "policy_versions" FROM s4_publisher`;
        await tx.$executeRaw`SET LOCAL ROLE s4_publisher`;
        // Throws, so the right that other tests need is rolled back.
        await checkConfigPublisherPrivileges(tx);
      }),
    ).rejects.toThrow(DatabaseRoleError);
  });

  it("accepts s4_publisher", async () => {
    await expect(
      checkConfigPublisherPrivileges(connectAs("s4_publisher")),
    ).resolves.toBeUndefined();
  });
});
