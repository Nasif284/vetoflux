import { Test } from "@nestjs/testing";
import { createLogger } from "@vetoflux/logger";
import { describe, expect, it } from "vitest";
import { aConfigPublisherConfig } from "../../../test/builders/config-publisher-config.builder.ts";
import { LoggerModule } from "../../shared/infrastructure/logging/logger.module.ts";
import { APPLY_PENDING_REVOCATIONS } from "./application/ports/use-cases/apply-pending-revocations.use-case.port.ts";
import { PUBLISH_PENDING_CONFIG } from "./application/ports/use-cases/publish-pending-config.use-case.port.ts";
import { RECONCILE_PUBLISHED_CONFIG } from "./application/ports/use-cases/reconcile-published-config.use-case.port.ts";
import { ApplyPendingRevocationsUseCase } from "./application/use-cases/apply-pending-revocations.use-case.ts";
import { PublishPendingConfigUseCase } from "./application/use-cases/publish-pending-config.use-case.ts";
import { ReconcilePublishedConfigUseCase } from "./application/use-cases/reconcile-published-config.use-case.ts";
import { ConfigPublishModule, publishTimeLimits } from "./config-publish.module.ts";
import { PublishPendingConfigJob } from "./interface/jobs/publish-pending-config.job.ts";
import { ReconcilePublishedConfigJob } from "./interface/jobs/reconcile-published-config.job.ts";

describe("ConfigPublishModule", () => {
  it("wires the use cases and jobs without touching Postgres or Redis", async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        LoggerModule.forRoot(createLogger({ service: "config-publisher", level: "fatal" })),
        ConfigPublishModule.register({ config: aConfigPublisherConfig().build() }),
      ],
    }).compile();
    const get = (token: symbol): unknown => moduleRef.get(token, { strict: false });

    expect(get(APPLY_PENDING_REVOCATIONS)).toBeInstanceOf(ApplyPendingRevocationsUseCase);
    expect(get(PUBLISH_PENDING_CONFIG)).toBeInstanceOf(PublishPendingConfigUseCase);
    expect(get(RECONCILE_PUBLISHED_CONFIG)).toBeInstanceOf(ReconcilePublishedConfigUseCase);
    expect(moduleRef.get(PublishPendingConfigJob, { strict: false })).toBeDefined();
    expect(moduleRef.get(ReconcilePublishedConfigJob, { strict: false })).toBeDefined();
    await moduleRef.close();
  });

  it.each([100, 2_000, 10_000])(
    "keeps the workspace lock until the last clean-up command ended (command timeout %i ms)",
    (commandTimeoutMs) => {
      const { writeBudgetMs, transactionTimeoutMs } = publishTimeLimits(commandTimeoutMs);

      // The clean-up starts at twice the budget at the latest and sends two commands.
      expect(transactionTimeoutMs).toBeGreaterThan(2 * writeBudgetMs + 2 * commandTimeoutMs);
    },
  );
});
