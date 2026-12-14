import { Test } from "@nestjs/testing";
import { createLogger } from "@vetoflux/logger";
import { describe, expect, it } from "vitest";
import { anEmailWorkerConfig } from "../../../test/builders/email-worker-config.builder.ts";
import { RecordingEmailSender } from "../../../test/fakes/email-delivery/services/recording-email-sender.ts";
import { LoggerModule } from "../../shared/infrastructure/logging/logger.module.ts";
import { DELIVER_QUEUED_EMAILS } from "./application/ports/use-cases/deliver-queued-emails.use-case.port.ts";
import { DeliverQueuedEmailsUseCase } from "./application/use-cases/deliver-queued-emails.use-case.ts";
import { EmailDeliveryModule } from "./email-delivery.module.ts";
import { DeliverQueuedEmailsJob } from "./interface/jobs/deliver-queued-emails.job.ts";

describe("EmailDeliveryModule", () => {
  it("provides DeliverQueuedEmails and DeliverQueuedEmailsJob without touching the database", async () => {
    const logger = createLogger({ service: "email-worker", level: "fatal" });

    const moduleRef = await Test.createTestingModule({
      imports: [
        LoggerModule.forRoot(logger),
        EmailDeliveryModule.register({
          config: anEmailWorkerConfig().build(),
          sender: new RecordingEmailSender(),
        }),
      ],
    }).compile();

    expect(moduleRef.get(DELIVER_QUEUED_EMAILS, { strict: false })).toBeInstanceOf(
      DeliverQueuedEmailsUseCase,
    );
    expect(moduleRef.get(DeliverQueuedEmailsJob, { strict: false })).toBeInstanceOf(
      DeliverQueuedEmailsJob,
    );
    await moduleRef.close();
  });

  it("compiles with the default SMTP sender when no override is given", async () => {
    const logger = createLogger({ service: "email-worker", level: "fatal" });

    const moduleRef = await Test.createTestingModule({
      imports: [
        LoggerModule.forRoot(logger),
        EmailDeliveryModule.register({ config: anEmailWorkerConfig().build() }),
      ],
    }).compile();

    expect(moduleRef.get(DeliverQueuedEmailsJob, { strict: false })).toBeInstanceOf(
      DeliverQueuedEmailsJob,
    );
    await moduleRef.close();
  });
});
