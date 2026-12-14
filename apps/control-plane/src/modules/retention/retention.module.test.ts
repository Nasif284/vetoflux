import { Test } from "@nestjs/testing";
import { createLogger } from "@vetoflux/logger";
import { describe, expect, it } from "vitest";
import { anEmailWorkerConfig } from "../../../test/builders/email-worker-config.builder.ts";
import { LoggerModule } from "../../shared/infrastructure/logging/logger.module.ts";
import { PurgeExpiredRowsUseCase } from "./application/use-cases/purge-expired-rows.use-case.ts";
import { PURGE_EXPIRED_ROWS } from "./application/ports/use-cases/purge-expired-rows.use-case.port.ts";
import { PurgeExpiredRowsJob } from "./interface/jobs/purge-expired-rows.job.ts";
import { RetentionModule } from "./retention.module.ts";

describe("RetentionModule", () => {
  it("provides PurgeExpiredRows and PurgeExpiredRowsJob without touching the database", async () => {
    const logger = createLogger({ service: "email-worker", level: "fatal" });

    // Compiling does not init, so no database is needed (Prisma connects lazily).
    const moduleRef = await Test.createTestingModule({
      imports: [
        LoggerModule.forRoot(logger),
        RetentionModule.register({ config: anEmailWorkerConfig().build() }),
      ],
    }).compile();

    expect(moduleRef.get(PURGE_EXPIRED_ROWS, { strict: false })).toBeInstanceOf(
      PurgeExpiredRowsUseCase,
    );
    expect(moduleRef.get(PurgeExpiredRowsJob, { strict: false })).toBeInstanceOf(
      PurgeExpiredRowsJob,
    );
    await moduleRef.close();
  });
});
