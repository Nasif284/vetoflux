import { Test } from "@nestjs/testing";
import { describe, expect, it } from "vitest";
import { ConfigModule } from "../../shared/infrastructure/config/config.module.ts";
import { loadControlPlaneConfig } from "../../shared/infrastructure/config/control-plane-config.ts";
import { PrismaModule } from "../../shared/infrastructure/prisma/prisma.module.ts";
import { CheckReadiness } from "./application/use-cases/check-readiness.use-case.ts";
import { HealthModule } from "./health.module.ts";
import { HealthController } from "./interface/http/controllers/health.controller.ts";

describe("HealthModule", () => {
  it("provides CheckReadiness and the HealthController", async () => {
    const config = loadControlPlaneConfig({
      HOST: "127.0.0.1",
      PORT: "3000",
      DATABASE_URL: "postgres://s4_app:pw-not-real@localhost:5432/vf_control",
      DASHBOARD_ORIGIN: "http://localhost:5173",
      TRUSTED_PROXY_CIDRS: "none",
      READINESS_TIMEOUT_MS: "1000",
    });

    // Prisma connects lazily, so compiling the module needs no database.
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot(config), PrismaModule, HealthModule],
    }).compile();

    expect(moduleRef.get(CheckReadiness, { strict: false })).toBeInstanceOf(CheckReadiness);
    expect(moduleRef.get(HealthController, { strict: false })).toBeInstanceOf(HealthController);
    await moduleRef.close();
  });
});
