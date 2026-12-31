import { Module } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { describe, expect, it } from "vitest";
import { CONFIG, ConfigModule } from "./config.module.ts";
import { loadControlPlaneConfig } from "./control-plane-config.ts";

@Module({})
class ConsumerModule {}

describe("ConfigModule", () => {
  it("provides the given config under the CONFIG token to any module", async () => {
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
      imports: [ConfigModule.forRoot(config), ConsumerModule],
    }).compile();

    expect(moduleRef.get(CONFIG, { strict: false })).toBe(config);
  });
});
