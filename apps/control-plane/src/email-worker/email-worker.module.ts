import { Module, type DynamicModule } from "@nestjs/common";
import type { Logger } from "@vetoflux/logger";
import { EmailDeliveryModule } from "../modules/email-delivery/email-delivery.module.ts";
import { RetentionModule } from "../modules/retention/retention.module.ts";
import type { EmailSender } from "../modules/email-delivery/application/ports/services/email-sender.port.ts";
import type { EmailWorkerConfig } from "../shared/infrastructure/config/email-worker-config.ts";
import { LoggerModule } from "../shared/infrastructure/logging/logger.module.ts";

/** What worker tests may swap. */
export interface EmailWorkerOverrides {
  sender?: EmailSender;
  logDestination?: { write(line: string): void };
}

/** The email worker process: no HTTP, no API config; email delivery and the clean-up job. */
@Module({})
export class EmailWorkerModule {
  static forRoot(
    config: EmailWorkerConfig,
    logger: Logger,
    overrides: EmailWorkerOverrides = {},
  ): DynamicModule {
    return {
      module: EmailWorkerModule,
      imports: [
        LoggerModule.forRoot(logger),
        EmailDeliveryModule.register(
          overrides.sender === undefined ? { config } : { config, sender: overrides.sender },
        ),
        RetentionModule.register({ config }),
      ],
    };
  }
}
