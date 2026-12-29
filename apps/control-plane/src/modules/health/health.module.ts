import { Module, type DynamicModule } from "@nestjs/common";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { CONFIG } from "../../shared/infrastructure/config/config.module.ts";
import type { ControlPlaneConfig } from "../../shared/infrastructure/config/control-plane-config.ts";
import { PRISMA_CLIENT } from "../../shared/infrastructure/prisma/prisma.module.ts";
import type { IDependencyProbe } from "./application/ports/services/dependency-probe.port.ts";
import { CheckReadinessUseCase } from "./application/use-cases/check-readiness.use-case.ts";
import {
  CHECK_READINESS,
  type ICheckReadiness,
} from "./application/ports/use-cases/check-readiness.use-case.port.ts";
import { PrismaDependencyProbe } from "./infrastructure/repositories/prisma/prisma-dependency-probe.ts";
import { HealthController } from "./interface/http/controllers/health.controller.ts";

const DEPENDENCY_PROBES = Symbol("DependencyProbes");

@Module({
  controllers: [HealthController],
  providers: [
    {
      provide: DEPENDENCY_PROBES,
      useFactory: (prisma: PrismaClient): IDependencyProbe[] => [new PrismaDependencyProbe(prisma)],
      inject: [PRISMA_CLIENT],
    },
    {
      provide: CHECK_READINESS,
      useFactory: (probes: IDependencyProbe[], config: ControlPlaneConfig): ICheckReadiness =>
        new CheckReadinessUseCase({ probes, timeoutMs: config.READINESS_TIMEOUT_MS }),
      inject: [DEPENDENCY_PROBES, CONFIG],
    },
  ],
  exports: [CHECK_READINESS],
})
export class HealthModule {
  static withProbes(probes: readonly IDependencyProbe[]): DynamicModule {
    return {
      module: HealthModule,
      providers: [{ provide: DEPENDENCY_PROBES, useValue: [...probes] }],
    };
  }
}
