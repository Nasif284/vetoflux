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
    });

    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot(config), ConsumerModule],
    }).compile();

    expect(moduleRef.get(CONFIG, { strict: false })).toBe(config);
  });
});
