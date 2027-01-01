import { Test } from "@nestjs/testing";
import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../../../generated/prisma/client.ts";
import { ConfigModule } from "../config/config.module.ts";
import { loadControlPlaneConfig } from "../config/control-plane-config.ts";
import { PRISMA_CLIENT, PrismaModule, TRANSACTION_SCOPE } from "./prisma.module.ts";
import { PrismaTransactionScope } from "./transaction-scope.ts";

function aConfig(): ReturnType<typeof loadControlPlaneConfig> {
  return loadControlPlaneConfig({
    HOST: "127.0.0.1",
    PORT: "3000",
    DATABASE_URL: "postgres://s4_app:pw-not-real@localhost:5432/vf_control",
    DASHBOARD_ORIGIN: "http://localhost:5173",
    TRUSTED_PROXY_CIDRS: "none",
    POLICY_ENGINE_ADDRESS: "127.0.0.1:50051",
    ACCESS_TOKEN_SIGNING_KEY: "ERERERERERERERERERERERERERERERERERERERERERE=",
    OAUTH_STATE_KEY: "IiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiI=",
    EMAIL_PAYLOAD_KEY: "MzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzM=",
    AGENT_KEY_HASH_KEY: "REREREREREREREREREREREREREREREREREREREREREQ=",
    LOCAL_KMS_KEY: "VVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVU=",
    LOCAL_KMS_KEY_ID: "local-dev-1",
    GOOGLE_CLIENT_ID: "google-client-id-not-real",
    GOOGLE_CLIENT_SECRET: "google-secret-not-real",
    GOOGLE_REDIRECT_URI: "http://localhost:3000/api/v1/auth/google/callback",
  });
}

describe("PrismaModule", () => {
  it("provides a Prisma client under PRISMA_CLIENT", async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot(aConfig()), PrismaModule],
    }).compile();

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

  it("provides a PrismaTransactionScope under TRANSACTION_SCOPE", async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot(aConfig()), PrismaModule],
    }).compile();

    const scope = moduleRef.get<PrismaTransactionScope>(TRANSACTION_SCOPE, { strict: false });
    expect(scope).toBeInstanceOf(PrismaTransactionScope);
    await moduleRef.close();
  });
});
