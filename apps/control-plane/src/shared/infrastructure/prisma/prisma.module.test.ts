import { Test } from "@nestjs/testing";
import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../../../generated/prisma/client.ts";
import { ConfigModule } from "../config/config.module.ts";
import { loadControlPlaneConfig } from "../config/control-plane-config.ts";
import { PRISMA_CLIENT, PrismaModule } from "./prisma.module.ts";

function aConfig(): ReturnType<typeof loadControlPlaneConfig> {
  return loadControlPlaneConfig({
    HOST: "127.0.0.1",
    PORT: "3000",
    DATABASE_URL: "postgres://s4_app:pw-not-real@localhost:5432/vf_control",
    DASHBOARD_ORIGIN: "http://localhost:5173",
    TRUSTED_PROXY_CIDRS: "none",
  });
}

describe("PrismaModule", () => {
  it("provides a Prisma client under PRISMA_CLIENT", async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot(aConfig()), PrismaModule],
    }).compile();

    // Prisma's client is a proxy, so neither instanceof nor printing it works; check its methods.
    const prisma = moduleRef.get<PrismaClient>(PRISMA_CLIENT, { strict: false });
    expect(typeof prisma.$transaction).toBe("function");
    expect(typeof prisma.$queryRaw).toBe("function");
    await moduleRef.close();
  });

  it("disconnects the client when the application shuts down", async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot(aConfig()), PrismaModule],
    }).compile();
    const prisma = moduleRef.get<PrismaClient>(PRISMA_CLIENT, { strict: false });
    const disconnect = vi.spyOn(prisma, "$disconnect");

    await moduleRef.close();

    expect(disconnect).toHaveBeenCalledOnce();
  });
});
