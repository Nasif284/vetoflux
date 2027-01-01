import { Module } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { describe, expect, it } from "vitest";
import { ConfigModule } from "../../shared/infrastructure/config/config.module.ts";
import { loadControlPlaneConfig } from "../../shared/infrastructure/config/control-plane-config.ts";
import { PrismaModule } from "../../shared/infrastructure/prisma/prisma.module.ts";
import { CheckReadinessUseCase } from "./application/use-cases/check-readiness.use-case.ts";
import {
  CHECK_READINESS,
  type ICheckReadiness,
} from "./application/ports/use-cases/check-readiness.use-case.port.ts";
import { HealthModule } from "./health.module.ts";
import { HealthController } from "./interface/http/controllers/health.controller.ts";

const CONSUMER = Symbol("Consumer");

@Module({
  imports: [HealthModule],
  providers: [
    {
      provide: CONSUMER,
      useFactory: (checkReadiness: ICheckReadiness) => checkReadiness,
      inject: [CHECK_READINESS],
    },
  ],
})
class ConsumerModule {}

describe("HealthModule", () => {
  it("provides CheckReadiness and the HealthController", async () => {
    const config = loadControlPlaneConfig({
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
      READINESS_TIMEOUT_MS: "1000",
    });

    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot(config), PrismaModule, HealthModule],
    }).compile();

    expect(moduleRef.get(CHECK_READINESS, { strict: false })).toBeInstanceOf(CheckReadinessUseCase);
    expect(moduleRef.get(HealthController, { strict: false })).toBeInstanceOf(HealthController);
    await moduleRef.close();
  });
  it("exports CheckReadiness to the modules that import it", async () => {
    const config = loadControlPlaneConfig({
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

    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot(config), PrismaModule, ConsumerModule],
    }).compile();

    expect(moduleRef.get(CONSUMER, { strict: false })).toBeInstanceOf(CheckReadinessUseCase);
    await moduleRef.close();
  });
});
