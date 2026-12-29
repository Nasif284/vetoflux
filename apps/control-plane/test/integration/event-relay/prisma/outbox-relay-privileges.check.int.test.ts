import { afterEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { checkOutboxRelayPrivileges } from "../../../../src/modules/event-relay/infrastructure/repositories/prisma/outbox-relay-privileges.check.ts";
import { DatabaseRoleError } from "../../../../src/shared/infrastructure/prisma/database-role.check.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { requireUrl } from "../../upstreams/upstreams-seed.ts";

describe("checkOutboxRelayPrivileges", () => {
  const { urls } = inject("postgres");
  const clients: PrismaClient[] = [];

  function connectAs(login: string): PrismaClient {
    const client = createPrismaClient(requireUrl(urls, login));
    clients.push(client);
    return client;
  }

  afterEach(async () => {
    await Promise.all(clients.splice(0).map((client) => client.$disconnect()));
  });

  it("the start fails for a login without the relay's rights", async () => {
    for (const login of ["s4_system", "s4_publisher", "s4_app"]) {
      await expect(checkOutboxRelayPrivileges(connectAs(login)), login).rejects.toThrow(
        DatabaseRoleError,
      );
    }
  });

  it("accepts s4_relay", async () => {
    await expect(checkOutboxRelayPrivileges(connectAs("s4_relay"))).resolves.toBeUndefined();
  });
});
